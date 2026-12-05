-- Chug proof videos are now deleted through the Storage API, never with SQL.
--
-- A SQL delete on storage.objects removes the row but leaves the file in the
-- bucket (still billed), and Supabase now rejects such deletes outright, which
-- made every Verify and Reject fail. The review RPC and the expiry sweep now
-- queue the paths here, and the cleanup-chug-proofs Edge Function removes them
-- through the Storage API. A reviewed or expired proof is unreadable as soon
-- as its path is cleared (the storage read policy needs the path on an
-- attempt), so the file itself can wait for the next sweep.

create table if not exists public.chug_proof_deletions (
  path text primary key,
  queued_at timestamp with time zone not null default now()
);

alter table public.chug_proof_deletions enable row level security;
revoke all on table public.chug_proof_deletions from anon, authenticated;

create or replace function public.queue_chug_proof_deletion(paths text[])
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.chug_proof_deletions (path)
  select distinct btrim(media.path)
  from unnest(paths) as media(path)
  where media.path is not null
    and btrim(media.path) <> ''
  on conflict (path) do nothing;
$$;

revoke execute on function public.queue_chug_proof_deletion(text[]) from public, anon, authenticated;

create or replace function public.review_chug_attempt(
  target_attempt_id uuid,
  next_status text,
  note text default null,
  manual_start_ms integer default null,
  manual_end_ms integer default null
)
returns public.session_chug_attempts
language plpgsql
security definer
set search_path = public
as $$
declare
  attempt public.session_chug_attempts;
  cleaned_note text := nullif(btrim(coalesce(note, '')), '');
  reviewed_manual_start_ms integer := $4;
  reviewed_manual_end_ms integer := $5;
  reviewed_manual_duration_ms integer;
  has_manual_timing boolean := reviewed_manual_start_ms is not null or reviewed_manual_end_ms is not null;
begin
  if next_status not in ('verified', 'rejected') then
    raise exception 'Chug review status must be verified or rejected.';
  end if;

  if (reviewed_manual_start_ms is null) <> (reviewed_manual_end_ms is null) then
    raise exception 'Manual timing requires both start and end timestamps.';
  end if;

  if next_status = 'rejected' and has_manual_timing then
    raise exception 'Manual timing is only allowed when verifying a chug attempt.';
  end if;

  if has_manual_timing then
    reviewed_manual_duration_ms := reviewed_manual_end_ms - reviewed_manual_start_ms;
    if reviewed_manual_start_ms < 0
      or reviewed_manual_duration_ms <= 0
      or reviewed_manual_duration_ms > 15000 then
      raise exception 'Manual chug timing must be between 1 and 15000 milliseconds.';
    end if;
  end if;

  select *
  into attempt
  from public.session_chug_attempts
  where id = target_attempt_id
  for update;

  if attempt.id is null then
    raise exception 'Chug attempt not found.';
  end if;

  if attempt.verifier_user_id <> (select auth.uid()) then
    raise exception 'Only the chosen verifier can review this chug attempt.';
  end if;

  if attempt.status <> 'unverified' then
    raise exception 'This chug attempt has already been reviewed.';
  end if;

  if attempt.expires_at <= now() then
    raise exception 'This chug verification has expired.';
  end if;

  if next_status = 'verified'
    and attempt.timing_source = 'pending_manual'
    and not has_manual_timing then
    raise exception 'Pending manual chug attempts require manual timing before verification.';
  end if;

  perform public.queue_chug_proof_deletion(array[attempt.video_path, attempt.thumbnail_path]);

  update public.session_chug_attempts
  set
    status = next_status,
    verifier_note = cleaned_note,
    verified_at = now(),
    video_path = null,
    thumbnail_path = null,
    manual_start_ms = case when has_manual_timing then reviewed_manual_start_ms else null end,
    manual_end_ms = case when has_manual_timing then reviewed_manual_end_ms else null end,
    manual_duration_ms = case when has_manual_timing then reviewed_manual_duration_ms else null end,
    timing_source = case when has_manual_timing then 'manual' else attempt.timing_source end,
    duration_ms = case when has_manual_timing then reviewed_manual_duration_ms else attempt.duration_ms end
  where id = target_attempt_id
  returning * into attempt;

  return attempt;
end;
$$;

grant execute on function public.review_chug_attempt(uuid, text, text, integer, integer) to authenticated;

create or replace function public.expire_stale_chug_attempts()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  expired_count integer;
begin
  -- now() is fixed for the whole transaction, so both statements see the same
  -- overdue attempts.
  perform public.queue_chug_proof_deletion(array(
    select media.path
    from public.session_chug_attempts attempts
    cross join lateral unnest(array[attempts.video_path, attempts.thumbnail_path]) as media(path)
    where attempts.status = 'unverified'
      and attempts.expires_at <= now()
  ));

  update public.session_chug_attempts
  set
    status = 'expired',
    video_path = null,
    thumbnail_path = null
  where status = 'unverified'
    and expires_at <= now();

  get diagnostics expired_count = row_count;
  return expired_count;
end;
$$;

revoke execute on function public.expire_stale_chug_attempts() from public, anon, authenticated;
grant execute on function public.expire_stale_chug_attempts() to service_role;

create or replace function public.invoke_chug_proof_cleanup()
returns void
language plpgsql
security definer
set search_path = public, extensions, net, vault
as $$
declare
  webhook_secret text;
  edge_function_jwt text;
  request_headers jsonb := '{"Content-Type": "application/json"}'::jsonb;
begin
  begin
    select decrypted_secret into webhook_secret
    from vault.decrypted_secrets
    where name = 'beerva_push_webhook_secret'
    limit 1;
  exception
    when invalid_schema_name or undefined_table or insufficient_privilege then
      webhook_secret := null;
  end;

  begin
    select decrypted_secret into edge_function_jwt
    from vault.decrypted_secrets
    where name = 'beerva_edge_function_jwt'
    limit 1;
  exception
    when invalid_schema_name or undefined_table or insufficient_privilege then
      edge_function_jwt := null;
  end;

  if nullif(btrim(coalesce(edge_function_jwt, '')), '') is not null then
    request_headers := request_headers || jsonb_build_object('Authorization', 'Bearer ' || edge_function_jwt);
  end if;
  if nullif(btrim(coalesce(webhook_secret, '')), '') is not null then
    request_headers := request_headers || jsonb_build_object('x-beerva-webhook-secret', webhook_secret);
  end if;

  perform net.http_post(
    url := 'https://yzrfihijpusvjypypnip.supabase.co/functions/v1/cleanup-chug-proofs',
    body := '{}'::jsonb,
    headers := request_headers,
    timeout_milliseconds := 10000
  );
end;
$$;

revoke execute on function public.invoke_chug_proof_cleanup() from public, anon, authenticated;
grant execute on function public.invoke_chug_proof_cleanup() to service_role;

-- One scheduled job: expire overdue attempts, then wake the Edge Function only
-- when there is something to delete.
create or replace function public.run_chug_proof_maintenance()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.expire_stale_chug_attempts();
  if exists (select 1 from public.chug_proof_deletions) then
    perform public.invoke_chug_proof_cleanup();
  end if;
end;
$$;

revoke execute on function public.run_chug_proof_maintenance() from public, anon, authenticated;
grant execute on function public.run_chug_proof_maintenance() to service_role;

-- Every 15 minutes, like the native push receipt check, but at minutes 7, 22,
-- 37 and 52 so it does not start together with the jobs that run on the
-- quarter hour. The old every-minute job was removed because it exhausted the
-- connection pool.
do $$
begin
  if exists (select 1 from cron.job where jobname = 'beerva-expire-chug-attempts') then
    perform cron.unschedule('beerva-expire-chug-attempts');
  end if;
  if exists (select 1 from cron.job where jobname = 'beerva-chug-proof-maintenance') then
    perform cron.unschedule('beerva-chug-proof-maintenance');
  end if;

  perform cron.schedule(
    'beerva-chug-proof-maintenance',
    '7-59/15 * * * *',
    $job$select public.run_chug_proof_maintenance();$job$
  );
end;
$$;

notify pgrst, 'reload schema';
