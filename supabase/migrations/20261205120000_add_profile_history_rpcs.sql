-- Profile history totals, worked out on the server.
--
-- Me and mates' profiles used to download every drink a person had ever
-- logged, twice, to draw the monthly pints chart and the top pubs list. That
-- grows forever, and past the API's row limit (1,000 by default) the chart
-- would quietly lose its most recent months. These return one row per month
-- and one row per pub instead.
--
-- Additive only: two new functions, no table or data changes. The app falls
-- back to the old queries if these are missing or fail.
--
-- Both run with the caller's permissions (no security definer), so they see
-- exactly the rows the app's own queries see today.

-- Pints per month, for the last 12 months that have drinks. Months are those
-- of the viewer's time zone, as the app's chart used. Same rules as before:
-- published nights only, drinks an admin ignored left out, volumes read by the
-- shared serving parser (as get_profile_stats), 568 ml to the pint.
create or replace function public.get_profile_pint_timeline(
  target_user_id uuid,
  client_timezone text default 'Europe/Copenhagen'
)
returns table (
  month_key text,
  pints double precision
)
language sql
stable
set search_path = public
as $$
  select
    to_char(
      coalesce(session_beers.consumed_at, sessions.started_at, sessions.created_at)
        at time zone coalesce(nullif(btrim(client_timezone), ''), 'Europe/Copenhagen'),
      'YYYY-MM'
    ) as month_key,
    -- Exact millilitres first, divided once: a month that comes to exactly
    -- 14.25 pints then rounds to 14.3 every time, with no float drift.
    (
      sum(
        public.beerva_serving_volume_ml(session_beers.volume)::numeric
        * coalesce(nullif(session_beers.quantity, 0), 1)
      ) / 568
    )::double precision as pints
  from public.sessions
  join public.session_beers
    on session_beers.session_id = sessions.id
  where sessions.user_id = target_user_id
    and sessions.status = 'published'
    and coalesce(session_beers.excluded_from_stats, false) = false
  group by 1
  order by 1 desc
  limit 12;
$$;

-- Nights per pub: one row per pub with the number of published nights that
-- had at least one counted drink there. Pubs are matched by id, or by name for
-- places typed in without one. The name is the one from the latest night. The
-- app picks the top five, with its own tie-break order.
create or replace function public.get_profile_pub_visits(target_user_id uuid)
returns table (
  pub_key text,
  pub_id text,
  pub_name text,
  visit_count integer
)
language sql
stable
set search_path = public
as $$
  select
    visits.pub_key,
    max(visits.pub_id) as pub_id,
    (
      array_agg(visits.pub_name order by visits.created_at desc, visits.session_id)
        filter (where visits.pub_name is not null)
    )[1] as pub_name,
    count(distinct visits.session_id)::integer as visit_count
  from (
    select
      coalesce(sessions.pub_id::text, nullif(lower(btrim(sessions.pub_name)), '')) as pub_key,
      sessions.pub_id::text as pub_id,
      nullif(btrim(sessions.pub_name), '') as pub_name,
      sessions.id as session_id,
      sessions.created_at
    from public.sessions
    join public.session_beers
      on session_beers.session_id = sessions.id
    where sessions.user_id = target_user_id
      and sessions.status = 'published'
      and coalesce(session_beers.excluded_from_stats, false) = false
  ) as visits
  where visits.pub_key is not null
  group by visits.pub_key
  order by visit_count desc, visits.pub_key;
$$;

revoke execute on function public.get_profile_pint_timeline(uuid, text) from public, anon;
revoke execute on function public.get_profile_pub_visits(uuid) from public, anon;
grant execute on function public.get_profile_pint_timeline(uuid, text) to authenticated;
grant execute on function public.get_profile_pub_visits(uuid) to authenticated;

comment on function public.get_profile_pint_timeline(uuid, text) is 'Pints per month for a profile chart: the last 12 months with drinks, in the viewer''s time zone, excluding admin-invalidated drinks.';
comment on function public.get_profile_pub_visits(uuid) is 'Published nights per pub for a profile, excluding admin-invalidated drinks; the app ranks the top five.';

notify pgrst, 'reload schema';
