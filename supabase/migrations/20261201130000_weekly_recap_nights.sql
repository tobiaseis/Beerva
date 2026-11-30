-- The weekly recap as a full receipt needs one line per night: the day, the
-- pubs (in the order you went) and that night's units. get_weekly_recap is
-- recreated unchanged apart from a new "nights" array. Nights are 06:00-06:00
-- Copenhagen drinking days, like the existing nights_out count, and units are
-- counted exactly like the week total (invalidated drinks excluded).

create or replace function public.get_weekly_recap(target_week_start date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  viewer uuid := (select auth.uid());
  recap_week date := coalesce(
    date_trunc('week', target_week_start::timestamp)::date,
    public.beerva_drinking_week(now())
  );
  window_start timestamp with time zone := (recap_week::timestamp + interval '6 hours') at time zone 'Europe/Copenhagen';
  window_end timestamp with time zone := ((recap_week + 7)::timestamp + interval '6 hours') at time zone 'Europe/Copenhagen';
  result jsonb;
begin
  if viewer is null then
    return null;
  end if;

  with my_sessions as (
    select
      s.id,
      s.pub_name,
      s.hide_from_feed,
      s.volume,
      s.quantity,
      s.abv,
      coalesce(s.started_at, s.created_at) as started
    from public.sessions s
    where s.user_id = viewer
      and s.status = 'published'
      and coalesce(s.started_at, s.created_at) >= window_start
      and coalesce(s.started_at, s.created_at) < window_end
  ),
  my_crawls as (
    select c.id
    from public.pub_crawls c
    where c.user_id = viewer
      and c.status = 'published'
      and c.published_at >= window_start
      and c.published_at < window_end
  ),
  drinks as (
    select
      greatest(coalesce(sb.quantity, 1), 0) as quantity,
      public.beerva_challenge_progress_value('alcohol_units', sb.volume, sb.quantity::numeric, sb.abv::numeric) as units
    from my_sessions ms
    join public.session_beers sb on sb.session_id = ms.id
    where coalesce(sb.excluded_from_stats, false) = false
    union all
    select
      greatest(coalesce(ms.quantity, 1), 0) as quantity,
      public.beerva_challenge_progress_value('alcohol_units', ms.volume, ms.quantity::numeric, ms.abv::numeric) as units
    from my_sessions ms
    where not exists (
      select 1 from public.session_beers sb where sb.session_id = ms.id
    )
  ),
  nights as (
    select distinct public.beerva_drinking_day(ms.started) as night
    from my_sessions ms
  ),
  night_islands as (
    select nights.night, nights.night - (row_number() over (order by nights.night))::integer as island
    from nights
  ),
  named_pubs as (
    select btrim(ms.pub_name) as pub_name
    from my_sessions ms
    where nullif(btrim(coalesce(ms.pub_name, '')), '') is not null
  ),
  top_pub as (
    -- Same pub regardless of case; shown with its most common spelling.
    select mode() within group (order by named_pubs.pub_name) as pub_name
    from named_pubs
    group by lower(named_pubs.pub_name)
    order by count(*) desc, lower(named_pubs.pub_name)
    limit 1
  ),
  viewers as (
    select v.viewer_id
    from public.session_views v
    join my_sessions ms on ms.id = v.session_id
    union
    select v.viewer_id
    from public.pub_crawl_views v
    join my_crawls mc on mc.id = v.pub_crawl_id
  ),
  mates as (
    select
      pr.id as user_id,
      pr.username,
      pr.avatar_url,
      count(distinct public.beerva_drinking_day(coalesce(s.started_at, s.created_at)))::integer as nights_out
    from public.follows f
    join public.sessions s
      on s.user_id = f.following_id
     and s.status = 'published'
     and coalesce(s.started_at, s.created_at) >= window_start
     and coalesce(s.started_at, s.created_at) < window_end
    join public.profiles pr on pr.id = f.following_id
    where f.follower_id = viewer
    group by pr.id, pr.username, pr.avatar_url
  ),
  my_challenges as (
    select ch.id, ch.slug, ch.title, ch.metric_type, ch.challenge_type, ch.ends_at
    from public.challenge_entries ce
    join public.challenges ch on ch.id = ce.challenge_id
    where ce.user_id = viewer
      and ch.archived_at is null
      and ch.starts_at < window_end
      and ch.ends_at > window_start
  ),
  session_units as (
    -- Units per session, counted like the week total: real drinks only, and
    -- the old single-drink fields for sessions without session_beers rows.
    select
      ms.id,
      ms.pub_name,
      ms.started,
      public.beerva_drinking_day(ms.started) as night,
      case
        when exists (select 1 from public.session_beers sb where sb.session_id = ms.id) then coalesce((
          select sum(public.beerva_challenge_progress_value('alcohol_units', sb.volume, sb.quantity::numeric, sb.abv::numeric))
          from public.session_beers sb
          where sb.session_id = ms.id
            and coalesce(sb.excluded_from_stats, false) = false
        ), 0)
        else public.beerva_challenge_progress_value('alcohol_units', ms.volume, ms.quantity::numeric, ms.abv::numeric)
      end as units
    from my_sessions ms
  ),
  night_pubs as (
    -- Each pub once per night, whatever its capitalisation, in visit order.
    select su.night, min(btrim(su.pub_name)) as pub_name, min(su.started) as first_at
    from session_units su
    where nullif(btrim(coalesce(su.pub_name, '')), '') is not null
    group by su.night, lower(btrim(su.pub_name))
  ),
  night_lines as (
    select su.night, round(coalesce(sum(su.units), 0)::numeric, 1) as units
    from session_units su
    group by su.night
  )
  select jsonb_build_object(
    'week_start', recap_week,
    'week_end', recap_week + 6,
    'is_current_week', recap_week = public.beerva_drinking_week(now()),
    'nights_out', (select count(*) from nights),
    'units', round(coalesce((select sum(drinks.units) from drinks), 0)::numeric, 1),
    'drinks', coalesce((select sum(drinks.quantity) from drinks), 0),
    'posts', (select count(*) from my_sessions where not coalesce(my_sessions.hide_from_feed, false))
      + (select count(*) from my_crawls),
    'pubs', (select count(distinct lower(named_pubs.pub_name)) from named_pubs),
    'top_pub', (select top_pub.pub_name from top_pub),
    'seen_by', (select count(*) from viewers),
    'cheers', (select count(*) from public.session_cheers c join my_sessions ms on ms.id = c.session_id)
      + (select count(*) from public.pub_crawl_cheers c join my_crawls mc on mc.id = c.pub_crawl_id),
    'comments', (select count(*) from public.session_comments c join my_sessions ms on ms.id = c.session_id)
      + (select count(*) from public.pub_crawl_comments c join my_crawls mc on mc.id = c.pub_crawl_id),
    'best_run', coalesce((
      select max(run_length)
      from (select count(*) as run_length from night_islands group by night_islands.island) runs
    ), 0),
    'weekly_streak', coalesce((select ws.weekly_streak from public.get_weekly_streaks(array[viewer]) ws), 0),
    'challenges', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'slug', mc.slug,
          'title', mc.title,
          'metric_type', public.beerva_effective_challenge_metric_type(mc.challenge_type, mc.metric_type),
          'challenge_type', mc.challenge_type,
          'rank', lb.rank,
          'progress_value', round(coalesce(lb.progress_value, 0)::numeric, 1),
          'entrants', lb.entrants
        )
        order by mc.ends_at
      )
      from my_challenges mc
      cross join lateral (
        select
          max(l.rank) filter (where l.user_id = viewer) as rank,
          max(l.progress_value) filter (where l.user_id = viewer) as progress_value,
          count(*)::integer as entrants
        from public.get_challenge_leaderboard(mc.id) l
      ) lb
    ), '[]'::jsonb),
    'nights', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'day', nl.night,
          'units', nl.units,
          'pubs', coalesce((
            select jsonb_agg(np.pub_name order by np.first_at, np.pub_name)
            from night_pubs np
            where np.night = nl.night
          ), '[]'::jsonb)
        )
        order by nl.night
      )
      from night_lines nl
    ), '[]'::jsonb),
    'mates_out', (select count(*) from mates),
    'mates', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'user_id', top_mates.user_id,
          'username', top_mates.username,
          'avatar_url', top_mates.avatar_url,
          'nights_out', top_mates.nights_out
        )
        order by top_mates.nights_out desc, top_mates.username
      )
      from (
        select mates.*
        from mates
        order by mates.nights_out desc, mates.username
        limit 5
      ) top_mates
    ), '[]'::jsonb)
  )
  into result;

  return result;
end;
$$;

revoke execute on function public.get_weekly_recap(date) from public, anon;
grant execute on function public.get_weekly_recap(date) to authenticated;

comment on function public.get_weekly_recap(date) is
  'The signed-in user''s week (Monday-Sunday drinking days): nights (one line each), units, reach, streak, challenges and mates. Null week means the current week.';

notify pgrst, 'reload schema';
