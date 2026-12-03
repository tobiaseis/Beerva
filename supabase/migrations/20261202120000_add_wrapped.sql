-- Beerva Wrapped 2026: the caller's year as story cards.
--
-- get_wrapped(2026) is the only function clients can call. It checks the open
-- window and hands the work to build_wrapped(viewer, year, as_of), which tests
-- and the personality check can call for anyone at any date. Beerva-wide
-- numbers are cached once per weekly cutoff in wrapped_global_stats.

-- Drink names, normalised the same way get_profile_stats does it:
-- "Jägerbomb" -> "jagerbomb", "Gordon's Gin & Tonic" -> "gordon s gin tonic".
create or replace function public.beerva_drink_stat_key(beer_name text)
returns text
language sql
immutable
set search_path = public
as $$
  select nullif(
    btrim(
      regexp_replace(
        replace(
          replace(
            replace(
              replace(
                replace(
                  replace(
                    replace(lower(btrim(beer_name)), U&'\00E6', 'ae'),
                    U&'\00F8', 'o'
                  ),
                  U&'\00E5', 'a'
                ),
                U&'\00E4', 'a'
              ),
              U&'\00F6', 'o'
            ),
            U&'\00EF', 'i'
          ),
          U&'\00E9', 'e'
        ),
        '[^a-z0-9]+',
        ' ',
        'g'
      )
    ),
    ''
  );
$$;

-- One kind per drink: beer, wine, drink, rtd, jagerbomb or sambuca. The name
-- lists match get_profile_stats (20260618160000_add_drink_invalidation.sql);
-- scripts/wrapped.test.js fails if they drift apart.
create or replace function public.beerva_drink_kind(beer_name text, beverage_category text)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when normalized.stat_key in (
      'jagerbomb',
      'jager bomb',
      'jaegerbomb',
      'jaeger bomb'
    ) then 'jagerbomb'
    when normalized.stat_key in (
      'sambuca shot',
      'sambuca',
      'sambuca shots',
      'black sambuca',
      'sambucca',
      'sambucca shot'
    ) then 'sambuca'
    when normalized.stat_key in (
      'breezer lime',
      'breezer mango',
      'breezer orange',
      'breezer pineapple',
      'breezer watermelon',
      'breezer passion fruit',
      'breezer strawberry',
      'breezer blueberry',
      'smirnoff ice original',
      'smirnoff ice raspberry',
      'smirnoff ice tropical',
      'smirnoff ice green apple',
      'shaker original',
      'shaker orange',
      'shaker passion',
      'shaker sport',
      'shaker sport plus',
      'shaker sport pink',
      'cult mokai',
      'mokai hyldeblomst',
      'mokai pop pink',
      'mokai pink apple',
      'mokai peach',
      'mokai blueberry',
      'somersby apple cider',
      'somersby blackberry',
      'somersby elderflower lime',
      'somersby sparkling rose',
      'somersby mango lime',
      'tempt cider no 7',
      'tempt cider no 9',
      'rekorderlig strawberry lime',
      'rekorderlig wild berries',
      'garage hard lemon',
      'garage hard lemonade',
      'gordon s gin tonic',
      'gordon s pink gin tonic',
      'captain morgan cola',
      'jack daniel s cola',
      'bacardi mojito rtd',
      'absolut vodka soda raspberry'
    ) then 'rtd'
    when beverage_category = 'wine' or normalized.stat_key in (
      'white wine',
      'red wine'
    ) then 'wine'
    when beverage_category = 'drink' or normalized.stat_key in (
      'gin hass',
      'gin tonic',
      'gin and tonic',
      'g t',
      'cosmopolitan',
      'cosmo',
      'mojito',
      'margarita',
      'daiquiri',
      'old fashioned',
      'whiskey sour',
      'whisky sour',
      'espresso martini',
      'negroni',
      'pina colada',
      'long island iced tea',
      'long island ice tea',
      'sex on the beach',
      'moscow mule',
      'caipirinha',
      'caipirina',
      'aperol spritz',
      'spritz',
      'dry martini',
      'martini',
      'gin martini',
      'manhattan',
      'cuba libre',
      'rum and coke',
      'rum coke',
      'tequila sunrise',
      'vodkaredbull',
      'vodka red bull',
      'vodka redbull',
      'vodka orange juice',
      'vodka orange',
      'coffee bailey',
      'coffee baileys',
      'coffee bailey s'
    ) then 'drink'
    else 'beer'
  end
  from (select public.beerva_drink_stat_key(beer_name) as stat_key) normalized;
$$;

comment on function public.beerva_drink_kind(text, text) is
  'beer, wine, drink, rtd, jagerbomb or sambuca for one logged drink. A missing category counts as beer unless the name is a known wine, cocktail, RTD or shot.';

-- Open from Monday 14 December 2026 06:00 until Monday 1 February 2027 06:00.
create or replace function public.wrapped_is_open(as_of timestamp with time zone)
returns boolean
language sql
stable
set search_path = public
as $$
  select as_of >= (timestamp '2026-12-14 06:00' at time zone 'Europe/Copenhagen')
    and as_of < (timestamp '2027-02-01 06:00' at time zone 'Europe/Copenhagen');
$$;

-- The most recent Monday 06:00 Copenhagen, never past the end of the year.
create or replace function public.wrapped_cutoff(target_year integer, as_of timestamp with time zone)
returns timestamp with time zone
language sql
stable
set search_path = public
as $$
  select least(
    (public.beerva_drinking_week(as_of)::timestamp + interval '6 hours') at time zone 'Europe/Copenhagen',
    (make_date(target_year + 1, 1, 1)::timestamp + interval '6 hours') at time zone 'Europe/Copenhagen'
  );
$$;

-- The personality thresholds live here and nowhere else. Strength is the
-- measure divided by its threshold; the strongest type at 1.0 or more wins,
-- ties go to the order below, and nobody reaching 1.0 is The Regular.
-- Check the mix with scripts/sql/wrappedPersonalityMix.sql before launch.
create or replace function public.wrapped_pick_personality(
  top_beer_share numeric,
  distinct_beers integer,
  distinct_pubs integer,
  crawl_nights integer,
  median_first_minutes numeric,
  weekend_share numeric,
  shot_share numeric
)
returns text
language sql
immutable
set search_path = public
as $$
  select coalesce((
    select candidate.kind
    from (values
      (1, 'loyalist', coalesce(top_beer_share, 0) / 0.50),
      (2, 'explorer', coalesce(distinct_beers, 0) / 20.0),
      (3, 'pub_crawler', greatest(coalesce(distinct_pubs, 0) / 15.0, coalesce(crawl_nights, 0) / 3.0)),
      (4, 'night_owl', coalesce(median_first_minutes, 0) / 960.0),
      (5, 'weekend_warrior', coalesce(weekend_share, 0) / 0.80),
      (6, 'party_starter', coalesce(shot_share, 0) / 0.10)
    ) as candidate(list_order, kind, strength)
    where candidate.strength >= 1.0
    order by candidate.strength desc, candidate.list_order
    limit 1
  ), 'regular');
$$;

-- Published sessions that started in the window, with the night (06:00-06:00
-- drinking day) and pub each belongs to. Everyone, or one person.
create or replace function public.wrapped_sessions(
  window_start timestamp with time zone,
  window_end timestamp with time zone,
  only_user_id uuid default null
)
returns table (
  user_id uuid,
  session_id uuid,
  pub_crawl_id uuid,
  night date,
  started timestamp with time zone,
  pub_key text,
  pub_label text,
  image_url text,
  hangover_score smallint,
  hide_from_feed boolean
)
language sql
stable
set search_path = public
as $$
  select
    s.user_id,
    s.id,
    s.pub_crawl_id,
    public.beerva_drinking_day(coalesce(s.started_at, s.created_at)),
    coalesce(s.started_at, s.created_at),
    coalesce(s.pub_id::text, nullif(lower(btrim(s.pub_name)), '')),
    coalesce(p.name, nullif(btrim(s.pub_name), '')),
    nullif(btrim(s.image_url), ''),
    s.hangover_score::smallint,
    coalesce(s.hide_from_feed, false)
  from public.sessions s
  left join public.pubs p on p.id = s.pub_id
  where s.status = 'published'
    and coalesce(s.started_at, s.created_at) >= window_start
    and coalesce(s.started_at, s.created_at) < window_end
    and (only_user_id is null or s.user_id = only_user_id);
$$;

-- Every counted drink in those sessions. Drinks flagged excluded_from_stats
-- never count. A legacy session with no session_beers rows counts as one
-- drink from the session row, as in the weekly recap.
create or replace function public.wrapped_drinks(
  window_start timestamp with time zone,
  window_end timestamp with time zone,
  only_user_id uuid default null
)
returns table (
  user_id uuid,
  session_id uuid,
  night date,
  drunk_at timestamp with time zone,
  pub_key text,
  pub_label text,
  beer_name text,
  kind text,
  abv numeric,
  quantity numeric,
  pints numeric,
  units numeric
)
language sql
stable
set search_path = public
as $$
  select
    ws.user_id,
    ws.session_id,
    ws.night,
    coalesce(sb.consumed_at, ws.started),
    ws.pub_key,
    ws.pub_label,
    nullif(btrim(sb.beer_name), ''),
    public.beerva_drink_kind(sb.beer_name, sb.beverage_category),
    sb.abv::numeric,
    greatest(coalesce(sb.quantity, 1), 0)::numeric,
    public.beerva_challenge_progress_value('true_pints', sb.volume, sb.quantity::numeric, sb.abv::numeric)::numeric,
    public.beerva_challenge_progress_value('alcohol_units', sb.volume, sb.quantity::numeric, sb.abv::numeric)::numeric
  from public.wrapped_sessions(window_start, window_end, only_user_id) ws
  join public.session_beers sb on sb.session_id = ws.session_id
  where coalesce(sb.excluded_from_stats, false) = false
  union all
  select
    ws.user_id,
    ws.session_id,
    ws.night,
    ws.started,
    ws.pub_key,
    ws.pub_label,
    nullif(btrim(s.beer_name), ''),
    public.beerva_drink_kind(s.beer_name, null),
    s.abv::numeric,
    greatest(coalesce(s.quantity, 1), 0)::numeric,
    public.beerva_challenge_progress_value('true_pints', s.volume, s.quantity::numeric, s.abv::numeric)::numeric,
    public.beerva_challenge_progress_value('alcohol_units', s.volume, s.quantity::numeric, s.abv::numeric)::numeric
  from public.wrapped_sessions(window_start, window_end, only_user_id) ws
  join public.sessions s on s.id = ws.session_id
  where not exists (
    select 1 from public.session_beers sb where sb.session_id = ws.session_id
  );
$$;

-- The All of Beerva numbers and everyone's pints for the rank, once per
-- weekly cutoff. Only the security definer functions below read it.
create table if not exists public.wrapped_global_stats (
  year integer not null,
  cutoff timestamp with time zone not null,
  people integer not null,
  pints numeric not null,
  top_beer text,
  top_pub text,
  sorted_pints numeric[] not null,
  created_at timestamp with time zone not null default now(),
  primary key (year, cutoff)
);

alter table public.wrapped_global_stats enable row level security;
revoke all on table public.wrapped_global_stats from public, anon, authenticated;

comment on table public.wrapped_global_stats is
  'Beerva Wrapped: Beerva-wide totals and the sorted pints list for the rank, one row per year and weekly cutoff. Not readable by clients.';

create or replace function public.wrapped_global(target_year integer, cutoff_at timestamp with time zone)
returns public.wrapped_global_stats
language plpgsql
security definer
set search_path = public
as $$
declare
  year_start timestamp with time zone := (make_date(target_year, 1, 1)::timestamp + interval '6 hours') at time zone 'Europe/Copenhagen';
  stats public.wrapped_global_stats;
begin
  select g.* into stats
  from public.wrapped_global_stats g
  where g.year = target_year and g.cutoff = cutoff_at;
  if found then
    return stats;
  end if;

  insert into public.wrapped_global_stats (year, cutoff, people, pints, top_beer, top_pub, sorted_pints)
  with all_sessions as (
    select * from public.wrapped_sessions(year_start, cutoff_at)
  ),
  all_drinks as (
    select * from public.wrapped_drinks(year_start, cutoff_at)
  ),
  person_pints as (
    select people.user_id, round(coalesce(sum(d.pints), 0), 1) as pints
    from (select distinct s.user_id from all_sessions s) people
    left join all_drinks d on d.user_id = people.user_id
    group by people.user_id
  ),
  most_drunk_beer as (
    select mode() within group (order by d.beer_name) as name
    from all_drinks d
    where d.kind = 'beer' and d.beer_name is not null
    group by regexp_replace(lower(d.beer_name), '[[:space:]]+', ' ', 'g')
    order by sum(d.quantity) desc, sum(d.pints) desc, 1
    limit 1
  ),
  busiest_pub as (
    select (array_agg(s.pub_label order by s.started desc))[1] as name
    from all_sessions s
    where s.pub_key is not null
    group by s.pub_key
    order by count(distinct (s.user_id, s.night)) desc, 1
    limit 1
  )
  select
    target_year,
    cutoff_at,
    (select count(*) from person_pints)::integer,
    coalesce((select sum(pp.pints) from person_pints pp), 0),
    (select b.name from most_drunk_beer b),
    (select p.name from busiest_pub p),
    coalesce((select array_agg(pp.pints order by pp.pints) from person_pints pp), '{}'::numeric[])
  on conflict (year, cutoff) do nothing;

  select g.* into stats
  from public.wrapped_global_stats g
  where g.year = target_year and g.cutoff = cutoff_at;
  return stats;
end;
$$;

-- One person's Wrapped as of a moment. Card keys hold null when the card is
-- left out; people with fewer than 3 nights get only the header fields.
create or replace function public.build_wrapped(viewer uuid, target_year integer, as_of timestamp with time zone)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  year_start timestamp with time zone := (make_date(target_year, 1, 1)::timestamp + interval '6 hours') at time zone 'Europe/Copenhagen';
  year_end timestamp with time zone := (make_date(target_year + 1, 1, 1)::timestamp + interval '6 hours') at time zone 'Europe/Copenhagen';
  cutoff_at timestamp with time zone := public.wrapped_cutoff(target_year, as_of);
  nights_out integer;
  my_pints numeric;
  rank_percent integer;
  global_stats public.wrapped_global_stats;
  result jsonb;
begin
  select count(distinct ws.night)::integer into nights_out
  from public.wrapped_sessions(year_start, cutoff_at, viewer) ws;

  if nights_out < 3 then
    return jsonb_build_object(
      'year', target_year,
      'cutoff', cutoff_at,
      'is_final', cutoff_at >= year_end,
      'eligible', false,
      'nights_out', nights_out
    );
  end if;

  global_stats := public.wrapped_global(target_year, cutoff_at);

  select round(coalesce(sum(d.pints), 0), 1) into my_pints
  from public.wrapped_drinks(year_start, cutoff_at, viewer) d;

  if global_stats.people >= 10 then
    select floor(100.0 * count(*) filter (where everyone.pints < my_pints) / global_stats.people)::integer
    into rank_percent
    from unnest(global_stats.sorted_pints) as everyone(pints);
  end if;

  with my_sessions as (
    select * from public.wrapped_sessions(year_start, cutoff_at, viewer)
  ),
  my_drinks as (
    select * from public.wrapped_drinks(year_start, cutoff_at, viewer)
  ),
  totals as (
    select
      coalesce(sum(d.quantity), 0) as drinks,
      coalesce(sum(d.pints), 0) as pints,
      coalesce(sum(d.quantity) filter (where d.kind = 'beer'), 0) as beer,
      coalesce(sum(d.quantity) filter (where d.kind = 'wine'), 0) as wine,
      coalesce(sum(d.quantity) filter (where d.kind not in ('beer', 'wine')), 0) as drink,
      coalesce(sum(d.quantity) filter (where d.kind = 'jagerbomb'), 0) as jagerbombs,
      coalesce(sum(d.quantity) filter (where d.kind = 'sambuca'), 0) as sambucas,
      coalesce(sum(d.quantity) filter (where d.kind = 'beer' and d.beer_name is not null), 0) as named_beer
    from my_drinks d
  ),
  nights as (
    select ms.night, min(ms.started) as first_started
    from my_sessions ms
    group by ms.night
  ),
  night_totals as (
    select n.night, coalesce(sum(d.units), 0) as units, coalesce(sum(d.pints), 0) as pints
    from nights n
    left join my_drinks d on d.night = n.night
    group by n.night
  ),
  biggest as (
    select nt.*
    from night_totals nt
    order by nt.units desc, nt.night desc
    limit 1
  ),
  biggest_pubs as (
    select array_agg(bp.name order by bp.first_at) as pubs
    from (
      select (array_agg(ms.pub_label order by ms.started))[1] as name, min(ms.started) as first_at
      from my_sessions ms
      join biggest b on b.night = ms.night
      where ms.pub_key is not null and ms.pub_label is not null
      group by ms.pub_key
    ) bp
  ),
  biggest_photo as (
    -- The night's first post photo, else its first kept session photo.
    select photo.url
    from (
      select ms.image_url as url, ms.started as taken_at, 0 as source
      from my_sessions ms
      join biggest b on b.night = ms.night
      where ms.image_url is not null
      union all
      select sp.image_url, sp.created_at, 1
      from public.session_photos sp
      join my_sessions ms on ms.session_id = sp.session_id
      join biggest b on b.night = ms.night
      where sp.expires_at is null
    ) photo
    order by photo.source, photo.taken_at
    limit 1
  ),
  beers as (
    select
      regexp_replace(lower(d.beer_name), '[[:space:]]+', ' ', 'g') as beer_key,
      mode() within group (order by d.beer_name) as name,
      sum(d.quantity) as drinks,
      sum(d.pints) as pints
    from my_drinks d
    where d.kind = 'beer' and d.beer_name is not null
    group by 1
  ),
  ranked_beers as (
    select b.*, row_number() over (order by b.drinks desc, b.pints desc, b.name) as place
    from beers b
  ),
  strongest as (
    select d.beer_name, d.abv, d.night, d.pub_label
    from my_drinks d
    where d.kind = 'beer' and coalesce(d.abv, 0) > 0
    order by d.abv desc, d.drunk_at
    limit 1
  ),
  months as (
    select
      m.month_number,
      coalesce((select sum(d.pints) from my_drinks d where extract(month from d.night) = m.month_number), 0) as pints,
      (select count(*) from nights n where extract(month from n.night) = m.month_number)::integer as nights
    from generate_series(1, 12) as m(month_number)
  ),
  first_beer as (
    -- Minutes after 06:00 on the drinking day, so 01:00 counts as late.
    select
      percentile_cont(0.5) within group (order by ft.minutes) as median_minutes,
      percentile_cont(0.25) within group (order by ft.minutes) as p25_minutes,
      percentile_cont(0.75) within group (order by ft.minutes) as p75_minutes
    from (
      select extract(epoch from (timezone('Europe/Copenhagen', n.first_started) - (n.night::timestamp + interval '6 hours'))) / 60.0 as minutes
      from nights n
    ) ft
  ),
  week_islands as (
    select w.week, w.week - (row_number() over (order by w.week))::integer * 7 as island
    from (select distinct date_trunc('week', n.night::timestamp)::date as week from nights n) w
  ),
  best_streak as (
    select count(*)::integer as weeks, min(wi.week) as first_week, max(wi.week) as last_week
    from week_islands wi
    group by wi.island
    order by count(*) desc, max(wi.week) desc
    limit 1
  ),
  pubs as (
    select
      ms.pub_key,
      (array_agg(ms.pub_label order by ms.started desc))[1] as name,
      count(distinct ms.night)::integer as nights,
      coalesce((select sum(d.pints) from my_drinks d where d.pub_key = ms.pub_key), 0) as pints
    from my_sessions ms
    where ms.pub_key is not null
    group by ms.pub_key
  ),
  ranked_pubs as (
    select p.*, row_number() over (order by p.nights desc, p.pints desc, p.name) as place
    from pubs p
  ),
  top_pub_photo as (
    -- The most recent post photo at the #1 pub, else a kept session photo.
    select photo.url
    from (
      select ms.image_url as url, ms.started as taken_at, 0 as source
      from my_sessions ms
      join ranked_pubs rp on rp.pub_key = ms.pub_key and rp.place = 1
      where ms.image_url is not null
      union all
      select sp.image_url, sp.created_at, 1
      from public.session_photos sp
      join my_sessions ms on ms.session_id = sp.session_id
      join ranked_pubs rp on rp.pub_key = ms.pub_key and rp.place = 1
      where sp.expires_at is null
    ) photo
    order by photo.source, photo.taken_at desc
    limit 1
  ),
  crowns as (
    select array_agg(pl.pub_name order by pl.pub_name) as names
    from public.get_pub_legends(25) pl
    where pl.champion_user_id = viewer
  ),
  night_scores as (
    -- One score per night: the highest of its sessions and pub crawls.
    select scored.night, max(scored.score) as score
    from (
      select ms.night, ms.hangover_score as score
      from my_sessions ms
      union all
      select min(ms.night), pc.hangover_score
      from public.pub_crawls pc
      join my_sessions ms on ms.pub_crawl_id = pc.id
      where pc.status = 'published'
      group by pc.id, pc.hangover_score
    ) scored
    where scored.score between 1 and 10
    group by scored.night
  ),
  worst as (
    select ns.night, ns.score
    from night_scores ns
    order by ns.score desc, ns.night desc
    limit 1
  ),
  posts as (
    select
      'session'::text as post_type,
      ms.session_id as post_id,
      ms.night,
      ms.started,
      ms.pub_label as pub,
      ms.image_url as photo_url,
      (select count(*) from public.session_cheers c where c.session_id = ms.session_id)::integer as cheers,
      (select count(*) from public.session_comments c where c.session_id = ms.session_id)::integer as comments
    from my_sessions ms
    where ms.pub_crawl_id is null
      and not ms.hide_from_feed
    union all
    select
      'pub_crawl'::text,
      pc.id,
      min(ms.night),
      min(ms.started),
      (array_agg(ms.pub_label order by ms.started))[1],
      (array_agg(ms.image_url order by ms.started) filter (where ms.image_url is not null))[1],
      (select count(*) from public.pub_crawl_cheers c where c.pub_crawl_id = pc.id)::integer,
      (select count(*) from public.pub_crawl_comments c where c.pub_crawl_id = pc.id)::integer
    from public.pub_crawls pc
    join my_sessions ms on ms.pub_crawl_id = pc.id
    where pc.status = 'published'
    group by pc.id
  ),
  most_cheered as (
    select p.*
    from posts p
    where p.cheers > 0
    order by p.cheers desc, p.comments desc, p.started desc
    limit 1
  ),
  measures as (
    select
      coalesce((select rb.drinks from ranked_beers rb where rb.place = 1) / nullif(t.named_beer, 0), 0) as top_beer_share,
      (select count(*) from beers)::integer as distinct_beers,
      (select count(*) from pubs)::integer as distinct_pubs,
      (
        select count(*)
        from (
          select ms.night
          from my_sessions ms
          where ms.pub_key is not null
          group by ms.night
          having count(distinct ms.pub_key) >= 3
        ) crawl_nights
      )::integer as crawl_nights,
      (select fb.median_minutes from first_beer fb)::numeric as median_first_minutes,
      coalesce((
        select count(*) filter (where extract(isodow from n.night) in (5, 6))::numeric / nullif(count(*), 0)
        from nights n
      ), 0) as weekend_share,
      coalesce((t.jagerbombs + t.sambucas) / nullif(t.drinks, 0), 0) as shot_share,
      (select count(*) from months m where m.nights > 0)::integer as active_months
    from totals t
  )
  select jsonb_build_object(
    'year', target_year,
    'cutoff', cutoff_at,
    'is_final', cutoff_at >= year_end,
    'eligible', true,
    'nights_out', nights_out,
    'pints', jsonb_build_object('pints', round(t.pints, 1), 'drinks', t.drinks),
    'rank', case when rank_percent >= 50 then jsonb_build_object('percent', rank_percent) end,
    'top_beers', (
      select jsonb_agg(jsonb_build_object('name', rb.name, 'drinks', rb.drinks, 'pints', round(rb.pints, 1)) order by rb.place)
      from ranked_beers rb
      where rb.place <= 5
    ),
    'strongest_beer', (
      select jsonb_build_object('name', coalesce(s.beer_name, 'Unnamed beer'), 'abv', round(s.abv, 1), 'day', s.night, 'pub', s.pub_label)
      from strongest s
    ),
    'split', jsonb_build_object('beer', t.beer, 'wine', t.wine, 'drink', t.drink),
    'shots', case
      when t.jagerbombs + t.sambucas > 0 then jsonb_build_object('jagerbombs', t.jagerbombs, 'sambucas', t.sambucas)
    end,
    'months', (
      select jsonb_agg(jsonb_build_object('month', m.month_number, 'pints', round(m.pints, 1), 'nights', m.nights) order by m.month_number)
      from months m
    ),
    'first_beer', (
      select jsonb_build_object(
        'median_minutes', round(fb.median_minutes::numeric, 1),
        'p25_minutes', round(fb.p25_minutes::numeric, 1),
        'p75_minutes', round(fb.p75_minutes::numeric, 1)
      )
      from first_beer fb
    ),
    'biggest_night', (
      select jsonb_build_object(
        'day', b.night,
        'units', round(b.units, 1),
        'pints', round(b.pints, 1),
        'pubs', coalesce((select to_jsonb(bp.pubs) from biggest_pubs bp where bp.pubs is not null), '[]'::jsonb),
        'photo_url', (select bph.url from biggest_photo bph)
      )
      from biggest b
    ),
    'streak', (
      select jsonb_build_object('weeks', bs.weeks, 'start', bs.first_week, 'end', bs.last_week + 6)
      from best_streak bs
      where bs.weeks >= 2
    ),
    'top_pubs', (
      select jsonb_build_object(
        'pubs', jsonb_agg(jsonb_build_object('name', rp.name, 'nights', rp.nights, 'pints', round(rp.pints, 1)) order by rp.place),
        'photo_url', (select tpp.url from top_pub_photo tpp)
      )
      from ranked_pubs rp
      where rp.place <= 5
      having count(*) > 0
    ),
    'pub_crowns', (select to_jsonb(c.names) from crowns c where c.names is not null),
    'hangovers', (
      select jsonb_build_object(
        'average', round(avg(ns.score), 1),
        'mornings', count(*),
        'worst_score', (select w.score from worst w),
        'worst_morning', (select w.night + 1 from worst w)
      )
      from night_scores ns
      having count(*) > 0
    ),
    'most_cheered', (
      select jsonb_build_object(
        'post_type', mc.post_type,
        'post_id', mc.post_id,
        'cheers', mc.cheers,
        'comments', mc.comments,
        'day', mc.night,
        'pub', mc.pub,
        'photo_url', mc.photo_url
      )
      from most_cheered mc
    ),
    'personality', (
      select jsonb_build_object(
        'type', public.wrapped_pick_personality(
          m.top_beer_share,
          m.distinct_beers,
          m.distinct_pubs,
          m.crawl_nights,
          m.median_first_minutes,
          m.weekend_share,
          m.shot_share
        ),
        'top_beer', (select rb.name from ranked_beers rb where rb.place = 1),
        'top_beer_share', round(m.top_beer_share, 3),
        'distinct_beers', m.distinct_beers,
        'distinct_pubs', m.distinct_pubs,
        'crawl_nights', m.crawl_nights,
        'median_first_minutes', round(m.median_first_minutes, 1),
        'weekend_share', round(m.weekend_share, 3),
        'shot_share', round(m.shot_share, 3),
        'active_months', m.active_months
      )
      from measures m
    ),
    'beerva', jsonb_build_object(
      'people', global_stats.people,
      'pints', round(global_stats.pints, 1),
      'top_beer', global_stats.top_beer,
      'top_pub', global_stats.top_pub
    )
  )
  into result
  from totals t;

  return result;
end;
$$;

create or replace function public.get_wrapped(target_year integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  viewer uuid := (select auth.uid());
begin
  if viewer is null then
    return null;
  end if;

  if target_year is distinct from 2026 then
    raise exception 'Beerva Wrapped is only available for 2026' using errcode = '22023';
  end if;

  if not public.wrapped_is_open(now())
    and not exists (select 1 from public.profiles p where p.id = viewer and p.is_admin) then
    return null;
  end if;

  return public.build_wrapped(viewer, target_year, now());
end;
$$;

-- Only get_wrapped is for clients. The rest read everyone's sessions.
revoke execute on function public.wrapped_sessions(timestamp with time zone, timestamp with time zone, uuid) from public, anon, authenticated;
revoke execute on function public.wrapped_drinks(timestamp with time zone, timestamp with time zone, uuid) from public, anon, authenticated;
revoke execute on function public.wrapped_global(integer, timestamp with time zone) from public, anon, authenticated;
revoke execute on function public.build_wrapped(uuid, integer, timestamp with time zone) from public, anon, authenticated;
revoke execute on function public.get_wrapped(integer) from public, anon;
grant execute on function public.get_wrapped(integer) to authenticated;

comment on function public.get_wrapped(integer) is
  'Beerva Wrapped for the signed-in user: 2026 only, open 14 Dec 2026 06:00 to 1 Feb 2027 06:00 Copenhagen (admins any time). Counts nights before the most recent Monday 06:00.';

notify pgrst, 'reload schema';
