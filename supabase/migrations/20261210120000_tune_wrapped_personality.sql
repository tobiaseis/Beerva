-- Beerva Wrapped: personality bars tuned on the real mix, 10 December 2026.
--
-- With the first bars, 12 of the 19 people with a Wrapped were The Pub
-- Crawler. Different pubs grows about one per night out in Beerva, so 15
-- pubs only meant "out 15 times". Crawl nights (3+ pubs in one night) are the
-- real sign, so they now lead, and the pub count only counts at 60. Nobody
-- could reach The Night Owl (first beer at 22:00) or The Party Starter (10%
-- shots); their bars move to where Beerva's latest starters and keenest shot
-- drinkers actually are. Expected split on that day: Regular 5, Loyalist 4,
-- Explorer 3, Pub Crawler 2, Night Owl 2, Weekend Warrior 2, Party Starter 1.
--
-- The rules are unchanged: strength is the measure divided by its bar, the
-- strongest type at 1.0 or more wins, ties go to the order below, and
-- nobody reaching 1.0 is The Regular. getPersonalityProof in
-- src/lib/wrapped.ts repeats the two pub-crawler bars to pick its line.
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
      (2, 'explorer', coalesce(distinct_beers, 0) / 25.0),
      (3, 'pub_crawler', greatest(coalesce(distinct_pubs, 0) / 60.0, coalesce(crawl_nights, 0) / 4.0)),
      -- Minutes after 06:00: 780 is a first beer at 19:00.
      (4, 'night_owl', coalesce(median_first_minutes, 0) / 780.0),
      (5, 'weekend_warrior', coalesce(weekend_share, 0) / 0.70),
      (6, 'party_starter', coalesce(shot_share, 0) / 0.05)
    ) as candidate(list_order, kind, strength)
    where candidate.strength >= 1.0
    order by candidate.strength desc, candidate.list_order
    limit 1
  ), 'regular');
$$;
