-- Beerva Wrapped launch evening: how the pushes went. Read-only. Run it from
-- Sunday 13 December 18:05 Copenhagen; the job runs every 15 minutes until 19:30.
select
  (select count(*) from public.notifications where type = 'wrapped') as pushes_queued,
  (select count(*) from public.notifications where type = 'wrapped' and read) as opened,
  (select count(*) from public.push_delivery_attempts a join public.notifications n on n.id = a.notification_id
    where n.type = 'wrapped' and a.status = 'accepted') as web_sent,
  (select count(*) from public.push_delivery_attempts a join public.notifications n on n.id = a.notification_id
    where n.type = 'wrapped' and a.status = 'failed') as web_failed,
  (select count(*) from public.native_push_delivery_attempts a join public.notifications n on n.id = a.notification_id
    where n.type = 'wrapped' and a.status = 'ticket_accepted') as android_sent,
  (select count(*) from public.native_push_delivery_attempts a join public.notifications n on n.id = a.notification_id
    where n.type = 'wrapped' and a.status = 'failed') as android_failed,
  (select count(*) from public.notifications where type = 'weekly_recap' and created_at > now() - interval '6 hours') as recaps_queued,
  -- Found by command: the job removes itself at 19:30.
  (select string_agg(format('%s %s', to_char(d.start_time at time zone 'Europe/Copenhagen', 'HH24:MI'), d.status), ', ' order by d.start_time)
    from cron.job_run_details d
    where d.command like '%queue_wrapped_launch()%' and d.start_time > now() - interval '6 hours') as job_runs_tonight;
