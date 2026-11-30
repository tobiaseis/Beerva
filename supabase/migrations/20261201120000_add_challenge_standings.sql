-- Rank movement for the Compete tab: "up 2 since Monday".
--
-- get_challenge_leaderboard_as_of mirrors get_challenge_leaderboard (same
-- metric, same windows, same tie-breaks) with a cutoff: only drinks before
-- as_of count, and only people who had joined by then are ranked. The original
-- function is untouched, so every existing caller keeps its behaviour.
--
-- get_challenge_standings returns, for each challenge the viewer has joined,
-- their rank among mates now and at the start of this drinking week (Monday
-- 06:00 Europe/Copenhagen, the same week streaks and recaps use), the
-- movement between the two, and their nights out. "Among mates" is the local
-- scope the challenge list already shows: the viewer plus mutual follows.

create or replace function public.get_challenge_leaderboard_as_of(
  target_challenge_id uuid,
  as_of timestamp with time zone
)
returns table (
  rank integer,
  user_id uuid,
  progress_value double precision
)
language sql
stable
set search_path = public
as $$
  with target_challenge as (
    select *
    from public.challenges
    where challenges.id = target_challenge_id
      and challenges.archived_at is null
  ),
  joined_users as (
    select
      challenge_entries.user_id,
      challenge_entries.joined_at
    from public.challenge_entries
    join target_challenge on target_challenge.id = challenge_entries.challenge_id
    where challenge_entries.joined_at <= as_of
  ),
  beer_events as (
    select
      joined_users.user_id,
      public.beerva_challenge_progress_value(
        public.beerva_effective_challenge_metric_type(
          target_challenge.challenge_type,
          target_challenge.metric_type
        ),
        session_beers.volume,
        session_beers.quantity::numeric,
        session_beers.abv::numeric
      ) as progress_value
    from joined_users
    join target_challenge on true
    join public.sessions on sessions.user_id = joined_users.user_id
      and sessions.status = 'published'
    join public.session_beers on session_beers.session_id = sessions.id
    where coalesce(session_beers.consumed_at, sessions.started_at, sessions.created_at) >= target_challenge.starts_at
      and coalesce(session_beers.consumed_at, sessions.started_at, sessions.created_at) < least(target_challenge.ends_at, as_of)
      and coalesce(session_beers.excluded_from_stats, false) = false
  ),
  legacy_session_events as (
    select
      joined_users.user_id,
      public.beerva_challenge_progress_value(
        public.beerva_effective_challenge_metric_type(
          target_challenge.challenge_type,
          target_challenge.metric_type
        ),
        sessions.volume,
        sessions.quantity::numeric,
        sessions.abv::numeric
      ) as progress_value
    from joined_users
    join target_challenge on true
    join public.sessions on sessions.user_id = joined_users.user_id
      and sessions.status = 'published'
    where coalesce(sessions.started_at, sessions.created_at) >= target_challenge.starts_at
      and coalesce(sessions.started_at, sessions.created_at) < least(target_challenge.ends_at, as_of)
      and not exists (
        select 1
        from public.session_beers
        where session_beers.session_id = sessions.id
      )
  ),
  beverage_progress as (
    select
      drink_events.user_id,
      sum(drink_events.progress_value) as progress_value
    from (
      select beer_events.user_id, beer_events.progress_value
      from beer_events
      union all
      select legacy_session_events.user_id, legacy_session_events.progress_value
      from legacy_session_events
    ) drink_events
    group by drink_events.user_id
  )
  select
    row_number() over (
      order by coalesce(beverage_progress.progress_value, 0) desc, joined_users.joined_at asc, joined_users.user_id asc
    )::integer as rank,
    joined_users.user_id,
    coalesce(beverage_progress.progress_value, 0)::double precision as progress_value
  from joined_users
  left join beverage_progress on beverage_progress.user_id = joined_users.user_id
  order by rank asc;
$$;

revoke execute on function public.get_challenge_leaderboard_as_of(uuid, timestamp with time zone) from public, anon;
grant execute on function public.get_challenge_leaderboard_as_of(uuid, timestamp with time zone) to authenticated;

comment on function public.get_challenge_leaderboard_as_of(uuid, timestamp with time zone) is
  'get_challenge_leaderboard as it stood at as_of: drinks before as_of, entrants who had joined by then, same ranking.';

create or replace function public.get_challenge_standings_at(reference_time timestamp with time zone)
returns table (
  challenge_id uuid,
  current_rank integer,
  week_start_rank integer,
  rank_movement integer,
  nights_out integer
)
language sql
stable
set search_path = public
as $$
  with viewer as (
    select (select auth.uid()) as user_id
  ),
  week_start as (
    select (public.beerva_drinking_week(reference_time)::timestamp + interval '6 hours')
      at time zone 'Europe/Copenhagen' as cutoff
  ),
  local_users as (
    select viewer.user_id
    from viewer
    where viewer.user_id is not null
    union
    select outgoing_follow.following_id
    from viewer
    join public.follows as outgoing_follow
      on outgoing_follow.follower_id = viewer.user_id
    join public.follows as incoming_follow
      on incoming_follow.follower_id = outgoing_follow.following_id
     and incoming_follow.following_id = viewer.user_id
  ),
  my_challenges as (
    select challenges.id, challenges.starts_at
    from public.challenges
    join public.challenge_entries
      on challenge_entries.challenge_id = challenges.id
    join viewer
      on viewer.user_id = challenge_entries.user_id
    where challenges.archived_at is null
  ),
  ranks_now as (
    select
      my_challenges.id as challenge_id,
      board.user_id,
      row_number() over (partition by my_challenges.id order by board.rank asc)::integer as local_rank
    from my_challenges
    cross join lateral public.get_challenge_leaderboard(my_challenges.id) as board
    where board.user_id in (select local_users.user_id from local_users)
  ),
  ranks_then as (
    select
      my_challenges.id as challenge_id,
      board.user_id,
      row_number() over (partition by my_challenges.id order by board.rank asc)::integer as local_rank
    from my_challenges
    cross join week_start
    cross join lateral public.get_challenge_leaderboard_as_of(my_challenges.id, week_start.cutoff) as board
    -- A challenge that had not started by Monday has no Monday standing.
    where my_challenges.starts_at < week_start.cutoff
      and board.user_id in (select local_users.user_id from local_users)
  ),
  my_nights as (
    select my_challenges.id as challenge_id, nights.nights_out
    from my_challenges
    cross join lateral public.get_challenge_nights_out(my_challenges.id) as nights
    where nights.user_id = (select viewer.user_id from viewer)
  )
  select
    my_challenges.id as challenge_id,
    now_rank.local_rank as current_rank,
    then_rank.local_rank as week_start_rank,
    (then_rank.local_rank - now_rank.local_rank)::integer as rank_movement,
    coalesce(my_nights.nights_out, 0)::integer as nights_out
  from my_challenges
  left join ranks_now as now_rank
    on now_rank.challenge_id = my_challenges.id
   and now_rank.user_id = (select viewer.user_id from viewer)
  left join ranks_then as then_rank
    on then_rank.challenge_id = my_challenges.id
   and then_rank.user_id = (select viewer.user_id from viewer)
  left join my_nights
    on my_nights.challenge_id = my_challenges.id;
$$;

revoke execute on function public.get_challenge_standings_at(timestamp with time zone) from public, anon;
grant execute on function public.get_challenge_standings_at(timestamp with time zone) to authenticated;

create or replace function public.get_challenge_standings()
returns table (
  challenge_id uuid,
  current_rank integer,
  week_start_rank integer,
  rank_movement integer,
  nights_out integer
)
language sql
stable
set search_path = public
as $$
  select * from public.get_challenge_standings_at(now());
$$;

revoke execute on function public.get_challenge_standings() from public, anon;
grant execute on function public.get_challenge_standings() to authenticated;

comment on function public.get_challenge_standings() is
  'For each challenge the viewer joined: rank among mates now and at Monday 06:00 Copenhagen, the movement (positive is up), and nights out.';

notify pgrst, 'reload schema';
