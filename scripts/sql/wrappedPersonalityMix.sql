-- How the drinker personalities split if every Wrapped were built right now.
-- Run in the Supabase SQL editor the week before launch. If one type is over
-- 40%, raise its threshold in public.wrapped_pick_personality (a new
-- migration) and run this again.
with built as (
  select public.build_wrapped(p.id, 2026, now()) as wrapped
  from public.profiles p
)
select
  wrapped -> 'personality' ->> 'type' as personality,
  count(*)::integer as people,
  round(100.0 * count(*) / sum(count(*)) over (), 1) as percent
from built
where (wrapped ->> 'eligible')::boolean
group by 1
order by people desc, personality
