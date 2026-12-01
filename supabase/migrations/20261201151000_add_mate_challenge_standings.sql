-- Mate challenges, part 2: live standings, what the app reads, and settling.
--
-- Standings count alcohol units from live and posted nights (a cancelled night
-- drops out, suspicious drinks never count), by when each drink was drunk.
-- Units are rounded to one decimal before ranking, so people who show the same
-- number share the place. Mate challenges are newer than single-beer legacy
-- sessions, so only session_beers rows count.
--
-- The read functions run with definer rights because the app may not read
-- other people's live nights. Each one checks who may see the challenge and
-- returns units and places only, never drinks.

create or replace function public.mate_challenge_standings(target_challenge_id uuid)
returns table (user_id uuid, rank integer, units double precision)
language sql
stable
security definer
set search_path = public
as $$
  with target as (
    select *
    from public.mate_challenges
    where mate_challenges.id = target_challenge_id
  ),
  players as (
    select member.user_id
    from public.mate_challenge_members as member
    join target on target.id = member.challenge_id
    where member.status = 'in'
  ),
  drinks as (
    select
      sessions.user_id,
      public.beerva_challenge_progress_value(
        'alcohol_units',
        session_beers.volume,
        session_beers.quantity::numeric,
        session_beers.abv::numeric
      ) as units
    from players
    join public.sessions
      on sessions.user_id = players.user_id
     and sessions.status in ('active', 'published')
    join public.session_beers on session_beers.session_id = sessions.id
    cross join target
    where coalesce(session_beers.excluded_from_stats, false) = false
      and coalesce(session_beers.consumed_at, sessions.started_at, sessions.created_at) >= target.starts_at
      and coalesce(session_beers.consumed_at, sessions.started_at, sessions.created_at) < target.ends_at
  ),
  totals as (
    select
      players.user_id,
      round(coalesce(sum(drinks.units), 0)::numeric, 1)::double precision as units
    from players
    left join drinks on drinks.user_id = players.user_id
    group by players.user_id
  )
  select
    totals.user_id,
    (rank() over (order by totals.units desc))::integer,
    totals.units
  from totals;
$$;

revoke execute on function public.mate_challenge_standings(uuid) from public, anon, authenticated;

-- Everything Compete needs: your invitations, your challenges from the last
-- two weeks with your place, the leader and the person to beat (the one just
-- above you, or second place if you lead), and visible challenges you watch.
create or replace function public.get_mate_challenges()
returns table (
  id uuid,
  title text,
  stakes text,
  length_kind text,
  visibility text,
  starts_at timestamp with time zone,
  ends_at timestamp with time zone,
  settled_at timestamp with time zone,
  created_by uuid,
  creator_username text,
  my_status text,
  role text,
  member_count integer,
  my_rank integer,
  my_units double precision,
  leader_user_id uuid,
  leader_username text,
  leader_units double precision,
  rival_username text,
  rival_units double precision
)
language sql
stable
security definer
set search_path = public
as $$
  with viewer as (
    select (select auth.uid()) as user_id
  ),
  mine as (
    select challenge.*, member.status as my_status, 'member'::text as role
    from public.mate_challenges as challenge
    join public.mate_challenge_members as member on member.challenge_id = challenge.id
    join viewer on viewer.user_id = member.user_id
    where challenge.cancelled_at is null
      and (
        (member.status = 'invited' and challenge.ends_at > now())
        or (member.status = 'in' and challenge.ends_at > now() - interval '14 days')
      )
  ),
  watching as (
    select challenge.*, null::text as my_status, 'watcher'::text as role
    from public.mate_challenges as challenge
    cross join viewer
    where challenge.visibility = 'mates'
      and challenge.cancelled_at is null
      and challenge.ends_at > now()
      and not exists (
        select 1
        from public.mate_challenge_members as member
        where member.challenge_id = challenge.id
          and member.user_id = viewer.user_id
      )
      and exists (
        select 1
        from public.mate_challenge_members as member
        join public.follows
          on follows.following_id = member.user_id
         and follows.follower_id = viewer.user_id
        where member.challenge_id = challenge.id
          and member.status = 'in'
      )
  ),
  listed as (
    select * from mine
    union all
    select * from watching
  ),
  standings as (
    select listed.id as challenge_id, board.user_id, board.rank, board.units
    from listed
    cross join lateral (
      select member.user_id, member.final_rank as rank, member.final_units as units
      from public.mate_challenge_members as member
      where listed.settled_at is not null
        and member.challenge_id = listed.id
        and member.status = 'in'
      union all
      select live.user_id, live.rank, live.units
      from public.mate_challenge_standings(listed.id) as live
      where listed.settled_at is null
    ) as board
  ),
  ordered as (
    select
      standings.*,
      profiles.username,
      row_number() over (
        partition by standings.challenge_id
        order by standings.rank asc nulls last, standings.units desc nulls last, profiles.username asc nulls last, standings.user_id asc
      ) as position
    from standings
    left join public.profiles on profiles.id = standings.user_id
  )
  select
    listed.id,
    listed.title,
    listed.stakes,
    listed.length_kind,
    listed.visibility,
    listed.starts_at,
    listed.ends_at,
    listed.settled_at,
    listed.created_by,
    creator.username,
    listed.my_status,
    listed.role,
    (select count(*)::integer from ordered as counted where counted.challenge_id = listed.id),
    me.rank,
    me.units,
    leader.user_id,
    leader.username,
    leader.units,
    rival.username,
    rival.units
  from listed
  left join public.profiles as creator on creator.id = listed.created_by
  left join ordered as me
    on me.challenge_id = listed.id
   and me.user_id = (select viewer.user_id from viewer)
  left join ordered as leader
    on leader.challenge_id = listed.id
   and leader.position = 1
  left join ordered as rival
    on rival.challenge_id = listed.id
   and me.position is not null
   and rival.position = case when me.position = 1 then 2 else me.position - 1 end
  where (select viewer.user_id from viewer) is not null
  order by listed.ends_at asc, listed.id asc;
$$;

-- One challenge for its page: details, your status, and everyone in it or
-- invited, with live standings (or the frozen ones once settled).
create or replace function public.get_mate_challenge(target_challenge_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  viewer_id uuid := auth.uid();
  target public.mate_challenges%rowtype;
  viewer_status text;
  members_json jsonb;
begin
  if viewer_id is null then
    raise exception 'Sign in to see challenges.';
  end if;

  select * into target from public.mate_challenges where id = target_challenge_id;
  if target.id is null or not public.can_view_mate_challenge(target.id) then
    raise exception 'This challenge is private.';
  end if;

  select member.status into viewer_status
  from public.mate_challenge_members as member
  where member.challenge_id = target.id
    and member.user_id = viewer_id;

  select coalesce(jsonb_agg(jsonb_build_object(
      'user_id', board.user_id,
      'username', profiles.username,
      'avatar_url', profiles.avatar_url,
      'status', board.status,
      'rank', board.rank,
      'units', board.units
    ) order by (board.status = 'in') desc, board.rank asc nulls last, profiles.username asc nulls last), '[]'::jsonb)
  into members_json
  from (
    select
      member.user_id,
      member.status,
      case when target.settled_at is not null then member.final_rank else live.rank end as rank,
      case when target.settled_at is not null then member.final_units else live.units end as units
    from public.mate_challenge_members as member
    left join public.mate_challenge_standings(target.id) as live on live.user_id = member.user_id
    where member.challenge_id = target.id
      and (
        member.status = 'in'
        or (member.status = 'invited' and target.ends_at > now() and target.cancelled_at is null)
      )
  ) as board
  left join public.profiles on profiles.id = board.user_id;

  return jsonb_build_object(
    'id', target.id,
    'title', target.title,
    'stakes', target.stakes,
    'length_kind', target.length_kind,
    'visibility', target.visibility,
    'starts_at', target.starts_at,
    'ends_at', target.ends_at,
    'cancelled_at', target.cancelled_at,
    'settled_at', target.settled_at,
    'created_by', target.created_by,
    'my_status', viewer_status,
    'members', members_json
  );
end;
$$;

-- Settled, visible results for Home: to the people in them and to anyone who
-- follows one of them. Newest first, paged by offset like the other feeds.
create or replace function public.get_mate_challenge_feed(page_offset integer default 0, page_size integer default 10)
returns table (
  id uuid,
  title text,
  stakes text,
  length_kind text,
  ends_at timestamp with time zone,
  players integer,
  podium jsonb
)
language sql
stable
security definer
set search_path = public
as $$
  with viewer as (
    select (select auth.uid()) as user_id
  ),
  results as (
    select challenge.*
    from public.mate_challenges as challenge
    cross join viewer
    where challenge.visibility = 'mates'
      and challenge.settled_at is not null
      and challenge.cancelled_at is null
      and (
        select count(*)
        from public.mate_challenge_members as counted
        where counted.challenge_id = challenge.id
          and counted.status = 'in'
      ) > 1
      and exists (
        select 1
        from public.mate_challenge_members as member
        left join public.follows
          on follows.following_id = member.user_id
         and follows.follower_id = viewer.user_id
        where member.challenge_id = challenge.id
          and member.status = 'in'
          and (member.user_id = viewer.user_id or follows.follower_id is not null)
      )
    order by challenge.ends_at desc, challenge.id desc
    offset greatest(coalesce(page_offset, 0), 0)
    limit least(greatest(coalesce(page_size, 10), 1), 50)
  )
  select
    results.id,
    results.title,
    results.stakes,
    results.length_kind,
    results.ends_at,
    (
      select count(*)::integer
      from public.mate_challenge_members as counted
      where counted.challenge_id = results.id
        and counted.status = 'in'
    ),
    (
      select coalesce(jsonb_agg(jsonb_build_object(
          'user_id', top.user_id,
          'username', profiles.username,
          'avatar_url', profiles.avatar_url,
          'status', 'in',
          'rank', top.final_rank,
          'units', top.final_units
        ) order by top.final_rank asc, profiles.username asc nulls last), '[]'::jsonb)
      from (
        select *
        from public.mate_challenge_members as member
        where member.challenge_id = results.id
          and member.status = 'in'
        order by member.final_rank asc, member.user_id asc
        limit 3
      ) as top
      left join public.profiles on profiles.id = top.user_id
    )
  from results
  order by results.ends_at desc, results.id desc;
$$;

-- Challenges this person won against at least one mate.
create or replace function public.get_mate_challenge_wins(target_user_id uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::integer
  from public.mate_challenge_members as member
  join public.mate_challenges as challenge on challenge.id = member.challenge_id
  where member.user_id = target_user_id
    and member.status = 'in'
    and member.final_rank = 1
    and challenge.settled_at is not null
    and challenge.cancelled_at is null
    and (
      select count(*)
      from public.mate_challenge_members as rival
      where rival.challenge_id = challenge.id
        and rival.status = 'in'
    ) > 1;
$$;

-- Settles ended challenges: final places, then one result notification per
-- person. A challenge nobody joined tells only its creator. Runs once per
-- challenge, whatever happens to the nights afterwards.
create or replace function public.settle_due_mate_challenges(batch_size integer default 50)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  target public.mate_challenges%rowtype;
  player_count integer;
  first_winner uuid;
  settled_count integer := 0;
begin
  for target in
    select *
    from public.mate_challenges
    where mate_challenges.settled_at is null
      and mate_challenges.cancelled_at is null
      and mate_challenges.ends_at <= now()
    order by mate_challenges.ends_at asc
    limit least(greatest(coalesce(batch_size, 50), 1), 200)
    for update skip locked
  loop
    update public.mate_challenge_members as member
    set final_rank = live.rank, final_units = live.units
    from public.mate_challenge_standings(target.id) as live
    where member.challenge_id = target.id
      and member.user_id = live.user_id;

    update public.mate_challenges set settled_at = now() where id = target.id;

    select count(*) into player_count
    from public.mate_challenge_members as member
    where member.challenge_id = target.id
      and member.status = 'in';

    if player_count <= 1 then
      insert into public.notifications (user_id, actor_id, type, reference_id, metadata)
      values (
        target.created_by,
        target.created_by,
        'mate_challenge_result',
        target.id,
        public.mate_challenge_notification_metadata(target.id) || jsonb_build_object('outcome', 'nobody')
      );
    else
      select member.user_id into first_winner
      from public.mate_challenge_members as member
      left join public.profiles on profiles.id = member.user_id
      where member.challenge_id = target.id
        and member.status = 'in'
        and member.final_rank = 1
      order by profiles.username asc nulls last, member.user_id asc
      limit 1;

      insert into public.notifications (user_id, actor_id, type, reference_id, metadata)
      select
        member.user_id,
        first_winner,
        'mate_challenge_result',
        target.id,
        public.mate_challenge_notification_metadata(target.id) || jsonb_build_object(
          'outcome', 'result',
          'place', member.final_rank,
          'units', member.final_units,
          'players', player_count,
          'won', member.final_rank = 1,
          -- The other winners, so "You and mads tied" and "mads won" read right.
          'winner_names', (
            select coalesce(jsonb_agg(profiles.username order by profiles.username), '[]'::jsonb)
            from public.mate_challenge_members as winner
            join public.profiles on profiles.id = winner.user_id
            where winner.challenge_id = target.id
              and winner.status = 'in'
              and winner.final_rank = 1
              and winner.user_id <> member.user_id
          )
        )
      from public.mate_challenge_members as member
      where member.challenge_id = target.id
        and member.status = 'in';
    end if;

    settled_count := settled_count + 1;
  end loop;

  return settled_count;
end;
$$;

revoke execute on function public.get_mate_challenges() from public, anon;
grant execute on function public.get_mate_challenges() to authenticated;
revoke execute on function public.get_mate_challenge(uuid) from public, anon;
grant execute on function public.get_mate_challenge(uuid) to authenticated;
revoke execute on function public.get_mate_challenge_feed(integer, integer) from public, anon;
grant execute on function public.get_mate_challenge_feed(integer, integer) to authenticated;
revoke execute on function public.get_mate_challenge_wins(uuid) from public, anon;
grant execute on function public.get_mate_challenge_wins(uuid) to authenticated;
revoke execute on function public.settle_due_mate_challenges(integer) from public, anon, authenticated;
grant execute on function public.settle_due_mate_challenges(integer) to service_role;

-- Settle every 15 minutes. pg_cron is already installed on the project (see
-- 20260520120000); the check keeps this file loadable without it, as in the
-- PGlite tests.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'beerva-settle-mate-challenges') then
      perform cron.unschedule('beerva-settle-mate-challenges');
    end if;

    perform cron.schedule(
      'beerva-settle-mate-challenges',
      '*/15 * * * *',
      $job$select public.settle_due_mate_challenges(50);$job$
    );
  end if;
end;
$$;

notify pgrst, 'reload schema';
