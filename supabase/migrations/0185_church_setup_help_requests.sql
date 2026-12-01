-- Migration 0185: Church Setup "Request help" choices
--
-- A church's first admin sees a Church Setup checklist after accepting the
-- invitation that created their church. Each self-serve item (church
-- information, branding, people, groups, calendar, communications, attendance
-- and volunteers) can be handed to FaithForm with "Ask us to do it". That
-- choice is remembered here so the row keeps saying "Help requested" on every
-- visit; the request itself reaches FaithForm as an ordinary support ticket.
--
-- One row per church and item. Server code writes it with the service role
-- after checking the caller is that church's first admin, so the table has no
-- browser policies at all (the same model as church_invites).
--
-- Rollback: drop table public.church_setup_help_requests. Nothing else reads it.

create table if not exists public.church_setup_help_requests (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references public.churches (id) on delete cascade,
  item_key text not null
    constraint church_setup_help_requests_item_check
    check (item_key in (
      'church_info',
      'branding',
      'people',
      'groups',
      'calendar',
      'communications',
      'attendance_volunteers'
    )),
  requested_by uuid references auth.users (id) on delete set null,
  requested_at timestamptz not null default now(),
  constraint church_setup_help_requests_church_item_key unique (church_id, item_key)
);

alter table public.church_setup_help_requests enable row level security;
revoke all on table public.church_setup_help_requests from public, anon, authenticated;
grant all on table public.church_setup_help_requests to service_role;

notify pgrst, 'reload schema';
