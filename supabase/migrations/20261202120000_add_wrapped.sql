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
