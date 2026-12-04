-- Cheers on comments.
--
-- Anyone signed in can cheer someone else's comment on a night or a pub crawl
-- they can see. The comment's author gets a notification for every cheer, but
-- only a comment's first cheer ever sends a push: the comment remembers it in
-- cheer_push_sent_at, and send-push skips comment_cheer notifications whose
-- metadata.push is not true. Taking a cheer back, or deleting the comment or
-- its post, removes the notification again.
--
-- Nobody writes to the cheer tables directly; toggle_comment_cheer checks the
-- rules and makes every change.

create table if not exists public.session_comment_cheers (
  comment_id uuid not null references public.session_comments(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamp with time zone not null default now(),
  primary key (comment_id, user_id)
);

create table if not exists public.pub_crawl_comment_cheers (
  comment_id uuid not null references public.pub_crawl_comments(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamp with time zone not null default now(),
  primary key (comment_id, user_id)
);

create index if not exists session_comment_cheers_user_id_idx
  on public.session_comment_cheers(user_id);

create index if not exists pub_crawl_comment_cheers_user_id_idx
  on public.pub_crawl_comment_cheers(user_id);

alter table public.session_comment_cheers enable row level security;
alter table public.pub_crawl_comment_cheers enable row level security;

drop policy if exists "Comment cheers are viewable by signed-in users" on public.session_comment_cheers;
create policy "Comment cheers are viewable by signed-in users"
  on public.session_comment_cheers
  for select
  to authenticated
  using (true);

drop policy if exists "Comment cheers are viewable by signed-in users" on public.pub_crawl_comment_cheers;
create policy "Comment cheers are viewable by signed-in users"
  on public.pub_crawl_comment_cheers
  for select
  to authenticated
  using (true);

revoke all on table public.session_comment_cheers from anon;
revoke all on table public.pub_crawl_comment_cheers from anon;

-- Set when a comment's first cheer pushes. It stays set, so no later cheer
-- pushes, not even one taken back and given again. Setting it also moves the
-- comment's updated_at, which the app does not show.
alter table public.session_comments
  add column if not exists cheer_push_sent_at timestamp with time zone;

alter table public.pub_crawl_comments
  add column if not exists cheer_push_sent_at timestamp with time zone;

-- Finds the notification to remove when a cheer goes.
create index if not exists notifications_comment_cheer_idx
  on public.notifications ((metadata->>'comment_id'))
  where type = 'comment_cheer';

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
      'mate_challenge_result',
      'wrapped',
      'comment_cheer'
    ));
end;
$$;

-- Cheers a comment, or takes the cheer back if the caller already cheered it.
-- comment_kind is 'session' or 'pub_crawl'. Returns { cheered, cheers_count }.
create or replace function public.toggle_comment_cheer(comment_kind text, target_comment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  requesting_user_id uuid := auth.uid();
  comment_author_id uuid;
  comment_body text;
  target_post_id uuid;
  push_sent_at timestamp with time zone;
  removed_count integer;
  sends_push boolean := false;
  excerpt text;
  cheers_total integer;
begin
  if requesting_user_id is null then
    raise exception 'Not logged in';
  end if;

  if comment_kind is null or comment_kind not in ('session', 'pub_crawl') then
    raise exception 'Unknown comment kind';
  end if;

  -- The comment, if the caller can see its post. Locked, so two first
  -- cheers at the same moment cannot both push.
  if comment_kind = 'session' then
    select comments.user_id, comments.body, comments.session_id, comments.cheer_push_sent_at
    into comment_author_id, comment_body, target_post_id, push_sent_at
    from public.session_comments comments
    join public.sessions posts on posts.id = comments.session_id
    where comments.id = target_comment_id
      and (posts.status = 'published' or posts.user_id = requesting_user_id)
    for update of comments;
  else
    select comments.user_id, comments.body, comments.pub_crawl_id, comments.cheer_push_sent_at
    into comment_author_id, comment_body, target_post_id, push_sent_at
    from public.pub_crawl_comments comments
    join public.pub_crawls posts on posts.id = comments.pub_crawl_id
    where comments.id = target_comment_id
      and (posts.status = 'published' or posts.user_id = requesting_user_id)
    for update of comments;
  end if;

  if comment_author_id is null then
    raise exception 'Comment not found';
  end if;

  if comment_author_id = requesting_user_id then
    raise exception 'You can''t cheer your own comment';
  end if;

  -- Taking a cheer back. The delete trigger removes its notification.
  if comment_kind = 'session' then
    delete from public.session_comment_cheers
    where session_comment_cheers.comment_id = target_comment_id
      and session_comment_cheers.user_id = requesting_user_id;
    get diagnostics removed_count = row_count;
  else
    delete from public.pub_crawl_comment_cheers
    where pub_crawl_comment_cheers.comment_id = target_comment_id
      and pub_crawl_comment_cheers.user_id = requesting_user_id;
    get diagnostics removed_count = row_count;
  end if;

  if removed_count = 0 then
    if comment_kind = 'session' then
      insert into public.session_comment_cheers (comment_id, user_id)
      values (target_comment_id, requesting_user_id);
      if push_sent_at is null then
        update public.session_comments
        set cheer_push_sent_at = now()
        where id = target_comment_id;
        sends_push := true;
      end if;
    else
      insert into public.pub_crawl_comment_cheers (comment_id, user_id)
      values (target_comment_id, requesting_user_id);
      if push_sent_at is null then
        update public.pub_crawl_comments
        set cheer_push_sent_at = now()
        where id = target_comment_id;
        sends_push := true;
      end if;
    end if;

    -- The first 60 characters, whitespace collapsed, with "…" when cut.
    excerpt := btrim(regexp_replace(comment_body, '\s+', ' ', 'g'));
    if char_length(excerpt) > 60 then
      excerpt := rtrim(left(excerpt, 60)) || '…';
    end if;

    insert into public.notifications (user_id, actor_id, type, reference_id, metadata)
    values (
      comment_author_id,
      requesting_user_id,
      'comment_cheer',
      target_post_id,
      jsonb_build_object(
        'target_type', comment_kind,
        'comment_id', target_comment_id,
        'comment_excerpt', excerpt,
        'push', sends_push
      )
    );
  end if;

  if comment_kind = 'session' then
    select count(*)::integer into cheers_total
    from public.session_comment_cheers
    where session_comment_cheers.comment_id = target_comment_id;
  else
    select count(*)::integer into cheers_total
    from public.pub_crawl_comment_cheers
    where pub_crawl_comment_cheers.comment_id = target_comment_id;
  end if;

  return jsonb_build_object('cheered', removed_count = 0, 'cheers_count', cheers_total);
end;
$$;

-- Counts and "cheered by me" for the comments of one open list. Comments
-- without cheers are left out; the app reads them as 0. Only comments the
-- caller can see are counted, like the comments themselves.
create or replace function public.get_comment_cheers(comment_kind text, comment_ids uuid[])
returns table (comment_id uuid, cheers_count integer, has_cheered boolean)
language sql
stable
security definer
set search_path = public
as $$
  select cheers.comment_id, count(*)::integer, coalesce(bool_or(cheers.user_id = auth.uid()), false)
  from public.session_comment_cheers cheers
  join public.session_comments comments on comments.id = cheers.comment_id
  join public.sessions posts on posts.id = comments.session_id
  where get_comment_cheers.comment_kind = 'session'
    and cheers.comment_id = any(get_comment_cheers.comment_ids)
    and (posts.status = 'published' or posts.user_id = auth.uid() or comments.user_id = auth.uid())
  group by cheers.comment_id
  union all
  select cheers.comment_id, count(*)::integer, coalesce(bool_or(cheers.user_id = auth.uid()), false)
  from public.pub_crawl_comment_cheers cheers
  join public.pub_crawl_comments comments on comments.id = cheers.comment_id
  join public.pub_crawls posts on posts.id = comments.pub_crawl_id
  where get_comment_cheers.comment_kind = 'pub_crawl'
    and cheers.comment_id = any(get_comment_cheers.comment_ids)
    and (posts.status = 'published' or posts.user_id = auth.uid() or comments.user_id = auth.uid())
  group by cheers.comment_id
$$;

-- When a cheer goes (taken back, or its comment or post deleted), so does its
-- notification. Runs as its owner: the person deleting a comment may not
-- otherwise delete other people's notifications.
create or replace function public.remove_comment_cheer_notification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.notifications
  where type = 'comment_cheer'
    and actor_id = old.user_id
    and metadata->>'comment_id' = old.comment_id::text;
  return old;
end;
$$;

drop trigger if exists session_comment_cheers_remove_notification on public.session_comment_cheers;
create trigger session_comment_cheers_remove_notification
  after delete on public.session_comment_cheers
  for each row
  execute function public.remove_comment_cheer_notification();

drop trigger if exists pub_crawl_comment_cheers_remove_notification on public.pub_crawl_comment_cheers;
create trigger pub_crawl_comment_cheers_remove_notification
  after delete on public.pub_crawl_comment_cheers
  for each row
  execute function public.remove_comment_cheer_notification();

revoke execute on function public.toggle_comment_cheer(text, uuid) from public, anon;
grant execute on function public.toggle_comment_cheer(text, uuid) to authenticated;
revoke execute on function public.get_comment_cheers(text, uuid[]) from public, anon;
grant execute on function public.get_comment_cheers(text, uuid[]) to authenticated;

comment on table public.session_comment_cheers is 'One cheer per user per comment on a night.';
comment on table public.pub_crawl_comment_cheers is 'One cheer per user per comment on a pub crawl.';
