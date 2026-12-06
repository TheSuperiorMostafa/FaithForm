-- The app's Services list runs by service date, newest first — not by when
-- each recording was published. Publishing older services late (or
-- republishing one) used to put them above newer Sundays. The website archive
-- already sorts by service date; the app now matches it.
--
-- The cursor (`cursor_published`, kept by name so the API and app are
-- unchanged) now carries the service date. A pastor changing a service date
-- between two page loads can move that one recording across a page boundary
-- once; the list itself stays in order.
-- CREATE OR REPLACE keeps the existing server-only EXECUTE grants.
begin;
set local lock_timeout = '5s';

create or replace function public.mobile_media_archive(
  p_church_slug text,
  p_relationship_state text,
  p_query text default null,
  p_cursor_published timestamptz default null,
  p_cursor_id uuid default null,
  p_limit integer default 20
)
returns table (
  id uuid,
  title text,
  summary text,
  published_at timestamptz,
  recorded_at timestamptz,
  duration_sec numeric,
  poster_url text,
  series_name text,
  speakers text[],
  publication_version integer,
  church_name text,
  church_timezone text,
  cursor_published timestamptz,
  cursor_id uuid,
  tile_poster_url text,
  series_slug text
)
language sql
security definer
stable
set search_path = public
as $$
  select
    r.id,
    coalesce(nullif(r.title, ''), 'Service recording') as title,
    r.mobile_summary,
    r.mobile_published_at,
    coalesce((r.service_date + time '12:00') at time zone c.timezone, r.recording_started_at, r.created_at),
    case
      when r.trim_end_sec is not null then greatest(0, r.trim_end_sec - r.trim_start_sec)
      when r.duration_sec is not null then greatest(0, r.duration_sec - r.trim_start_sec)
      else null
    end as duration_sec,
    coalesce(
      r.artwork_wide_url, ms.artwork_wide_url,
      r.mobile_poster_url, e.mobile_poster_url, e.artwork_url, r.auto_poster_url
    ) as poster_url,
    ms.name as series_name,
    r.speaker_tags,
    r.mobile_publication_version,
    c.name,
    c.timezone,
    coalesce((r.service_date + time '12:00') at time zone c.timezone, r.recording_started_at, r.created_at) as cursor_published,
    r.id as cursor_id,
    coalesce(r.artwork_poster_url, ms.artwork_poster_url) as tile_poster_url,
    ms.slug as series_slug
  from public.stream_recordings r
  join public.churches c on c.id = r.church_id
  left join public.media_series ms on ms.id = r.series_id
  left join public.stream_events e on e.id = r.stream_event_id
  where c.slug = p_church_slug
    and p_relationship_state is distinct from 'blocked'
    and r.status = 'ready'
    and r.deleted_at is null
    and r.mobile_playable
    and r.mobile_visibility <> 'none'
    and r.mobile_published_at is not null
    and r.mobile_unpublished_at is null
    and (
      r.mobile_visibility = 'public'
      or (r.mobile_visibility = 'followers'
          and p_relationship_state in ('following', 'joined'))
      or (r.mobile_visibility = 'members'
          and p_relationship_state = 'joined')
    )
    and (
      p_query is null
      or length(btrim(p_query)) = 0
      or coalesce(r.title, '') ilike '%' || btrim(p_query) || '%'
      or coalesce(r.mobile_summary, '') ilike '%' || btrim(p_query) || '%'
      or coalesce(ms.name, '') ilike '%' || btrim(p_query) || '%'
      or exists (
        select 1 from unnest(r.speaker_tags) as speaker
         where speaker ilike '%' || btrim(p_query) || '%'
      )
    )
    and (
      p_cursor_id is null
      or (coalesce((r.service_date + time '12:00') at time zone c.timezone, r.recording_started_at, r.created_at), r.id) < (p_cursor_published, p_cursor_id)
    )
  order by coalesce((r.service_date + time '12:00') at time zone c.timezone, r.recording_started_at, r.created_at) desc, r.id desc
  limit greatest(1, least(50, p_limit));
$$;

commit;
