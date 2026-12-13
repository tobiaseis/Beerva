-- Beerva Wrapped launches a night early: Sunday 13 December 2026 at 18:00
-- Copenhagen, with the launch push from 18:00 to 19:30 that evening.
--
-- Launch evening counts every night up to that Sunday 06:00, so the weekend
-- just gone is in. From Monday 14 December 06:00 the usual weekly cutoff
-- (the most recent Monday 06:00) takes over again.
--
-- The weekly recap goes out in the same Sunday 18:00-19:30 slot. Tonight one
-- job sends the Wrapped push first and then the recaps, and whoever got
-- Wrapped does not also get a recap push. Their recap is still in the app.

-- Open from Sunday 13 December 2026 18:00 until Monday 1 February 2027 06:00.
create or replace function public.wrapped_is_open(as_of timestamp with time zone)
returns boolean
language sql
stable
set search_path = public
as $$
  select as_of >= (timestamp '2026-12-13 18:00' at time zone 'Europe/Copenhagen')
    and as_of < (timestamp '2027-02-01 06:00' at time zone 'Europe/Copenhagen');
$$;

-- The most recent Monday 06:00 Copenhagen, never past the end of the year.
-- On launch day, Sunday 13 December, it is that morning at 06:00 instead.
create or replace function public.wrapped_cutoff(target_year integer, as_of timestamp with time zone)
returns timestamp with time zone
language sql
stable
set search_path = public
as $$
  select least(
    case
      when as_of >= (timestamp '2026-12-13 06:00' at time zone 'Europe/Copenhagen')
        and as_of < (timestamp '2026-12-14 06:00' at time zone 'Europe/Copenhagen')
        then timestamp '2026-12-13 06:00' at time zone 'Europe/Copenhagen'
      else (public.beerva_drinking_week(as_of)::timestamp + interval '6 hours') at time zone 'Europe/Copenhagen'
    end,
    (make_date(target_year + 1, 1, 1)::timestamp + interval '6 hours') at time zone 'Europe/Copenhagen'
  );
$$;

create or replace function public.queue_wrapped_launch(
  force boolean default false,
  only_user_id uuid default null
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  launch_day constant date := date '2026-12-13';
  local_now timestamp := timezone('Europe/Copenhagen', now());
  recap_week date := public.beerva_drinking_week(now());
  queued integer := 0;
  candidate record;
  claimed_user uuid;
  new_notification_id uuid;
begin
  if not coalesce(force, false) and (
    local_now::date <> launch_day
    or local_now::time < time '18:00'
    or local_now::time >= time '19:30'
  ) then
    return 0;
  end if;

  for candidate in
    select p.id as user_id
    from public.profiles p
    where p.engagement_pushes_enabled
      and (only_user_id is null or p.id = only_user_id)
      and (
        exists (select 1 from public.push_subscriptions ps where ps.user_id = p.id)
        or exists (select 1 from public.native_push_tokens nt where nt.user_id = p.id)
      )
      and not exists (
        select 1
        from public.engagement_push_log l
        where l.user_id = p.id
          and l.kind = 'wrapped'
          and l.week_start = launch_day
      )
  loop
    -- Only people with a Wrapped to see: three nights out by the launch cutoff.
    if not coalesce((public.build_wrapped(candidate.user_id, 2026, now()) ->> 'eligible')::boolean, false) then
      continue;
    end if;

    claimed_user := null;
    insert into public.engagement_push_log (user_id, kind, week_start)
    values (candidate.user_id, 'wrapped', launch_day)
    on conflict (user_id, kind, week_start) do nothing
    returning user_id into claimed_user;

    if claimed_user is null then
      continue;
    end if;

    -- Wrapped stands in for this week's recap push.
    insert into public.engagement_push_log (user_id, kind, week_start)
    values (candidate.user_id, 'weekly_recap', recap_week)
    on conflict (user_id, kind, week_start) do nothing;

    insert into public.notifications (user_id, actor_id, type, reference_id, metadata)
    values (candidate.user_id, candidate.user_id, 'wrapped', null, jsonb_build_object('year', 2026))
    returning id into new_notification_id;

    update public.engagement_push_log
    set notification_id = new_notification_id
    where engagement_push_log.user_id = candidate.user_id
      and engagement_push_log.kind = 'wrapped'
      and engagement_push_log.week_start = launch_day;

    queued := queued + 1;
  end loop;

  return queued;
end;
$$;

revoke execute on function public.queue_wrapped_launch(boolean, uuid) from public, anon, authenticated;

comment on function public.queue_wrapped_launch(boolean, uuid) is
  'Queues one wrapped notification per eligible user on Sunday 13 December 2026 between 18:00 and 19:30 Copenhagen time, in place of that week''s recap push. For testing: force skips the time check, only_user_id limits it to one user.';

comment on function public.get_wrapped(integer) is
  'Beerva Wrapped for the signed-in user: 2026 only, open 13 Dec 2026 18:00 to 1 Feb 2027 06:00 Copenhagen (admins any time). Counts nights before the most recent Monday 06:00 (on 13 Dec, before 06:00 that morning).';

do $$
begin
  -- The weekly recap job sits out 13 December; the launch job sends the
  -- recaps that evening, after the Wrapped pushes.
  if exists (select 1 from cron.job where jobname = 'beerva-weekly-recap') then
    perform cron.unschedule('beerva-weekly-recap');
  end if;

  perform cron.schedule(
    'beerva-weekly-recap',
    '*/15 16-18 * * 0',
    $job$
      select public.queue_weekly_recaps()
      where timezone('Europe/Copenhagen', now())::date <> date '2026-12-13';
    $job$
  );

  -- Every 15 minutes, 16:00-18:59 UTC on 13 December only: covers 18:00-19:30
  -- Copenhagen (UTC+1). The job removes itself from 19:30 Copenhagen.
  if exists (select 1 from cron.job where jobname = 'beerva-wrapped-launch') then
    perform cron.unschedule('beerva-wrapped-launch');
  end if;

  perform cron.schedule(
    'beerva-wrapped-launch',
    '*/15 16-18 13 12 *',
    $job$
      select public.queue_wrapped_launch();
      select public.queue_weekly_recaps();
      select cron.unschedule('beerva-wrapped-launch')
      where timezone('Europe/Copenhagen', now()) >= timestamp '2026-12-13 19:30';
    $job$
  );
end;
$$;

notify pgrst, 'reload schema';
