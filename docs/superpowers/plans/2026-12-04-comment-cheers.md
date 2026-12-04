# Cheers on Comments Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** People can cheer other people's comments on nights and pub crawls. The comment's author is notified of every cheer in Notifications, but gets at most one push per comment.

**Architecture:**
- **Database:** one migration adds two cheer tables (one per comment table) that nobody writes to directly.
  - `toggle_comment_cheer` adds or removes a cheer, creates the notification, and decides whether it pushes.
  - `get_comment_cheers` reads counts.
  - A delete trigger removes notifications when cheers go.
- **App:** a hook loads and toggles cheers for whichever comment list is open, and one button component renders them in both lists.
- **Push sender:** `send-push` skips the push unless the stored notification says `push: true`.

**Tech Stack:**
- Supabase Postgres (plpgsql, RLS) and a Deno edge function (`send-push`)
- Expo React Native 0.81 with react-native-web 0.21
- Tests: plain Node scripts with `node:assert`, PGlite for SQL, and Playwright against the built PWA

**Spec:** `docs/superpowers/specs/2026-12-04-comment-cheers-design.md`

---

## Ground rules for whoever runs this

- **Git:**
  - Work on branch `ccr-0031fbe7-33j07b`. Never push to master without the user saying so.
  - End every commit message with these two lines:
    ```
    Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
    Claude-Session: https://claude.ai/code/session_01A8tAoVcVcRiWBqkMMSTcLa
    ```
- **Tests:**
  - Unit tests are plain scripts: `node scripts/<name>.test.js`. They print `ok` lines and exit 0, and any failed `assert` exits non-zero.
  - SQL checks need PGlite, which is not a dependency.
    - If `/tmp/claude-0/-home-user-Beerva/3e57c68b-5628-5b66-b46d-d9fb0d760e28/scratchpad/pg/node_modules/@electric-sql/pglite` exists, link it in: `mkdir -p node_modules/@electric-sql && ln -sfn <that path> node_modules/@electric-sql/pglite`.
    - Otherwise run `npm i --no-save @electric-sql/pglite` once.
    - Then run `node scripts/sql/<name>.check.mjs`.
- **Browser checks:**
  - They run against the built PWA: `npx expo export --platform web` (writes `dist/`), then `node scripts/qa/checkNavigation.js` and `node scripts/qa/auditScreens.js --strict`.
  - Playwright and Chromium are pre-installed. Do not run `playwright install`.
- **Type check:** `npx tsc --noEmit`.

## File map

| File | Status | Responsibility |
| --- | --- | --- |
| `supabase/migrations/20261204120000_add_comment_cheers.sql` | new | Cheer tables, the push marker on comments, the notification type, `toggle_comment_cheer`, `get_comment_cheers`, and the clean-up trigger |
| `scripts/sql/commentCheers.check.mjs` | new | The migration on PGlite: rules, notifications, the one push, and clean-up |
| `supabase/functions/_shared/commentCheerCopy.ts` | new | The words for a comment cheer, shared by `send-push` and the app |
| `src/lib/commentCheers.ts` | new | Pure state helpers and button labels |
| `scripts/commentCheers.test.js` | new | Unit tests and source checks |
| `src/lib/commentCheersApi.ts` | new | The two Supabase calls |
| `src/lib/useCommentCheers.ts` | new | Loads and toggles cheers for one open comment list |
| `src/components/CommentCheersButton.tsx` | new | The 🍺 button, or the plain count on your own comment |
| `supabase/functions/send-push/index.ts` | modify | Skips the push unless `push` is true; adds the words and the link |
| `src/lib/notificationMessages.ts` | modify | In-app text for `comment_cheer` |
| `src/screens/NotificationsScreen.tsx` | modify | Type, icon, and opening the post |
| `src/screens/PostDetailScreen.tsx` | modify | Cheer buttons on the post page's comments |
| `src/screens/FeedScreen.tsx` | modify | Cheer buttons in the feed's comment sheet |
| `scripts/qa/fixtures.js` | modify | Comments on the post page and their cheers |
| `scripts/qa/checkNavigation.js` | modify | Cheer state per browser, and flow 38 |
| `package.json` | modify | `test:comment-cheers` |

---

### Task 1: Database

**Files:**
- Create: `scripts/sql/commentCheers.check.mjs`
- Create: `supabase/migrations/20261204120000_add_comment_cheers.sql`

- [ ] **Step 1: Write the failing SQL check**

Create `scripts/sql/commentCheers.check.mjs`:

```js
// Cheers on comments on a real Postgres engine (PGlite): who may cheer what,
// the notification for every cheer, one push per comment, and the clean-up
// when a cheer is taken back or a comment or its post is deleted.
//
// PGlite is not a project dependency. Run it with:
//   npm i --no-save @electric-sql/pglite && node scripts/sql/commentCheers.check.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

let PGlite;
try {
  ({ PGlite } = await import('@electric-sql/pglite'));
} catch {
  console.error('PGlite is not installed. Run: npm i --no-save @electric-sql/pglite');
  process.exit(1);
}

const repo = process.argv[2] || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const MIGRATION = '20261204120000_add_comment_cheers.sql';

// Just enough of the real schema. Notifications have row-level security with
// no policies, like the real table for other people's rows, so the clean-up
// trigger only works if its function runs as its owner.
const db = new PGlite();
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin;
  create schema auth;
  grant usage on schema auth to anon, authenticated, service_role;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  grant execute on function auth.uid() to anon, authenticated;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  create table public.sessions (id uuid primary key default gen_random_uuid(), user_id uuid, status text);
  create table public.pub_crawls (id uuid primary key default gen_random_uuid(), user_id uuid, status text);
  create table public.session_comments (
    id uuid primary key default gen_random_uuid(),
    session_id uuid not null references public.sessions(id) on delete cascade,
    user_id uuid not null, body text not null,
    created_at timestamptz default now(), updated_at timestamptz default now()
  );
  create table public.pub_crawl_comments (
    id uuid primary key default gen_random_uuid(),
    pub_crawl_id uuid not null references public.pub_crawls(id) on delete cascade,
    user_id uuid not null, body text not null,
    created_at timestamptz default now(), updated_at timestamptz default now()
  );
  create table public.notifications (
    id uuid primary key default gen_random_uuid(), user_id uuid, actor_id uuid, type text, reference_id uuid,
    metadata jsonb, read boolean default false, created_at timestamptz default clock_timestamp(),
    constraint notifications_type_check check (type in ('cheer', 'comment'))
  );
  alter table public.notifications enable row level security;
`);
await db.exec(fs.readFileSync(path.join(repo, 'supabase/migrations', MIGRATION), 'utf8'));
console.log(`applied ${MIGRATION}`);

const names = ['me', 'mads', 'sofie', 'stranger'];
const U = Object.fromEntries(names.map((name, index) => [name, `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`]));
const nameOf = (id) => Object.keys(U).find((name) => U[name] === id);
for (const id of Object.values(U)) await db.query('insert into auth.users values ($1)', [id]);

const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
const NIGHT = (await one(`insert into public.sessions (user_id, status) values ($1, 'published') returning id`, [U.mads])).id;
const DRAFT = (await one(`insert into public.sessions (user_id, status) values ($1, 'active') returning id`, [U.mads])).id;
const CRAWL = (await one(`insert into public.pub_crawls (user_id, status) values ($1, 'published') returning id`, [U.sofie])).id;
const comment = async (table, postColumn, postId, who, body) => (await one(
  `insert into public.${table} (${postColumn}, user_id, body) values ($1, $2, $3) returning id`,
  [postId, U[who], body]
)).id;
// 71 characters once the spaces are collapsed, so it is cut.
const LONG = await comment('session_comments', 'session_id', NIGHT, 'sofie', '  Skål   til alle,\n vi ses på Kroen i aften, og så tager vi en mere bagefter  ');
const MINE = await comment('session_comments', 'session_id', NIGHT, 'me', 'On my way');
// On a night that is not published: only its owner, mads, sees it.
const HIDDEN = await comment('session_comments', 'session_id', DRAFT, 'sofie', 'Still going?');
// Exactly 60 characters, so it is not cut.
const ON_CRAWL = await comment('pub_crawl_comments', 'pub_crawl_id', CRAWL, 'me', 'Best crawl of the year. Ølbaren at the end was a great call!');

const as = async (who) => {
  await db.exec('reset role');
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [who ? U[who] : '']);
  await db.exec('set role authenticated');
};
const call = async (who, sql, params = []) => {
  await as(who);
  try {
    return (await db.query(sql, params)).rows;
  } finally {
    await db.exec('reset role');
  }
};
const toggle = async (who, kind, id) => (await call(who, 'select public.toggle_comment_cheer($1, $2) as r', [kind, id]))[0].r;
const cheerNotes = async (commentId) => (await db.query(
  `select user_id, actor_id, reference_id, metadata from public.notifications
   where type = 'comment_cheer' and metadata->>'comment_id' = $1 order by created_at`,
  [commentId]
)).rows.map((row) => ({ to: nameOf(row.user_id), from: nameOf(row.actor_id), post: row.reference_id, ...row.metadata }));
const counts = async (who, kind, ids) => (await call(
  who,
  'select * from public.get_comment_cheers($1, $2::uuid[]) order by comment_id',
  [kind, ids]
)).map((row) => [row.comment_id, row.cheers_count, row.has_cheered]);

// --- The first cheer on a comment: a notification that pushes.
assert.deepEqual(await toggle('me', 'session', LONG), { cheered: true, cheers_count: 1 });
assert.deepEqual(await cheerNotes(LONG), [{
  to: 'sofie', from: 'me', post: NIGHT, target_type: 'session', comment_id: LONG,
  comment_excerpt: 'Skål til alle, vi ses på Kroen i aften, og så tager vi en me…', push: true,
}]);
console.log('ok  the first cheer tells the author, with a short excerpt, and pushes');

// --- Later cheers: in Notifications, but no push.
assert.deepEqual(await toggle('mads', 'session', LONG), { cheered: true, cheers_count: 2 });
assert.deepEqual((await cheerNotes(LONG)).map((note) => [note.from, note.push]), [['me', true], ['mads', false]]);
console.log('ok  a later cheer is in Notifications but does not push');

// --- Taking it back removes the notification; cheering again does not push again.
assert.deepEqual(await toggle('me', 'session', LONG), { cheered: false, cheers_count: 1 });
assert.deepEqual((await cheerNotes(LONG)).map((note) => note.from), ['mads']);
assert.deepEqual(await toggle('me', 'session', LONG), { cheered: true, cheers_count: 2 });
assert.deepEqual((await cheerNotes(LONG)).map((note) => [note.from, note.push]), [['mads', false], ['me', false]]);
console.log('ok  taking a cheer back removes its notification; cheering again does not push again');

// --- Pub crawl comments work the same, and 60 characters are not cut.
assert.deepEqual(await toggle('sofie', 'pub_crawl', ON_CRAWL), { cheered: true, cheers_count: 1 });
assert.deepEqual(await cheerNotes(ON_CRAWL), [{
  to: 'me', from: 'sofie', post: CRAWL, target_type: 'pub_crawl', comment_id: ON_CRAWL,
  comment_excerpt: 'Best crawl of the year. Ølbaren at the end was a great call!', push: true,
}]);
console.log('ok  pub crawl comments work the same, and 60 characters are not cut');

// --- Refusals.
await assert.rejects(toggle('me', 'session', MINE), /You can't cheer your own comment/);
await assert.rejects(toggle('me', 'session', HIDDEN), /Comment not found/);
await assert.rejects(toggle('me', 'session', U.stranger), /Comment not found/, 'an id that is no comment');
await assert.rejects(toggle('me', 'pub_crawl', LONG), /Comment not found/, 'the kind must match the comment');
await assert.rejects(toggle('me', 'photo', LONG), /Unknown comment kind/);
await assert.rejects(toggle('me', null, LONG), /Unknown comment kind/);
await assert.rejects(toggle(null, 'session', LONG), /Not logged in/);
assert.deepEqual(await toggle('mads', 'session', HIDDEN), { cheered: true, cheers_count: 1 }, 'the owner of an unpublished night sees its comments');
console.log('ok  refused: your own comment, posts you cannot see, unknown kinds, signed out');

// --- Reading counts.
assert.deepEqual(await counts('me', 'session', [LONG, MINE]), [[LONG, 2, true]]);
assert.deepEqual(await counts('stranger', 'session', [LONG, MINE]), [[LONG, 2, false]]);
assert.deepEqual(await counts('me', 'session', [HIDDEN]), [], 'comments on posts you cannot see are not counted');
assert.deepEqual(await counts('mads', 'session', [HIDDEN]), [[HIDDEN, 1, true]]);
assert.deepEqual(await counts('me', 'pub_crawl', [ON_CRAWL, LONG]), [[ON_CRAWL, 1, false]]);
console.log('ok  counts and "cheered by me", only for comments you can see');

// --- Nobody writes to the cheer tables directly.
await as('me');
await assert.rejects(
  db.query('insert into public.session_comment_cheers (comment_id, user_id) values ($1, $2)', [LONG, U.me]),
  /row-level security/
);
assert.deepEqual((await db.query('delete from public.session_comment_cheers where comment_id = $1 returning user_id', [LONG])).rows, []);
await db.exec('reset role');
await db.exec('set role anon');
await assert.rejects(db.query('select public.toggle_comment_cheer($1, $2)', ['session', LONG]), /permission denied/);
await assert.rejects(db.query('select * from public.get_comment_cheers($1, $2::uuid[])', ['session', [LONG]]), /permission denied/);
await assert.rejects(db.query('select * from public.session_comment_cheers'), /permission denied/);
await db.exec('reset role');
console.log('ok  cheers change only through the function; signed-out users reach nothing');

// --- Deleting a comment or its post cleans up, even when its author deletes it.
await call('sofie', 'delete from public.session_comments where id = $1', [LONG]);
assert.equal((await one('select count(*)::int as n from public.session_comment_cheers where comment_id = $1', [LONG])).n, 0);
assert.deepEqual(await cheerNotes(LONG), []);
await call('sofie', 'delete from public.pub_crawls where id = $1', [CRAWL]);
assert.deepEqual(await cheerNotes(ON_CRAWL), []);
assert.deepEqual((await cheerNotes(HIDDEN)).map((note) => note.from), ['mads'], 'other comments keep theirs');
console.log('ok  deleting a comment or its post removes its cheers and their notifications');

// --- The type list keeps every older type.
await db.query(`insert into public.notifications (user_id, actor_id, type) values ($1, $2, 'mate_challenge_result')`, [U.me, U.mads]);
console.log('ok  older notification types are still allowed');

console.log('\ncomment cheer checks passed');
```

- [ ] **Step 2: Run it and watch it fail**

Run: `node scripts/sql/commentCheers.check.mjs` (with PGlite available, see the ground rules)
Expected: it fails with `ENOENT: no such file or directory` for `20261204120000_add_comment_cheers.sql`.

- [ ] **Step 3: Write the migration**

Create `supabase/migrations/20261204120000_add_comment_cheers.sql`:

```sql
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
```

- [ ] **Step 4: Run the check and watch it pass**

Run: `node scripts/sql/commentCheers.check.mjs`
Expected: nine `ok` lines, then `comment cheer checks passed`.

If the "author deletes" step fails because notifications are left over, check that `remove_comment_cheer_notification` is `security definer`.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/20261204120000_add_comment_cheers.sql scripts/sql/commentCheers.check.mjs
git commit -m "feat(comment-cheers): cheer tables, toggle and counts, one push per comment

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoVcVcRiWBqkMMSTcLa"
```

---

### Task 2: Words and state helpers

**Files:**
- Create: `supabase/functions/_shared/commentCheerCopy.ts`
- Create: `src/lib/commentCheers.ts`
- Create: `scripts/commentCheers.test.js`
- Modify: `package.json` (scripts)

- [ ] **Step 1: Write the failing unit test**

Create `scripts/commentCheers.test.js`:

```js
// Cheers on comments: the words in pushes and in Notifications, the button's
// labels, the instant toggle, and that every piece is wired in.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');

require.extensions['.ts'] = (module, filename) => {
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { esModuleInterop: true, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    fileName: filename,
  });
  module._compile(outputText, filename);
};

const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const copy = require(path.join(root, 'supabase/functions/_shared/commentCheerCopy.ts'));
const cheers = require(path.join(root, 'src/lib/commentCheers.ts'));

// 1. Words. The database cuts the excerpt; the words show it as it is.
assert.equal(copy.getCommentCheerAction({ comment_excerpt: 'Skål til alle…' }), 'cheered your comment: "Skål til alle…"');
assert.equal(copy.getCommentCheerAction({ comment_excerpt: '   ' }), 'cheered your comment.');
assert.equal(copy.getCommentCheerAction(null), 'cheered your comment.');
assert.deepEqual(
  copy.buildCommentCheerCopy('mads', { comment_excerpt: 'Save me a seat!' }),
  { title: 'Cheers on your comment', body: 'mads cheered your comment: "Save me a seat!"' }
);
assert.deepEqual(copy.buildCommentCheerCopy('mads', undefined), { title: 'Cheers on your comment', body: 'mads cheered your comment.' });
console.log('ok  push and Notifications words, with and without an excerpt');

// 2. Rows from the server.
const map = cheers.mapCommentCheerRows([
  { comment_id: 'a', cheers_count: 2, has_cheered: false },
  { comment_id: 'b', cheers_count: '1', has_cheered: true },
  { comment_id: null, cheers_count: 4, has_cheered: true },
]);
assert.equal(map.size, 2, 'a row without an id is skipped');
assert.deepEqual(cheers.getCommentCheerState(map, 'a'), { count: 2, cheered: false });
assert.deepEqual(cheers.getCommentCheerState(map, 'b'), { count: 1, cheered: true });
assert.deepEqual(cheers.getCommentCheerState(map, 'missing'), { count: 0, cheered: false });
assert.equal(cheers.mapCommentCheerRows(null).size, 0);
assert.deepEqual(cheers.mapCommentCheerResult({ cheered: true, cheers_count: 3 }), { cheered: true, cheersCount: 3 });
assert.deepEqual(cheers.mapCommentCheerResult(null), { cheered: false, cheersCount: 0 });
console.log('ok  counts from the server, with missing comments read as 0');

// 3. The instant toggle, and the server's answer.
const cheered = cheers.applyCommentCheerToggle(map, 'a');
assert.deepEqual(cheers.getCommentCheerState(cheered, 'a'), { count: 3, cheered: true });
assert.deepEqual(cheers.getCommentCheerState(map, 'a'), { count: 2, cheered: false }, 'the old map is untouched');
assert.deepEqual(
  cheers.getCommentCheerState(cheers.applyCommentCheerToggle(cheered, 'a'), 'a'),
  { count: 2, cheered: false },
  'toggling twice undoes it, which is how a failed save rolls back'
);
assert.deepEqual(cheers.getCommentCheerState(cheers.applyCommentCheerToggle(map, 'new'), 'new'), { count: 1, cheered: true });
const settled = cheers.setCommentCheerResult(cheered, 'a', { cheered: true, cheersCount: 5 });
assert.deepEqual(cheers.getCommentCheerState(settled, 'a'), { count: 5, cheered: true }, "the server's count wins");
console.log('ok  the instant toggle, its undo, and the server answer');

// 4. The button's labels.
assert.equal(cheers.getCommentCheerLabel('mads', { count: 0, cheered: false }), "Cheer mads's comment");
assert.equal(cheers.getCommentCheerLabel('mads', { count: 3, cheered: false }), "Cheer mads's comment, 3 cheers");
assert.equal(cheers.getCommentCheerLabel('mads', { count: 1, cheered: true }), "Take back cheers on mads's comment, 1 cheer");
assert.equal(cheers.formatCommentCheerCount(2), '2 cheers');
console.log('ok  button labels say what a tap does and how many cheers there are');

console.log('\ncomment cheers checks passed');
```

- [ ] **Step 2: Run it and watch it fail**

Run: `node scripts/commentCheers.test.js`
Expected: it fails with `Cannot find module '.../supabase/functions/_shared/commentCheerCopy.ts'`.

- [ ] **Step 3: Write the shared words**

Create `supabase/functions/_shared/commentCheerCopy.ts`:

```ts
// Words for a cheer on a comment, shared by the push sender (send-push) and
// the app's Notifications list. toggle_comment_cheer cuts the excerpt when it
// creates the notification, so it is shown here as it is.

export type CommentCheerMetadata = {
  comment_excerpt?: string | null;
};

export const COMMENT_CHEER_TITLE = 'Cheers on your comment';

// 'cheered your comment: "Skål til alle…"', or 'cheered your comment.'
// without an excerpt. Notifications shows it after the person's name.
export const getCommentCheerAction = (metadata?: CommentCheerMetadata | null) => {
  const excerpt = typeof metadata?.comment_excerpt === 'string' ? metadata.comment_excerpt.trim() : '';
  return excerpt ? `cheered your comment: "${excerpt}"` : 'cheered your comment.';
};

export const buildCommentCheerCopy = (actorName: string, metadata?: CommentCheerMetadata | null) => ({
  title: COMMENT_CHEER_TITLE,
  body: `${actorName} ${getCommentCheerAction(metadata)}`,
});
```

- [ ] **Step 4: Write the state helpers**

Create `src/lib/commentCheers.ts`:

```ts
// Cheers on comments: the state an open comment list holds, and the words the
// cheer button says. Pure, so it is tested without React or Supabase.

export type CommentKind = 'session' | 'pub_crawl';

export type CommentCheerState = {
  count: number;
  cheered: boolean;
};

export type CommentCheersMap = ReadonlyMap<string, CommentCheerState>;

export type CommentCheerRow = {
  comment_id: string | null;
  cheers_count: number | string | null;
  has_cheered: boolean | null;
};

export type CommentCheerResult = {
  cheered: boolean;
  cheersCount: number;
};

export const NO_COMMENT_CHEERS: CommentCheerState = { count: 0, cheered: false };

const toCount = (value: unknown) => {
  const count = Number(value);
  return Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
};

// get_comment_cheers leaves out comments without cheers; they read as 0.
export const mapCommentCheerRows = (rows: CommentCheerRow[] | null | undefined): CommentCheersMap => {
  const map = new Map<string, CommentCheerState>();
  (rows || []).forEach((row) => {
    if (!row?.comment_id) return;
    map.set(row.comment_id, { count: toCount(row.cheers_count), cheered: row.has_cheered === true });
  });
  return map;
};

// toggle_comment_cheer answers { cheered, cheers_count }.
export const mapCommentCheerResult = (value: unknown): CommentCheerResult => {
  const row = (value || {}) as { cheered?: unknown; cheers_count?: unknown };
  return { cheered: row.cheered === true, cheersCount: toCount(row.cheers_count) };
};

export const getCommentCheerState = (map: CommentCheersMap, commentId: string): CommentCheerState => (
  map.get(commentId) || NO_COMMENT_CHEERS
);

// The instant change when someone taps: flip "cheered" and move the count by
// one. Applying it twice gives back what was there, which is how a failed
// save is rolled back.
export const applyCommentCheerToggle = (map: CommentCheersMap, commentId: string): CommentCheersMap => {
  const current = getCommentCheerState(map, commentId);
  const next = new Map(map);
  next.set(commentId, {
    cheered: !current.cheered,
    count: Math.max(0, current.count + (current.cheered ? -1 : 1)),
  });
  return next;
};

// The server's answer wins: it counts everyone's cheers, not just ours.
export const setCommentCheerResult = (
  map: CommentCheersMap,
  commentId: string,
  result: CommentCheerResult
): CommentCheersMap => {
  const next = new Map(map);
  next.set(commentId, { cheered: result.cheered, count: result.cheersCount });
  return next;
};

export const formatCommentCheerCount = (count: number) => `${count} ${count === 1 ? 'cheer' : 'cheers'}`;

// "Cheer mads's comment, 3 cheers", or "Take back cheers on mads's comment,
// 1 cheer" once you have cheered.
export const getCommentCheerLabel = (authorName: string, state: CommentCheerState) => {
  const action = state.cheered
    ? `Take back cheers on ${authorName}'s comment`
    : `Cheer ${authorName}'s comment`;
  return state.count > 0 ? `${action}, ${formatCommentCheerCount(state.count)}` : action;
};
```

- [ ] **Step 5: Add the npm script**

In `package.json`, after the line `"test:photo-crop": "node scripts/photoCrop.test.js",` add:

```json
    "test:comment-cheers": "node scripts/commentCheers.test.js",
```

- [ ] **Step 6: Run the test and watch it pass**

Run: `npm run test:comment-cheers`
Expected: four `ok` lines, then `comment cheers checks passed`.

- [ ] **Step 7: Commit**

```bash
git add supabase/functions/_shared/commentCheerCopy.ts src/lib/commentCheers.ts scripts/commentCheers.test.js package.json
git commit -m "feat(comment-cheers): shared words and pure state helpers

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoVcVcRiWBqkMMSTcLa"
```

---

### Task 3: Push sender and the Notifications list

**Files:**
- Modify: `supabase/functions/send-push/index.ts`
- Modify: `src/lib/notificationMessages.ts`
- Modify: `src/screens/NotificationsScreen.tsx`
- Modify: `scripts/commentCheers.test.js`

- [ ] **Step 1: Add the failing checks**

In `scripts/commentCheers.test.js`, insert this block right before the final `console.log('\ncomment cheers checks passed');`:

```js
// 5. The push sender pushes only when the database says so, with the shared
// words and a link to the post. Notifications shows and opens it.
const sendPush = read('supabase/functions/send-push/index.ts');
assert.match(sendPush, /import \{ buildCommentCheerCopy, CommentCheerMetadata \} from '\.\.\/_shared\/commentCheerCopy\.ts';/);
assert.match(sendPush, /\| 'comment_cheer'/);
assert.match(sendPush, /record\.type === 'comment_cheer' && record\.metadata\?\.push !== true/);
assert.match(sendPush, /record\.type === 'comment_cheer'\) \{\s*const cheerCopy = buildCommentCheerCopy\(actorName, record\.metadata as CommentCheerMetadata \| undefined\);/);
assert.match(sendPush, /record\.type === 'mention' \|\| record\.type === 'comment_cheer'\) && record\.reference_id/);

// The screen words it with the shared copy, like the Friday nudge and the
// recap, so notificationMessages.ts stays free of imports.
const notificationsScreen = read('src/screens/NotificationsScreen.tsx');
assert.match(notificationsScreen, /import \{ getCommentCheerAction \} from '\.\.\/\.\.\/supabase\/functions\/_shared\/commentCheerCopy';/);
assert.match(notificationsScreen, /\{item\.type === 'comment_cheer' \? ` \$\{getCommentCheerAction\(item\.metadata\)\}` : getNotificationMessage\(item\)\}/);
assert.match(notificationsScreen, /\| 'comment_cheer';\ntype InviteStatus/);
assert.match(notificationsScreen, /item\.type === 'cheer' \|\| item\.type === 'comment_cheer'\) return <Beer/);
assert.match(notificationsScreen, /item\.type === 'mention' \|\| item\.type === 'comment_cheer' \|\| opensBuddyPost/);
console.log('ok  one push per comment, shared words, and Notifications opens the post');
```

- [ ] **Step 2: Run it and watch it fail**

Run: `npm run test:comment-cheers`
Expected: the first four sections pass, then the first new assertion fails (`The input did not match the regular expression ... commentCheerCopy`).

- [ ] **Step 3: Teach `send-push` about comment cheers**

In `supabase/functions/send-push/index.ts` make five edits.

(a) Below the line `import { buildMateChallengeCopy, MateChallengeMetadata } from '../_shared/mateChallengeCopy.ts';`, add:

```ts
import { buildCommentCheerCopy, CommentCheerMetadata } from '../_shared/commentCheerCopy.ts';
```

(b) In `type NotificationRow`, replace

```ts
    | 'mate_challenge_result';
```

with

```ts
    | 'mate_challenge_result'
    | 'comment_cheer';
```

(c) In the same type's `metadata`, replace

```ts
    seen_by?: number | string | null;
  } | null;
};
```

with

```ts
    seen_by?: number | string | null;
    comment_id?: string | null;
    comment_excerpt?: string | null;
    push?: boolean | null;
  } | null;
};
```

(d) Right after the existing block

```ts
  if (record.type === 'official_post' && record.metadata?.push_enabled !== true) {
    return new Response(JSON.stringify({ sent: 0, reason: 'push disabled' }), { status: 200 });
  }
```

add

```ts
  // Only a comment's first cheer pushes; toggle_comment_cheer marks it. The
  // record was re-read from the database above, so the stored flag decides.
  if (record.type === 'comment_cheer' && record.metadata?.push !== true) {
    return new Response(JSON.stringify({ sent: 0, reason: 'push disabled' }), { status: 200 });
  }
```

(e) Replace the line

```ts
  } else if (record.type.startsWith('mate_challenge_')) {
```

(the one in the words section, not the `&& record.reference_id` one in the link section) with

```ts
  } else if (record.type === 'comment_cheer') {
    const cheerCopy = buildCommentCheerCopy(actorName, record.metadata as CommentCheerMetadata | undefined);
    title = cheerCopy.title;
    bodyText = cheerCopy.body;
  } else if (record.type.startsWith('mate_challenge_')) {
```

Then replace

```ts
  } else if ((record.type === 'cheer' || record.type === 'comment' || record.type === 'mention') && record.reference_id) {
    // Deep-link straight to the post that was cheered, commented on, or mentioned the user.
```

with

```ts
  } else if ((record.type === 'cheer' || record.type === 'comment' || record.type === 'mention' || record.type === 'comment_cheer') && record.reference_id) {
    // Deep-link straight to the post that was cheered, commented on, mentioned
    // the user, or holds the comment that was cheered.
```

- [ ] **Step 4: Add the metadata fields**

`notificationMessages.ts` stays free of imports: `notifications.test.js`, `chugNotifications.test.js`, `fridayNudge.test.js` and `mentions.test.js` load it with loaders that cannot follow a `.ts` import. The words come in Step 5, in the screen.

In `src/lib/notificationMessages.ts`, in `NotificationMetadata`, replace

```ts
  seen_by?: number | string | null;
};
```

with

```ts
  seen_by?: number | string | null;
  comment_id?: string | null;
  comment_excerpt?: string | null;
  push?: boolean | null;
};
```

- [ ] **Step 5: Show and open it in Notifications**

In `src/screens/NotificationsScreen.tsx`:

(0) Below `import { buildFridayNudgeCopy, buildWeeklyRecapCopy } from '../../supabase/functions/_shared/engagementCopy';` add:

```ts
import { getCommentCheerAction } from '../../supabase/functions/_shared/commentCheerCopy';
```

Then replace `            {getNotificationMessage(item)}` with:

```tsx
            {item.type === 'comment_cheer' ? ` ${getCommentCheerAction(item.metadata)}` : getNotificationMessage(item)}
```

(a) Replace

```ts
  | 'mate_challenge_result';
type InviteStatus = 'pending' | 'accepted' | 'declined';
```

with

```ts
  | 'mate_challenge_result'
  | 'comment_cheer';
type InviteStatus = 'pending' | 'accepted' | 'declined';
```

(b) Replace

```tsx
    if (item.type === 'cheer') return <Beer color={colors.primary} size={24} />;
```

with

```tsx
    if (item.type === 'cheer' || item.type === 'comment_cheer') return <Beer color={colors.primary} size={24} />;
```

(c) Replace

```ts
    const postTarget = (item.type === 'cheer' || item.type === 'comment' || item.type === 'mention' || opensBuddyPost)
```

with

```ts
    const postTarget = (item.type === 'cheer' || item.type === 'comment' || item.type === 'mention' || item.type === 'comment_cheer' || opensBuddyPost)
```

`getNotificationPostTarget` reads `metadata.target_type` and `reference_id`, which the database fills with the post, so tapping opens the right night or pub crawl.

- [ ] **Step 6: Run the tests and the type check**

Run: `npm run test:comment-cheers && for t in notifications chugNotifications fridayNudge mentions; do node scripts/$t.test.js; done && npx tsc --noEmit`
Expected: five `ok` sections and `comment cheers checks passed`, the notifications test passes, and `tsc` prints nothing.

- [ ] **Step 7: Commit**

```bash
git add supabase/functions/send-push/index.ts src/lib/notificationMessages.ts src/screens/NotificationsScreen.tsx scripts/commentCheers.test.js
git commit -m "feat(comment-cheers): one push per comment, and comment cheers in Notifications

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoVcVcRiWBqkMMSTcLa"
```

---

### Task 4: API, hook and button

**Files:**
- Create: `src/lib/commentCheersApi.ts`
- Create: `src/lib/useCommentCheers.ts`
- Create: `src/components/CommentCheersButton.tsx`
- Modify: `scripts/commentCheers.test.js`

- [ ] **Step 1: Add the failing checks**

In `scripts/commentCheers.test.js`, insert this block right before the final `console.log('\ncomment cheers checks passed');`:

```js
// 6. The app calls the two functions with the names the database uses, rolls
// a failed tap back, and the button says what it does.
const api = read('src/lib/commentCheersApi.ts');
assert.match(api, /supabase\.rpc\('get_comment_cheers', \{ comment_kind: kind, comment_ids: commentIds \}\)/);
assert.match(api, /supabase\.rpc\('toggle_comment_cheer', \{ comment_kind: kind, target_comment_id: commentId \}\)/);
const hook = read('src/lib/useCommentCheers.ts');
assert.match(hook, /setCheers\(\(current\) => applyCommentCheerToggle\(current, commentId\)\);[\s\S]*catch[\s\S]*setCheers\(\(current\) => applyCommentCheerToggle\(current, commentId\)\);[\s\S]*showAlert\('Could not update cheers'/);
const button = read('src/components/CommentCheersButton.tsx');
assert.match(button, /accessibilityLabel=\{getCommentCheerLabel\(authorName, state\)\}/);
assert.match(button, /aria-pressed=\{state\.cheered\}/);
assert.match(button, /minHeight: 44/);
console.log('ok  the API names, the rollback and the button wiring');
```

- [ ] **Step 2: Run it and watch it fail**

Run: `npm run test:comment-cheers`
Expected: it fails with `ENOENT` for `src/lib/commentCheersApi.ts`.

- [ ] **Step 3: Write the API**

Create `src/lib/commentCheersApi.ts`:

```ts
// The Supabase calls for cheers on comments. Changes go through
// toggle_comment_cheer, which checks the rules, creates or removes the
// notification and words its errors for people, so those are shown as they are.
import {
  CommentCheerResult,
  CommentCheerRow,
  CommentCheersMap,
  CommentKind,
  mapCommentCheerResult,
  mapCommentCheerRows,
} from './commentCheers';
import { supabase } from './supabase';
import { withTimeout } from './timeouts';

const COMMENT_CHEERS_TIMEOUT_MS = 10000;

const toMessage = (error: unknown, fallback: string) => {
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === 'string' && message.trim() ? message : fallback;
};

// Empty when the counts cannot be loaded (offline, or the migration is not
// deployed yet). The buttons then read "Cheers" until the next load.
export const fetchCommentCheers = async (kind: CommentKind, commentIds: string[]): Promise<CommentCheersMap> => {
  if (commentIds.length === 0) return new Map();
  try {
    const { data, error } = await withTimeout(
      supabase.rpc('get_comment_cheers', { comment_kind: kind, comment_ids: commentIds }),
      COMMENT_CHEERS_TIMEOUT_MS,
      'Comment cheers are taking too long.'
    );
    if (error) throw error;
    return mapCommentCheerRows(data as CommentCheerRow[] | null);
  } catch (error) {
    console.warn('Could not load comment cheers:', toMessage(error, 'unknown error'));
    return new Map();
  }
};

export const toggleCommentCheer = async (kind: CommentKind, commentId: string): Promise<CommentCheerResult> => {
  const { data, error } = await withTimeout(
    supabase.rpc('toggle_comment_cheer', { comment_kind: kind, target_comment_id: commentId }),
    COMMENT_CHEERS_TIMEOUT_MS,
    'Beerva is taking too long. Try again.'
  );
  if (error) throw new Error(toMessage(error, 'Please try again.'));
  return mapCommentCheerResult(data);
};
```

- [ ] **Step 4: Write the hook**

Create `src/lib/useCommentCheers.ts`:

```ts
// The cheers for one open comment list: loaded whenever its comments change,
// and toggled at once on a tap, rolled back with a dialog if the save fails.
import { useCallback, useEffect, useRef, useState } from 'react';

import {
  applyCommentCheerToggle,
  CommentCheersMap,
  CommentCheerState,
  CommentKind,
  getCommentCheerState,
  setCommentCheerResult,
} from './commentCheers';
import { fetchCommentCheers, toggleCommentCheer } from './commentCheersApi';
import { showAlert } from './dialogs';
import { hapticLight } from './haptics';

const NO_CHEERS: CommentCheersMap = new Map();

export const useCommentCheers = (kind: CommentKind, commentIds: string[]) => {
  const [cheers, setCheers] = useState<CommentCheersMap>(NO_CHEERS);
  // Comments with a save in flight; more taps on them wait for it.
  const pending = useRef(new Set<string>());
  const idsKey = commentIds.join(',');

  useEffect(() => {
    if (!idsKey) {
      setCheers(NO_CHEERS);
      return undefined;
    }
    let cancelled = false;
    fetchCommentCheers(kind, idsKey.split(',')).then((next) => {
      if (!cancelled) setCheers(next);
    });
    return () => {
      cancelled = true;
    };
  }, [idsKey, kind]);

  const toggle = useCallback(async (commentId: string) => {
    if (pending.current.has(commentId)) return;
    pending.current.add(commentId);
    setCheers((current) => applyCommentCheerToggle(current, commentId));
    hapticLight();
    try {
      const result = await toggleCommentCheer(kind, commentId);
      setCheers((current) => setCommentCheerResult(current, commentId, result));
    } catch (error) {
      setCheers((current) => applyCommentCheerToggle(current, commentId));
      showAlert('Could not update cheers', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      pending.current.delete(commentId);
    }
  }, [kind]);

  const getCheers = useCallback(
    (commentId: string): CommentCheerState => getCommentCheerState(cheers, commentId),
    [cheers]
  );

  return { getCheers, toggle };
};
```

- [ ] **Step 5: Write the button**

Create `src/components/CommentCheersButton.tsx`:

```tsx
// The cheer button next to a comment's time: a beer and the count, amber once
// you have cheered. On your own comment it is only the count, and nothing at 0.
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Beer } from 'lucide-react-native';

import { CommentCheerState, formatCommentCheerCount, getCommentCheerLabel } from '../lib/commentCheers';
import { colors } from '../theme/colors';
import { typography } from '../theme/typography';

type CommentCheersButtonProps = {
  state: CommentCheerState;
  isOwn: boolean;
  authorName: string;
  onPress: () => void;
};

export const CommentCheersButton = ({ state, isOwn, authorName, onPress }: CommentCheersButtonProps) => {
  if (isOwn) {
    if (state.count === 0) return null;
    return (
      <View style={styles.ownCount} accessible accessibilityLabel={formatCommentCheerCount(state.count)}>
        <Beer color={colors.textMuted} size={14} />
        <Text style={styles.text}>{state.count}</Text>
      </View>
    );
  }

  return (
    <TouchableOpacity
      style={styles.button}
      onPress={onPress}
      activeOpacity={0.72}
      accessibilityRole="button"
      accessibilityLabel={getCommentCheerLabel(authorName, state)}
      accessibilityState={{ selected: state.cheered }}
      // react-native-web 0.21 does not turn accessibilityState into
      // aria-pressed, so the web gets it directly.
      aria-pressed={state.cheered}
    >
      <Beer color={state.cheered ? colors.primary : colors.textMuted} size={14} />
      <Text style={[styles.text, state.cheered ? styles.textActive : null]}>
        {state.count > 0 ? state.count : 'Cheers'}
      </Text>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  button: {
    minHeight: 44,
    minWidth: 44,
    // A 44 px tap area; the negative margins keep the comment as short as before.
    marginVertical: -12,
    marginRight: -8,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  ownCount: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  text: {
    ...typography.caption,
    fontWeight: '700',
  },
  textActive: {
    color: colors.primary,
  },
});
```

`aria-pressed` is not in React Native's prop types, but TypeScript does not check JSX attributes with a dash in their name. react-native-web 0.21 passes `aria-pressed` through to the DOM.

- [ ] **Step 6: Run the tests and the type check**

Run: `npm run test:comment-cheers && npx tsc --noEmit`
Expected: six `ok` sections and `comment cheers checks passed`, and `tsc` prints nothing.

- [ ] **Step 7: Commit**

```bash
git add src/lib/commentCheersApi.ts src/lib/useCommentCheers.ts src/components/CommentCheersButton.tsx scripts/commentCheers.test.js
git commit -m "feat(comment-cheers): API, hook with instant toggle, and the cheer button

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoVcVcRiWBqkMMSTcLa"
```

---

### Task 5: Cheer buttons in both comment lists

**Files:**
- Modify: `src/screens/PostDetailScreen.tsx`
- Modify: `src/screens/FeedScreen.tsx`
- Modify: `scripts/commentCheers.test.js`

- [ ] **Step 1: Add the failing checks**

In `scripts/commentCheers.test.js`, insert this block right before the final `console.log('\ncomment cheers checks passed');`:

```js
// 7. Both full comment lists show the button: the post page and the feed's
// comment sheet. The feed cards' two-comment previews do not.
const postDetail = read('src/screens/PostDetailScreen.tsx');
assert.match(postDetail, /useCommentCheers\(\s*crawl \? 'pub_crawl' : 'session',/);
assert.match(postDetail, /<CommentCheersButton\s+state=\{getCommentCheers\(item\.id\)\}\s+isOwn=\{userId === currentUserId\}/);
assert.match(postDetail, /extraData=\{getCommentCheers\}/);
const feed = read('src/screens/FeedScreen.tsx');
assert.match(feed, /useCommentCheers\(\s*commentingSession && isPubCrawlPost\(commentingSession\) \? 'pub_crawl' : 'session',/);
assert.match(feed, /<CommentCheersButton\s+state=\{getCommentCheers\(item\.id\)\}\s+isOwn=\{item\.user_id === currentUserId\}/);
assert.equal((feed.match(/<CommentCheersButton/g) || []).length, 1, 'only the comment sheet, not the card previews');
console.log('ok  the post page and the feed comment sheet show cheer buttons');
```

- [ ] **Step 2: Run it and watch it fail**

Run: `npm run test:comment-cheers`
Expected: section 7 fails with `The input did not match the regular expression /useCommentCheers\(\s*crawl ...`.

- [ ] **Step 3: Wire the post page**

In `src/screens/PostDetailScreen.tsx`:

(a) Below `import { CachedImage } from '../components/CachedImage';` add:

```ts
import { CommentCheersButton } from '../components/CommentCheersButton';
```

Below `import { useWeeklyStreak } from '../lib/useWeeklyStreak';` add:

```ts
import { useCommentCheers } from '../lib/useCommentCheers';
```

(b) Right before `  const renderComment = useCallback(({ item }: { item: DetailComment }) => {` add:

```ts
  // Cheers on this post's comments, loaded whenever its comments change.
  const { getCheers: getCommentCheers, toggle: toggleCommentCheer } = useCommentCheers(
    crawl ? 'pub_crawl' : 'session',
    ((session?.comments || crawl?.comments || []) as DetailComment[]).map((comment) => comment.id)
  );

```

(c) In `renderComment`, replace

```tsx
          <Text style={styles.commentTime}>{getTimeAgo(getDetailCommentCreatedAt(item))}</Text>
        </View>
      </View>
    );
  }, [openProfile]);
```

with

```tsx
          <View style={styles.commentFooter}>
            <Text style={styles.commentTime}>{getTimeAgo(getDetailCommentCreatedAt(item))}</Text>
            <CommentCheersButton
              state={getCommentCheers(item.id)}
              isOwn={userId === currentUserId}
              authorName={profile?.username || 'Someone'}
              onPress={() => toggleCommentCheer(item.id)}
            />
          </View>
        </View>
      </View>
    );
  }, [currentUserId, getCommentCheers, openProfile, toggleCommentCheer]);
```

(d) In the `FlatList`, replace

```tsx
            renderItem={renderComment}
```

with

```tsx
            renderItem={renderComment}
            extraData={getCommentCheers}
```

(e) In the styles, replace

```ts
  commentTime: {
    ...typography.caption,
    marginTop: 6,
  },
```

with

```ts
  commentFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 6,
    minHeight: 20,
  },
  commentTime: {
    ...typography.caption,
  },
```

- [ ] **Step 4: Wire the feed's comment sheet**

In `src/screens/FeedScreen.tsx`:

(a) Below `import { MentionText } from '../components/MentionText';` add:

```ts
import { CommentCheersButton } from '../components/CommentCheersButton';
```

Below `import { usePostViewTracking } from '../lib/usePostViewTracking';` add:

```ts
import { useCommentCheers } from '../lib/useCommentCheers';
```

(b) Below `  const [submittingComment, setSubmittingComment] = useState(false);` add:

```ts
  // Cheers on the comments in the open comment sheet.
  const { getCheers: getCommentCheers, toggle: toggleCommentCheer } = useCommentCheers(
    commentingSession && isPubCrawlPost(commentingSession) ? 'pub_crawl' : 'session',
    ((commentingSession?.comments || []) as Array<{ id: string }>).map((comment) => comment.id)
  );
```

(c) In the comment sheet's `renderItem`, replace

```tsx
                        <Text style={styles.commentTime}>{getTimeAgo(item.created_at)}</Text>
                      </View>
                    </View>
                  )}
```

with

```tsx
                        <View style={styles.commentFooter}>
                          <Text style={styles.commentTime}>{getTimeAgo(item.created_at)}</Text>
                          <CommentCheersButton
                            state={getCommentCheers(item.id)}
                            isOwn={item.user_id === currentUserId}
                            authorName={item.profiles?.username || 'Someone'}
                            onPress={() => toggleCommentCheer(item.id)}
                          />
                        </View>
                      </View>
                    </View>
                  )}
```

(d) In the styles, replace

```ts
  commentTime: {
    ...typography.caption,
    marginTop: 6,
  },
```

with

```ts
  commentFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 6,
    minHeight: 20,
  },
  commentTime: {
    ...typography.caption,
  },
```


- [ ] **Step 5: Run the tests and the type check**

Run: `npm run test:comment-cheers && node scripts/featureReachability.test.js && node scripts/feedCardRedesign.test.js && npx tsc --noEmit`
Expected: seven `ok` sections and `comment cheers checks passed`, the two existing tests pass, and `tsc` prints nothing.

- [ ] **Step 6: Commit**

```bash
git add src/screens/PostDetailScreen.tsx src/screens/FeedScreen.tsx scripts/commentCheers.test.js
git commit -m "feat(comment-cheers): cheer buttons on the post page and in the feed comment sheet

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoVcVcRiWBqkMMSTcLa"
```

---

### Task 6: Browser check and audit

**Files:**
- Modify: `scripts/qa/fixtures.js`
- Modify: `scripts/qa/checkNavigation.js`

- [ ] **Step 1: Add comments and their cheers to the fixtures**

In `scripts/qa/fixtures.js`:

(a) Right after the closing `});` of `const detailRow = (row) => ({ ... });`, add:

```js
// Comments on mads's night as the post page loads them: sofie's (the one the
// feed shows too) and tobi's own. sofie's has two cheers, none from tobi.
const madsNightComments = [
  { id: `${feedSessions[0].id}-c1`, session_id: feedSessions[0].id, user_id: SOFIE, body: 'Save me a seat!', created_at: minutesAgo(30), updated_at: null },
  { id: `${feedSessions[0].id}-c2`, session_id: feedSessions[0].id, user_id: ME, body: 'On my way 🍻', created_at: minutesAgo(25), updated_at: null },
];
const commentCheers = { [madsNightComments[0].id]: { count: 2, cheered: false } };
```

(b) In `const rpc = {`, after the `get_mate_challenge_wins: () => 2,` line, add:

```js
  get_comment_cheers: (body) => (body?.comment_ids || [])
    .filter((id) => commentCheers[id])
    .map((id) => ({ comment_id: id, cheers_count: commentCheers[id].count, has_cheered: commentCheers[id].cheered })),
```

(c) In `const tables = {`, after the `notifications: () => notifications,` line, add:

```js
  session_comments: (params) => madsNightComments.filter((row) => params.get('session_id') === `eq.${row.session_id}`),
```

(d) Replace the export line

```js
module.exports = { ME, MADS, profiles, feedSessions, challenge, rpc, tables, activeSession, activeSessionBeers, LIVE_SESSION_ID, MATE };
```

with

```js
module.exports = { ME, MADS, profiles, feedSessions, challenge, rpc, tables, activeSession, activeSessionBeers, LIVE_SESSION_ID, MATE, commentCheers };
```

- [ ] **Step 2: Keep cheer state per browser, and write flow 38**

In `scripts/qa/checkNavigation.js`:

(a) Replace

```js
const { ME, MADS, profiles, feedSessions, challenge, rpc, tables, activeSession, activeSessionBeers, LIVE_SESSION_ID, MATE } = require('./fixtures');
```

with

```js
const { ME, MADS, profiles, feedSessions, challenge, rpc, tables, activeSession, activeSessionBeers, LIVE_SESSION_ID, MATE, commentCheers } = require('./fixtures');
```

(b) In `openContext`, replace

```js
  const written = new Map();
```

with

```js
  const written = new Map();
  // Comment cheers change per browser, so a second tap takes the cheer back
  // like the real server does.
  const commentCheerState = new Map(Object.entries(commentCheers).map(([id, state]) => [id, { ...state }]));
```

(c) In the RPC branch, replace

```js
      return reply(rpc[name] ? rpc[name](body) : []);
```

with

```js
      if (name === 'get_comment_cheers') {
        return reply((body?.comment_ids || [])
          .filter((id) => commentCheerState.has(id))
          .map((id) => ({ comment_id: id, cheers_count: commentCheerState.get(id).count, has_cheered: commentCheerState.get(id).cheered })));
      }
      if (name === 'toggle_comment_cheer') {
        mutations.push({ method: 'RPC', table: name, body });
        const current = commentCheerState.get(body?.target_comment_id) || { count: 0, cheered: false };
        const next = { count: current.count + (current.cheered ? -1 : 1), cheered: !current.cheered };
        commentCheerState.set(body?.target_comment_id, next);
        return reply({ cheered: next.cheered, cheers_count: next.count });
      }
      return reply(rpc[name] ? rpc[name](body) : []);
```

(d) Right before the closing line `    assert.deepEqual(boundaryErrors, [], 'no flow hit the error screen');`, add:

```js
    // 38. Cheering comments, on the post page and in the feed's comment
    // sheet. A second tap takes the cheer back; your own comment has no button.
    {
      const { context, page, errors, mutations, dialogs } = await openContext(browser);
      const sofieCommentId = `${feedSessions[0].id}-c1`;
      await page.goto(`${base}/posts/session/${feedSessions[0].id}`);
      const cheer = page.getByRole('button', { name: "Cheer sofie's comment, 2 cheers" });
      await cheer.waitFor({ timeout: 20000 });
      await page.getByText('On my way 🍻', { exact: true }).waitFor({ timeout: 5000 });
      assert.equal(await page.getByRole('button', { name: /tobi's comment/ }).count(), 0, 'your own comment has no cheer button');
      assert.equal(await cheer.getAttribute('aria-pressed'), 'false');
      // The button changes at once; each save is awaited so the next tap is
      // not dropped as a double tap and the recorded calls are complete.
      const saved = () => page.waitForResponse((response) => response.url().includes('/rpc/toggle_comment_cheer'));
      let save = saved();
      await cheer.click();
      await save;
      const takeBack = page.getByRole('button', { name: "Take back cheers on sofie's comment, 3 cheers" });
      await takeBack.waitFor({ timeout: 5000 });
      assert.equal(await takeBack.getAttribute('aria-pressed'), 'true');
      save = saved();
      await takeBack.click();
      await save;
      await page.getByRole('button', { name: "Cheer sofie's comment, 2 cheers" }).waitFor({ timeout: 5000 });
      assert.deepEqual(
        mutations.filter((mutation) => mutation.table === 'toggle_comment_cheer').map((mutation) => mutation.body),
        [
          { comment_kind: 'session', target_comment_id: sofieCommentId },
          { comment_kind: 'session', target_comment_id: sofieCommentId },
        ]
      );
      ok("on the post page, a mate's comment is cheered and the cheer taken back; your own has no button");

      await page.goto(`${base}/`);
      await page.getByRole('button', { name: "Open comments for mads's session" }).click({ timeout: 20000 });
      await page.getByRole('button', { name: "Cheer sofie's comment, 2 cheers" }).click({ timeout: 10000 });
      await page.getByRole('button', { name: "Take back cheers on sofie's comment, 3 cheers" }).waitFor({ timeout: 5000 });
      ok("in the feed's comment sheet, a comment is cheered the same way");
      assert.deepEqual(dialogs, [], 'no error pop-up');
      assert.deepEqual(errors, []);
      await context.close();
    }

```

- [ ] **Step 3: Build and run the browser checks**

Run: `npx expo export --platform web && node scripts/qa/checkNavigation.js`
Expected: every earlier flow still passes, the two new `ok` lines appear, and it ends with `navigation checks passed (44)`.

If `aria-pressed` comes back `null`, check what the button renders (`await cheer.evaluate((node) => node.outerHTML)`). The attribute must reach the DOM element that has `role="button"`.

- [ ] **Step 4: Run the audit**

Run: `node scripts/qa/auditScreens.js --strict`
Expected: it exits 0 with no findings, including on `post-detail`, which now shows sofie's comment with a cheer button and tobi's own comment without one.

If it reports a target under 44 px for "Cheer sofie's comment", check that `minHeight: 44` and `minWidth: 44` survive in the rendered button.

Done in execution: with comments now on the post page, the audit found the comment avatars (which open the profile) had no name. That bug was older than this feature. Both lists' avatar buttons now say "Open sofie's profile".

- [ ] **Step 5: Commit**

```bash
git add scripts/qa/fixtures.js scripts/qa/checkNavigation.js
git commit -m "test(comment-cheers): cheer a comment on the post page and in the comment sheet

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoVcVcRiWBqkMMSTcLa"
```

---

### Task 7: Full verification and push

- [ ] **Step 1: Run every unit test**

Run: `for f in scripts/*.test.js; do node "$f" > /dev/null || echo "FAILED $f"; done`
Expected: no `FAILED` lines. There are now 89 test files.

- [ ] **Step 2: Run the SQL checks**

Run: `node scripts/sql/commentCheers.check.mjs && node scripts/sql/mateChallenges.check.mjs`
Expected: both end with their `checks passed` line.

- [ ] **Step 3: Type check and hooks lint**

Run: `npx tsc --noEmit`
Expected: no output.

Then run the rules-of-hooks lint over the changed files. It uses the scratchpad ESLint setup from earlier features: a flat config with `@typescript-eslint/parser`, `eslint-plugin-react-hooks` and `rules-of-hooks: error`.

```bash
SCRATCH=/tmp/claude-0/-home-user-Beerva/3e57c68b-5628-5b66-b46d-d9fb0d760e28/scratchpad
# ESLint ignores files outside the config's folder, so lint copies there.
rm -rf "$SCRATCH/lint/cc" && mkdir -p "$SCRATCH/lint/cc"
cp src/screens/PostDetailScreen.tsx src/screens/FeedScreen.tsx src/screens/NotificationsScreen.tsx \
  src/lib/useCommentCheers.ts src/components/CommentCheersButton.tsx "$SCRATCH/lint/cc/"
(cd "$SCRATCH/lint" && ./node_modules/.bin/eslint -c eslint.config.mjs --no-config-lookup --no-inline-config cc/)
rm -rf "$SCRATCH/lint/cc"
```

Expected: no errors. If the scratchpad was cleared, recreate it: `npm i --no-save eslint@9 @typescript-eslint/parser@8 eslint-plugin-react-hooks@5` in an empty folder, with the config above.

- [ ] **Step 4: Browser checks once more on a fresh build**

Run: `npx expo export --platform web && node scripts/qa/checkNavigation.js && node scripts/qa/auditScreens.js --strict && node scripts/qa/checkPwaUpdates.js`
Expected: `navigation checks passed (44)`, an audit with no findings, and the PWA update checks passing.

- [ ] **Step 5: Push the branch**

```bash
git push -u origin ccr-0031fbe7-33j07b
```

Do not merge to master. Report to the user and ask before merging.

- [ ] **Step 6: Tell the user the rollout**

After a merge, these are the user's to run:
- `npx supabase db push`, which applies `20261204120000_add_comment_cheers.sql`
- `npx supabase functions deploy send-push`
- `npm run build:android:apk` for the Android app

Until the migration is live, the buttons read "Cheers" and a tap shows "Could not update cheers".
