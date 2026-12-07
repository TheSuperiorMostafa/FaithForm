-- Proactive failure alerts and "we emailed you" follow-up texts.
--
-- platform_alerts: one open row per (kind, dedupe_key). Detectors call
-- record_platform_alert on every run; a still-failing problem bumps
-- last_seen_at/occurrences instead of adding rows. Resolving closes the row,
-- and a later recurrence opens a new one. FaithForm admins read these through
-- server code only (service_role); churches never see them directly.
--
-- church_email_text_settings: a church's choice to text people a short link
-- after FaithForm emails them. Off by default.
--
-- email_text_followups: one row per email that earned a follow-up text, so a
-- retried email never sends a second text. Stores no phone number or body.
begin;
set local lock_timeout = '5s';

create table if not exists public.platform_alerts (
  id uuid primary key default gen_random_uuid(),
  church_id uuid references public.churches(id) on delete cascade,
  kind text not null check (kind in (
    'social_token_expiring',
    'social_post_failed',
    'stripe_payout_problem',
    'sms_undelivered',
    'calendar_sync_stopped',
    'receptionist_error',
    'livestream_failed'
  )),
  dedupe_key text not null check (char_length(dedupe_key) between 1 and 200),
  title text not null check (char_length(title) between 1 and 200),
  detail text check (detail is null or char_length(detail) <= 1000),
  href text check (href is null or (char_length(href) <= 500 and href ~ '^/')),
  status text not null default 'open' check (status in ('open', 'resolved')),
  occurrences integer not null default 1 check (occurrences > 0),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id) on delete set null,
  check ((status = 'resolved') = (resolved_at is not null))
);

create unique index if not exists platform_alerts_open_key
  on public.platform_alerts (kind, dedupe_key) where status = 'open';
create index if not exists platform_alerts_church_idx
  on public.platform_alerts (church_id, status, last_seen_at desc);
create index if not exists platform_alerts_open_idx
  on public.platform_alerts (last_seen_at desc) where status = 'open';

alter table public.platform_alerts enable row level security;
revoke all on public.platform_alerts from public, anon, authenticated;
grant select, insert, update, delete on public.platform_alerts to service_role;

-- Returns the alert id and whether this call opened it (so callers notify once).
create or replace function public.record_platform_alert(
  p_church_id uuid,
  p_kind text,
  p_dedupe_key text,
  p_title text,
  p_detail text default null,
  p_href text default null
) returns table (alert_id uuid, opened boolean)
language plpgsql volatile security definer
set search_path = pg_catalog, public
as $$
begin
  return query
  insert into public.platform_alerts as a (church_id, kind, dedupe_key, title, detail, href)
    values (p_church_id, p_kind, p_dedupe_key, left(p_title, 200), left(p_detail, 1000), p_href)
  on conflict (kind, dedupe_key) where status = 'open'
  do update set
    last_seen_at = clock_timestamp(),
    occurrences = a.occurrences + 1,
    title = excluded.title,
    detail = excluded.detail,
    href = coalesce(excluded.href, a.href)
  returning a.id, (a.xmax = 0);
end;
$$;

revoke all on function public.record_platform_alert(uuid, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.record_platform_alert(uuid, text, text, text, text, text) to service_role;

create table if not exists public.church_email_text_settings (
  church_id uuid primary key references public.churches(id) on delete cascade,
  enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

alter table public.church_email_text_settings enable row level security;
revoke all on public.church_email_text_settings from public, anon, authenticated;
grant select, insert, update, delete on public.church_email_text_settings to service_role;

create table if not exists public.email_text_followups (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references public.churches(id) on delete cascade,
  dedupe_key text not null check (char_length(dedupe_key) between 1 and 200),
  status text not null default 'sending' check (status in ('sending', 'sent', 'failed', 'skipped')),
  created_at timestamptz not null default now(),
  unique (church_id, dedupe_key)
);

create index if not exists email_text_followups_created_idx
  on public.email_text_followups (created_at);

alter table public.email_text_followups enable row level security;
revoke all on public.email_text_followups from public, anon, authenticated;
grant select, insert, update, delete on public.email_text_followups to service_role;

commit;
