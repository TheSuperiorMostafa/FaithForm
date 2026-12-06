-- People who add a church in the app are connected to People too.
--
-- Until now only `joined` accounts were connected (0083), so a church whose
-- people added it in the app without tapping Join saw almost nobody "On the
-- app". Two rules, chosen by the product owner:
--
--   * A verified sign-in email that matches exactly one active person in the
--     church's People, who is not already connected to another account, links
--     automatically. This applies to joining and to adding (following).
--   * Otherwise, when someone in People has the same name, staff get the usual
--     "Is this them?" question (a claim). A follower with no match at all is
--     left alone: following is not membership, so no People record is made.
--
-- Nothing automatic overrides a decision staff already made: an account with a
-- rejected claim for the church is never auto-linked or asked about again.

alter table public.visitor_people_claims
  drop constraint if exists visitor_people_claims_source_check;
alter table public.visitor_people_claims
  add constraint visitor_people_claims_source_check
  check (source = any (array['self_request'::text, 'invitation'::text, 'join'::text, 'follow'::text]));

-- The account's own confirmed sign-in email, normalized; null when unconfirmed.
create or replace function public.app_account_verified_email(p_account_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select nullif(lower(trim(u.email)), '')
    from public.visitor_accounts a
    join auth.users u on u.id = a.user_id
   where a.id = p_account_id
     and u.email_confirmed_at is not null
$$;

revoke all on function public.app_account_verified_email(uuid) from public, anon, authenticated;

-- Links the account to the one active person whose email matches its verified
-- sign-in email. Returns the person's id, or null when there is no single,
-- free match. Callers hold the account/church advisory lock.
create or replace function public.link_app_account_by_email(p_account_id uuid, p_church_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text;
  v_member_id uuid;
  v_matches int;
  v_link_id uuid;
begin
  if exists (
    select 1 from public.visitor_people_claims c
     where c.account_id = p_account_id
       and c.church_id = p_church_id
       and c.status = 'rejected'
  ) then
    return null;
  end if;

  v_email := public.app_account_verified_email(p_account_id);
  if v_email is null then
    return null;
  end if;

  select count(*), min(m.id::text)::uuid
    into v_matches, v_member_id
    from public.members m
   where m.church_id = p_church_id
     and coalesce(m.is_active, true)
     and m.email is not null
     and lower(trim(m.email)) = v_email;

  if v_matches <> 1 then
    return null;
  end if;

  if exists (
    select 1 from public.visitor_people_links l
     where l.member_id = v_member_id and l.is_active
  ) then
    return null;
  end if;

  insert into public.visitor_people_links (
    account_id, church_id, member_id, is_active, linked_at, linked_by
  ) values (
    p_account_id, p_church_id, v_member_id, true, now(), null
  )
  returning id into v_link_id;

  insert into public.visitor_people_link_events (
    church_id, account_id, link_id, member_id, action, to_status, actor_type, note
  ) values (
    p_church_id, p_account_id, v_link_id, v_member_id, 'linked_by_email', 'active', 'system',
    'Their verified sign-in email matches this person in People.'
  );

  -- A device holding a cached "no link" refusal must ask again.
  update public.visitor_accounts
     set authorization_version = authorization_version + 1,
         updated_at = now()
   where id = p_account_id;

  return v_member_id;
end;
$$;

revoke all on function public.link_app_account_by_email(uuid, uuid) from public, anon, authenticated;

-- Someone who added the church in the app: link by email, else ask staff when
-- the name matches someone in People, else leave them as a follower.
create or replace function public.connect_app_follower(p_account_id uuid, p_church_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_state text;
  v_status text;
  v_name text;
  v_first text;
  v_last text;
  v_claim_id uuid;
begin
  if p_account_id is null or p_church_id is null then
    return 'not_following';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended('connect_app_member:' || p_account_id::text || ':' || p_church_id::text, 0)
  );

  select r.state into v_state
    from public.visitor_church_relationships r
   where r.account_id = p_account_id
     and r.church_id = p_church_id;

  if v_state is distinct from 'following' then
    return 'not_following';
  end if;

  select a.status into v_status from public.visitor_accounts a where a.id = p_account_id;
  if v_status is distinct from 'active' then
    return 'account_inactive';
  end if;

  if exists (
    select 1 from public.visitor_people_links l
     where l.account_id = p_account_id and l.church_id = p_church_id and l.is_active
  ) then
    return 'already_linked';
  end if;

  if exists (
    select 1 from public.visitor_people_claims c
     where c.account_id = p_account_id
       and c.church_id = p_church_id
       and c.status in ('pending', 'disputed')
  ) then
    return 'awaiting_staff';
  end if;

  if public.link_app_account_by_email(p_account_id, p_church_id) is not null then
    return 'linked';
  end if;

  -- Staff already answered "not this person"; don't ask again.
  if exists (
    select 1 from public.visitor_people_claims c
     where c.account_id = p_account_id and c.church_id = p_church_id and c.status = 'rejected'
  ) then
    return 'not_matched';
  end if;

  v_name := public.app_account_name(p_account_id);
  if v_name is null or not exists (
    select 1 from public.members m
     where m.church_id = p_church_id
       and coalesce(m.is_active, true)
       and public.person_name_key(m.first_name, m.last_name) = lower(v_name)
  ) then
    return 'not_matched';
  end if;

  select s.first_name, s.last_name into v_first, v_last from public.split_person_name(v_name) s;

  insert into public.visitor_people_claims (
    account_id, church_id, status, source, claimed_first_name, claimed_last_name, normalized_email
  ) values (
    p_account_id, p_church_id, 'pending', 'follow', v_first, nullif(v_last, ''),
    public.app_account_verified_email(p_account_id)
  )
  returning id into v_claim_id;

  insert into public.visitor_people_link_events (
    church_id, account_id, claim_id, action, to_status, actor_type, note
  ) values (
    p_church_id, p_account_id, v_claim_id, 'claim_opened_on_follow', 'pending', 'system',
    'Someone in People has the same name.'
  );

  return 'awaiting_staff';
end;
$$;

revoke all on function public.connect_app_follower(uuid, uuid) from public, anon, authenticated;

-- Joining: same as 0083, but a single verified-email match links first.
create or replace function public.connect_app_member(p_account_id uuid, p_church_id uuid, p_actor_user_id uuid default null)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_state text;
  v_status text;
  v_name text;
  v_first text;
  v_last text;
  v_member_id uuid;
  v_link_id uuid;
  v_claim_id uuid;
  v_actor_type text := case when p_actor_user_id is null then 'system' else 'staff' end;
begin
  if p_account_id is null or p_church_id is null then
    return 'not_joined';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended('connect_app_member:' || p_account_id::text || ':' || p_church_id::text, 0)
  );

  select r.state into v_state
    from public.visitor_church_relationships r
   where r.account_id = p_account_id
     and r.church_id = p_church_id;

  if v_state is distinct from 'joined' then
    return 'not_joined';
  end if;

  select a.status into v_status
    from public.visitor_accounts a
   where a.id = p_account_id;

  if v_status is distinct from 'active' then
    return 'account_inactive';
  end if;

  if exists (
    select 1
      from public.visitor_people_links l
     where l.account_id = p_account_id
       and l.church_id = p_church_id
       and l.is_active
  ) then
    return 'already_linked';
  end if;

  if exists (
    select 1
      from public.visitor_people_claims c
     where c.account_id = p_account_id
       and c.church_id = p_church_id
       and c.status in ('pending', 'disputed')
  ) then
    return 'awaiting_staff';
  end if;

  if public.link_app_account_by_email(p_account_id, p_church_id) is not null then
    return 'linked';
  end if;

  v_name := public.app_account_name(p_account_id);

  if v_name is not null then
    select s.first_name, s.last_name into v_first, v_last
      from public.split_person_name(v_name) s;
  end if;

  -- Someone in People already has this name — or there is no name to go on.
  -- Either way this is exactly the case where guessing links the wrong person,
  -- so it becomes a question for staff rather than an answer.
  if v_name is null or exists (
    select 1
      from public.members m
     where m.church_id = p_church_id
       and public.person_name_key(m.first_name, m.last_name) = lower(v_name)
  ) then
    insert into public.visitor_people_claims (
      account_id, church_id, status, source, claimed_first_name, claimed_last_name
    ) values (
      p_account_id, p_church_id, 'pending', 'join', v_first, nullif(v_last, '')
    )
    returning id into v_claim_id;

    insert into public.visitor_people_link_events (
      church_id, account_id, claim_id, action, to_status, actor_type, actor_user_id, note
    ) values (
      p_church_id, p_account_id, v_claim_id, 'claim_opened_on_join', 'pending',
      v_actor_type, p_actor_user_id,
      case
        when v_name is null then 'The app account has no name.'
        else 'Someone in People already has this name.'
      end
    );

    return 'awaiting_staff';
  end if;

  insert into public.members (church_id, first_name, last_name, is_active, source)
  values (p_church_id, v_first, coalesce(v_last, ''), true, 'app')
  returning id into v_member_id;

  insert into public.visitor_people_links (
    account_id, church_id, member_id, is_active, linked_at, linked_by
  ) values (
    p_account_id, p_church_id, v_member_id, true, now(), p_actor_user_id
  )
  returning id into v_link_id;

  insert into public.visitor_people_link_events (
    church_id, account_id, link_id, member_id, action, to_status, actor_type, actor_user_id
  ) values (
    p_church_id, p_account_id, v_link_id, v_member_id, 'member_created_on_join', 'active',
    v_actor_type, p_actor_user_id
  );

  -- A device holding a cached "no link" refusal must ask again.
  update public.visitor_accounts
     set authorization_version = authorization_version + 1,
         updated_at = now()
   where id = p_account_id;

  return 'linked';
end;
$$;

-- The trigger now also runs when someone adds (follows) the church.
create or replace function public.connect_app_member_on_join()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.state = 'joined'
     and (tg_op = 'INSERT' or old.state is distinct from 'joined') then
    begin
      perform public.connect_app_member(new.account_id, new.church_id, null);
    exception when others then
      raise warning 'connect_app_member(%, %) failed: %',
        new.account_id, new.church_id, sqlerrm;
    end;
  elsif new.state = 'following'
     and (tg_op = 'INSERT' or old.state is distinct from 'following') then
    begin
      perform public.connect_app_follower(new.account_id, new.church_id);
    exception when others then
      raise warning 'connect_app_follower(%, %) failed: %',
        new.account_id, new.church_id, sqlerrm;
    end;
  end if;
  return new;
end;
$$;

-- Catch up everyone who added or joined a church before this: followers get
-- the follower rules; joined members only the email match (anyone joined and
-- unplaced is already listed for staff, and may be someone staff declined).
do $$
declare
  r record;
begin
  for r in
    select rel.account_id, rel.church_id, rel.state
      from public.visitor_church_relationships rel
      join public.visitor_accounts a on a.id = rel.account_id and a.status = 'active'
     where rel.state in ('following', 'joined')
       and not exists (
         select 1 from public.visitor_people_links l
          where l.account_id = rel.account_id and l.church_id = rel.church_id and l.is_active
       )
       and not exists (
         select 1 from public.visitor_people_claims c
          where c.account_id = rel.account_id and c.church_id = rel.church_id
            and c.status in ('pending', 'disputed')
       )
  loop
    begin
      if r.state = 'following' then
        perform public.connect_app_follower(r.account_id, r.church_id);
      else
        perform pg_advisory_xact_lock(
          hashtextextended('connect_app_member:' || r.account_id::text || ':' || r.church_id::text, 0)
        );
        perform public.link_app_account_by_email(r.account_id, r.church_id);
      end if;
    exception when others then
      raise warning 'app people catch-up (%, %) failed: %', r.account_id, r.church_id, sqlerrm;
    end;
  end loop;
end;
$$;
