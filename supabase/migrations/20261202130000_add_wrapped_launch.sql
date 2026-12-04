-- Beerva Wrapped launch push: one 'wrapped' notification per eligible person
-- on Monday 14 December 2026, 18:00-19:30 Copenhagen time. send-push turns it
-- into a push that opens /?wrapped=2026.

do $$
begin
  if exists (
    select 1
    from pg_constraint
    where conname = 'notifications_type_check'
      and conrelid = 'public.notifications'::regclass
  ) then
    alter table public.notifications drop constraint notifications_type_check;
  end if;

  alter table public.notifications
    add constraint notifications_type_check
    check (type in (
      'cheer',
      'invite',
      'session_started',
      'comment',
      'invite_response',
      'pub_crawl_started',
      'hangover_check',
      'follow',
      'chug_verification',
      'drinking_buddy_added',
      'official_post',
      'mention',
      'beverage_submission',
      'friday_nudge',
      'weekly_recap',
      'mate_challenge_invite',
      'mate_challenge_response',
      'mate_challenge_cancelled',
      'mate_challenge_result',
      'wrapped'
    ));
end;
$$;

alter table public.engagement_push_log drop constraint if exists engagement_push_log_kind_check;
alter table public.engagement_push_log
  add constraint engagement_push_log_kind_check
  check (kind in ('friday_nudge', 'weekly_recap', 'wrapped'));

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
  launch_week constant date := date '2026-12-14';
  local_now timestamp := timezone('Europe/Copenhagen', now());
  queued integer := 0;
  candidate record;
  claimed_user uuid;
  new_notification_id uuid;
begin
  if not coalesce(force, false) and (
    local_now::date <> launch_week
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
          and l.week_start = launch_week
      )
  loop
    -- Only people with a Wrapped to see: three nights out by the launch cutoff.
    if not coalesce((public.build_wrapped(candidate.user_id, 2026, now()) ->> 'eligible')::boolean, false) then
      continue;
    end if;

    claimed_user := null;
    insert into public.engagement_push_log (user_id, kind, week_start)
    values (candidate.user_id, 'wrapped', launch_week)
    on conflict (user_id, kind, week_start) do nothing
    returning user_id into claimed_user;

    if claimed_user is null then
      continue;
    end if;

    insert into public.notifications (user_id, actor_id, type, reference_id, metadata)
    values (candidate.user_id, candidate.user_id, 'wrapped', null, jsonb_build_object('year', 2026))
    returning id into new_notification_id;

    update public.engagement_push_log
    set notification_id = new_notification_id
    where engagement_push_log.user_id = candidate.user_id
      and engagement_push_log.kind = 'wrapped'
      and engagement_push_log.week_start = launch_week;

    queued := queued + 1;
  end loop;

  return queued;
end;
$$;

revoke execute on function public.queue_wrapped_launch(boolean, uuid) from public, anon, authenticated;

comment on function public.queue_wrapped_launch(boolean, uuid) is
  'Queues one wrapped notification per eligible user on Monday 14 December 2026 between 18:00 and 19:30 Copenhagen time. For testing: force skips the time check, only_user_id limits it to one user.';

-- Every 15 minutes, 16:00-18:59 UTC on Mondays: covers 18:00-19:30
-- Copenhagen (UTC+1 in December). The function only acts on 14 December 2026,
-- and the job removes itself the first Monday after.
do $$
begin
  if exists (select 1 from cron.job where jobname = 'beerva-wrapped-launch') then
    perform cron.unschedule('beerva-wrapped-launch');
  end if;

  perform cron.schedule(
    'beerva-wrapped-launch',
    '*/15 16-18 * * 1',
    $job$
      select public.queue_wrapped_launch();
      select cron.unschedule('beerva-wrapped-launch')
      where timezone('Europe/Copenhagen', now()) >= timestamp '2026-12-15 00:00';
    $job$
  );
end;
$$;

notify pgrst, 'reload schema';
