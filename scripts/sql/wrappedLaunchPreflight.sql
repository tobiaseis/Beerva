-- Beerva Wrapped launch preflight. Read-only: paste it into the Supabase SQL
-- editor after the launch-tonight migration and before Sunday 13 December
-- 2026 18:00 Copenhagen. Every row should show ✅; ℹ️ rows are numbers to
-- know, ⚠️ and ❌ rows say what to do.
with
wanted(signature, label, feature) as (
  values
    ('public.get_wrapped(integer)', 'get_wrapped', 'wrapped'),
    ('public.build_wrapped(uuid,integer,timestamp with time zone)', 'build_wrapped', 'wrapped'),
    ('public.queue_wrapped_launch(boolean,uuid)', 'queue_wrapped_launch', 'wrapped'),
    ('public.toggle_comment_cheer(text,uuid)', 'toggle_comment_cheer', 'recent'),
    ('public.get_profile_pint_timeline(uuid,text)', 'get_profile_pint_timeline', 'recent'),
    ('public.get_profile_pub_visits(uuid)', 'get_profile_pub_visits', 'recent')
),
missing as (
  select feature, string_agg(label, ', ' order by label) as names
  from wanted
  where to_regprocedure(signature) is null
  group by feature
),
launch_job as (
  select jobid, schedule, active, command
  from cron.job
  where jobname = 'beerva-wrapped-launch'
),
recap_job as (
  select schedule, active, command
  from cron.job
  where jobname = 'beerva-weekly-recap'
),
tonight as (
  select
    not public.wrapped_is_open(timestamp '2026-12-13 17:59:59' at time zone 'Europe/Copenhagen')
      and public.wrapped_is_open(timestamp '2026-12-13 18:00' at time zone 'Europe/Copenhagen') as opens_at_six,
    public.wrapped_cutoff(2026, timestamp '2026-12-13 18:00' at time zone 'Europe/Copenhagen')
      = timestamp '2026-12-13 06:00' at time zone 'Europe/Copenhagen' as counts_to_this_morning,
    public.wrapped_cutoff(2026, timestamp '2026-12-14 12:00' at time zone 'Europe/Copenhagen')
      = timestamp '2026-12-14 06:00' at time zone 'Europe/Copenhagen' as mondays_after,
    (select p.prosrc like '%date ''2026-12-13''%' from pg_proc p where p.oid = to_regprocedure('public.queue_wrapped_launch(boolean,uuid)')) as pushes_tonight
),
-- The job is set up again for tonight with a new id, so its runs are found by command.
dry_runs as (
  select
    count(*) as total,
    count(*) filter (where d.status <> 'succeeded') as failed,
    max(d.start_time) as last_run,
    (array_agg(d.return_message order by d.start_time desc) filter (where d.status <> 'succeeded'))[1] as last_error
  from cron.job_run_details d
  where d.command like '%queue_wrapped_launch()%'
    and d.start_time > now() - interval '14 days'
),
type_rule as (
  select pg_get_constraintdef(c.oid) as definition
  from pg_constraint c
  where c.conname = 'notifications_type_check'
    and c.conrelid = 'public.notifications'::regclass
),
deliveries as (
  select
    (select count(*) from public.push_delivery_attempts where created_at > now() - interval '7 days' and status = 'accepted') as web_ok,
    (select count(*) from public.push_delivery_attempts where created_at > now() - interval '7 days' and status = 'failed') as web_failed,
    (select count(*) from public.native_push_delivery_attempts where created_at > now() - interval '7 days' and status = 'ticket_accepted') as native_ok,
    (select count(*) from public.native_push_delivery_attempts where created_at > now() - interval '7 days' and status = 'failed') as native_failed
),
audience as (
  select
    count(*) as people,
    count(*) filter (
      where p.engagement_pushes_enabled
        and (
          exists (select 1 from public.push_subscriptions ps where ps.user_id = p.id)
          or exists (select 1 from public.native_push_tokens nt where nt.user_id = p.id)
        )
    ) as reachable
  from public.profiles p
),
app_limit as (
  select coalesce((
    select o.option_value
    from pg_roles r, pg_options_to_table(r.rolconfig) o
    where r.rolname = 'authenticated' and o.option_name = 'statement_timeout'
  ), 'none') as value
)
select step, result, detail
from (
  select 1 as step_order, '1. Wrapped database functions' as step,
    case when exists (select 1 from missing where feature = 'wrapped') then '❌' else '✅' end as result,
    coalesce('Missing: ' || (select names from missing where feature = 'wrapped'), 'All there') as detail
  union all
  select 2, '2. Comment cheers and profile history',
    case when exists (select 1 from missing where feature = 'recent') then '❌' else '✅' end,
    coalesce('Missing, the live app needs these: ' || (select names from missing where feature = 'recent'), 'All there')
  union all
  select 3, '3. Opens tonight at 18:00',
    case when (select opens_at_six and counts_to_this_morning and mondays_after and coalesce(pushes_tonight, false) from tonight) then '✅' else '❌' end,
    case when (select opens_at_six and counts_to_this_morning and mondays_after and coalesce(pushes_tonight, false) from tonight)
      then 'Opens Sun 13 Dec 18:00, counts nights up to 06:00 this morning, Mondays from tomorrow'
      else 'Still set for Monday: paste the launch-tonight SQL (20261213120000_launch_wrapped_tonight.sql)' end
  union all
  select 4, '4. Launch job scheduled for tonight',
    case when (select count(*) from launch_job) = 1
      and (select schedule from launch_job) = '*/15 16-18 13 12 *'
      and (select active from launch_job)
      and (select command from launch_job) like '%queue_wrapped_launch();%queue_weekly_recaps();%'
    then '✅' else '❌' end,
    coalesce((select format('%s, %s', schedule, case when active then 'active' else 'NOT active' end) from launch_job), 'No job named beerva-wrapped-launch')
  union all
  select 5, '5. Weekly recap waits for Wrapped tonight',
    case when (select count(*) from recap_job) = 1
      and (select active from recap_job)
      and (select command from recap_job) like '%queue_weekly_recaps()%<> date ''2026-12-13''%'
    then '✅' else '❌' end,
    case when (select command from recap_job) like '%<> date ''2026-12-13''%'
      then 'The launch job sends the recaps tonight, after Wrapped. Wrapped people get no second push.'
      else 'The recap job would push at 18:00 alongside Wrapped: paste the launch-tonight SQL' end
  union all
  select 6, '6. Scheduler time zone',
    case when coalesce(current_setting('cron.timezone', true), 'GMT') in ('GMT', 'UTC', 'Etc/UTC', 'Etc/GMT') then '✅' else '❌' end,
    coalesce(current_setting('cron.timezone', true), 'GMT (default)') || ', the job times assume UTC'
  union all
  select 7, '7. Launch job dry runs',
    case
      when (select total from dry_runs) = 0 then '⚠️'
      when (select failed from dry_runs) > 0 then '❌'
      else '✅'
    end,
    case
      when (select total from dry_runs) = 0 then 'No runs recorded yet. Normal before 17:00 today if the job was set up after Monday 7 December, or if run logging is off.'
      when (select failed from dry_runs) > 0 then format('%s of %s runs failed. Last error: %s', (select failed from dry_runs), (select total from dry_runs), (select last_error from dry_runs))
      else format('%s runs, all fine. Last: %s', (select total from dry_runs), to_char((select last_run from dry_runs) at time zone 'Europe/Copenhagen', 'Dy DD Mon HH24:MI'))
    end
  union all
  select 8, '8. No Wrapped notifications yet',
    case when (select count(*) from public.notifications where type = 'wrapped') = 0 then '✅' else '❌' end,
    case when (select count(*) from public.notifications where type = 'wrapped') = 0 then 'None, as it should be before launch'
      else format('%s left over from tests. Remove them before launch.', (select count(*) from public.notifications where type = 'wrapped')) end
  union all
  select 9, '9. Nobody marked as already pushed',
    case when (select count(*) from public.engagement_push_log where kind = 'wrapped') = 0 then '✅' else '❌' end,
    case when (select count(*) from public.engagement_push_log where kind = 'wrapped') = 0 then 'Everyone is still due the launch push'
      else format('%s people are marked as pushed already. Clear these rows before launch.', (select count(*) from public.engagement_push_log where kind = 'wrapped')) end
  union all
  select 10, '10. Wrapped is an allowed notification type',
    case when (select definition from type_rule) like '%''wrapped''%' then '✅' else '❌' end,
    case when (select definition from type_rule) like '%''wrapped''%' then 'wrapped is allowed' else 'wrapped is NOT allowed: the launch job would fail' end
  union all
  select 11, '11. Push trigger on new notifications',
    case when exists (
      select 1 from pg_trigger t
      where t.tgrelid = 'public.notifications'::regclass
        and t.tgname = 'notifications_send_push_after_insert'
        and t.tgenabled <> 'D'
    ) then '✅' else '❌' end,
    'notifications_send_push_after_insert calls send-push'
  union all
  select 12, '12. Pushes delivered in the last 7 days',
    case when (select web_ok + native_ok from deliveries) > 0 then '✅' else '❌' end,
    (select format('Web: %s sent, %s failed. Android: %s sent, %s failed.', web_ok, web_failed, native_ok, native_failed) from deliveries)
  union all
  select 13, '13. People the push can reach',
    'ℹ️',
    (select format('%s of %s people have pushes on and a phone or browser registered. Only those with 3+ nights get the push.', reachable, people) from audience)
  union all
  select 14, '14. App time limit per request',
    'ℹ️',
    (select value from app_limit) || '. Compare with the rehearsal''s timings.'
) checks
order by step_order;
