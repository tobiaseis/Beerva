-- Beerva Wrapped launch rehearsal. Builds everyone's Wrapped the way Monday
-- will, times it, and counts who gets what. It sends nothing and keeps
-- nothing: it always ends with an "error" that holds the results, and that
-- error undoes the one cache row it touched. Supabase may warn that the query
-- deletes data; confirm, the delete is undone too.
--
-- Read the result like this:
--   first open  = what Monday's first visitor waits for (Beerva-wide totals plus
--                 the slowest Wrapped). It must stay well under the app time limit.
--   launch job  = how long the 18:00 job takes to queue every push.
--   personalities = no type should be over 40%.
do $rehearsal$
declare
  cutoff_at timestamptz := public.wrapped_cutoff(2026, now());
  started timestamptz;
  global_ms numeric;
  one_ms numeric;
  slowest_ms numeric := 0;
  slowest_name text;
  push_ms numeric := 0;
  everyone integer := 0;
  eligible integer := 0;
  push_people integer := 0;
  built jsonb;
  person record;
  kind text;
  kinds jsonb := '{}'::jsonb;
  mix text;
  app_limit text;
  job_limit text;
begin
  -- Monday's first visitor finds no Beerva-wide totals for the new week yet.
  delete from public.wrapped_global_stats where year = 2026 and cutoff = cutoff_at;
  started := clock_timestamp();
  perform public.wrapped_global(2026, cutoff_at);
  global_ms := round(extract(epoch from clock_timestamp() - started) * 1000);

  for person in
    select
      p.id,
      p.username,
      p.engagement_pushes_enabled and (
        exists (select 1 from public.push_subscriptions ps where ps.user_id = p.id)
        or exists (select 1 from public.native_push_tokens nt where nt.user_id = p.id)
      ) as gets_push
    from public.profiles p
  loop
    started := clock_timestamp();
    built := public.build_wrapped(person.id, 2026, now());
    one_ms := extract(epoch from clock_timestamp() - started) * 1000;

    everyone := everyone + 1;
    if person.gets_push then
      push_ms := push_ms + one_ms;
    end if;
    if one_ms > slowest_ms then
      slowest_ms := one_ms;
      slowest_name := person.username;
    end if;

    if coalesce((built ->> 'eligible')::boolean, false) then
      eligible := eligible + 1;
      if person.gets_push then
        push_people := push_people + 1;
      end if;
      kind := coalesce(built -> 'personality' ->> 'type', 'none');
      kinds := jsonb_set(kinds, array[kind], to_jsonb(coalesce((kinds ->> kind)::integer, 0) + 1));
    end if;
  end loop;

  select string_agg(format('%s %s%%', key, round(100.0 * value::integer / nullif(eligible, 0))), ', ' order by value::integer desc, key)
  into mix
  from jsonb_each_text(kinds);

  select coalesce((
    select o.option_value
    from pg_roles r, pg_options_to_table(r.rolconfig) o
    where r.rolname = 'authenticated' and o.option_name = 'statement_timeout'
  ), 'none')
  into app_limit;

  select coalesce((
    select o.option_value
    from pg_roles r, pg_options_to_table(r.rolconfig) o
    where r.rolname = 'postgres' and o.option_name = 'statement_timeout'
  ), 'none')
  into job_limit;

  raise exception using message := format(
    'REHEARSAL DONE, nothing was saved. First open: %s ms (totals %s ms + slowest Wrapped %s ms, %s). App time limit: %s. Launch job: %s pushes, about %s s (its time limit: %s). Wrapped for %s of %s people. Personalities: %s.',
    round(global_ms + slowest_ms), global_ms, round(slowest_ms), coalesce(slowest_name, 'nobody'), app_limit,
    push_people, round(push_ms / 1000, 1), job_limit, eligible, everyone, coalesce(mix, 'none')
  );
end
$rehearsal$;
