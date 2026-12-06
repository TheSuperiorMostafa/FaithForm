-- FaithForm Finance, Phase 1: a double-entry, fund-aware ledger under Giving,
-- Expenses, Bills, Budgets and Reports. See docs/finance/PHASE_1_SPEC.md.
--
-- Rules this file enforces in the database, not just in the app:
--   * Money is integer cents. Every ledger line carries a fund.
--   * A posted transaction balances in total AND within each fund.
--   * Posted lines are never edited or deleted. Corrections are voids, which
--     post a reversing transaction and keep the original visible.
--   * Nothing posts on or before a closed period.
--   * Browsers read only. Every write goes through the service role from a
--     server action that has checked the caller, or through the atomic
--     functions below, which check the actor themselves.
--
-- The feature ships OFF (an explicit church_features row turns it on), so
-- nothing changes for any church until a platform admin enables it.
--
-- Additive. The only existing objects touched: giving_funds gains four
-- nullable/defaulted columns, and the staff notification event check gains
-- 'finance_bills_due'. Rollback is dropping the finance_* objects below and
-- those four columns.

-- ---------------------------------------------------------------------------
-- ACCESS
-- ---------------------------------------------------------------------------

create table if not exists public.finance_members (
  church_id uuid not null references public.churches (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null
    constraint finance_members_role_check check (role in ('treasurer', 'pastor', 'board')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (church_id, user_id)
);

-- Church admins are always treasurers. A team member needs the Finance grant;
-- their finance role then defaults to the narrowest one (board: read only).
create or replace function public.finance_actor_role(target_church_id uuid, target_user_id uuid)
returns text
language sql
security definer
stable
set search_path = public
as $$
  select case
    when target_user_id is null then null
    when not exists (
      select 1 from public.church_features f
      where f.church_id = target_church_id and f.feature_key = 'finance' and f.enabled
    ) then null
    when exists (
      select 1 from public.church_users cu
      where cu.church_id = target_church_id and cu.user_id = target_user_id and cu.role = 'admin'
    ) then 'treasurer'
    when exists (
      select 1 from public.church_users cu
      where cu.church_id = target_church_id and cu.user_id = target_user_id
        and 'finance' = any (cu.feature_permissions)
    ) then coalesce(
      (select m.role from public.finance_members m
        where m.church_id = target_church_id and m.user_id = target_user_id),
      'board'
    )
    else null
  end
$$;

revoke all on function public.finance_actor_role(uuid, uuid) from public, anon, authenticated;
grant execute on function public.finance_actor_role(uuid, uuid) to service_role;

-- Who may write, for the service-only commands below: a treasurer, or a
-- platform admin who has stepped into the church (the app passes their id
-- only after verifying an active, signed step-in). Never used by RLS.
create or replace function public.finance_actor_can_write(target_church_id uuid, target_user_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select public.finance_actor_role(target_church_id, target_user_id) = 'treasurer'
    or (
      exists (select 1 from public.platform_admins p where p.user_id = target_user_id)
      and exists (
        select 1 from public.church_features f
        where f.church_id = target_church_id and f.feature_key = 'finance' and f.enabled
      )
    )
$$;

revoke all on function public.finance_actor_can_write(uuid, uuid) from public, anon, authenticated;
grant execute on function public.finance_actor_can_write(uuid, uuid) to service_role;

create or replace function public.finance_role(target_church_id uuid)
returns text
language sql
security definer
stable
set search_path = public
as $$
  select public.finance_actor_role(target_church_id, auth.uid())
$$;

revoke all on function public.finance_role(uuid) from public, anon;
grant execute on function public.finance_role(uuid) to authenticated, service_role;

create or replace function public.finance_touch()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- SETTINGS
-- ---------------------------------------------------------------------------

create table if not exists public.finance_settings (
  church_id uuid primary key references public.churches (id) on delete cascade,
  fiscal_year_start_month integer not null default 1
    constraint finance_settings_fy_month_check check (fiscal_year_start_month between 1 and 12),
  basis text not null default 'cash'
    constraint finance_settings_basis_check check (basis = 'cash'),
  -- The books start here; opening balances are dated the day before.
  books_start_date date,
  denomination text,
  reconciled_through date,
  pastor_sees_individual_giving boolean not null default false,
  setup_completed_at timestamptz,
  bill_reminder_days integer not null default 5
    constraint finance_settings_reminder_check check (bill_reminder_days between 0 and 30),
  committed_horizon_days integer not null default 30
    constraint finance_settings_horizon_check check (committed_horizon_days between 7 and 120),
  board_packet jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- CHART OF ACCOUNTS
-- ---------------------------------------------------------------------------

create table if not exists public.finance_accounts (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references public.churches (id) on delete cascade,
  parent_id uuid,
  code text
    constraint finance_accounts_code_length check (code is null or char_length(code) <= 12),
  name text not null
    constraint finance_accounts_name_length check (char_length(btrim(name)) between 1 and 80),
  type text not null
    constraint finance_accounts_type_check
      check (type in ('asset', 'liability', 'net_assets', 'income', 'expense')),
  is_category boolean not null default false,
  is_system boolean not null default false,
  -- Stable handle for accounts the app posts to on its own (Stripe Clearing,
  -- Bank & Processing Fees, …). Renaming the account never breaks posting.
  system_key text,
  is_active boolean not null default true,
  report_tag text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint finance_accounts_id_church_key unique (id, church_id),
  constraint finance_accounts_parent_fk foreign key (parent_id, church_id)
    references public.finance_accounts (id, church_id),
  constraint finance_accounts_not_own_parent check (parent_id is null or parent_id <> id)
);

create unique index if not exists finance_accounts_system_key
  on public.finance_accounts (church_id, system_key) where system_key is not null;
create index if not exists finance_accounts_church_idx
  on public.finance_accounts (church_id, type, sort_order);

-- ---------------------------------------------------------------------------
-- FUNDS: the giving funds a church already has, with a restriction
-- ---------------------------------------------------------------------------

alter table public.giving_funds
  add column if not exists finance_restriction text not null default 'unrestricted';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'giving_funds_finance_restriction_check'
  ) then
    alter table public.giving_funds
      add constraint giving_funds_finance_restriction_check
        check (finance_restriction in ('unrestricted', 'board_designated', 'donor_restricted'));
  end if;
end $$;

alter table public.giving_funds add column if not exists finance_description text;
alter table public.giving_funds add column if not exists finance_target_cents bigint;
alter table public.giving_funds add column if not exists finance_income_account_id uuid;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'giving_funds_id_church_key') then
    alter table public.giving_funds add constraint giving_funds_id_church_key unique (id, church_id);
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- MINISTRIES (optional reporting tag) and VENDORS
-- ---------------------------------------------------------------------------

create table if not exists public.finance_ministries (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references public.churches (id) on delete cascade,
  name text not null
    constraint finance_ministries_name_length check (char_length(btrim(name)) between 1 and 80),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  constraint finance_ministries_id_church_key unique (id, church_id)
);

create table if not exists public.finance_vendors (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references public.churches (id) on delete cascade,
  name text not null
    constraint finance_vendors_name_length check (char_length(btrim(name)) between 1 and 120),
  email text,
  phone text,
  address text,
  is_1099 boolean not null default false,
  default_account_id uuid,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint finance_vendors_id_church_key unique (id, church_id),
  constraint finance_vendors_default_account_fk foreign key (default_account_id, church_id)
    references public.finance_accounts (id, church_id) on delete set null (default_account_id)
);

create unique index if not exists finance_vendors_name_key
  on public.finance_vendors (church_id, lower(btrim(name)));

-- ---------------------------------------------------------------------------
-- THE LEDGER
-- ---------------------------------------------------------------------------

create table if not exists public.finance_ledger_transactions (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references public.churches (id) on delete cascade,
  txn_date date not null,
  description text not null
    constraint finance_txn_description_length check (char_length(description) between 1 and 300),
  source text not null
    constraint finance_txn_source_check check (source in (
      'manual', 'expense', 'giving', 'cash_batch', 'deposit', 'import', 'opening',
      'transfer', 'payroll', 'budget_adjustment', 'closing', 'reversal'
    )),
  source_ref uuid,
  -- Idempotency for automatic postings ('donation:<id>', 'payout:<id>', …).
  source_key text,
  status text not null default 'posted'
    constraint finance_txn_status_check check (status in ('draft', 'posted', 'void')),
  vendor_id uuid,
  posted_at timestamptz,
  posted_by uuid references auth.users (id) on delete set null,
  void_reason text,
  voided_at timestamptz,
  voided_by uuid references auth.users (id) on delete set null,
  reversal_of uuid,
  reversed_by uuid,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint finance_txn_id_church_key unique (id, church_id),
  constraint finance_txn_vendor_fk foreign key (vendor_id, church_id)
    references public.finance_vendors (id, church_id),
  constraint finance_txn_void_reason check (status <> 'void' or char_length(btrim(coalesce(void_reason, ''))) > 0)
);

create unique index if not exists finance_txn_source_key
  on public.finance_ledger_transactions (church_id, source_key) where source_key is not null;
create index if not exists finance_txn_church_date_idx
  on public.finance_ledger_transactions (church_id, txn_date desc);

create table if not exists public.finance_ledger_entries (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null,
  church_id uuid not null references public.churches (id) on delete cascade,
  account_id uuid not null,
  fund_id uuid not null,
  ministry_id uuid,
  -- Signed: debit positive, credit negative.
  amount_cents bigint not null
    constraint finance_entries_nonzero check (amount_cents <> 0),
  memo text
    constraint finance_entries_memo_length check (memo is null or char_length(memo) <= 300),
  created_at timestamptz not null default now(),
  constraint finance_entries_txn_fk foreign key (transaction_id, church_id)
    references public.finance_ledger_transactions (id, church_id),
  constraint finance_entries_account_fk foreign key (account_id, church_id)
    references public.finance_accounts (id, church_id),
  constraint finance_entries_fund_fk foreign key (fund_id, church_id)
    references public.giving_funds (id, church_id),
  constraint finance_entries_ministry_fk foreign key (ministry_id, church_id)
    references public.finance_ministries (id, church_id)
);

create index if not exists finance_entries_txn_idx on public.finance_ledger_entries (transaction_id);
create index if not exists finance_entries_church_account_idx
  on public.finance_ledger_entries (church_id, account_id, fund_id);
create index if not exists finance_entries_church_fund_idx
  on public.finance_ledger_entries (church_id, fund_id);

-- ---------------------------------------------------------------------------
-- PERIOD CLOSE
-- ---------------------------------------------------------------------------

create table if not exists public.finance_period_closes (
  church_id uuid not null references public.churches (id) on delete cascade,
  period_end date not null,
  closed_at timestamptz not null default now(),
  closed_by uuid references auth.users (id) on delete set null,
  primary key (church_id, period_end)
);

create or replace function public.finance_closed_through(target_church_id uuid)
returns date
language sql
stable
security definer
set search_path = public
as $$
  select max(period_end) from public.finance_period_closes where church_id = target_church_id
$$;

revoke all on function public.finance_closed_through(uuid) from public, anon, authenticated;
grant execute on function public.finance_closed_through(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- LEDGER INTEGRITY TRIGGERS
-- ---------------------------------------------------------------------------

-- Headers: never deleted; once posted only the void fields may change, and
-- only posted → void. Nothing posts on or before a closed period.
create or replace function public.finance_txn_guard()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  closed date;
begin
  -- A church being deleted takes its books with it (account deletion).
  if tg_op = 'DELETE' and not exists (select 1 from public.churches where id = old.church_id) then
    return old;
  end if;
  if tg_op = 'DELETE' then
    raise exception 'Ledger transactions are never deleted. Void it instead.' using errcode = 'P0001';
  end if;

  if tg_op = 'INSERT' then
    if new.status = 'posted' then
      closed := public.finance_closed_through(new.church_id);
      if closed is not null and new.txn_date <= closed then
        raise exception 'finance_period_closed' using errcode = 'P0001';
      end if;
    end if;
    return new;
  end if;

  -- UPDATE. A deleted person's account clears their name from the record
  -- (posted_by/created_by/voided_by → null); nothing else may change with it.
  if (new.posted_by is null or new.posted_by = old.posted_by)
     and (new.created_by is null or new.created_by = old.created_by)
     and (new.voided_by is null or new.voided_by = old.voided_by)
     and row(new.posted_by, new.created_by, new.voided_by) is distinct from row(old.posted_by, old.created_by, old.voided_by)
     and row(new.church_id, new.txn_date, new.description, new.source, new.source_ref, new.source_key,
             new.status, new.vendor_id, new.void_reason, new.reversed_by, new.reversal_of)
       is not distinct from
         row(old.church_id, old.txn_date, old.description, old.source, old.source_ref, old.source_key,
             old.status, old.vendor_id, old.void_reason, old.reversed_by, old.reversal_of) then
    return new;
  end if;

  if old.status = 'void' then
    if new.reversed_by is distinct from old.reversed_by and old.reversed_by is null
       and row(new.church_id, new.txn_date, new.description, new.source, new.source_ref, new.source_key,
               new.status, new.vendor_id, new.void_reason)
         is not distinct from
           row(old.church_id, old.txn_date, old.description, old.source, old.source_ref, old.source_key,
               old.status, old.vendor_id, old.void_reason) then
      return new;
    end if;
    raise exception 'A void transaction cannot change.' using errcode = 'P0001';
  end if;

  if old.status = 'posted' then
    if new.status <> 'void'
       or row(new.church_id, new.txn_date, new.description, new.source, new.source_ref,
              new.source_key, new.vendor_id, new.posted_at, new.posted_by)
          is distinct from
          row(old.church_id, old.txn_date, old.description, old.source, old.source_ref,
              old.source_key, old.vendor_id, old.posted_at, old.posted_by) then
      raise exception 'Posted transactions cannot be edited. Void it and record it again.' using errcode = 'P0001';
    end if;
    return new;
  end if;

  -- draft → posted (or draft edits)
  if new.status = 'posted' then
    closed := public.finance_closed_through(new.church_id);
    if closed is not null and new.txn_date <= closed then
      raise exception 'finance_period_closed' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists finance_txn_guard on public.finance_ledger_transactions;
create trigger finance_txn_guard
  before insert or update or delete on public.finance_ledger_transactions
  for each row execute function public.finance_txn_guard();

-- Lines: only added while their transaction is a draft or is being posted in
-- this same statement chain; never changed or removed.
create or replace function public.finance_entries_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- A church being deleted takes its books with it (account deletion).
  if tg_op = 'DELETE' and not exists (select 1 from public.churches where id = old.church_id) then
    return old;
  end if;
  if tg_op in ('UPDATE', 'DELETE') then
    raise exception 'Ledger lines are never edited or deleted. Void the transaction instead.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists finance_entries_guard on public.finance_ledger_entries;
create trigger finance_entries_guard
  before update or delete on public.finance_ledger_entries
  for each row execute function public.finance_entries_guard();

-- The invariant, checked at commit for every transaction that gained a line:
-- the lines sum to zero, and so do the lines of each fund.
create or replace function public.finance_entries_balance_check()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  txn_status text;
  total bigint;
  lines integer;
  unbalanced_fund uuid;
begin
  select status into txn_status from public.finance_ledger_transactions where id = new.transaction_id;
  if txn_status is null or txn_status = 'draft' then
    return null;
  end if;

  select coalesce(sum(amount_cents), 0), count(*) into total, lines
  from public.finance_ledger_entries where transaction_id = new.transaction_id;

  if lines < 2 or total <> 0 then
    raise exception 'finance_unbalanced' using errcode = 'P0001';
  end if;

  select fund_id into unbalanced_fund
  from public.finance_ledger_entries
  where transaction_id = new.transaction_id
  group by fund_id
  having sum(amount_cents) <> 0
  limit 1;

  if unbalanced_fund is not null then
    raise exception 'finance_fund_unbalanced' using errcode = 'P0001';
  end if;

  return null;
end;
$$;

drop trigger if exists finance_entries_balance_check on public.finance_ledger_entries;
create constraint trigger finance_entries_balance_check
  after insert on public.finance_ledger_entries
  deferrable initially deferred
  for each row execute function public.finance_entries_balance_check();

-- A posted header with no lines would slip past the line trigger.
create or replace function public.finance_txn_has_lines_check()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status in ('posted', 'void') and not exists (
    select 1 from public.finance_ledger_entries where transaction_id = new.id
  ) then
    raise exception 'finance_unbalanced' using errcode = 'P0001';
  end if;
  return null;
end;
$$;

drop trigger if exists finance_txn_has_lines_check on public.finance_ledger_transactions;
create constraint trigger finance_txn_has_lines_check
  after insert or update on public.finance_ledger_transactions
  deferrable initially deferred
  for each row execute function public.finance_txn_has_lines_check();

-- ---------------------------------------------------------------------------
-- EXPENSES, ATTACHMENTS
-- ---------------------------------------------------------------------------

create table if not exists public.finance_expenses (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references public.churches (id) on delete cascade,
  expense_date date not null,
  vendor_id uuid,
  description text
    constraint finance_expenses_description_length check (description is null or char_length(description) <= 200),
  amount_cents bigint not null
    constraint finance_expenses_amount_check check (amount_cents > 0),
  payment_method text not null default 'check'
    constraint finance_expenses_method_check
      check (payment_method in ('check', 'card', 'ach', 'cash', 'reimbursement')),
  check_number text
    constraint finance_expenses_check_number_length check (check_number is null or char_length(check_number) <= 20),
  paid_from_account_id uuid,
  status text not null default 'posted'
    constraint finance_expenses_status_check check (status in ('draft', 'posted', 'void')),
  transaction_id uuid,
  bill_id uuid,
  bill_due_date date,
  notes text
    constraint finance_expenses_notes_length check (notes is null or char_length(notes) <= 2000),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint finance_expenses_id_church_key unique (id, church_id),
  constraint finance_expenses_vendor_fk foreign key (vendor_id, church_id)
    references public.finance_vendors (id, church_id),
  constraint finance_expenses_txn_fk foreign key (transaction_id, church_id)
    references public.finance_ledger_transactions (id, church_id),
  constraint finance_expenses_paid_from_fk foreign key (paid_from_account_id, church_id)
    references public.finance_accounts (id, church_id)
);

create index if not exists finance_expenses_church_date_idx
  on public.finance_expenses (church_id, expense_date desc);
create index if not exists finance_expenses_vendor_idx
  on public.finance_expenses (church_id, vendor_id);

create table if not exists public.finance_expense_splits (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null,
  church_id uuid not null references public.churches (id) on delete cascade,
  account_id uuid not null,
  fund_id uuid not null,
  ministry_id uuid,
  amount_cents bigint not null
    constraint finance_splits_amount_check check (amount_cents > 0),
  memo text
    constraint finance_splits_memo_length check (memo is null or char_length(memo) <= 200),
  constraint finance_splits_expense_fk foreign key (expense_id, church_id)
    references public.finance_expenses (id, church_id) on delete cascade,
  constraint finance_splits_account_fk foreign key (account_id, church_id)
    references public.finance_accounts (id, church_id),
  constraint finance_splits_fund_fk foreign key (fund_id, church_id)
    references public.giving_funds (id, church_id),
  constraint finance_splits_ministry_fk foreign key (ministry_id, church_id)
    references public.finance_ministries (id, church_id)
);

create index if not exists finance_splits_expense_idx on public.finance_expense_splits (expense_id);

create table if not exists public.finance_attachments (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references public.churches (id) on delete cascade,
  owner_type text not null
    constraint finance_attachments_owner_check check (owner_type in ('expense', 'bill', 'board_packet')),
  owner_id uuid not null,
  storage_path text not null,
  file_name text
    constraint finance_attachments_name_length check (file_name is null or char_length(file_name) <= 200),
  mime text not null
    constraint finance_attachments_mime_check
      check (mime in ('image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf')),
  size_bytes integer
    constraint finance_attachments_size_check check (size_bytes is null or size_bytes between 1 and 4194304),
  uploaded_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint finance_attachments_path_church check (storage_path like church_id::text || '/%')
);

create index if not exists finance_attachments_owner_idx
  on public.finance_attachments (church_id, owner_type, owner_id);

-- ---------------------------------------------------------------------------
-- BILLS (accounts payable, cash basis): recurring obligations with due dates.
-- Nothing reaches the ledger until a bill is paid (it becomes an expense);
-- unpaid occurrences are what the Overview calls "committed".
-- ---------------------------------------------------------------------------

create table if not exists public.finance_bills (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references public.churches (id) on delete cascade,
  name text not null
    constraint finance_bills_name_length check (char_length(btrim(name)) between 1 and 120),
  vendor_id uuid,
  account_id uuid not null,
  fund_id uuid not null,
  ministry_id uuid,
  amount_cents bigint not null
    constraint finance_bills_amount_check check (amount_cents > 0),
  -- Utilities change month to month: the amount is an estimate until paid.
  is_variable boolean not null default false,
  frequency text not null
    constraint finance_bills_frequency_check
      check (frequency in ('once', 'weekly', 'monthly', 'quarterly', 'annually')),
  -- The first due date anchors the schedule (a bill due the 31st stays on
  -- the last day of shorter months, and returns to the 31st after).
  first_due_date date not null,
  next_due_date date,
  end_date date,
  payment_method text not null default 'check'
    constraint finance_bills_method_check
      check (payment_method in ('check', 'card', 'ach', 'cash', 'reimbursement')),
  autopay boolean not null default false,
  reminder_days integer
    constraint finance_bills_reminder_check check (reminder_days is null or reminder_days between 0 and 30),
  notes text
    constraint finance_bills_notes_length check (notes is null or char_length(notes) <= 2000),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint finance_bills_id_church_key unique (id, church_id),
  constraint finance_bills_vendor_fk foreign key (vendor_id, church_id)
    references public.finance_vendors (id, church_id),
  constraint finance_bills_account_fk foreign key (account_id, church_id)
    references public.finance_accounts (id, church_id),
  constraint finance_bills_fund_fk foreign key (fund_id, church_id)
    references public.giving_funds (id, church_id),
  constraint finance_bills_ministry_fk foreign key (ministry_id, church_id)
    references public.finance_ministries (id, church_id),
  constraint finance_bills_end_after_start check (end_date is null or end_date >= first_due_date)
);

create index if not exists finance_bills_due_idx
  on public.finance_bills (church_id, next_due_date) where is_active and next_due_date is not null;

alter table public.finance_expenses
  drop constraint if exists finance_expenses_bill_fk;
alter table public.finance_expenses
  add constraint finance_expenses_bill_fk foreign key (bill_id, church_id)
    references public.finance_bills (id, church_id);

create table if not exists public.finance_bill_payments (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references public.churches (id) on delete cascade,
  bill_id uuid not null,
  due_date date not null,
  status text not null
    constraint finance_bill_payments_status_check check (status in ('paid', 'skipped')),
  expense_id uuid,
  amount_cents bigint
    constraint finance_bill_payments_amount_check check (amount_cents is null or amount_cents > 0),
  recorded_at timestamptz not null default now(),
  recorded_by uuid references auth.users (id) on delete set null,
  constraint finance_bill_payments_bill_fk foreign key (bill_id, church_id)
    references public.finance_bills (id, church_id) on delete cascade,
  constraint finance_bill_payments_expense_fk foreign key (expense_id, church_id)
    references public.finance_expenses (id, church_id),
  constraint finance_bill_payments_once unique (bill_id, due_date),
  constraint finance_bill_payments_paid_has_expense check (status <> 'paid' or expense_id is not null)
);

-- The occurrence after `after_date` on a bill's schedule, or null when the
-- schedule has ended. Months are counted from the anchor, so day-of-month
-- never drifts.
create or replace function public.finance_bill_due_after(
  p_first_due date,
  p_frequency text,
  p_end date,
  p_after date
)
returns date
language plpgsql
immutable
set search_path = public
as $$
declare
  step interval;
  n integer := 0;
  candidate date := p_first_due;
begin
  if p_frequency = 'once' then
    candidate := case when p_first_due > p_after then p_first_due else null end;
  else
    step := case p_frequency
      when 'weekly' then interval '7 days'
      when 'monthly' then interval '1 month'
      when 'quarterly' then interval '3 months'
      when 'annually' then interval '1 year'
    end;
    while candidate <= p_after loop
      n := n + 1;
      if n > 5000 then
        return null;
      end if;
      candidate := (p_first_due + step * n)::date;
    end loop;
  end if;
  if candidate is not null and p_end is not null and candidate > p_end then
    return null;
  end if;
  return candidate;
end;
$$;

grant execute on function public.finance_bill_due_after(date, text, date, date) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- BUDGETS
-- ---------------------------------------------------------------------------

create table if not exists public.finance_budgets (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references public.churches (id) on delete cascade,
  fiscal_year integer not null
    constraint finance_budgets_year_check check (fiscal_year between 2000 and 2200),
  name text not null
    constraint finance_budgets_name_length check (char_length(btrim(name)) between 1 and 80),
  status text not null default 'draft'
    constraint finance_budgets_status_check check (status in ('draft', 'proposed', 'adopted', 'archived')),
  based_on text not null default 'blank'
    constraint finance_budgets_based_on_check check (based_on in ('prior_actuals', 'prior_budget', 'blank')),
  assumptions jsonb not null default '{}'::jsonb,
  amends_budget_id uuid,
  adopted_at timestamptz,
  adopted_by uuid references auth.users (id) on delete set null,
  adoption_note text
    constraint finance_budgets_note_length check (adoption_note is null or char_length(adoption_note) <= 300),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint finance_budgets_id_church_key unique (id, church_id),
  constraint finance_budgets_adopted_has_date check (status <> 'adopted' or adopted_at is not null)
);

create unique index if not exists finance_budgets_one_adopted
  on public.finance_budgets (church_id, fiscal_year) where status = 'adopted';

create table if not exists public.finance_budget_lines (
  id uuid primary key default gen_random_uuid(),
  budget_id uuid not null,
  church_id uuid not null references public.churches (id) on delete cascade,
  account_id uuid not null,
  fund_id uuid not null,
  ministry_id uuid,
  month integer not null
    constraint finance_budget_lines_month_check check (month between 1 and 12),
  amount_cents bigint not null default 0
    constraint finance_budget_lines_amount_check check (amount_cents >= 0),
  constraint finance_budget_lines_budget_fk foreign key (budget_id, church_id)
    references public.finance_budgets (id, church_id) on delete cascade,
  constraint finance_budget_lines_account_fk foreign key (account_id, church_id)
    references public.finance_accounts (id, church_id),
  constraint finance_budget_lines_fund_fk foreign key (fund_id, church_id)
    references public.giving_funds (id, church_id),
  constraint finance_budget_lines_ministry_fk foreign key (ministry_id, church_id)
    references public.finance_ministries (id, church_id)
);

create unique index if not exists finance_budget_lines_key
  on public.finance_budget_lines (budget_id, account_id, fund_id, coalesce(ministry_id, '00000000-0000-0000-0000-000000000000'::uuid), month);

-- An adopted or archived budget is the board's record: its lines are frozen.
-- Amendments are a new version.
create or replace function public.finance_budget_lines_guard()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  target uuid := coalesce(new.budget_id, old.budget_id);
  budget_status text;
begin
  -- A church being deleted takes its books with it (account deletion).
  if tg_op = 'DELETE' and not exists (select 1 from public.churches where id = old.church_id) then
    return old;
  end if;
  select status into budget_status from public.finance_budgets where id = target;
  if budget_status in ('adopted', 'archived') then
    raise exception 'finance_budget_locked' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists finance_budget_lines_guard on public.finance_budget_lines;
create trigger finance_budget_lines_guard
  before insert or update or delete on public.finance_budget_lines
  for each row execute function public.finance_budget_lines_guard();

-- Minister's housing allowance (IRC §107): recorded and reminded, never advised.
create table if not exists public.finance_housing_allowances (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references public.churches (id) on delete cascade,
  fiscal_year integer not null,
  minister_name text not null
    constraint finance_housing_name_length check (char_length(btrim(minister_name)) between 1 and 120),
  amount_cents bigint not null
    constraint finance_housing_amount_check check (amount_cents >= 0),
  designated_on date not null,
  minutes_note text
    constraint finance_housing_note_length check (minutes_note is null or char_length(minutes_note) <= 500),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null
);

-- ---------------------------------------------------------------------------
-- BOARD PACKETS, AUDIT LOG
-- ---------------------------------------------------------------------------

create table if not exists public.finance_board_packets (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references public.churches (id) on delete cascade,
  period_end date not null,
  status text not null default 'draft'
    constraint finance_board_packets_status_check check (status in ('draft', 'approved', 'sent')),
  -- The aggregate numbers the narrative was written from (no donor data).
  figures jsonb not null default '{}'::jsonb,
  narrative_draft text,
  narrative_final text,
  pdf_path text,
  approved_by uuid references auth.users (id) on delete set null,
  approved_at timestamptz,
  sent_at timestamptz,
  recipients jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint finance_board_packets_period_key unique (church_id, period_end),
  constraint finance_board_packets_approved check (status = 'draft' or (approved_by is not null and approved_at is not null)),
  constraint finance_board_packets_sent check (status <> 'sent' or sent_at is not null)
);

create table if not exists public.finance_audit_log (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references public.churches (id) on delete cascade,
  actor_id uuid references auth.users (id) on delete set null,
  action text not null
    constraint finance_audit_action_length check (char_length(action) between 1 and 60),
  entity_type text not null,
  entity_id uuid,
  before jsonb,
  after jsonb,
  at timestamptz not null default now()
);

create index if not exists finance_audit_church_idx on public.finance_audit_log (church_id, at desc);

create or replace function public.finance_audit_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- A church being deleted takes its books with it (account deletion).
  if tg_op = 'DELETE' and not exists (select 1 from public.churches where id = old.church_id) then
    return old;
  end if;
  -- A deleted account's id clears to null; the record itself stays.
  if tg_op = 'UPDATE' and new.actor_id is null and old.actor_id is not null
     and row(new.church_id, new.action, new.entity_type, new.entity_id, new.before, new.after, new.at)
       is not distinct from row(old.church_id, old.action, old.entity_type, old.entity_id, old.before, old.after, old.at) then
    return new;
  end if;
  raise exception 'The finance audit log cannot be changed.' using errcode = 'P0001';
end;
$$;

drop trigger if exists finance_audit_guard on public.finance_audit_log;
create trigger finance_audit_guard
  before update or delete on public.finance_audit_log
  for each row execute function public.finance_audit_guard();

-- ---------------------------------------------------------------------------
-- updated_at
-- ---------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array[
    'finance_members', 'finance_settings', 'finance_accounts', 'finance_vendors',
    'finance_ledger_transactions', 'finance_expenses', 'finance_bills', 'finance_budgets',
    'finance_board_packets'
  ] loop
    execute format('drop trigger if exists %I on public.%I', t || '_touch', t);
    execute format(
      'create trigger %I before update on public.%I for each row execute function public.finance_touch()',
      t || '_touch', t
    );
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- ATOMIC COMMANDS (service role only; each checks the actor itself)
-- ---------------------------------------------------------------------------

-- Posts one balanced transaction. p_header: {txn_date, description, source,
-- source_ref?, source_key?, vendor_id?}. p_lines: [{account_id, fund_id,
-- ministry_id?, amount_cents, memo?}]. Automatic postings (giving, cash
-- batches) pass a null actor; everything else needs a treasurer. A repeated
-- source_key returns the transaction already posted.
create or replace function public.finance_post_transaction(
  p_church_id uuid,
  p_actor uuid,
  p_header jsonb,
  p_lines jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  txn uuid;
  src text := p_header->>'source';
  key text := nullif(p_header->>'source_key', '');
  line jsonb;
  account record;
begin
  if p_actor is null then
    if src not in ('giving', 'cash_batch', 'deposit') then
      raise exception 'finance_treasurer_required' using errcode = 'P0001';
    end if;
  elsif not coalesce(public.finance_actor_can_write(p_church_id, p_actor), false) then
    raise exception 'finance_treasurer_required' using errcode = 'P0001';
  end if;

  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 2 and 400 then
    raise exception 'finance_unbalanced' using errcode = 'P0001';
  end if;

  if key is not null then
    perform pg_advisory_xact_lock(hashtextextended(p_church_id::text || key, 0));
    select id into txn from public.finance_ledger_transactions
      where church_id = p_church_id and source_key = key;
    if txn is not null then
      return txn;
    end if;
  end if;

  for line in select value from jsonb_array_elements(p_lines) loop
    select a.type, a.is_category, a.is_active into account
      from public.finance_accounts a
      where a.id = (line->>'account_id')::uuid and a.church_id = p_church_id;
    if not found or account.is_category or not account.is_active then
      raise exception 'finance_invalid_account' using errcode = 'P0001';
    end if;
    if not exists (
      select 1 from public.giving_funds f where f.id = (line->>'fund_id')::uuid and f.church_id = p_church_id
    ) then
      raise exception 'finance_invalid_fund' using errcode = 'P0001';
    end if;
  end loop;

  insert into public.finance_ledger_transactions (
    church_id, txn_date, description, source, source_ref, source_key, status, vendor_id,
    posted_at, posted_by, created_by
  ) values (
    p_church_id,
    (p_header->>'txn_date')::date,
    left(coalesce(nullif(btrim(p_header->>'description'), ''), 'Entry'), 300),
    src,
    nullif(p_header->>'source_ref', '')::uuid,
    key,
    'posted',
    nullif(p_header->>'vendor_id', '')::uuid,
    now(),
    p_actor,
    p_actor
  ) returning id into txn;

  insert into public.finance_ledger_entries (transaction_id, church_id, account_id, fund_id, ministry_id, amount_cents, memo)
  select txn, p_church_id, (l->>'account_id')::uuid, (l->>'fund_id')::uuid,
         nullif(l->>'ministry_id', '')::uuid, (l->>'amount_cents')::bigint, nullif(left(l->>'memo', 300), '')
  from jsonb_array_elements(p_lines) l;

  -- Check now rather than at commit, so the caller gets a clear error.
  set constraints public.finance_entries_balance_check immediate;
  set constraints public.finance_entries_balance_check deferred;

  insert into public.finance_audit_log (church_id, actor_id, action, entity_type, entity_id, after)
  values (p_church_id, p_actor, 'post', 'transaction', txn,
          jsonb_build_object('header', p_header, 'lines', p_lines));

  return txn;
end;
$$;

revoke all on function public.finance_post_transaction(uuid, uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.finance_post_transaction(uuid, uuid, jsonb, jsonb) to service_role;

-- Voids a posted transaction: the original stays on its date, marked void,
-- and a reversing transaction posts on p_void_date (an open period).
create or replace function public.finance_void_transaction(
  p_church_id uuid,
  p_actor uuid,
  p_transaction_id uuid,
  p_reason text,
  p_void_date date
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  original public.finance_ledger_transactions%rowtype;
  reversal uuid;
begin
  if not coalesce(public.finance_actor_can_write(p_church_id, p_actor), false) then
    raise exception 'finance_treasurer_required' using errcode = 'P0001';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'finance_void_reason_required' using errcode = 'P0001';
  end if;

  select * into original from public.finance_ledger_transactions
    where id = p_transaction_id and church_id = p_church_id
    for update;
  if not found then
    raise exception 'finance_not_found' using errcode = 'P0001';
  end if;
  if original.status <> 'posted' then
    raise exception 'finance_already_void' using errcode = 'P0001';
  end if;
  if original.source = 'reversal' then
    raise exception 'finance_cannot_void_reversal' using errcode = 'P0001';
  end if;

  insert into public.finance_ledger_transactions (
    church_id, txn_date, description, source, source_ref, status, vendor_id,
    posted_at, posted_by, created_by, reversal_of
  ) values (
    p_church_id, coalesce(p_void_date, current_date),
    left('Void: ' || original.description, 300), 'reversal', original.id, 'posted', original.vendor_id,
    now(), p_actor, p_actor, original.id
  ) returning id into reversal;

  insert into public.finance_ledger_entries (transaction_id, church_id, account_id, fund_id, ministry_id, amount_cents, memo)
  select reversal, church_id, account_id, fund_id, ministry_id, -amount_cents, memo
  from public.finance_ledger_entries where transaction_id = original.id;

  update public.finance_ledger_transactions
    set status = 'void', void_reason = left(btrim(p_reason), 300), voided_at = now(), voided_by = p_actor,
        reversed_by = reversal
    where id = original.id;

  update public.finance_expenses set status = 'void'
    where church_id = p_church_id and transaction_id = original.id;

  insert into public.finance_audit_log (church_id, actor_id, action, entity_type, entity_id, before, after)
  values (p_church_id, p_actor, 'void', 'transaction', original.id,
          jsonb_build_object('status', 'posted'),
          jsonb_build_object('status', 'void', 'reason', btrim(p_reason), 'reversal_id', reversal,
                             'void_date', coalesce(p_void_date, current_date)));

  return reversal;
end;
$$;

revoke all on function public.finance_void_transaction(uuid, uuid, uuid, text, date) from public, anon, authenticated;
grant execute on function public.finance_void_transaction(uuid, uuid, uuid, text, date) to service_role;

-- Records an expense and posts it in one step. p_expense: {expense_date,
-- vendor_id?, description?, payment_method, check_number?, paid_from_account_id,
-- notes?, bill_id?, bill_due_date?}. p_splits: [{account_id, fund_id,
-- ministry_id?, amount_cents, memo?}]. Each split debits its expense line in
-- its fund; the payment credits the paid-from account in the same fund, so
-- every fund balances. Paying a bill also marks that due date paid and moves
-- the bill to its next due date.
create or replace function public.finance_record_expense(
  p_church_id uuid,
  p_actor uuid,
  p_expense jsonb,
  p_splits jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  expense uuid;
  txn uuid;
  total bigint;
  paid_from uuid := (p_expense->>'paid_from_account_id')::uuid;
  paid_from_type text;
  bill public.finance_bills%rowtype;
  due date := nullif(p_expense->>'bill_due_date', '')::date;
  split jsonb;
  split_type text;
  lines jsonb;
  vendor_name text;
  label text;
begin
  if not coalesce(public.finance_actor_can_write(p_church_id, p_actor), false) then
    raise exception 'finance_treasurer_required' using errcode = 'P0001';
  end if;
  if p_splits is null or jsonb_typeof(p_splits) <> 'array' or jsonb_array_length(p_splits) not between 1 and 50 then
    raise exception 'finance_invalid_split' using errcode = 'P0001';
  end if;

  select type into paid_from_type from public.finance_accounts
    where id = paid_from and church_id = p_church_id and not is_category;
  if paid_from_type is null or paid_from_type not in ('asset', 'liability') then
    raise exception 'finance_invalid_account' using errcode = 'P0001';
  end if;

  for split in select value from jsonb_array_elements(p_splits) loop
    if coalesce((split->>'amount_cents')::bigint, 0) <= 0 then
      raise exception 'finance_invalid_split' using errcode = 'P0001';
    end if;
    select type into split_type from public.finance_accounts
      where id = (split->>'account_id')::uuid and church_id = p_church_id and not is_category;
    if split_type is distinct from 'expense' then
      raise exception 'finance_invalid_account' using errcode = 'P0001';
    end if;
  end loop;

  select sum((s->>'amount_cents')::bigint) into total from jsonb_array_elements(p_splits) s;

  if nullif(p_expense->>'bill_id', '') is not null then
    select * into bill from public.finance_bills
      where id = (p_expense->>'bill_id')::uuid and church_id = p_church_id
      for update;
    if not found or due is null then
      raise exception 'finance_not_found' using errcode = 'P0001';
    end if;
    if exists (select 1 from public.finance_bill_payments where bill_id = bill.id and due_date = due) then
      raise exception 'finance_bill_already_paid' using errcode = 'P0001';
    end if;
  end if;

  insert into public.finance_expenses (
    church_id, expense_date, vendor_id, description, amount_cents, payment_method, check_number,
    paid_from_account_id, status, bill_id, bill_due_date, notes, created_by
  ) values (
    p_church_id,
    (p_expense->>'expense_date')::date,
    nullif(p_expense->>'vendor_id', '')::uuid,
    nullif(left(btrim(p_expense->>'description'), 200), ''),
    total,
    coalesce(nullif(p_expense->>'payment_method', ''), 'check'),
    nullif(left(btrim(p_expense->>'check_number'), 20), ''),
    paid_from,
    'posted',
    nullif(p_expense->>'bill_id', '')::uuid,
    due,
    nullif(left(p_expense->>'notes', 2000), ''),
    p_actor
  ) returning id into expense;

  insert into public.finance_expense_splits (expense_id, church_id, account_id, fund_id, ministry_id, amount_cents, memo)
  select expense, p_church_id, (s->>'account_id')::uuid, (s->>'fund_id')::uuid,
         nullif(s->>'ministry_id', '')::uuid, (s->>'amount_cents')::bigint, nullif(left(s->>'memo', 200), '')
  from jsonb_array_elements(p_splits) s;

  -- Debits per split, then one credit per fund from the paid-from account.
  select jsonb_agg(l) into lines from (
    select jsonb_build_object('account_id', s->>'account_id', 'fund_id', s->>'fund_id',
                              'ministry_id', s->>'ministry_id', 'amount_cents', (s->>'amount_cents')::bigint,
                              'memo', s->>'memo') as l
    from jsonb_array_elements(p_splits) s
    union all
    select jsonb_build_object('account_id', paid_from, 'fund_id', s->>'fund_id',
                              'amount_cents', -sum((s->>'amount_cents')::bigint))
    from jsonb_array_elements(p_splits) s
    group by s->>'fund_id'
  ) x;

  select name into vendor_name from public.finance_vendors
    where id = nullif(p_expense->>'vendor_id', '')::uuid and church_id = p_church_id;
  label := coalesce(nullif(btrim(p_expense->>'description'), ''), vendor_name, bill.name, 'Expense');

  txn := public.finance_post_transaction(
    p_church_id, p_actor,
    jsonb_build_object('txn_date', p_expense->>'expense_date', 'description', label, 'source', 'expense',
                       'source_ref', expense, 'vendor_id', nullif(p_expense->>'vendor_id', '')),
    lines
  );

  update public.finance_expenses set transaction_id = txn where id = expense;

  if bill.id is not null then
    insert into public.finance_bill_payments (church_id, bill_id, due_date, status, expense_id, amount_cents, recorded_by)
    values (p_church_id, bill.id, due, 'paid', expense, total, p_actor);
    update public.finance_bills
      set next_due_date = public.finance_bill_due_after(bill.first_due_date, bill.frequency, bill.end_date,
                                                        greatest(due, coalesce(bill.next_due_date, due)))
      where id = bill.id and (next_due_date is null or next_due_date <= due);
  end if;

  -- Vendor memory: the line used last pre-fills next time.
  if nullif(p_expense->>'vendor_id', '') is not null then
    update public.finance_vendors
      set default_account_id = (p_splits->0->>'account_id')::uuid
      where id = (p_expense->>'vendor_id')::uuid and church_id = p_church_id;
  end if;

  insert into public.finance_audit_log (church_id, actor_id, action, entity_type, entity_id, after)
  values (p_church_id, p_actor, 'create', 'expense', expense,
          jsonb_build_object('expense', p_expense, 'splits', p_splits, 'transaction_id', txn));

  return expense;
end;
$$;

revoke all on function public.finance_record_expense(uuid, uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.finance_record_expense(uuid, uuid, jsonb, jsonb) to service_role;

-- Skips one due date of a bill (paid elsewhere, waived, or not owed).
create or replace function public.finance_skip_bill(
  p_church_id uuid,
  p_actor uuid,
  p_bill_id uuid,
  p_due_date date
)
returns date
language plpgsql
security invoker
set search_path = ''
as $$
declare
  bill public.finance_bills%rowtype;
  next_due date;
begin
  if not coalesce(public.finance_actor_can_write(p_church_id, p_actor), false) then
    raise exception 'finance_treasurer_required' using errcode = 'P0001';
  end if;
  select * into bill from public.finance_bills where id = p_bill_id and church_id = p_church_id for update;
  if not found then
    raise exception 'finance_not_found' using errcode = 'P0001';
  end if;
  insert into public.finance_bill_payments (church_id, bill_id, due_date, status, recorded_by)
  values (p_church_id, p_bill_id, p_due_date, 'skipped', p_actor)
  on conflict (bill_id, due_date) do nothing;
  next_due := public.finance_bill_due_after(bill.first_due_date, bill.frequency, bill.end_date,
                                            greatest(p_due_date, coalesce(bill.next_due_date, p_due_date)));
  update public.finance_bills set next_due_date = next_due
    where id = p_bill_id and (next_due_date is null or next_due_date <= p_due_date);
  insert into public.finance_audit_log (church_id, actor_id, action, entity_type, entity_id, after)
  values (p_church_id, p_actor, 'skip', 'bill', p_bill_id, jsonb_build_object('due_date', p_due_date));
  return next_due;
end;
$$;

revoke all on function public.finance_skip_bill(uuid, uuid, uuid, date) from public, anon, authenticated;
grant execute on function public.finance_skip_bill(uuid, uuid, uuid, date) to service_role;

-- Closes the books through p_period_end (month end). Reopening removes the
-- latest close only.
create or replace function public.finance_close_period(
  p_church_id uuid,
  p_actor uuid,
  p_period_end date,
  p_reopen boolean default false
)
returns date
language plpgsql
security invoker
set search_path = ''
as $$
declare
  latest date;
begin
  if not coalesce(public.finance_actor_can_write(p_church_id, p_actor), false) then
    raise exception 'finance_treasurer_required' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_church_id::text || 'finance-close', 0));
  latest := public.finance_closed_through(p_church_id);
  if p_reopen then
    if latest is null or latest <> p_period_end then
      raise exception 'finance_reopen_latest_only' using errcode = 'P0001';
    end if;
    delete from public.finance_period_closes where church_id = p_church_id and period_end = p_period_end;
    insert into public.finance_audit_log (church_id, actor_id, action, entity_type, after)
    values (p_church_id, p_actor, 'reopen_period', 'period', jsonb_build_object('period_end', p_period_end));
    return public.finance_closed_through(p_church_id);
  end if;
  if latest is not null and p_period_end <= latest then
    raise exception 'finance_period_closed' using errcode = 'P0001';
  end if;
  insert into public.finance_period_closes (church_id, period_end, closed_by) values (p_church_id, p_period_end, p_actor);
  insert into public.finance_audit_log (church_id, actor_id, action, entity_type, after)
  values (p_church_id, p_actor, 'close_period', 'period', jsonb_build_object('period_end', p_period_end));
  return p_period_end;
end;
$$;

revoke all on function public.finance_close_period(uuid, uuid, date, boolean) from public, anon, authenticated;
grant execute on function public.finance_close_period(uuid, uuid, date, boolean) to service_role;

-- Replaces every line of a draft budget at once.
create or replace function public.finance_replace_budget_lines(
  p_church_id uuid,
  p_actor uuid,
  p_budget_id uuid,
  p_assumptions jsonb,
  p_lines jsonb
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  budget public.finance_budgets%rowtype;
  inserted integer;
begin
  if not coalesce(public.finance_actor_can_write(p_church_id, p_actor), false) then
    raise exception 'finance_treasurer_required' using errcode = 'P0001';
  end if;
  select * into budget from public.finance_budgets where id = p_budget_id and church_id = p_church_id for update;
  if not found then
    raise exception 'finance_not_found' using errcode = 'P0001';
  end if;
  if budget.status in ('adopted', 'archived') then
    raise exception 'finance_budget_locked' using errcode = 'P0001';
  end if;
  delete from public.finance_budget_lines where budget_id = p_budget_id;
  insert into public.finance_budget_lines (budget_id, church_id, account_id, fund_id, ministry_id, month, amount_cents)
  select p_budget_id, p_church_id, (l->>'account_id')::uuid, (l->>'fund_id')::uuid,
         nullif(l->>'ministry_id', '')::uuid, (l->>'month')::integer, (l->>'amount_cents')::bigint
  from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) l
  where (l->>'amount_cents')::bigint > 0;
  get diagnostics inserted = row_count;
  update public.finance_budgets set assumptions = coalesce(p_assumptions, assumptions) where id = p_budget_id;
  insert into public.finance_audit_log (church_id, actor_id, action, entity_type, entity_id, after)
  values (p_church_id, p_actor, 'update_lines', 'budget', p_budget_id,
          jsonb_build_object('lines', inserted, 'assumptions', p_assumptions));
  return inserted;
end;
$$;

revoke all on function public.finance_replace_budget_lines(uuid, uuid, uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.finance_replace_budget_lines(uuid, uuid, uuid, jsonb, jsonb) to service_role;

-- Adopts a budget: archives any budget already adopted for that year, so
-- exactly one is the comparison baseline, and records the board's note.
create or replace function public.finance_adopt_budget(
  p_church_id uuid,
  p_actor uuid,
  p_budget_id uuid,
  p_adopted_on date,
  p_note text
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  budget public.finance_budgets%rowtype;
begin
  if not coalesce(public.finance_actor_can_write(p_church_id, p_actor), false) then
    raise exception 'finance_treasurer_required' using errcode = 'P0001';
  end if;
  select * into budget from public.finance_budgets where id = p_budget_id and church_id = p_church_id for update;
  if not found then
    raise exception 'finance_not_found' using errcode = 'P0001';
  end if;
  if budget.status in ('adopted', 'archived') then
    raise exception 'finance_budget_locked' using errcode = 'P0001';
  end if;
  update public.finance_budgets set status = 'archived'
    where church_id = p_church_id and fiscal_year = budget.fiscal_year and status = 'adopted';
  update public.finance_budgets
    set status = 'adopted',
        adopted_at = coalesce(p_adopted_on::timestamptz, now()),
        adopted_by = p_actor,
        adoption_note = nullif(left(btrim(coalesce(p_note, '')), 300), '')
    where id = p_budget_id;
  insert into public.finance_audit_log (church_id, actor_id, action, entity_type, entity_id, before, after)
  values (p_church_id, p_actor, 'adopt', 'budget', p_budget_id,
          jsonb_build_object('status', budget.status),
          jsonb_build_object('status', 'adopted', 'adopted_on', p_adopted_on, 'note', p_note));
end;
$$;

revoke all on function public.finance_adopt_budget(uuid, uuid, uuid, date, text) from public, anon, authenticated;
grant execute on function public.finance_adopt_budget(uuid, uuid, uuid, date, text) to service_role;

-- ---------------------------------------------------------------------------
-- REPORT AGGREGATES (read side; void originals and their reversals both
-- count, so a void nets out from its void date and closed months never move)
-- ---------------------------------------------------------------------------

create or replace function public.finance_account_totals(
  p_church_id uuid,
  p_from date,
  p_to date
)
returns table (account_id uuid, fund_id uuid, ministry_id uuid, month date, amount_cents bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select e.account_id, e.fund_id, e.ministry_id, date_trunc('month', t.txn_date)::date, sum(e.amount_cents)::bigint
  from public.finance_ledger_entries e
  join public.finance_ledger_transactions t on t.id = e.transaction_id
  where e.church_id = p_church_id
    and t.church_id = p_church_id
    and t.status in ('posted', 'void')
    and (p_from is null or t.txn_date >= p_from)
    and (p_to is null or t.txn_date <= p_to)
  group by e.account_id, e.fund_id, e.ministry_id, date_trunc('month', t.txn_date)
$$;

revoke all on function public.finance_account_totals(uuid, date, date) from public, anon;
grant execute on function public.finance_account_totals(uuid, date, date) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- ROW LEVEL SECURITY: any finance role reads; browsers never write.
-- ---------------------------------------------------------------------------

alter table public.finance_members enable row level security;
alter table public.finance_settings enable row level security;
alter table public.finance_accounts enable row level security;
alter table public.finance_ministries enable row level security;
alter table public.finance_vendors enable row level security;
alter table public.finance_ledger_transactions enable row level security;
alter table public.finance_ledger_entries enable row level security;
alter table public.finance_period_closes enable row level security;
alter table public.finance_expenses enable row level security;
alter table public.finance_expense_splits enable row level security;
alter table public.finance_attachments enable row level security;
alter table public.finance_bills enable row level security;
alter table public.finance_bill_payments enable row level security;
alter table public.finance_budgets enable row level security;
alter table public.finance_budget_lines enable row level security;
alter table public.finance_housing_allowances enable row level security;
alter table public.finance_board_packets enable row level security;
alter table public.finance_audit_log enable row level security;

do $$
declare
  t text;
begin
  foreach t in array array[
    'finance_members', 'finance_settings', 'finance_accounts', 'finance_ministries', 'finance_vendors',
    'finance_ledger_transactions', 'finance_ledger_entries', 'finance_period_closes', 'finance_expenses',
    'finance_expense_splits', 'finance_attachments', 'finance_bills', 'finance_bill_payments',
    'finance_budgets', 'finance_budget_lines', 'finance_housing_allowances', 'finance_board_packets',
    'finance_audit_log'
  ] loop
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    execute format('grant all on table public.%I to service_role', t);
    execute format('grant select on table public.%I to authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    if t = 'finance_audit_log' then
      execute format(
        'create policy %I on public.%I for select to authenticated using (public.finance_role(church_id) = ''treasurer'')',
        t || '_read', t
      );
    elsif t = 'finance_members' then
      execute format(
        'create policy %I on public.%I for select to authenticated using (user_id = auth.uid() or public.finance_role(church_id) = ''treasurer'')',
        t || '_read', t
      );
    else
      execute format(
        'create policy %I on public.%I for select to authenticated using (public.finance_role(church_id) is not null)',
        t || '_read', t
      );
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- RECEIPTS STORAGE: private; the server hands out short signed links.
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('finance-files', 'finance-files', false, 4194304,
        array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ---------------------------------------------------------------------------
-- BILL REMINDERS through the existing staff notifications
-- ---------------------------------------------------------------------------

alter table public.staff_notification_jobs
  drop constraint if exists staff_notification_jobs_event_check;
alter table public.staff_notification_jobs
  add constraint staff_notification_jobs_event_check
  check (event in ('attendance_documents', 'attendance_completed', 'kids_alerts', 'website_inbox', 'finance_bills_due'));
