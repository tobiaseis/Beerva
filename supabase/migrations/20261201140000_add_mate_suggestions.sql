-- Suggestions on the Mates tab.
--
-- First, people the mates you follow also follow ("followed by 2 of your
-- mates"). Then pub regulars you have crossed paths with: people who posted
-- from a pub you posted from in the last 180 days ("also drinks at Kroen").
--
-- Left out: you, anyone you already follow, and anyone who already follows
-- you (they appear under "Follows you" with a Follow back button instead).
--
-- Runs with the caller's rights. It reads follows and published sessions,
-- which every signed-in user can already read, and returns only public
-- profile fields plus a reason, so it reveals nothing new.

create or replace function public.get_mate_suggestions(result_limit integer default 10)
returns table (
  user_id uuid,
  username text,
  avatar_url text,
  reason text,
  mutual_count integer,
  shared_pub text
)
language sql
stable
set search_path = public
as $$
  with viewer as (
    select (select auth.uid()) as user_id
  ),
  my_following as (
    select follows.following_id as user_id
    from public.follows
    join viewer on follows.follower_id = viewer.user_id
  ),
  excluded as (
    select viewer.user_id from viewer where viewer.user_id is not null
    union
    select my_following.user_id from my_following
    union
    select follows.follower_id
    from public.follows
    join viewer on follows.following_id = viewer.user_id
  ),
  friends_of_friends as (
    select
      follows.following_id as user_id,
      count(distinct follows.follower_id)::integer as mutual_count
    from my_following
    join public.follows on follows.follower_id = my_following.user_id
    where follows.following_id not in (select excluded.user_id from excluded)
    group by follows.following_id
  ),
  recent_sessions as (
    select
      sessions.user_id,
      btrim(sessions.pub_name) as pub_name,
      -- The same place by id when saved, otherwise by name in any case.
      coalesce(sessions.pub_id::text, lower(btrim(sessions.pub_name))) as pub_key,
      coalesce(sessions.started_at, sessions.created_at) as drank_at
    from public.sessions
    where sessions.status = 'published'
      and nullif(btrim(coalesce(sessions.pub_name, '')), '') is not null
      and coalesce(sessions.started_at, sessions.created_at) >= now() - interval '180 days'
  ),
  my_pubs as (
    select distinct recent_sessions.pub_key
    from recent_sessions
    join viewer on recent_sessions.user_id = viewer.user_id
  ),
  pub_regulars as (
    select
      recent_sessions.user_id,
      count(distinct recent_sessions.pub_key)::integer as shared_pubs,
      (array_agg(recent_sessions.pub_name order by recent_sessions.drank_at desc))[1] as shared_pub
    from recent_sessions
    join my_pubs on my_pubs.pub_key = recent_sessions.pub_key
    where recent_sessions.user_id not in (select excluded.user_id from excluded)
      and recent_sessions.user_id not in (select friends_of_friends.user_id from friends_of_friends)
    group by recent_sessions.user_id
  ),
  candidates as (
    select
      friends_of_friends.user_id,
      'mates_follow'::text as reason,
      friends_of_friends.mutual_count,
      null::text as shared_pub,
      0 as tier,
      friends_of_friends.mutual_count as score
    from friends_of_friends
    union all
    select
      pub_regulars.user_id,
      'same_pubs'::text,
      0,
      pub_regulars.shared_pub,
      1,
      pub_regulars.shared_pubs
    from pub_regulars
  )
  select
    candidates.user_id,
    profiles.username,
    profiles.avatar_url,
    candidates.reason,
    candidates.mutual_count,
    candidates.shared_pub
  from candidates
  join public.profiles on profiles.id = candidates.user_id
  where (select viewer.user_id from viewer) is not null
  order by candidates.tier asc, candidates.score desc, profiles.username asc nulls last, candidates.user_id asc
  limit greatest(1, least(coalesce(result_limit, 10), 50));
$$;

revoke execute on function public.get_mate_suggestions(integer) from public, anon;
grant execute on function public.get_mate_suggestions(integer) to authenticated;

comment on function public.get_mate_suggestions(integer) is
  'People to follow: followed by the mates you follow first, then people who posted from your pubs in the last 180 days. Excludes you, people you follow and people who follow you.';

notify pgrst, 'reload schema';
