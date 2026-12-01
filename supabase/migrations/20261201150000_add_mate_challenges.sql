-- Mate challenges, part 1: tables, who can see them, and every change.
--
-- Challenge mutual mates to drink the most alcohol units tonight, this
-- weekend, this week or over chosen days. Invite-only: only the creator
-- invites, and nobody joins by themselves. Private by default; a visible
-- ("mates") challenge can be watched by anyone who follows someone in it.
--
-- Separate from official challenges on purpose: nothing here changes how
-- official challenges are read, joined or finalized. Nobody may write to the
-- tables directly; every change goes through a function below that checks
-- the rules. Days run 06:00 to 06:00 Europe/Copenhagen, like streaks.

create table if not exists public.mate_challenges (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references auth.users(id) on delete cascade,
  title text not null,
  stakes text,
  length_kind text not null,
  visibility text not null default 'private',
  starts_at timestamp with time zone not null,
  ends_at timestamp with time zone not null,
  created_at timestamp with time zone not null default now(),
  cancelled_at timestamp with time zone,
  settled_at timestamp with time zone,
  rematch_of uuid references public.mate_challenges(id) on delete set null,
  constraint mate_challenges_length_kind_check check (length_kind in ('tonight', 'weekend', 'week', 'custom')),
  constraint mate_challenges_visibility_check check (visibility in ('private', 'mates')),
  -- 31 days at most (checked exactly when created), plus slack for a clock change.
  constraint mate_challenges_window_check check (starts_at < ends_at and ends_at <= starts_at + interval '32 days'),
  constraint mate_challenges_title_check check (char_length(btrim(title)) between 1 and 40),
  constraint mate_challenges_stakes_check check (stakes is null or char_length(btrim(stakes)) between 1 and 80)
);

create table if not exists public.mate_challenge_members (
  challenge_id uuid not null references public.mate_challenges(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'invited',
  invited_at timestamp with time zone not null default now(),
  responded_at timestamp with time zone,
  final_rank integer,
  final_units double precision,
  primary key (challenge_id, user_id),
  constraint mate_challenge_members_status_check check (status in ('invited', 'in', 'declined', 'left'))
);

create index if not exists mate_challenge_members_user_idx
  on public.mate_challenge_members(user_id, status);
create index if not exists mate_challenges_created_by_idx
  on public.mate_challenges(created_by, ends_at);
create index if not exists mate_challenges_due_idx
  on public.mate_challenges(ends_at)
  where settled_at is null and cancelled_at is null;

-- Members (in any state) see a challenge; for a visible one, so does anyone
-- who follows someone who is in. Definer rights, so the policies can ask about
-- members without the policy on members calling itself.
create or replace function public.can_view_mate_challenge(target_challenge_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.mate_challenge_members as member
    where member.challenge_id = target_challenge_id
      and member.user_id = (select auth.uid())
  )
  or exists (
    select 1
    from public.mate_challenges as challenge
    join public.mate_challenge_members as member
      on member.challenge_id = challenge.id
     and member.status = 'in'
    join public.follows
      on follows.following_id = member.user_id
     and follows.follower_id = (select auth.uid())
    where challenge.id = target_challenge_id
      and challenge.visibility = 'mates'
  );
$$;

revoke execute on function public.can_view_mate_challenge(uuid) from public, anon;
grant execute on function public.can_view_mate_challenge(uuid) to authenticated;

alter table public.mate_challenges enable row level security;
alter table public.mate_challenge_members enable row level security;
revoke all on table public.mate_challenges from anon;
revoke all on table public.mate_challenge_members from anon;

drop policy if exists "Members and watchers can view mate challenges" on public.mate_challenges;
create policy "Members and watchers can view mate challenges"
  on public.mate_challenges
  for select
  to authenticated
  using (public.can_view_mate_challenge(id));

drop policy if exists "Members and watchers can view mate challenge members" on public.mate_challenge_members;
create policy "Members and watchers can view mate challenge members"
  on public.mate_challenge_members
  for select
  to authenticated
  using (public.can_view_mate_challenge(challenge_id));
-- No insert, update or delete policies: changes go through the functions below.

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
      'mate_challenge_result'
    ));
end;
$$;

-- When a challenge of each length starts and ends, from reference_time.
-- Tonight: now until the next 06:00. Weekend: now, or Friday 06:00 if that is
-- still ahead, until Monday 06:00. Week: now until Monday 06:00. Custom: 06:00
-- on the start day (now if that is today) until 06:00 after the end day.
create or replace function public.mate_challenge_window(
  length_kind text,
  start_day date,
  end_day date,
  reference_time timestamp with time zone
)
returns table (window_start timestamp with time zone, window_end timestamp with time zone)
language plpgsql
stable
set search_path = public
as $$
declare
  today date := public.beerva_drinking_day(reference_time);
  week_monday date := public.beerva_drinking_week(reference_time);
  six constant interval := interval '6 hours';
begin
  if length_kind = 'tonight' then
    return query select reference_time, ((today + 1)::timestamp + six) at time zone 'Europe/Copenhagen';
  elsif length_kind = 'weekend' then
    return query select
      greatest(reference_time, ((week_monday + 4)::timestamp + six) at time zone 'Europe/Copenhagen'),
      ((week_monday + 7)::timestamp + six) at time zone 'Europe/Copenhagen';
  elsif length_kind = 'week' then
    return query select reference_time, ((week_monday + 7)::timestamp + six) at time zone 'Europe/Copenhagen';
  elsif length_kind = 'custom' then
    if start_day is null or end_day is null then
      raise exception 'Pick a start day and an end day.';
    end if;
    if start_day < today then
      raise exception 'Pick a start day from today on.';
    end if;
    if start_day > today + 30 then
      raise exception 'Start the challenge within the next 30 days.';
    end if;
    if end_day < start_day then
      raise exception 'The end day comes before the start day.';
    end if;
    if end_day - start_day + 1 > 31 then
      raise exception 'A challenge can last at most 31 days.';
    end if;
    return query select
      case
        when start_day = today then reference_time
        else (start_day::timestamp + six) at time zone 'Europe/Copenhagen'
      end,
      ((end_day + 1)::timestamp + six) at time zone 'Europe/Copenhagen';
  else
    raise exception 'Choose how long the challenge lasts.';
  end if;
end;
$$;

revoke execute on function public.mate_challenge_window(text, date, date, timestamp with time zone) from public, anon, authenticated;

-- "Tonight", "This weekend", "This week", or the days: "10 Dec to 12 Dec".
create or replace function public.mate_challenge_default_title(
  length_kind text,
  window_start timestamp with time zone,
  window_end timestamp with time zone
)
returns text
language sql
stable
set search_path = public
as $$
  select case length_kind
    when 'tonight' then 'Tonight'
    when 'weekend' then 'This weekend'
    when 'week' then 'This week'
    else case
      when public.beerva_drinking_day(window_start) >= public.beerva_drinking_day(window_end) - 1
        then to_char(public.beerva_drinking_day(window_start), 'FMDD Mon')
      else to_char(public.beerva_drinking_day(window_start), 'FMDD Mon')
        || ' to '
        || to_char(public.beerva_drinking_day(window_end) - 1, 'FMDD Mon')
    end
  end;
$$;

revoke execute on function public.mate_challenge_default_title(text, timestamp with time zone, timestamp with time zone) from public, anon, authenticated;

-- What every mate challenge notification carries, for the push and the list.
create or replace function public.mate_challenge_notification_metadata(target_challenge_id uuid)
returns jsonb
language sql
stable
set search_path = public
as $$
  select jsonb_build_object(
    'challenge_id', challenge.id,
    'challenge_title', challenge.title,
    'stakes', challenge.stakes,
    'length_kind', challenge.length_kind,
    'ends_at', challenge.ends_at,
    'rematch', challenge.rematch_of is not null
  )
  from public.mate_challenges as challenge
  where challenge.id = target_challenge_id;
$$;

revoke execute on function public.mate_challenge_notification_metadata(uuid) from public, anon, authenticated;

-- Everyone invited must be a mutual mate, with a message that says the fix.
create or replace function public.assert_mate_challenge_invitees(inviter_id uuid, invitee_ids uuid[])
returns void
language plpgsql
stable
set search_path = public
as $$
declare
  invitee record;
begin
  for invitee in
    select
      ids.invitee_id,
      profiles.username,
      exists (
        select 1 from public.follows
        where follows.follower_id = inviter_id and follows.following_id = ids.invitee_id
      ) as inviter_follows,
      exists (
        select 1 from public.follows
        where follows.follower_id = ids.invitee_id and follows.following_id = inviter_id
      ) as follows_inviter
    from unnest(invitee_ids) as ids(invitee_id)
    left join public.profiles on profiles.id = ids.invitee_id
  loop
    if not invitee.inviter_follows then
      raise exception 'Follow % first, then you can challenge them.', coalesce(invitee.username, 'them');
    end if;
    if not invitee.follows_inviter then
      raise exception '% isn''t following you back yet, so you can''t challenge them.', coalesce(invitee.username, 'They');
    end if;
  end loop;
end;
$$;

revoke execute on function public.assert_mate_challenge_invitees(uuid, uuid[]) from public, anon, authenticated;

-- Shared by create and rematch: the challenge, its people and the invites.
create or replace function public.insert_mate_challenge(
  creator_id uuid,
  invitee_ids uuid[],
  challenge_length_kind text,
  window_start timestamp with time zone,
  window_end timestamp with time zone,
  challenge_title text,
  challenge_stakes text,
  challenge_visibility text,
  rematch_of_id uuid
)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  new_challenge_id uuid;
begin
  if (
    select count(*)
    from public.mate_challenges
    where created_by = creator_id
      and cancelled_at is null
      and ends_at > now()
  ) >= 10 then
    raise exception 'You already have 10 challenges going. Let one finish first.';
  end if;

  insert into public.mate_challenges (created_by, title, stakes, length_kind, visibility, starts_at, ends_at, rematch_of)
  values (creator_id, challenge_title, challenge_stakes, challenge_length_kind, challenge_visibility, window_start, window_end, rematch_of_id)
  returning id into new_challenge_id;

  insert into public.mate_challenge_members (challenge_id, user_id, status, responded_at)
  values (new_challenge_id, creator_id, 'in', now());

  insert into public.mate_challenge_members (challenge_id, user_id)
  select new_challenge_id, ids.invitee_id
  from unnest(invitee_ids) as ids(invitee_id);

  insert into public.notifications (user_id, actor_id, type, reference_id, metadata)
  select ids.invitee_id, creator_id, 'mate_challenge_invite', new_challenge_id,
    public.mate_challenge_notification_metadata(new_challenge_id)
  from unnest(invitee_ids) as ids(invitee_id);

  return new_challenge_id;
end;
$$;

revoke execute on function public.insert_mate_challenge(uuid, uuid[], text, timestamp with time zone, timestamp with time zone, text, text, text, uuid) from public, anon, authenticated;

create or replace function public.create_mate_challenge(
  invitee_ids uuid[],
  length_kind text,
  start_day date default null,
  end_day date default null,
  challenge_title text default null,
  challenge_stakes text default null,
  challenge_visibility text default 'private'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  viewer_id uuid := auth.uid();
  invitees uuid[];
  window_row record;
  clean_title text := nullif(btrim(coalesce(challenge_title, '')), '');
  clean_stakes text := nullif(btrim(coalesce(challenge_stakes, '')), '');
begin
  if viewer_id is null then
    raise exception 'Sign in to challenge your mates.';
  end if;

  select array_agg(distinct ids.invitee_id)
  into invitees
  from unnest(coalesce(invitee_ids, array[]::uuid[])) as ids(invitee_id)
  where ids.invitee_id is not null
    and ids.invitee_id <> viewer_id;

  if invitees is null then
    raise exception 'Pick at least one mate to challenge.';
  end if;
  if cardinality(invitees) > 9 then
    raise exception 'Challenges hold up to 10 people.';
  end if;
  if challenge_visibility is null or challenge_visibility not in ('private', 'mates') then
    raise exception 'Choose who can see the challenge.';
  end if;
  if char_length(clean_title) > 40 then
    raise exception 'Keep the name to 40 characters.';
  end if;
  if char_length(clean_stakes) > 80 then
    raise exception 'Keep the stakes to 80 characters.';
  end if;

  select * into window_row
  from public.mate_challenge_window(length_kind, start_day, end_day, now());

  perform public.assert_mate_challenge_invitees(viewer_id, invitees);

  return public.insert_mate_challenge(
    viewer_id,
    invitees,
    length_kind,
    window_row.window_start,
    window_row.window_end,
    coalesce(clean_title, public.mate_challenge_default_title(length_kind, window_row.window_start, window_row.window_end)),
    clean_stakes,
    challenge_visibility,
    null
  );
end;
$$;

create or replace function public.invite_to_mate_challenge(target_challenge_id uuid, invitee_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  viewer_id uuid := auth.uid();
  target public.mate_challenges%rowtype;
  invitees uuid[];
  seats_taken integer;
begin
  if viewer_id is null then
    raise exception 'Sign in to challenge your mates.';
  end if;

  select * into target from public.mate_challenges where id = target_challenge_id for update;
  if target.id is null or target.created_by <> viewer_id then
    raise exception 'Only the person who made this challenge can invite.';
  end if;
  if target.cancelled_at is not null then
    raise exception 'This challenge was called off.';
  end if;
  if target.ends_at <= now() then
    raise exception 'This challenge has ended.';
  end if;

  select array_agg(distinct ids.invitee_id)
  into invitees
  from unnest(coalesce(invitee_ids, array[]::uuid[])) as ids(invitee_id)
  where ids.invitee_id is not null
    and ids.invitee_id <> viewer_id
    and not exists (
      select 1
      from public.mate_challenge_members as member
      where member.challenge_id = target.id
        and member.user_id = ids.invitee_id
        and member.status in ('invited', 'in')
    );

  if invitees is null then
    return;
  end if;

  select count(*) into seats_taken
  from public.mate_challenge_members as member
  where member.challenge_id = target.id
    and member.status in ('invited', 'in');

  if seats_taken + cardinality(invitees) > 10 then
    raise exception 'Challenges hold up to 10 people.';
  end if;

  perform public.assert_mate_challenge_invitees(viewer_id, invitees);

  insert into public.mate_challenge_members (challenge_id, user_id, status, invited_at, responded_at)
  select target.id, ids.invitee_id, 'invited', now(), null
  from unnest(invitees) as ids(invitee_id)
  on conflict (challenge_id, user_id) do update
    set status = 'invited', invited_at = now(), responded_at = null;

  insert into public.notifications (user_id, actor_id, type, reference_id, metadata)
  select ids.invitee_id, viewer_id, 'mate_challenge_invite', target.id,
    public.mate_challenge_notification_metadata(target.id)
  from unnest(invitees) as ids(invitee_id);
end;
$$;

create or replace function public.respond_to_mate_challenge(target_challenge_id uuid, response text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  viewer_id uuid := auth.uid();
  target public.mate_challenges%rowtype;
begin
  if viewer_id is null then
    raise exception 'Sign in to answer challenges.';
  end if;
  if response is null or response not in ('in', 'declined') then
    raise exception 'Answer with game on or not tonight.';
  end if;

  select * into target from public.mate_challenges where id = target_challenge_id;
  if target.id is null then
    raise exception 'There is no invite to answer.';
  end if;
  if target.cancelled_at is not null then
    raise exception 'This challenge was called off.';
  end if;
  if target.ends_at <= now() then
    raise exception 'This challenge has ended.';
  end if;

  update public.mate_challenge_members as member
  set status = response, responded_at = now()
  where member.challenge_id = target.id
    and member.user_id = viewer_id
    and member.status = 'invited';

  if not found then
    raise exception 'There is no invite to answer. It may have been answered already.';
  end if;

  insert into public.notifications (user_id, actor_id, type, reference_id, metadata)
  values (
    target.created_by,
    viewer_id,
    'mate_challenge_response',
    target.id,
    public.mate_challenge_notification_metadata(target.id) || jsonb_build_object('response', response)
  );

  return response;
end;
$$;

create or replace function public.leave_mate_challenge(target_challenge_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  viewer_id uuid := auth.uid();
  target public.mate_challenges%rowtype;
begin
  if viewer_id is null then
    raise exception 'Sign in to leave a challenge.';
  end if;

  select * into target from public.mate_challenges where id = target_challenge_id;
  if target.id is null then
    raise exception 'You are not in this challenge.';
  end if;
  if target.created_by = viewer_id then
    raise exception 'You made this challenge, so call it off instead of leaving.';
  end if;
  if target.cancelled_at is not null or target.ends_at <= now() then
    raise exception 'This challenge has ended.';
  end if;

  update public.mate_challenge_members as member
  set status = 'left', responded_at = now()
  where member.challenge_id = target.id
    and member.user_id = viewer_id
    and member.status = 'in';

  if not found then
    raise exception 'You are not in this challenge.';
  end if;
end;
$$;

create or replace function public.cancel_mate_challenge(target_challenge_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  viewer_id uuid := auth.uid();
  target public.mate_challenges%rowtype;
begin
  if viewer_id is null then
    raise exception 'Sign in to call off a challenge.';
  end if;

  select * into target from public.mate_challenges where id = target_challenge_id for update;
  if target.id is null or target.created_by <> viewer_id then
    raise exception 'Only the person who made this challenge can call it off.';
  end if;
  if target.cancelled_at is not null then
    return;
  end if;
  if target.ends_at <= now() then
    raise exception 'This challenge has ended.';
  end if;

  update public.mate_challenges set cancelled_at = now() where id = target.id;

  insert into public.notifications (user_id, actor_id, type, reference_id, metadata)
  select member.user_id, viewer_id, 'mate_challenge_cancelled', target.id,
    public.mate_challenge_notification_metadata(target.id)
  from public.mate_challenge_members as member
  where member.challenge_id = target.id
    and member.status = 'in'
    and member.user_id <> viewer_id;
end;
$$;

-- Same people, same length, starting now. Whoever asks becomes the creator.
create or replace function public.rematch_mate_challenge(target_challenge_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  viewer_id uuid := auth.uid();
  target public.mate_challenges%rowtype;
  invitees uuid[];
  window_row record;
  span_days integer;
  next_title text;
begin
  if viewer_id is null then
    raise exception 'Sign in to challenge your mates.';
  end if;

  select * into target from public.mate_challenges where id = target_challenge_id;
  if target.id is null or not exists (
    select 1
    from public.mate_challenge_members as member
    where member.challenge_id = target.id
      and member.user_id = viewer_id
      and member.status = 'in'
  ) then
    raise exception 'Only people who were in this challenge can ask for a rematch.';
  end if;
  if target.cancelled_at is not null or target.ends_at > now() then
    raise exception 'You can ask for a rematch once the challenge is over.';
  end if;

  -- Everyone else who was in and is still a mutual mate.
  select array_agg(member.user_id order by member.user_id)
  into invitees
  from public.mate_challenge_members as member
  where member.challenge_id = target.id
    and member.status = 'in'
    and member.user_id <> viewer_id
    and exists (select 1 from public.follows where follows.follower_id = viewer_id and follows.following_id = member.user_id)
    and exists (select 1 from public.follows where follows.follower_id = member.user_id and follows.following_id = viewer_id);

  if invitees is null then
    raise exception 'Nobody from that challenge is a mate of yours any more.';
  end if;

  if target.length_kind = 'custom' then
    span_days := greatest(
      public.beerva_drinking_day(target.ends_at) - public.beerva_drinking_day(target.starts_at),
      1
    );
    select * into window_row
    from public.mate_challenge_window(
      'custom',
      public.beerva_drinking_day(now()),
      public.beerva_drinking_day(now()) + span_days - 1,
      now()
    );
  else
    select * into window_row
    from public.mate_challenge_window(target.length_kind, null, null, now());
  end if;

  -- A name the creator chose carries over; a default name is made afresh.
  next_title := case
    when target.title = public.mate_challenge_default_title(target.length_kind, target.starts_at, target.ends_at)
      then public.mate_challenge_default_title(target.length_kind, window_row.window_start, window_row.window_end)
    else target.title
  end;

  return public.insert_mate_challenge(
    viewer_id,
    invitees,
    target.length_kind,
    window_row.window_start,
    window_row.window_end,
    next_title,
    target.stakes,
    target.visibility,
    target.id
  );
end;
$$;

revoke execute on function public.create_mate_challenge(uuid[], text, date, date, text, text, text) from public, anon;
grant execute on function public.create_mate_challenge(uuid[], text, date, date, text, text, text) to authenticated;
revoke execute on function public.invite_to_mate_challenge(uuid, uuid[]) from public, anon;
grant execute on function public.invite_to_mate_challenge(uuid, uuid[]) to authenticated;
revoke execute on function public.respond_to_mate_challenge(uuid, text) from public, anon;
grant execute on function public.respond_to_mate_challenge(uuid, text) to authenticated;
revoke execute on function public.leave_mate_challenge(uuid) from public, anon;
grant execute on function public.leave_mate_challenge(uuid) to authenticated;
revoke execute on function public.cancel_mate_challenge(uuid) from public, anon;
grant execute on function public.cancel_mate_challenge(uuid) to authenticated;
revoke execute on function public.rematch_mate_challenge(uuid) from public, anon;
grant execute on function public.rematch_mate_challenge(uuid) to authenticated;

comment on table public.mate_challenges is
  'Challenges between mutual mates: most alcohol units in a window. Invite-only; private or watchable by followers of anyone in it.';

notify pgrst, 'reload schema';
