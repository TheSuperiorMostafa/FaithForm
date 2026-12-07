-- The enhanced watch page: sermon notes, prayer requests, service reminders,
-- one-time app sign-in codes, and each church's watch page settings.
--
-- church_watch_settings: one row per church. Where prayer requests are
-- emailed, how long they are kept, an outside giving link for churches that
-- do not use FaithForm Giving, the tab a viewer sees first, whether notes
-- start with the sermon outline, and an optional YouTube fallback stream.
-- Server code only (service_role).
--
-- watch_notes: a member's notes for one service or one past recording. Only
-- the member who wrote a note can read or change it, through their own
-- session (RLS: user_id = auth.uid()). Church staff, admins included, have no
-- access: there is no staff policy and staff pages never query this table.
--
-- prayer_requests: pastoral data. Inserted only by the rate-limited server
-- route, read and updated only by server code after it has checked the
-- reader is a church admin or holds the pastor-only Follow-up permission.
-- No anon or authenticated access at all. Deleted after the church's
-- retention period by purge_expired_prayer_requests().
--
-- watch_reminders: "Remind me" for one upcoming service, sent by email.
--
-- watch_session_codes: a one-time, two-minute code the app trades for a web
-- session inside its watch web view, so no access token is ever put in a URL.
-- Only a SHA-256 hash of the code is stored.
begin;
set local lock_timeout = '5s';

create table if not exists public.church_watch_settings (
  church_id uuid primary key references public.churches(id) on delete cascade,
  prayer_email text check (
    prayer_email is null
    or (char_length(prayer_email) <= 254 and prayer_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')
  ),
  prayer_retention_days integer not null default 180
    check (prayer_retention_days between 7 and 3650),
  external_giving_url text check (
    external_giving_url is null
    or (char_length(external_giving_url) <= 500 and external_giving_url ~ '^https://')
  ),
  default_tab text not null default 'auto'
    check (default_tab in ('auto', 'pray', 'give', 'schedule', 'notes')),
  notes_template_enabled boolean not null default true,
  stream_source text not null default 'faithform'
    check (stream_source in ('faithform', 'youtube')),
  youtube_live_url text check (
    youtube_live_url is null
    or (char_length(youtube_live_url) <= 500 and youtube_live_url ~ '^https://')
  ),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

alter table public.church_watch_settings enable row level security;
revoke all on public.church_watch_settings from public, anon, authenticated;
grant select, insert, update, delete on public.church_watch_settings to service_role;

create table if not exists public.watch_notes (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references public.churches(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  -- A note belongs to the service (stream event) when there is one, so notes
  -- taken live are the same notes on the replay. A recording uploaded without
  -- a service gets its own note.
  subject_kind text not null check (subject_kind in ('service', 'recording')),
  subject_id uuid not null,
  sermon_id uuid references public.sermons(id) on delete set null,
  title text not null default '' check (char_length(title) <= 200),
  content jsonb not null default '{}'::jsonb,
  content_text text not null default '' check (char_length(content_text) <= 100000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, subject_kind, subject_id)
);

create index if not exists watch_notes_user_recent_idx
  on public.watch_notes (user_id, church_id, updated_at desc);

alter table public.watch_notes enable row level security;
revoke all on public.watch_notes from public, anon, authenticated;
grant select, insert, update, delete on public.watch_notes to authenticated;
grant select, insert, update, delete on public.watch_notes to service_role;

drop policy if exists watch_notes_owner_select on public.watch_notes;
create policy watch_notes_owner_select on public.watch_notes
  for select to authenticated using (user_id = auth.uid());
drop policy if exists watch_notes_owner_insert on public.watch_notes;
create policy watch_notes_owner_insert on public.watch_notes
  for insert to authenticated with check (user_id = auth.uid());
drop policy if exists watch_notes_owner_update on public.watch_notes;
create policy watch_notes_owner_update on public.watch_notes
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists watch_notes_owner_delete on public.watch_notes;
create policy watch_notes_owner_delete on public.watch_notes
  for delete to authenticated using (user_id = auth.uid());

create table if not exists public.prayer_requests (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references public.churches(id) on delete cascade,
  stream_event_id uuid references public.stream_events(id) on delete set null,
  recording_id uuid references public.stream_recordings(id) on delete set null,
  user_id uuid references auth.users(id) on delete set null,
  name text check (name is null or char_length(name) <= 120),
  email text check (email is null or char_length(email) <= 254),
  phone text check (phone is null or char_length(phone) <= 40),
  body text not null check (char_length(body) between 1 and 2000),
  visibility text not null default 'prayer_team'
    check (visibility in ('prayer_team', 'pastor_only')),
  wants_contact boolean not null default false,
  emailed_at timestamptz,
  status text not null default 'new'
    check (status in ('new', 'praying', 'followed_up', 'closed')),
  status_updated_at timestamptz,
  status_updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (not wants_contact or email is not null or phone is not null)
);

create index if not exists prayer_requests_church_idx
  on public.prayer_requests (church_id, created_at desc);
create index if not exists prayer_requests_open_idx
  on public.prayer_requests (church_id, status, created_at desc) where status <> 'closed';

alter table public.prayer_requests enable row level security;
revoke all on public.prayer_requests from public, anon, authenticated;
grant select, insert, update, delete on public.prayer_requests to service_role;

create table if not exists public.watch_reminders (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references public.churches(id) on delete cascade,
  stream_event_id uuid not null references public.stream_events(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  remind_at timestamptz not null,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (stream_event_id, user_id)
);

create index if not exists watch_reminders_due_idx
  on public.watch_reminders (remind_at) where sent_at is null;

alter table public.watch_reminders enable row level security;
revoke all on public.watch_reminders from public, anon, authenticated;
grant select, insert, update, delete on public.watch_reminders to service_role;

create table if not exists public.watch_session_codes (
  code_hash text primary key check (char_length(code_hash) = 64),
  user_id uuid not null references auth.users(id) on delete cascade,
  church_id uuid not null references public.churches(id) on delete cascade,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists watch_session_codes_expiry_idx
  on public.watch_session_codes (expires_at);

alter table public.watch_session_codes enable row level security;
revoke all on public.watch_session_codes from public, anon, authenticated;
grant select, insert, update, delete on public.watch_session_codes to service_role;

-- Trades a code for its user exactly once. Returns no row when the code is
-- unknown, used or expired, so a replayed or guessed code signs nobody in.
create or replace function public.consume_watch_session_code(p_code_hash text)
returns table (user_id uuid, church_id uuid)
language sql
security definer
volatile
set search_path = public
as $$
  update public.watch_session_codes c
     set used_at = now()
   where c.code_hash = p_code_hash
     and c.used_at is null
     and c.expires_at > now()
  returning c.user_id, c.church_id;
$$;

revoke all on function public.consume_watch_session_code(text) from public, anon, authenticated;
grant execute on function public.consume_watch_session_code(text) to service_role;

-- Deletes prayer requests older than each church's retention period (180
-- days when the church has not chosen one), and spent sign-in codes.
create or replace function public.purge_expired_prayer_requests()
returns integer
language plpgsql
security definer
volatile
set search_path = public
as $$
declare
  removed integer;
begin
  delete from public.prayer_requests p
   where p.created_at < now() - make_interval(days => coalesce(
     (select s.prayer_retention_days from public.church_watch_settings s
       where s.church_id = p.church_id),
     180));
  get diagnostics removed = row_count;

  delete from public.watch_session_codes where expires_at < now() - interval '1 day';
  delete from public.watch_reminders where sent_at < now() - interval '30 days';

  return removed;
end;
$$;

revoke all on function public.purge_expired_prayer_requests() from public, anon, authenticated;
grant execute on function public.purge_expired_prayer_requests() to service_role;

commit;
