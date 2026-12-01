# Mate Challenges Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let people challenge their mutual mates to drink the most alcohol units tonight, this weekend, this week or over chosen days. Challenges are invite-only and private by default, and standings update live.

**Architecture:**

- Two new tables with row-level security. Every change goes through security-definer SQL functions that enforce the rules.
- Standings are computed live from live and posted nights.
- A pg_cron job settles ended challenges every 15 minutes and sends the results.
- Push copy lives in one module shared by the `send-push` edge function and the app.
- The app adds:
  - a challenge page and a form
  - cards on Compete, notification rows and a Home result card
  - a line on the Log tab
  - a coaster on Me

All of it reads through one API module and one pure helper module.

**Tech Stack:**

- Supabase Postgres (plpgsql, RLS, pg_cron), verified with PGlite
- Deno edge function
- Expo React Native and react-native-web, React Navigation 7
- Node test scripts with the TypeScript transpiler
- Playwright browser checks against the built PWA with a mocked backend

**Spec:** `docs/superpowers/specs/2026-11-30-mate-challenges-design.md`

## Ground rules for whoever runs this plan

- **Branch and commits:**
  - Work on branch `ccr-0031fbe7-33j07b`. Commit after every task.
  - End every commit message with:
    ```
    Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
    Claude-Session: https://claude.ai/code/session_01A8tAoVcVcRiWBqkMMSTcLa
    ```
  - Never put a model name in code, comments or commits.
- **PGlite is not a project dependency.** It's installed in the scratchpad. Before running any `scripts/sql/*.check.mjs`, link it:
  ```bash
  mkdir -p node_modules/@electric-sql && ln -sfn /tmp/claude-0/-home-user-Beerva/3e57c68b-5628-5b66-b46d-d9fb0d760e28/scratchpad/pg/node_modules/@electric-sql/pglite node_modules/@electric-sql/pglite
  ```
  If the scratchpad copy is gone, use `npm i --no-save @electric-sql/pglite`.
- **UI rules (the bar-tab checklist):**
  - Use sentence case; no tracked caps (no `letterSpacing` on labels).
  - No emoji and no "·" or "→" in UI text.
  - Touch targets are at least 44 px.
  - Brass (`colors.primary`) covers at most 5% of a screen.
  - On web, `Alert.alert` does nothing: use `showAlert` and `confirmDestructive` from `src/lib/dialogs`.
- **Type check:** `npx tsc --noEmit -p .`. It must stay clean after every task.
- **Web build:** `npm run build:web`, needed before the browser checks.

## File map

| File | Responsibility |
| --- | --- |
| `supabase/migrations/20261201150000_add_mate_challenges.sql` | Tables, RLS, windows, names, every change (create, invite, respond, leave, cancel, rematch), notification types |
| `supabase/migrations/20261201151000_add_mate_challenge_standings.sql` | Live standings, list and page reads, settling, feed, wins, cron job |
| `scripts/sql/mateChallenges.check.mjs` | Real-Postgres check of every rule |
| `supabase/functions/_shared/mateChallengeCopy.ts` | Push and in-app wording, shared by the edge function and the app |
| `supabase/functions/send-push/index.ts` | Words mate challenge pushes and links them to the page |
| `src/lib/mateChallenges.ts` | Pure helpers: mapping, phases, wording, the 06:00 day, grouping, trophy |
| `src/lib/mateChallengeLaunchParams.ts` | Parses `?mate_challenge=` push links |
| `src/lib/mateChallengesApi.ts` | Every Supabase call for mate challenges |
| `scripts/mateChallenges.test.js` | Unit and source tests |
| `src/screens/MateChallengeScreen.tsx` | The challenge page |
| `src/screens/NewMateChallengeScreen.tsx` | The form, also used for "Invite more" |
| `src/components/compete/MateChallengeCard.tsx` | Compete card |
| `src/components/compete/MateChallengeNotificationCard.tsx` | Notification row with "Game on" |
| `src/components/compete/MateChallengeLiveLine.tsx` | The Log tab line |
| `src/components/compete/MateChallengeResultCard.tsx` | Home feed result |
| Modified: `RootNavigator.tsx`, `nativeNotificationRouting.ts`, `PubLegendsScreen.tsx`, `UserProfileScreen.tsx`, `challengeAwardsApi.ts`, `NotificationsScreen.tsx`, `notificationMessages.ts`, `RecordScreen.tsx`, `feedTypes.ts`, `feedApi.ts`, `FeedScreen.tsx`, `scripts/qa/*`, `package.json` | Wiring |

---

### Task 0: Correct the spec

Reading the code for this plan showed four places where the spec was wrong:

- The `send-push` edge function words each push by type, so it needs the new types and a redeploy.
- Storing the resolved name in `title` is simpler than null.
- The form is a screen, not a sheet.
- The feed pages by offset like every other feed source.

**Files:**
- Modify: `docs/superpowers/specs/2026-11-30-mate-challenges-design.md`

- [ ] **Step 1: Apply the corrections**

Replace line 26:
```
- No changes to official challenges, Admin tools or the challenge finalizer edge function.
```
with:
```
- No changes to official challenges, Admin tools or the challenge finalizer edge function. The `send-push` edge function does change: it words each push by type.
```

Replace:
```
| `title` | text, null for the default name; at most 40 characters |
```
with:
```
| `title` | text, never null: the name the creator gave, or the default name ("Tonight", "10 Dec to 12 Dec") worked out at creation; at most 40 characters |
```

Replace:
```
| `get_mate_challenge_feed(before, page_size)` | signed-in user | settled visible challenges for the Home feed, newest first |
```
with:
```
| `get_mate_challenge_feed(page_offset, page_size)` | signed-in user | settled visible challenges for the Home feed, newest first, paged by offset like the other feed sources |
```

Replace:
```
The four new types are added to `notifications_type_check`, with `reference_id` set to the challenge id. The push webhook already sends every notification row, and `notificationMessages` maps the new types to their text and to the challenge page.
```
with:
```
The four new types are added to `notifications_type_check`, with `reference_id` set to the challenge id. The push webhook already sends every notification row. The `send-push` edge function words each push by type, so it gains the four types and a link to the challenge page (`/?mate_challenge=<id>`). It takes its wording from `supabase/functions/_shared/mateChallengeCopy.ts`, which the app's notifications list also uses, and it must be redeployed.
```

Replace:
```
- `src/components/compete/MateChallengeForm.tsx`: the form, as a sheet.
- `src/components/compete/MateChallengeCard.tsx`: the card.
```
with:
```
- `src/screens/NewMateChallengeScreen.tsx`: the form, a screen that slides up from the bottom (route `NewMateChallenge`, link `/challenge-a-mate`), also used for "Invite more".
- `src/components/compete/MateChallengeCard.tsx`: the Compete card.
- `src/components/compete/MateChallengeNotificationCard.tsx`, `MateChallengeLiveLine.tsx` and `MateChallengeResultCard.tsx`: the notification row, the Log line and the Home result.
```

Replace:
```
2. Deploy the web app and build the Android APK.
```
with:
```
2. Deploy the push sender: `npx supabase functions deploy send-push`.
3. Deploy the web app and build the Android APK.
```
Then renumber the step after it from 3 to 4.

- [ ] **Step 2: Commit**

```bash
git add docs/superpowers/specs/2026-11-30-mate-challenges-design.md
git commit -m "docs(spec): mate challenges corrections from planning

The push sender words pushes by type and needs the new types; names are
stored resolved; the form is a screen; the feed pages by offset.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoVcVcRiWBqkMMSTcLa"
```

---

### Task 1: Database part 1: tables, visibility and every change

**Files:**
- Create: `scripts/sql/mateChallenges.check.mjs`
- Create: `supabase/migrations/20261201150000_add_mate_challenges.sql`

- [ ] **Step 1: Write the failing Postgres check**

Create `scripts/sql/mateChallenges.check.mjs`:

```js
// Mate challenges on a real Postgres engine (PGlite): windows, names, who may
// see and change what, live standings, settling, the feed and wins.
//
// PGlite is not a project dependency. Run it with:
//   npm i --no-save @electric-sql/pglite && node scripts/sql/mateChallenges.check.mjs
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
const migrationsDir = path.join(repo, 'supabase/migrations');
const files = fs.readdirSync(migrationsDir).filter((name) => name.endsWith('.sql')).sort();
const extractFunction = (name) => {
  const marker = `create or replace function public.${name}(`;
  for (let index = files.length - 1; index >= 0; index -= 1) {
    const source = fs.readFileSync(path.join(migrationsDir, files[index]), 'utf8');
    const start = source.toLowerCase().lastIndexOf(marker);
    if (start === -1) continue;
    const tail = source.slice(start);
    const end = tail.search(/\n\$\$;[ \t]*(\n|$)/);
    return { file: files[index], sql: tail.slice(0, end + 4) };
  }
  throw new Error(`function ${name} not found`);
};
const MIGRATIONS = [
  '20261201150000_add_mate_challenges.sql',
];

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
  create table public.profiles (id uuid primary key references auth.users(id), username text, avatar_url text);
  create table public.follows (follower_id uuid, following_id uuid, primary key (follower_id, following_id));
  create table public.sessions (
    id uuid primary key default gen_random_uuid(), user_id uuid, status text,
    started_at timestamptz, created_at timestamptz default now()
  );
  create table public.session_beers (
    id uuid primary key default gen_random_uuid(), session_id uuid references public.sessions(id) on delete cascade,
    volume text, quantity numeric, abv numeric, consumed_at timestamptz, excluded_from_stats boolean default false
  );
  create table public.notifications (
    id uuid primary key default gen_random_uuid(), user_id uuid, actor_id uuid, type text, reference_id uuid,
    metadata jsonb, read boolean default false, created_at timestamptz default clock_timestamp(),
    constraint notifications_type_check check (type in ('invite', 'follow'))
  );
`);
for (const name of ['beerva_serving_volume_ml', 'beerva_challenge_progress_value', 'beerva_drinking_day', 'beerva_drinking_week']) {
  const { file, sql } = extractFunction(name);
  await db.exec(sql);
  console.log(`load ${name} from ${file}`);
}
for (const file of MIGRATIONS) {
  await db.exec(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
  console.log(`applied ${file}`);
}

const names = ['me', 'mads', 'sofie', 'jonas', 'karl', 'nina', 'stranger', 'm1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9'];
const U = Object.fromEntries(names.map((name, index) => [name, `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`]));
const nameOf = (id) => Object.keys(U).find((name) => U[name] === id);
for (const [name, id] of Object.entries(U)) {
  await db.query('insert into auth.users values ($1)', [id]);
  await db.query('insert into public.profiles values ($1, $2, null)', [id, name]);
}
const follow = (from, to) => db.query('insert into public.follows values ($1, $2) on conflict do nothing', [U[from], U[to]]);
const mutual = async (a, b) => { await follow(a, b); await follow(b, a); };
await mutual('me', 'mads');
await mutual('me', 'sofie');
await mutual('mads', 'sofie');
for (const mate of ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9']) await mutual('me', mate);
await follow('me', 'jonas'); // jonas does not follow back
await follow('karl', 'me'); // I do not follow karl
await follow('nina', 'mads'); // nina follows mads, so she can watch his visible challenges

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
const create = async (who, invitees, kind = 'tonight', extra = {}) => (await call(
  who,
  'select public.create_mate_challenge($1::uuid[], $2, $3::date, $4::date, $5, $6, $7) as id',
  [invitees.map((name) => U[name]), kind, extra.start || null, extra.end || null, extra.title || null, extra.stakes || null, extra.visibility || 'private']
))[0].id;
const respond = (who, id, response) => call(who, 'select public.respond_to_mate_challenge($1, $2) as r', [id, response]);
const members = async (id) => Object.fromEntries(
  (await db.query('select user_id, status from public.mate_challenge_members where challenge_id = $1', [id])).rows
    .map((row) => [nameOf(row.user_id), row.status])
);
const notes = async (type, id) => (await db.query(
  'select user_id, actor_id, metadata from public.notifications where type = $1 and reference_id = $2 order by created_at, user_id',
  [type, id]
)).rows;
const visibleTo = async (who, id) => (await call(who, 'select id from public.mate_challenges where id = $1', [id])).length === 1;

// --- Windows: days run 06:00 to 06:00 in Copenhagen.
const win = async (kind, start, end, at) => (await db.query(
  'select window_start, window_end from public.mate_challenge_window($1, $2::date, $3::date, $4::timestamptz)',
  [kind, start, end, at]
)).rows[0];
const iso = (value) => new Date(value).toISOString();
const expectWindow = async (label, [kind, start, end, at], startIso, endIso) => {
  const row = await win(kind, start, end, at);
  assert.equal(iso(row.window_start), startIso, `${label}: start`);
  assert.equal(iso(row.window_end), endIso, `${label}: end`);
};
const TUE_EVENING = '2026-12-01T19:00:00.000Z'; // Tuesday 20:00 in Copenhagen
await expectWindow('tonight at 20:00', ['tonight', null, null, TUE_EVENING], TUE_EVENING, '2026-12-02T05:00:00.000Z');
await expectWindow('tonight at 02:00', ['tonight', null, null, '2026-12-02T01:00:00Z'], '2026-12-02T01:00:00.000Z', '2026-12-02T05:00:00.000Z');
await expectWindow('weekend on a Tuesday', ['weekend', null, null, TUE_EVENING], '2026-12-04T05:00:00.000Z', '2026-12-07T05:00:00.000Z');
await expectWindow('weekend on a Saturday', ['weekend', null, null, '2026-12-05T20:00:00Z'], '2026-12-05T20:00:00.000Z', '2026-12-07T05:00:00.000Z');
await expectWindow('week on a Tuesday', ['week', null, null, TUE_EVENING], TUE_EVENING, '2026-12-07T05:00:00.000Z');
await expectWindow('week at 03:00 on a Monday', ['week', null, null, '2026-12-07T02:00:00Z'], '2026-12-07T02:00:00.000Z', '2026-12-07T05:00:00.000Z');
await expectWindow('custom from today', ['custom', '2026-12-01', '2026-12-03', TUE_EVENING], TUE_EVENING, '2026-12-04T05:00:00.000Z');
await expectWindow('custom later', ['custom', '2026-12-10', '2026-12-12', TUE_EVENING], '2026-12-10T05:00:00.000Z', '2026-12-13T05:00:00.000Z');
// Clocks go forward on 28 March 2027 and back on 31 October 2027.
await expectWindow('tonight into summer time', ['tonight', null, null, '2027-03-27T21:00:00Z'], '2027-03-27T21:00:00.000Z', '2027-03-28T04:00:00.000Z');
await expectWindow('tonight into winter time', ['tonight', null, null, '2027-10-30T20:00:00Z'], '2027-10-30T20:00:00.000Z', '2027-10-31T05:00:00.000Z');
for (const [args, pattern] of [
  [['custom', '2026-11-30', '2026-12-02', TUE_EVENING], /from today on/],
  [['custom', '2027-01-01', '2027-01-02', TUE_EVENING], /within the next 30 days/],
  [['custom', '2026-12-05', '2026-12-03', TUE_EVENING], /comes before the start day/],
  [['custom', '2026-12-01', '2027-01-01', TUE_EVENING], /at most 31 days/],
  [['custom', null, null, TUE_EVENING], /start day and an end day/],
  [['forever', null, null, TUE_EVENING], /how long the challenge lasts/],
]) {
  await assert.rejects(win(...args), pattern);
}
console.log('ok  windows: tonight, weekend, week and custom, at 02:00 and across both clock changes');

const title = async (kind, start, end) => (await db.query(
  'select public.mate_challenge_default_title($1, $2::timestamptz, $3::timestamptz) as t',
  [kind, start, end]
)).rows[0].t;
assert.equal(await title('tonight', TUE_EVENING, '2026-12-02T05:00:00Z'), 'Tonight');
assert.equal(await title('weekend', '2026-12-04T05:00:00Z', '2026-12-07T05:00:00Z'), 'This weekend');
assert.equal(await title('week', TUE_EVENING, '2026-12-07T05:00:00Z'), 'This week');
assert.equal(await title('custom', '2026-12-10T05:00:00Z', '2026-12-13T05:00:00Z'), '10 Dec to 12 Dec');
assert.equal(await title('custom', '2026-12-10T05:00:00Z', '2026-12-11T05:00:00Z'), '10 Dec');
console.log('ok  default names: Tonight, This weekend, This week, or the days');

// --- Creating.
const PRIVATE = await create('me', ['mads', 'sofie'], 'tonight', { stakes: '  Loser buys the next round ' });
assert.deepEqual(await members(PRIVATE), { me: 'in', mads: 'invited', sofie: 'invited' });
const privateRow = (await db.query('select * from public.mate_challenges where id = $1', [PRIVATE])).rows[0];
assert.deepEqual([privateRow.title, privateRow.stakes, privateRow.visibility, privateRow.length_kind], ['Tonight', 'Loser buys the next round', 'private', 'tonight']);
const invites = await notes('mate_challenge_invite', PRIVATE);
assert.deepEqual(invites.map((note) => nameOf(note.user_id)).sort(), ['mads', 'sofie']);
assert.deepEqual([nameOf(invites[0].actor_id), invites[0].metadata.challenge_title, invites[0].metadata.stakes, invites[0].metadata.rematch], ['me', 'Tonight', 'Loser buys the next round', false]);
console.log('ok  create: the creator is in, mates are invited and told, stakes trimmed, private by default');

await assert.rejects(create('me', ['jonas']), /jonas isn't following you back yet/);
await assert.rejects(create('me', ['karl']), /Follow karl first/);
await assert.rejects(create('me', []), /at least one mate/);
await assert.rejects(create('me', ['me']), /at least one mate/);
await assert.rejects(create('me', ['mads', 'sofie', 'm1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8']), /up to 10 people/);
await assert.rejects(create('me', ['mads'], 'tonight', { visibility: 'everyone' }), /who can see/);
await assert.rejects(create('me', ['mads'], 'tonight', { stakes: 'x'.repeat(81) }), /80 characters/);
await assert.rejects(create('me', ['mads'], 'tonight', { title: 'x'.repeat(41) }), /40 characters/);
await assert.rejects(create(null, ['mads']), /Sign in/);
console.log('ok  only mutual mates, at most 10 people, valid visibility, name and stakes, signed in');

// --- Nobody writes to the tables directly.
await as('mads');
await assert.rejects(
  db.query(`insert into public.mate_challenge_members (challenge_id, user_id, status) values ($1, $2, 'in')`, [PRIVATE, U.nina]),
  /row-level security/
);
await assert.rejects(
  db.query(`insert into public.mate_challenges (created_by, title, length_kind, starts_at, ends_at) values ($1, 'x', 'tonight', now(), now() + interval '1 hour')`, [U.mads]),
  /row-level security/
);
assert.deepEqual((await db.query(`update public.mate_challenge_members set status = 'in' where challenge_id = $1 returning user_id`, [PRIVATE])).rows, []);
assert.deepEqual((await db.query('delete from public.mate_challenges where id = $1 returning id', [PRIVATE])).rows, []);
await db.exec('reset role');
assert.deepEqual(await members(PRIVATE), { me: 'in', mads: 'invited', sofie: 'invited' });
console.log('ok  nobody can join, change or delete by writing to the tables');

// --- Who can see what.
assert.equal(await visibleTo('mads', PRIVATE), true, 'an invitee sees it');
assert.equal(await visibleTo('nina', PRIVATE), false, 'a private challenge is hidden from followers');
assert.equal(await visibleTo('stranger', PRIVATE), false);
assert.equal((await call('stranger', 'select * from public.mate_challenge_members where challenge_id = $1', [PRIVATE])).length, 0);
const VISIBLE = await create('me', ['mads'], 'week', { visibility: 'mates', title: 'Roskilde warm-up' });
assert.equal(await visibleTo('nina', VISIBLE), false, 'nina follows mads, who has not said yes yet');
await respond('mads', VISIBLE, 'in');
assert.equal(await visibleTo('nina', VISIBLE), true, 'once mads is in, his followers can watch');
assert.equal(await visibleTo('stranger', VISIBLE), false);
console.log('ok  private: only the people on it; visible: also followers of anyone who is in');

// --- Answering.
assert.equal((await respond('mads', PRIVATE, 'in'))[0].r, 'in');
await assert.rejects(respond('mads', PRIVATE, 'in'), /no invite to answer/);
await respond('sofie', PRIVATE, 'declined');
await assert.rejects(respond('nina', PRIVATE, 'in'), /no invite to answer/);
await assert.rejects(respond('mads', PRIVATE, 'maybe'), /game on or not tonight/);
assert.deepEqual(await members(PRIVATE), { me: 'in', mads: 'in', sofie: 'declined' });
assert.deepEqual(
  (await notes('mate_challenge_response', PRIVATE)).map((note) => [nameOf(note.user_id), nameOf(note.actor_id), note.metadata.response]),
  [['me', 'mads', 'in'], ['me', 'sofie', 'declined']]
);
console.log('ok  Game on and Not tonight answer once, and the creator is told');

// --- Inviting more.
const invite = (who, id, invitees) => call(who, 'select public.invite_to_mate_challenge($1, $2::uuid[])', [id, invitees.map((name) => U[name])]);
await assert.rejects(invite('mads', PRIVATE, ['sofie']), /Only the person who made this challenge can invite/);
await invite('me', PRIVATE, ['sofie', 'mads']); // mads is already in, so only sofie is invited
assert.deepEqual(await members(PRIVATE), { me: 'in', mads: 'in', sofie: 'invited' });
assert.equal((await notes('mate_challenge_invite', PRIVATE)).filter((note) => nameOf(note.user_id) === 'sofie').length, 2, 'sofie is invited again');
await assert.rejects(invite('me', PRIVATE, ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8']), /up to 10 people/);
await assert.rejects(invite('me', PRIVATE, ['jonas']), /isn't following you back/);
console.log('ok  only the creator invites, a declined mate can be invited again, the cap holds');

// --- Leaving and calling off.
await assert.rejects(call('me', 'select public.leave_mate_challenge($1)', [PRIVATE]), /call it off instead/);
await call('mads', 'select public.leave_mate_challenge($1)', [PRIVATE]);
assert.equal((await members(PRIVATE)).mads, 'left');
await assert.rejects(respond('mads', PRIVATE, 'in'), /no invite to answer/, 'leaving is final unless invited again');
await invite('me', PRIVATE, ['mads']);
await respond('mads', PRIVATE, 'in');
await assert.rejects(call('mads', 'select public.cancel_mate_challenge($1)', [PRIVATE]), /Only the person who made this challenge can call it off/);
const CANCELLED = await create('me', ['mads', 'sofie']);
await respond('mads', CANCELLED, 'in');
await call('me', 'select public.cancel_mate_challenge($1)', [CANCELLED]);
assert.deepEqual((await notes('mate_challenge_cancelled', CANCELLED)).map((note) => nameOf(note.user_id)), ['mads'], 'only people who were in are told');
await assert.rejects(call('mads', 'select public.leave_mate_challenge($1)', [CANCELLED]), /has ended/);
await assert.rejects(respond('sofie', CANCELLED, 'in'), /called off/);
console.log('ok  members can leave, only the creator calls it off, and people who were in are told');

// --- At most 10 running or upcoming challenges per creator.
for (let index = 0; index < 10; index += 1) await create('sofie', ['mads']);
await assert.rejects(create('sofie', ['mads']), /10 challenges going/);
console.log('ok  at most 10 running or upcoming challenges per creator');

console.log('\nmate challenge checks passed');
```

- [ ] **Step 2: Run it and see it fail**

Run: `node scripts/sql/mateChallenges.check.mjs`
Expected: FAIL with `ENOENT ... 20261201150000_add_mate_challenges.sql`.

- [ ] **Step 3: Write the migration**

Create `supabase/migrations/20261201150000_add_mate_challenges.sql`:

```sql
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
```

- [ ] **Step 4: Run the check and see it pass**

Run: `node scripts/sql/mateChallenges.check.mjs`
Expected: every `ok` line, then `mate challenge checks passed`.

- [ ] **Step 5: Commit**

```bash
git add scripts/sql/mateChallenges.check.mjs supabase/migrations/20261201150000_add_mate_challenges.sql
git commit -m "feat(mate-challenges): tables, visibility and every change in the database

Invite-only challenges between mutual mates, private by default or
watchable by followers of anyone in them. Nobody writes to the tables;
create, invite, answer, leave, call off and rematch go through functions
that check the rules. Checked on real Postgres (PGlite).

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoVcVcRiWBqkMMSTcLa"
```

---

### Task 2: Database part 2: standings, reads, settling, feed and wins

**Files:**
- Modify: `scripts/sql/mateChallenges.check.mjs`
- Create: `supabase/migrations/20261201151000_add_mate_challenge_standings.sql`

- [ ] **Step 1: Extend the check (failing)**

In `scripts/sql/mateChallenges.check.mjs`, add the second migration to the list:

```js
const MIGRATIONS = [
  '20261201150000_add_mate_challenges.sql',
  '20261201151000_add_mate_challenge_standings.sql',
];
```

Then replace the last line, `console.log('\nmate challenge checks passed');`, with:

```js
// --- Part 2: live standings.
const night = async (who, status, drinks) => {
  const { rows: [session] } = await db.query(
    `insert into public.sessions (user_id, status, started_at) values ($1, $2, now() - interval '30 minutes') returning id`,
    [U[who], status]
  );
  for (const drink of drinks) {
    await db.query(
      'insert into public.session_beers (session_id, volume, quantity, abv, consumed_at, excluded_from_stats) values ($1, $2, $3, $4, $5::timestamptz, $6)',
      [session.id, drink.volume, drink.quantity || 1, drink.abv, drink.at || new Date().toISOString(), drink.excluded || false]
    );
  }
};
const PINT = { volume: '50cl', abv: 4.6 }; // 500 ml x 4.6% x 0.789 / 12 = 1.51 units
const LIVE = await create('me', ['mads', 'sofie']);
await respond('mads', LIVE, 'in');
await night('me', 'active', [PINT, PINT]); // 3.0: a live night counts
await night('mads', 'published', [
  PINT,
  { volume: '33cl', abv: 6.5 }, // 1.41, so 2.9 in all
  { ...PINT, excluded: true }, // flagged as suspicious
  { ...PINT, at: new Date(Date.now() - 2 * 3600000).toISOString() }, // before the challenge
]);
await night('mads', 'cancelled', [PINT]); // a cancelled night drops out
await night('sofie', 'published', [PINT, PINT, PINT]); // invited, not in: not ranked
const liveDetail = (await call('me', 'select public.get_mate_challenge($1) as d', [LIVE]))[0].d;
assert.deepEqual([liveDetail.title, liveDetail.my_status, liveDetail.created_by], ['Tonight', 'in', U.me]);
assert.deepEqual(
  liveDetail.members.map((member) => [nameOf(member.user_id), member.status, member.rank, member.units]),
  [['me', 'in', 1, 3], ['mads', 'in', 2, 2.9], ['sofie', 'invited', null, null]]
);
await assert.rejects(call('nina', 'select public.get_mate_challenge($1)', [LIVE]), /This challenge is private/);
assert.equal((await call('nina', 'select public.get_mate_challenge($1) as d', [VISIBLE]))[0].d.my_status, null, 'a watcher has no status');
console.log('ok  standings: units from live and posted nights by drink time; cancelled nights, flagged drinks and invitees do not count');

// --- The Compete list.
const listFor = (who) => call(who, 'select * from public.get_mate_challenges()');
const myList = await listFor('me');
const myLive = myList.find((row) => row.id === LIVE);
assert.deepEqual(
  [myLive.role, myLive.my_status, myLive.member_count, myLive.my_rank, myLive.my_units, myLive.leader_username, myLive.rival_username, myLive.rival_units, myLive.creator_username],
  ['member', 'in', 2, 1, 3, 'me', 'mads', 2.9, 'me']
);
assert.ok(!myList.some((row) => row.id === CANCELLED), 'called-off challenges are not listed');
const madsLive = (await listFor('mads')).find((row) => row.id === LIVE);
assert.deepEqual([madsLive.my_rank, madsLive.rival_username, madsLive.leader_username], [2, 'me', 'me']);
assert.equal((await listFor('sofie')).find((row) => row.id === LIVE).my_status, 'invited', 'invitations are listed');
assert.deepEqual((await listFor('nina')).map((row) => [row.id, row.role]), [[VISIBLE, 'watcher']], 'nina only watches the visible one');
assert.deepEqual(await listFor('stranger'), []);
console.log('ok  the list: your place, the leader and the person to beat; invitations; challenges you can watch');

// --- Settling.
const nineHoursAgo = new Date(Date.now() - 9 * 3600000).toISOString();
const moveIntoPast = (id) => db.query(
  `update public.mate_challenges set starts_at = now() - interval '10 hours', ends_at = now() - interval '8 hours' where id = $1`,
  [id]
);
const SETTLE = await create('me', ['mads', 'sofie'], 'tonight', { visibility: 'mates', stakes: 'Loser buys the first round' });
await respond('mads', SETTLE, 'in');
await respond('sofie', SETTLE, 'in');
await moveIntoPast(SETTLE);
await night('me', 'published', [{ ...PINT, at: nineHoursAgo }]); // 1.5
await night('mads', 'published', [{ ...PINT, at: nineHoursAgo }]); // 1.5: a tie for first
await night('sofie', 'published', [{ volume: '33cl', abv: 4.6, at: nineHoursAgo }]); // 1.0
const NOBODY = await create('me', ['sofie']); // sofie never answers
await moveIntoPast(NOBODY);
const settle = async () => (await db.query('select public.settle_due_mate_challenges(50) as n')).rows[0].n;
assert.equal(await settle(), 2);
const finals = (await db.query(
  'select user_id, final_rank, final_units from public.mate_challenge_members where challenge_id = $1 order by final_rank, user_id',
  [SETTLE]
)).rows.map((row) => [nameOf(row.user_id), row.final_rank, row.final_units]);
assert.deepEqual(finals, [['me', 1, 1.5], ['mads', 1, 1.5], ['sofie', 3, 1]]);
const results = Object.fromEntries((await notes('mate_challenge_result', SETTLE)).map((note) => [nameOf(note.user_id), note.metadata]));
assert.deepEqual([results.me.won, results.me.place, results.me.winner_names], [true, 1, ['mads']]);
assert.deepEqual([results.mads.won, results.mads.winner_names], [true, ['me']]);
assert.deepEqual(
  [results.sofie.won, results.sofie.place, results.sofie.players, results.sofie.winner_names, results.sofie.stakes],
  [false, 3, 3, ['mads', 'me'], 'Loser buys the first round']
);
assert.deepEqual((await notes('mate_challenge_result', NOBODY)).map((note) => [nameOf(note.user_id), note.metadata.outcome]), [['me', 'nobody']]);
assert.equal(await settle(), 0, 'nothing left to settle');
assert.equal((await notes('mate_challenge_result', SETTLE)).length, 3, 'settling again sends nothing');
await night('mads', 'published', [{ ...PINT, at: nineHoursAgo }]); // an edit after settling
const settledDetail = (await call('me', 'select public.get_mate_challenge($1) as d', [SETTLE]))[0].d;
assert.deepEqual(
  settledDetail.members.map((member) => [nameOf(member.user_id), member.rank, member.units]),
  [['mads', 1, 1.5], ['me', 1, 1.5], ['sofie', 3, 1]],
  'results are frozen once settled'
);
console.log('ok  settling: places frozen, ties share first, everyone told, nobody-took-you-up ends quietly, safe to run twice');

// --- Wins and the Home feed.
const wins = async (who) => (await call('me', 'select public.get_mate_challenge_wins($1) as n', [U[who]]))[0].n;
assert.deepEqual([await wins('me'), await wins('mads'), await wins('sofie')], [1, 1, 0], 'a shared win counts; nobody taking you up does not');
const feedFor = (who, offset = 0) => call(who, 'select * from public.get_mate_challenge_feed($1, 10)', [offset]);
const ninaFeed = await feedFor('nina');
assert.deepEqual(ninaFeed.map((row) => [row.id, row.title, row.players, row.stakes]), [[SETTLE, 'Tonight', 3, 'Loser buys the first round']]);
assert.deepEqual(ninaFeed[0].podium.map((entry) => [entry.username, entry.rank]), [['mads', 1], ['me', 1], ['sofie', 3]]);
assert.equal((await feedFor('me')).length, 1, 'your own visible result is on your Home too');
assert.deepEqual(await feedFor('stranger'), []);
assert.deepEqual(await feedFor('nina', 1), [], 'the offset pages through');
console.log('ok  wins count settled firsts; visible results reach followers and members, private ones never');

// --- Rematch.
await assert.rejects(call('nina', 'select public.rematch_mate_challenge($1)', [SETTLE]), /Only people who were in/);
await assert.rejects(call('me', 'select public.rematch_mate_challenge($1)', [LIVE]), /once the challenge is over/);
const REMATCH = (await call('mads', 'select public.rematch_mate_challenge($1) as id', [SETTLE]))[0].id;
const rematchRow = (await db.query('select * from public.mate_challenges where id = $1', [REMATCH])).rows[0];
assert.deepEqual(
  [rematchRow.rematch_of, rematchRow.title, rematchRow.visibility, rematchRow.stakes, nameOf(rematchRow.created_by)],
  [SETTLE, 'Tonight', 'mates', 'Loser buys the first round', 'mads']
);
assert.deepEqual(await members(REMATCH), { mads: 'in', me: 'invited', sofie: 'invited' });
assert.equal((await notes('mate_challenge_invite', REMATCH))[0].metadata.rematch, true);
console.log('ok  rematch: same people and length, whoever asks makes it, invites say it is a rematch');

// --- Who may call what.
await db.exec('set role anon');
await assert.rejects(db.query('select * from public.get_mate_challenges()'), /permission denied/);
await assert.rejects(db.query('select public.create_mate_challenge(array[]::uuid[], $1)', ['tonight']), /permission denied/);
await db.exec('reset role');
await assert.rejects(call('me', 'select public.settle_due_mate_challenges(50)'), /permission denied/);
await assert.rejects(call('me', 'select * from public.mate_challenge_standings($1)', [LIVE]), /permission denied/);
await assert.rejects(call('me', 'select * from public.mate_challenge_window($1, null, null, now())', ['tonight']), /permission denied/);
console.log('ok  signed-out users reach nothing; signed-in users cannot reach the internal functions');

console.log('\nmate challenge checks passed');
```

Run: `node scripts/sql/mateChallenges.check.mjs`
Expected: FAIL with `ENOENT ... 20261201151000_add_mate_challenge_standings.sql`.

- [ ] **Step 2: Write the migration**

Create `supabase/migrations/20261201151000_add_mate_challenge_standings.sql`:

```sql
-- Mate challenges, part 2: live standings, what the app reads, and settling.
--
-- Standings count alcohol units from live and posted nights (a cancelled night
-- drops out, suspicious drinks never count), by when each drink was drunk.
-- Units are rounded to one decimal before ranking, so people who show the same
-- number share the place. Mate challenges are newer than single-beer legacy
-- sessions, so only session_beers rows count.
--
-- The read functions run with definer rights because the app may not read
-- other people's live nights. Each one checks who may see the challenge and
-- returns units and places only, never drinks.

create or replace function public.mate_challenge_standings(target_challenge_id uuid)
returns table (user_id uuid, rank integer, units double precision)
language sql
stable
security definer
set search_path = public
as $$
  with target as (
    select *
    from public.mate_challenges
    where mate_challenges.id = target_challenge_id
  ),
  players as (
    select member.user_id
    from public.mate_challenge_members as member
    join target on target.id = member.challenge_id
    where member.status = 'in'
  ),
  drinks as (
    select
      sessions.user_id,
      public.beerva_challenge_progress_value(
        'alcohol_units',
        session_beers.volume,
        session_beers.quantity::numeric,
        session_beers.abv::numeric
      ) as units
    from players
    join public.sessions
      on sessions.user_id = players.user_id
     and sessions.status in ('active', 'published')
    join public.session_beers on session_beers.session_id = sessions.id
    cross join target
    where coalesce(session_beers.excluded_from_stats, false) = false
      and coalesce(session_beers.consumed_at, sessions.started_at, sessions.created_at) >= target.starts_at
      and coalesce(session_beers.consumed_at, sessions.started_at, sessions.created_at) < target.ends_at
  ),
  totals as (
    select
      players.user_id,
      round(coalesce(sum(drinks.units), 0)::numeric, 1)::double precision as units
    from players
    left join drinks on drinks.user_id = players.user_id
    group by players.user_id
  )
  select
    totals.user_id,
    (rank() over (order by totals.units desc))::integer,
    totals.units
  from totals;
$$;

revoke execute on function public.mate_challenge_standings(uuid) from public, anon, authenticated;

-- Everything Compete needs: your invitations, your challenges from the last
-- two weeks with your place, the leader and the person to beat (the one just
-- above you, or second place if you lead), and visible challenges you watch.
create or replace function public.get_mate_challenges()
returns table (
  id uuid,
  title text,
  stakes text,
  length_kind text,
  visibility text,
  starts_at timestamp with time zone,
  ends_at timestamp with time zone,
  settled_at timestamp with time zone,
  created_by uuid,
  creator_username text,
  my_status text,
  role text,
  member_count integer,
  my_rank integer,
  my_units double precision,
  leader_user_id uuid,
  leader_username text,
  leader_units double precision,
  rival_username text,
  rival_units double precision
)
language sql
stable
security definer
set search_path = public
as $$
  with viewer as (
    select (select auth.uid()) as user_id
  ),
  mine as (
    select challenge.*, member.status as my_status, 'member'::text as role
    from public.mate_challenges as challenge
    join public.mate_challenge_members as member on member.challenge_id = challenge.id
    join viewer on viewer.user_id = member.user_id
    where challenge.cancelled_at is null
      and (
        (member.status = 'invited' and challenge.ends_at > now())
        or (member.status = 'in' and challenge.ends_at > now() - interval '14 days')
      )
  ),
  watching as (
    select challenge.*, null::text as my_status, 'watcher'::text as role
    from public.mate_challenges as challenge
    cross join viewer
    where challenge.visibility = 'mates'
      and challenge.cancelled_at is null
      and challenge.ends_at > now()
      and not exists (
        select 1
        from public.mate_challenge_members as member
        where member.challenge_id = challenge.id
          and member.user_id = viewer.user_id
      )
      and exists (
        select 1
        from public.mate_challenge_members as member
        join public.follows
          on follows.following_id = member.user_id
         and follows.follower_id = viewer.user_id
        where member.challenge_id = challenge.id
          and member.status = 'in'
      )
  ),
  listed as (
    select * from mine
    union all
    select * from watching
  ),
  standings as (
    select listed.id as challenge_id, board.user_id, board.rank, board.units
    from listed
    cross join lateral (
      select member.user_id, member.final_rank as rank, member.final_units as units
      from public.mate_challenge_members as member
      where listed.settled_at is not null
        and member.challenge_id = listed.id
        and member.status = 'in'
      union all
      select live.user_id, live.rank, live.units
      from public.mate_challenge_standings(listed.id) as live
      where listed.settled_at is null
    ) as board
  ),
  ordered as (
    select
      standings.*,
      profiles.username,
      row_number() over (
        partition by standings.challenge_id
        order by standings.rank asc nulls last, standings.units desc nulls last, profiles.username asc nulls last, standings.user_id asc
      ) as position
    from standings
    left join public.profiles on profiles.id = standings.user_id
  )
  select
    listed.id,
    listed.title,
    listed.stakes,
    listed.length_kind,
    listed.visibility,
    listed.starts_at,
    listed.ends_at,
    listed.settled_at,
    listed.created_by,
    creator.username,
    listed.my_status,
    listed.role,
    (select count(*)::integer from ordered as counted where counted.challenge_id = listed.id),
    me.rank,
    me.units,
    leader.user_id,
    leader.username,
    leader.units,
    rival.username,
    rival.units
  from listed
  left join public.profiles as creator on creator.id = listed.created_by
  left join ordered as me
    on me.challenge_id = listed.id
   and me.user_id = (select viewer.user_id from viewer)
  left join ordered as leader
    on leader.challenge_id = listed.id
   and leader.position = 1
  left join ordered as rival
    on rival.challenge_id = listed.id
   and me.position is not null
   and rival.position = case when me.position = 1 then 2 else me.position - 1 end
  where (select viewer.user_id from viewer) is not null
  order by listed.ends_at asc, listed.id asc;
$$;

-- One challenge for its page: details, your status, and everyone in it or
-- invited, with live standings (or the frozen ones once settled).
create or replace function public.get_mate_challenge(target_challenge_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  viewer_id uuid := auth.uid();
  target public.mate_challenges%rowtype;
  viewer_status text;
  members_json jsonb;
begin
  if viewer_id is null then
    raise exception 'Sign in to see challenges.';
  end if;

  select * into target from public.mate_challenges where id = target_challenge_id;
  if target.id is null or not public.can_view_mate_challenge(target.id) then
    raise exception 'This challenge is private.';
  end if;

  select member.status into viewer_status
  from public.mate_challenge_members as member
  where member.challenge_id = target.id
    and member.user_id = viewer_id;

  select coalesce(jsonb_agg(jsonb_build_object(
      'user_id', board.user_id,
      'username', profiles.username,
      'avatar_url', profiles.avatar_url,
      'status', board.status,
      'rank', board.rank,
      'units', board.units
    ) order by (board.status = 'in') desc, board.rank asc nulls last, profiles.username asc nulls last), '[]'::jsonb)
  into members_json
  from (
    select
      member.user_id,
      member.status,
      case when target.settled_at is not null then member.final_rank else live.rank end as rank,
      case when target.settled_at is not null then member.final_units else live.units end as units
    from public.mate_challenge_members as member
    left join public.mate_challenge_standings(target.id) as live on live.user_id = member.user_id
    where member.challenge_id = target.id
      and (
        member.status = 'in'
        or (member.status = 'invited' and target.ends_at > now() and target.cancelled_at is null)
      )
  ) as board
  left join public.profiles on profiles.id = board.user_id;

  return jsonb_build_object(
    'id', target.id,
    'title', target.title,
    'stakes', target.stakes,
    'length_kind', target.length_kind,
    'visibility', target.visibility,
    'starts_at', target.starts_at,
    'ends_at', target.ends_at,
    'cancelled_at', target.cancelled_at,
    'settled_at', target.settled_at,
    'created_by', target.created_by,
    'my_status', viewer_status,
    'members', members_json
  );
end;
$$;

-- Settled, visible results for Home: to the people in them and to anyone who
-- follows one of them. Newest first, paged by offset like the other feeds.
create or replace function public.get_mate_challenge_feed(page_offset integer default 0, page_size integer default 10)
returns table (
  id uuid,
  title text,
  stakes text,
  length_kind text,
  ends_at timestamp with time zone,
  players integer,
  podium jsonb
)
language sql
stable
security definer
set search_path = public
as $$
  with viewer as (
    select (select auth.uid()) as user_id
  ),
  results as (
    select challenge.*
    from public.mate_challenges as challenge
    cross join viewer
    where challenge.visibility = 'mates'
      and challenge.settled_at is not null
      and challenge.cancelled_at is null
      and (
        select count(*)
        from public.mate_challenge_members as counted
        where counted.challenge_id = challenge.id
          and counted.status = 'in'
      ) > 1
      and exists (
        select 1
        from public.mate_challenge_members as member
        left join public.follows
          on follows.following_id = member.user_id
         and follows.follower_id = viewer.user_id
        where member.challenge_id = challenge.id
          and member.status = 'in'
          and (member.user_id = viewer.user_id or follows.follower_id is not null)
      )
    order by challenge.ends_at desc, challenge.id desc
    offset greatest(coalesce(page_offset, 0), 0)
    limit least(greatest(coalesce(page_size, 10), 1), 50)
  )
  select
    results.id,
    results.title,
    results.stakes,
    results.length_kind,
    results.ends_at,
    (
      select count(*)::integer
      from public.mate_challenge_members as counted
      where counted.challenge_id = results.id
        and counted.status = 'in'
    ),
    (
      select coalesce(jsonb_agg(jsonb_build_object(
          'user_id', top.user_id,
          'username', profiles.username,
          'avatar_url', profiles.avatar_url,
          'status', 'in',
          'rank', top.final_rank,
          'units', top.final_units
        ) order by top.final_rank asc, profiles.username asc nulls last), '[]'::jsonb)
      from (
        select *
        from public.mate_challenge_members as member
        where member.challenge_id = results.id
          and member.status = 'in'
        order by member.final_rank asc, member.user_id asc
        limit 3
      ) as top
      left join public.profiles on profiles.id = top.user_id
    )
  from results
  order by results.ends_at desc, results.id desc;
$$;

-- Challenges this person won against at least one mate.
create or replace function public.get_mate_challenge_wins(target_user_id uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::integer
  from public.mate_challenge_members as member
  join public.mate_challenges as challenge on challenge.id = member.challenge_id
  where member.user_id = target_user_id
    and member.status = 'in'
    and member.final_rank = 1
    and challenge.settled_at is not null
    and challenge.cancelled_at is null
    and (
      select count(*)
      from public.mate_challenge_members as rival
      where rival.challenge_id = challenge.id
        and rival.status = 'in'
    ) > 1;
$$;

-- Settles ended challenges: final places, then one result notification per
-- person. A challenge nobody joined tells only its creator. Runs once per
-- challenge, whatever happens to the nights afterwards.
create or replace function public.settle_due_mate_challenges(batch_size integer default 50)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  target public.mate_challenges%rowtype;
  player_count integer;
  first_winner uuid;
  settled_count integer := 0;
begin
  for target in
    select *
    from public.mate_challenges
    where mate_challenges.settled_at is null
      and mate_challenges.cancelled_at is null
      and mate_challenges.ends_at <= now()
    order by mate_challenges.ends_at asc
    limit least(greatest(coalesce(batch_size, 50), 1), 200)
    for update skip locked
  loop
    update public.mate_challenge_members as member
    set final_rank = live.rank, final_units = live.units
    from public.mate_challenge_standings(target.id) as live
    where member.challenge_id = target.id
      and member.user_id = live.user_id;

    update public.mate_challenges set settled_at = now() where id = target.id;

    select count(*) into player_count
    from public.mate_challenge_members as member
    where member.challenge_id = target.id
      and member.status = 'in';

    if player_count <= 1 then
      insert into public.notifications (user_id, actor_id, type, reference_id, metadata)
      values (
        target.created_by,
        target.created_by,
        'mate_challenge_result',
        target.id,
        public.mate_challenge_notification_metadata(target.id) || jsonb_build_object('outcome', 'nobody')
      );
    else
      select member.user_id into first_winner
      from public.mate_challenge_members as member
      left join public.profiles on profiles.id = member.user_id
      where member.challenge_id = target.id
        and member.status = 'in'
        and member.final_rank = 1
      order by profiles.username asc nulls last, member.user_id asc
      limit 1;

      insert into public.notifications (user_id, actor_id, type, reference_id, metadata)
      select
        member.user_id,
        first_winner,
        'mate_challenge_result',
        target.id,
        public.mate_challenge_notification_metadata(target.id) || jsonb_build_object(
          'outcome', 'result',
          'place', member.final_rank,
          'units', member.final_units,
          'players', player_count,
          'won', member.final_rank = 1,
          -- The other winners, so "You and mads tied" and "mads won" read right.
          'winner_names', (
            select coalesce(jsonb_agg(profiles.username order by profiles.username), '[]'::jsonb)
            from public.mate_challenge_members as winner
            join public.profiles on profiles.id = winner.user_id
            where winner.challenge_id = target.id
              and winner.status = 'in'
              and winner.final_rank = 1
              and winner.user_id <> member.user_id
          )
        )
      from public.mate_challenge_members as member
      where member.challenge_id = target.id
        and member.status = 'in';
    end if;

    settled_count := settled_count + 1;
  end loop;

  return settled_count;
end;
$$;

revoke execute on function public.get_mate_challenges() from public, anon;
grant execute on function public.get_mate_challenges() to authenticated;
revoke execute on function public.get_mate_challenge(uuid) from public, anon;
grant execute on function public.get_mate_challenge(uuid) to authenticated;
revoke execute on function public.get_mate_challenge_feed(integer, integer) from public, anon;
grant execute on function public.get_mate_challenge_feed(integer, integer) to authenticated;
revoke execute on function public.get_mate_challenge_wins(uuid) from public, anon;
grant execute on function public.get_mate_challenge_wins(uuid) to authenticated;
revoke execute on function public.settle_due_mate_challenges(integer) from public, anon, authenticated;
grant execute on function public.settle_due_mate_challenges(integer) to service_role;

-- Settle every 15 minutes. pg_cron is already installed on the project (see
-- 20260520120000); the check keeps this file loadable without it, as in the
-- PGlite tests.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'beerva-settle-mate-challenges') then
      perform cron.unschedule('beerva-settle-mate-challenges');
    end if;

    perform cron.schedule(
      'beerva-settle-mate-challenges',
      '*/15 * * * *',
      $job$select public.settle_due_mate_challenges(50);$job$
    );
  end if;
end;
$$;

notify pgrst, 'reload schema';
```

- [ ] **Step 3: Run the check and see it pass**

Run: `node scripts/sql/mateChallenges.check.mjs`
Expected: every `ok` line from both parts, then `mate challenge checks passed`.

- [ ] **Step 4: Run the other SQL checks, which must still pass**

Run: `for f in scripts/sql/*.check.mjs; do node "$f" || exit 1; done`
Expected: each check ends with its `passed` line.

- [ ] **Step 5: Commit**

```bash
git add scripts/sql/mateChallenges.check.mjs supabase/migrations/20261201151000_add_mate_challenge_standings.sql
git commit -m "feat(mate-challenges): live standings, reads, settling, feed and wins

Units from live and posted nights by drink time, ties share a place.
Compete list, challenge page, Home results and win counts, all checking
who may see what. Ended challenges settle every 15 minutes, once.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoVcVcRiWBqkMMSTcLa"
```

---

### Task 3: Shared copy, app helpers, link parser and their tests

**Files:**
- Create: `scripts/mateChallenges.test.js`
- Create: `supabase/functions/_shared/mateChallengeCopy.ts`
- Create: `src/lib/mateChallenges.ts`
- Create: `src/lib/mateChallengeLaunchParams.ts`
- Modify: `package.json`

- [ ] **Step 1: Write the failing test**

Create `scripts/mateChallenges.test.js`. Section 9 (wiring) is added in Task 4 once the wiring exists.

```js
// Mate challenges in the app: the shared push copy, the pure helpers (wording,
// the 06:00 day, grouping, trophy), the push link parser, and source checks
// that keep the feature wired up.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');

// Load TypeScript modules, and the TypeScript they import, from source.
require.extensions['.ts'] = (module, filename) => {
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { esModuleInterop: true, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    fileName: filename,
  });
  module._compile(outputText, filename);
};

const copy = require(path.join(root, 'supabase/functions/_shared/mateChallengeCopy.ts'));
const lib = require(path.join(root, 'src/lib/mateChallenges.ts'));
const launch = require(path.join(root, 'src/lib/mateChallengeLaunchParams.ts'));

// 1. Places and names.
assert.deepEqual(
  [1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(copy.formatPlace),
  ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st', '111th']
);
assert.equal(copy.joinNames([]), '');
assert.equal(copy.joinNames(['mads']), 'mads');
assert.equal(copy.joinNames(['mads', 'sofie']), 'mads and sofie');
assert.equal(copy.joinNames(['a', 'b', 'c']), 'a, b and c');

// 2. Push and in-app copy.
const meta = { challenge_title: 'Tonight', stakes: 'Loser buys the next round' };
const words = (type, actor, metadata) => copy.buildMateChallengeCopy(type, actor, metadata);
assert.deepEqual(words('mate_challenge_invite', 'mads', meta), { title: 'You have been challenged', body: 'mads challenged you: Tonight. Loser buys the next round.' });
assert.deepEqual(words('mate_challenge_invite', 'tobi', { ...meta, rematch: true }), { title: 'Rematch!', body: 'tobi wants revenge: Tonight. Loser buys the next round.' });
assert.deepEqual(words('mate_challenge_response', 'mads', { challenge_title: 'Tonight', response: 'in' }), { title: 'Game on', body: 'mads is in: Tonight.' });
assert.deepEqual(words('mate_challenge_response', 'mads', { challenge_title: 'Tonight', response: 'declined' }), { title: 'Not tonight', body: "mads can't make it: Tonight." });
assert.deepEqual(words('mate_challenge_cancelled', 'mads', { challenge_title: 'Tonight' }), { title: 'Challenge called off', body: 'mads called off Tonight.' });
assert.deepEqual(words('mate_challenge_result', 'tobi', { ...meta, outcome: 'nobody' }), { title: 'Nobody took you up on it', body: 'Nobody took you up on Tonight. Rematch?' });
assert.deepEqual(words('mate_challenge_result', 'tobi', { ...meta, outcome: 'result', won: true, place: 1, winner_names: [] }), { title: 'You won!', body: 'You won Tonight. Loser buys the next round.' });
assert.deepEqual(words('mate_challenge_result', 'tobi', { ...meta, outcome: 'result', won: true, place: 1, winner_names: ['mads'] }), { title: 'Joint winners', body: 'You and mads tied for first in Tonight. Loser buys the next round.' });
assert.deepEqual(words('mate_challenge_result', 'mads', { ...meta, outcome: 'result', won: false, place: 2, winner_names: ['mads'] }), { title: 'Challenge over', body: 'You finished 2nd. mads won Tonight. Loser buys the next round.' });
assert.deepEqual(words('mate_challenge_invite', '', {}), { title: 'You have been challenged', body: 'A mate challenged you: your challenge.' });

// 3. Gaps in drinks: a pint of 4.6% pilsner is about 1.7 units.
assert.ok(Math.abs(lib.UNITS_PER_PINT - 1.718) < 0.001);
assert.equal(lib.formatGapInDrinks(0.3), 'a sip');
assert.equal(lib.formatGapInDrinks(0.8), 'about half a pint');
assert.equal(lib.formatGapInDrinks(-0.8), 'about half a pint');
assert.equal(lib.formatGapInDrinks(1.7), 'about a pint');
assert.equal(lib.formatGapInDrinks(2.6), 'about 2 pints');
assert.equal(lib.formatGapInDrinks(6.9), 'about 4 pints');
assert.equal(lib.formatUnits(3.44), '3.4 units');

// 4. Standings in words.
const standing = (myRank, myUnits, rivalUsername, rivalUnits) => ({ myRank, myUnits, rivalUsername, rivalUnits });
assert.equal(lib.describeStanding(standing(2, 3.4, 'mads', 4.2)), '2nd, about half a pint behind mads');
assert.equal(lib.describeStanding(standing(1, 4.2, 'tobi', 3.4)), '1st, about half a pint ahead of tobi');
assert.equal(lib.describeStanding(standing(1, 3, 'mads', 3)), '1st, level with mads');
assert.equal(lib.describeStanding(standing(1, 0, null, null)), '1st, waiting for your mates');
assert.equal(lib.describeStanding(standing(null, null, null, null)), null);
assert.equal(lib.describeGap(standing(2, 3.4, 'mads', 4.2)), 'about half a pint behind mads');
const member = (userId, username, status, rank, units) => ({ userId, username, avatarUrl: null, status, rank, units });
const people = [member('m', 'mads', 'in', 1, 4.2), member('t', 'tobi', 'in', 2, 3.4), member('s', 'sofie', 'in', 3, 1.1), member('x', 'nina', 'invited', null, null)];
assert.deepEqual(lib.getMemberStanding(people, 't'), standing(2, 3.4, 'mads', 4.2));
assert.deepEqual(lib.getMemberStanding(people, 'm'), standing(1, 4.2, 'tobi', 3.4));
assert.deepEqual(lib.getMemberStanding(people, 's'), standing(3, 1.1, 'tobi', 3.4));
assert.equal(lib.getMemberStanding(people, 'x'), null, 'invited people have no standing');
assert.equal(lib.getMemberStanding(people, null), null);

// 5. Days run 06:00 to 06:00 in Copenhagen, whatever the phone's time zone.
const TUE_EVENING = new Date('2026-12-01T19:00:00Z'); // Tuesday 20:00
const WED_NIGHT = new Date('2026-12-02T01:00:00Z'); // Wednesday 02:00
assert.equal(lib.getDrinkingDayKey(TUE_EVENING), '2026-12-01');
assert.equal(lib.getDrinkingDayKey(WED_NIGHT), '2026-12-01');
assert.equal(lib.getDrinkingDayKey(new Date('2027-06-30T03:30:00Z')), '2027-06-29', 'summer time: 05:30 is still the night before');
assert.equal(lib.addDays('2026-12-31', 1), '2027-01-01');
assert.equal(lib.daysBetween('2026-12-01', '2026-12-04'), 3);
assert.equal(lib.formatDayKey('2026-12-10'), 'Thu 10 Dec');
const preview = (kind, at, start, end) => lib.describeWindowPreview(lib.previewMateChallengeWindow(kind, start, end, at), at);
assert.equal(preview('tonight', TUE_EVENING), 'Ends 06:00 tomorrow');
assert.equal(preview('tonight', WED_NIGHT), 'Ends 06:00 this morning');
assert.equal(preview('weekend', TUE_EVENING), 'Starts Friday 06:00, ends Monday 06:00');
assert.equal(preview('weekend', new Date('2026-12-05T20:00:00Z')), 'Ends Monday 06:00');
assert.equal(preview('week', TUE_EVENING), 'Ends Monday 06:00');
assert.equal(preview('week', new Date('2026-12-07T02:00:00Z')), 'Ends 06:00 this morning');
assert.equal(preview('custom', TUE_EVENING, '2026-12-01', '2026-12-03'), 'Ends Friday 06:00');
assert.equal(preview('custom', TUE_EVENING, '2026-12-10', '2026-12-12'), 'Starts Thu 10 Dec 06:00, ends Sun 13 Dec 06:00');

// 6. Phases, cards, the page and the Log line.
const summary = (overrides) => ({
  id: 'c1', title: 'Tonight', stakes: null, lengthKind: 'tonight', visibility: 'private',
  startsAt: '2026-12-01T18:00:00Z', endsAt: '2026-12-02T05:00:00Z', settledAt: null, createdBy: 't', creatorUsername: 'tobi',
  myStatus: 'in', role: 'member', memberCount: 2, myRank: 2, myUnits: 3.4,
  leaderUserId: 'm', leaderUsername: 'mads', leaderUnits: 4.2, rivalUsername: 'mads', rivalUnits: 4.2,
  ...overrides,
});
const AFTER = new Date('2026-12-02T09:00:00Z');
assert.equal(lib.getMateChallengePhase(summary(), TUE_EVENING), 'live');
assert.equal(lib.getMateChallengePhase(summary({ startsAt: '2026-12-04T05:00:00Z', endsAt: '2026-12-07T05:00:00Z' }), TUE_EVENING), 'upcoming');
assert.equal(lib.getMateChallengePhase(summary(), AFTER), 'finished');
assert.equal(lib.getMateChallengePhase({ ...summary(), cancelledAt: '2026-12-01T19:30:00Z' }, TUE_EVENING), 'cancelled');
assert.equal(lib.describeMateChallengeCard(summary(), TUE_EVENING), '2nd, about half a pint behind mads, 10h left');
assert.equal(lib.describeMateChallengeCard(summary({ myStatus: 'invited', createdBy: 's', creatorUsername: 'sofie' }), TUE_EVENING), 'sofie challenged you, 10h left');
assert.equal(lib.describeMateChallengeCard(summary({ startsAt: '2026-12-04T05:00:00Z', endsAt: '2026-12-07T05:00:00Z' }), TUE_EVENING), 'Starts Friday 06:00');
assert.equal(lib.describeMateChallengeCard(summary({ myRank: 1, myUnits: 12.6, rivalUnits: 9.1 }), AFTER), 'You won');
assert.equal(lib.describeMateChallengeCard(summary({ myRank: 1, myUnits: 9.1, rivalUnits: 9.1 }), AFTER), 'You tied for first with mads');
assert.equal(lib.describeMateChallengeCard(summary(), AFTER), 'You finished 2nd. mads won');
assert.equal(lib.describeMateChallengeCard(summary({ role: 'watcher', myStatus: null, myRank: null, leaderUsername: 'jonas', leaderUnits: 5.1 }), TUE_EVENING), 'jonas leads with 5.1 units, 10h left');
assert.equal(lib.describeMateChallengeCard(summary({ role: 'watcher', myStatus: null, myRank: null, leaderUnits: 0 }), TUE_EVENING), 'Nobody has a drink in yet, 10h left');
assert.equal(lib.formatTimeLeft('2026-12-01T19:45:00Z', TUE_EVENING), '45m left');
assert.equal(lib.formatTimeLeft('2026-12-05T19:00:00Z', TUE_EVENING), '4 days left');
assert.equal(lib.formatTimeLeft('2026-12-01T18:00:00Z', TUE_EVENING), 'ended');
assert.equal(lib.describeChallengeWindow({ startsAt: '2026-12-01T18:00:00Z', endsAt: '2026-12-02T05:00:00Z' }, TUE_EVENING), 'Ends 06:00 tomorrow, 10h left');
assert.equal(lib.describeChallengeWindow({ startsAt: '2026-12-04T05:00:00Z', endsAt: '2026-12-07T05:00:00Z' }, TUE_EVENING), 'Starts Friday 06:00');
assert.equal(lib.describeChallengeWindow({ startsAt: '2026-12-01T18:00:00Z', endsAt: '2026-12-02T05:00:00Z', cancelledAt: '2026-12-01T19:00:00Z' }, TUE_EVENING), 'Called off');
assert.equal(lib.getViewerRole({ myStatus: 'in', createdBy: 't' }, 't'), 'creator');
assert.equal(lib.getViewerRole({ myStatus: 'in', createdBy: 't' }, 'm'), 'member');
assert.equal(lib.getViewerRole({ myStatus: 'invited', createdBy: 't' }, 'm'), 'invitee');
assert.equal(lib.getViewerRole({ myStatus: 'left', createdBy: 't' }, 'm'), 'watcher');
const list = [
  summary({ id: 'done', startsAt: '2026-11-30T18:00:00Z', endsAt: '2026-12-01T05:00:00Z' }),
  summary({ id: 'watch', role: 'watcher', myStatus: null }),
  summary({ id: 'later', startsAt: '2026-12-04T05:00:00Z', endsAt: '2026-12-07T05:00:00Z' }),
  summary({ id: 'live' }),
  summary({ id: 'invite', myStatus: 'invited' }),
];
const groups = lib.groupMateChallenges(list, TUE_EVENING);
assert.deepEqual(groups.mine.map((challenge) => challenge.id), ['invite', 'live', 'later', 'done']);
assert.deepEqual(groups.watching.map((challenge) => challenge.id), ['watch']);
assert.equal(lib.pickLiveMateChallenge(list, TUE_EVENING).id, 'live');
assert.equal(lib.describeLiveLine(lib.pickLiveMateChallenge(list, TUE_EVENING)), 'Tonight: 2nd, about half a pint behind mads');
assert.equal(lib.pickLiveMateChallenge([list[0], list[1]], TUE_EVENING), null, 'not finished ones, not ones you only watch');

// 7. Rows from the database, results and the trophy.
const mapped = lib.mapMateChallengeSummaryRow({ id: 'c1', title: ' Tonight ', stakes: '', length_kind: 'tonight', visibility: 'mates', starts_at: 'a', ends_at: 'b', created_by: 'u', my_status: 'in', role: 'member', member_count: '3', my_rank: 2, my_units: '3.4', rival_units: null });
assert.deepEqual([mapped.title, mapped.stakes, mapped.visibility, mapped.memberCount, mapped.myUnits, mapped.rivalUnits, mapped.role], ['Tonight', null, 'mates', 3, 3.4, null, 'member']);
assert.equal(lib.mapMateChallengeSummaryRow({ title: 'no id' }), null);
const detail = lib.mapMateChallengeDetail({ id: 'c1', title: 'Tonight', length_kind: 'week', visibility: 'private', starts_at: 'a', ends_at: 'b', created_by: 'u', my_status: null, members: [{ user_id: 'm', username: 'mads', status: 'in', rank: 1, units: 4.2 }, { username: 'no id' }] });
assert.deepEqual([detail.myStatus, detail.lengthKind, detail.members.length, detail.members[0].units, detail.cancelledAt], [null, 'week', 1, 4.2, null]);
assert.equal(lib.mapMateChallengeDetail(null), null);
const result = lib.mapMateChallengeFeedRow({ id: 'r1', title: 'Julefrokost warm-up', ends_at: 'x', players: 3, podium: [{ user_id: 's', username: 'sofie', rank: 1, units: 8.4 }, { user_id: 'm', username: 'mads', rank: 2, units: 7.9 }] });
assert.equal(lib.describeResultHeadline(result), 'sofie won Julefrokost warm-up');
assert.equal(lib.describeResultHeadline({ ...result, podium: result.podium.map((entry) => ({ ...entry, rank: 1 })) }), 'sofie and mads tied in Julefrokost warm-up');
assert.deepEqual(lib.buildMateChallengeTrophy(2), { id: 'mate-challenge-wins', title: 'Mate challenges won', description: 'Won 2 mate challenges.', kind: 'challenge', earned: true });
assert.equal(lib.buildMateChallengeTrophy(1).description, 'Won 1 mate challenge.');
assert.deepEqual([lib.buildMateChallengeTrophy(0).earned, lib.buildMateChallengeTrophy(0).description], [false, 'Win a challenge against your mates.']);
assert.equal(lib.getDefaultTitle('weekend'), 'This weekend');

// 8. Push links.
const ID = '70000000-0000-4000-8000-000000000001';
assert.deepEqual(launch.getMateChallengeLaunchParamsFromSearch(`?mate_challenge=${ID}&notificationId=n1`), { challengeId: ID, notificationId: 'n1' });
assert.equal(launch.getMateChallengeLaunchParamsFromSearch('?mate_challenge=not-an-id'), null);
assert.equal(launch.getMateChallengeLaunchParamsFromSearch('?recap=2026-11-23'), null);

console.log('mate challenge tests passed');
```

- [ ] **Step 2: Run it and see it fail**

Run: `node scripts/mateChallenges.test.js`
Expected: FAIL with `Cannot find module '.../supabase/functions/_shared/mateChallengeCopy.ts'`.

- [ ] **Step 3: Write the shared copy**

Create `supabase/functions/_shared/mateChallengeCopy.ts`:

```ts
// Push and in-app copy for mate challenges.
//
// Imported by the send-push Edge Function (Deno) and by the app, so a push and
// the notifications list always say the same thing. Keep it free of imports
// so both runtimes can load it.

export type MateChallengeMetadata = {
  challenge_id?: string | null;
  challenge_title?: string | null;
  stakes?: string | null;
  length_kind?: string | null;
  ends_at?: string | null;
  rematch?: boolean | null;
  response?: string | null;
  outcome?: string | null;
  place?: number | string | null;
  units?: number | string | null;
  players?: number | string | null;
  won?: boolean | null;
  winner_names?: unknown;
};

export type MateChallengeCopy = {
  title: string;
  body: string;
};

const clean = (value: unknown) => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

const toCount = (value: unknown) => {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? Math.max(0, Math.round(parsed)) : 0;
};

const toNames = (value: unknown) => (
  Array.isArray(value)
    ? value
      .filter((name): name is string => typeof name === 'string' && name.trim().length > 0)
      .map((name) => name.trim())
    : []
);

const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);

// 1st, 2nd, 3rd, 4th ... 11th, 12th, 13th ... 21st.
export const formatPlace = (place: number) => {
  const value = Math.max(0, Math.round(place));
  const lastTwo = value % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return `${value}th`;
  const suffix = ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[value % 10] || 'th';
  return `${value}${suffix}`;
};

// "mads", "mads and sofie", "mads, sofie and jonas".
export const joinNames = (names: string[]) => {
  if (names.length <= 1) return names[0] || '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
};

export const buildMateChallengeCopy = (
  type: string,
  actorName: string,
  metadata?: MateChallengeMetadata | null
): MateChallengeCopy => {
  const actor = clean(actorName) || 'A mate';
  const title = clean(metadata?.challenge_title) || 'your challenge';
  const stakes = clean(metadata?.stakes);
  const withStakes = (text: string) => (stakes ? `${sentence(text)} ${sentence(stakes)}` : sentence(text));

  if (type === 'mate_challenge_invite') {
    return metadata?.rematch === true
      ? { title: 'Rematch!', body: withStakes(`${actor} wants revenge: ${title}`) }
      : { title: 'You have been challenged', body: withStakes(`${actor} challenged you: ${title}`) };
  }

  if (type === 'mate_challenge_response') {
    return metadata?.response === 'in'
      ? { title: 'Game on', body: sentence(`${actor} is in: ${title}`) }
      : { title: 'Not tonight', body: sentence(`${actor} can't make it: ${title}`) };
  }

  if (type === 'mate_challenge_cancelled') {
    return { title: 'Challenge called off', body: sentence(`${actor} called off ${title}`) };
  }

  if (type === 'mate_challenge_result') {
    if (metadata?.outcome === 'nobody') {
      return { title: 'Nobody took you up on it', body: `Nobody took you up on ${title}. Rematch?` };
    }
    // winner_names holds the other winners, never the reader.
    const others = toNames(metadata?.winner_names);
    if (metadata?.won === true) {
      return others.length > 0
        ? { title: 'Joint winners', body: withStakes(`You and ${joinNames(others)} tied for first in ${title}`) }
        : { title: 'You won!', body: withStakes(`You won ${title}`) };
    }
    const place = toCount(metadata?.place);
    const placeText = place > 0 ? `You finished ${formatPlace(place)}. ` : '';
    return others.length > 0
      ? { title: 'Challenge over', body: withStakes(`${placeText}${joinNames(others)} won ${title}`) }
      : { title: 'Challenge over', body: sentence(`${placeText}${title} is over`) };
  }

  return { title: 'Beerva', body: sentence(title) };
};
```

- [ ] **Step 4: Write the app helpers**

Create `src/lib/mateChallenges.ts`:

```ts
// Mate challenges: the pure rules behind the Compete cards, the challenge
// page, the form and the Log line. No Supabase here (mateChallengesApi.ts
// talks to the database), so the wording and the time maths can be tested
// directly. Days run 06:00 to 06:00 in Copenhagen, as on the server.
import { formatPlace, joinNames } from '../../supabase/functions/_shared/mateChallengeCopy';
import type { TrophyDefinition } from './profileStats';

export type MateChallengeLengthKind = 'tonight' | 'weekend' | 'week' | 'custom';
export type MateChallengeVisibility = 'private' | 'mates';
export type MateChallengeMemberStatus = 'invited' | 'in' | 'declined' | 'left';
export type MateChallengeRole = 'member' | 'watcher';
export type MateChallengePhase = 'upcoming' | 'live' | 'finished' | 'cancelled';
export type MateChallengeViewerRole = 'creator' | 'member' | 'invitee' | 'watcher';

export const MATE_CHALLENGE_MAX_PEOPLE = 10;
export const MATE_CHALLENGE_TITLE_MAX = 40;
export const MATE_CHALLENGE_STAKES_MAX = 80;
export const MATE_CHALLENGE_CUSTOM_MAX_DAYS = 31;
export const MATE_CHALLENGE_CUSTOM_START_WITHIN_DAYS = 30;

export const MATE_CHALLENGE_LENGTHS: ReadonlyArray<{ kind: MateChallengeLengthKind; label: string }> = [
  { kind: 'tonight', label: 'Tonight' },
  { kind: 'weekend', label: 'This weekend' },
  { kind: 'week', label: 'This week' },
  { kind: 'custom', label: 'Custom' },
];

export const STAKES_SUGGESTIONS = [
  'Loser buys the next round',
  'Loser buys breakfast',
  'Winner picks the next bar',
  'Loser does a chug',
];

// A pint (568 ml) of 4.6% pilsner in Danish units: 568 x 0.046 x 0.789 / 12.
export const UNITS_PER_PINT = (568 * 0.046 * 0.789) / 12;

const LENGTH_KINDS: MateChallengeLengthKind[] = ['tonight', 'weekend', 'week', 'custom'];
const MEMBER_STATUSES: MateChallengeMemberStatus[] = ['invited', 'in', 'declined', 'left'];

const clean = (value: unknown) => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

const toNumberOrNull = (value: unknown) => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const toLengthKind = (value: unknown): MateChallengeLengthKind => (
  LENGTH_KINDS.includes(value as MateChallengeLengthKind) ? value as MateChallengeLengthKind : 'custom'
);

const toMemberStatus = (value: unknown): MateChallengeMemberStatus | null => (
  MEMBER_STATUSES.includes(value as MateChallengeMemberStatus) ? value as MateChallengeMemberStatus : null
);

// --- Rows from the database ---

export type MateChallengeSummaryRow = {
  id?: string | null;
  title?: string | null;
  stakes?: string | null;
  length_kind?: string | null;
  visibility?: string | null;
  starts_at?: string | null;
  ends_at?: string | null;
  settled_at?: string | null;
  created_by?: string | null;
  creator_username?: string | null;
  my_status?: string | null;
  role?: string | null;
  member_count?: number | string | null;
  my_rank?: number | string | null;
  my_units?: number | string | null;
  leader_user_id?: string | null;
  leader_username?: string | null;
  leader_units?: number | string | null;
  rival_username?: string | null;
  rival_units?: number | string | null;
};

export type MateChallengeSummary = {
  id: string;
  title: string;
  stakes: string | null;
  lengthKind: MateChallengeLengthKind;
  visibility: MateChallengeVisibility;
  startsAt: string;
  endsAt: string;
  settledAt: string | null;
  createdBy: string;
  creatorUsername: string | null;
  myStatus: MateChallengeMemberStatus | null;
  role: MateChallengeRole;
  memberCount: number;
  myRank: number | null;
  myUnits: number | null;
  leaderUserId: string | null;
  leaderUsername: string | null;
  leaderUnits: number | null;
  rivalUsername: string | null;
  rivalUnits: number | null;
};

export const mapMateChallengeSummaryRow = (row: MateChallengeSummaryRow): MateChallengeSummary | null => {
  const id = clean(row.id);
  const startsAt = clean(row.starts_at);
  const endsAt = clean(row.ends_at);
  const createdBy = clean(row.created_by);
  if (!id || !startsAt || !endsAt || !createdBy) return null;

  return {
    id,
    title: clean(row.title) || 'Mate challenge',
    stakes: clean(row.stakes),
    lengthKind: toLengthKind(row.length_kind),
    visibility: row.visibility === 'mates' ? 'mates' : 'private',
    startsAt,
    endsAt,
    settledAt: clean(row.settled_at),
    createdBy,
    creatorUsername: clean(row.creator_username),
    myStatus: toMemberStatus(row.my_status),
    role: row.role === 'watcher' ? 'watcher' : 'member',
    memberCount: Math.max(0, Math.round(toNumberOrNull(row.member_count) ?? 0)),
    myRank: toNumberOrNull(row.my_rank),
    myUnits: toNumberOrNull(row.my_units),
    leaderUserId: clean(row.leader_user_id),
    leaderUsername: clean(row.leader_username),
    leaderUnits: toNumberOrNull(row.leader_units),
    rivalUsername: clean(row.rival_username),
    rivalUnits: toNumberOrNull(row.rival_units),
  };
};

export type MateChallengeMember = {
  userId: string;
  username: string | null;
  avatarUrl: string | null;
  status: MateChallengeMemberStatus;
  rank: number | null;
  units: number | null;
};

type MateChallengeMemberRow = {
  user_id?: string | null;
  username?: string | null;
  avatar_url?: string | null;
  status?: string | null;
  rank?: number | string | null;
  units?: number | string | null;
};

const mapMember = (row: MateChallengeMemberRow): MateChallengeMember | null => {
  const userId = clean(row?.user_id);
  if (!userId) return null;
  return {
    userId,
    username: clean(row.username),
    avatarUrl: clean(row.avatar_url),
    status: toMemberStatus(row.status) || 'in',
    rank: toNumberOrNull(row.rank),
    units: toNumberOrNull(row.units),
  };
};

const mapMembers = (value: unknown) => (
  Array.isArray(value)
    ? (value as MateChallengeMemberRow[]).map(mapMember).filter((member): member is MateChallengeMember => Boolean(member))
    : []
);

export type MateChallengeDetail = {
  id: string;
  title: string;
  stakes: string | null;
  lengthKind: MateChallengeLengthKind;
  visibility: MateChallengeVisibility;
  startsAt: string;
  endsAt: string;
  cancelledAt: string | null;
  settledAt: string | null;
  createdBy: string;
  myStatus: MateChallengeMemberStatus | null;
  members: MateChallengeMember[];
};

export const mapMateChallengeDetail = (value: unknown): MateChallengeDetail | null => {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  const id = clean(row.id);
  const startsAt = clean(row.starts_at);
  const endsAt = clean(row.ends_at);
  const createdBy = clean(row.created_by);
  if (!id || !startsAt || !endsAt || !createdBy) return null;

  return {
    id,
    title: clean(row.title) || 'Mate challenge',
    stakes: clean(row.stakes),
    lengthKind: toLengthKind(row.length_kind),
    visibility: row.visibility === 'mates' ? 'mates' : 'private',
    startsAt,
    endsAt,
    cancelledAt: clean(row.cancelled_at),
    settledAt: clean(row.settled_at),
    createdBy,
    myStatus: toMemberStatus(row.my_status),
    members: mapMembers(row.members),
  };
};

export type MateChallengeFeedRow = {
  id?: string | null;
  title?: string | null;
  stakes?: string | null;
  length_kind?: string | null;
  ends_at?: string | null;
  players?: number | string | null;
  podium?: unknown;
};

export type MateChallengeResult = {
  id: string;
  title: string;
  stakes: string | null;
  lengthKind: MateChallengeLengthKind;
  endsAt: string;
  players: number;
  podium: MateChallengeMember[];
};

export const mapMateChallengeFeedRow = (row: MateChallengeFeedRow): MateChallengeResult | null => {
  const id = clean(row.id);
  const endsAt = clean(row.ends_at);
  if (!id || !endsAt) return null;
  return {
    id,
    title: clean(row.title) || 'Mate challenge',
    stakes: clean(row.stakes),
    lengthKind: toLengthKind(row.length_kind),
    endsAt,
    players: Math.max(0, Math.round(toNumberOrNull(row.players) ?? 0)),
    podium: mapMembers(row.podium),
  };
};

// --- Phases and roles ---

export const getMateChallengePhase = (
  challenge: { startsAt: string; endsAt: string; cancelledAt?: string | null },
  now: Date
): MateChallengePhase => {
  if (challenge.cancelledAt) return 'cancelled';
  const time = now.getTime();
  if (time >= new Date(challenge.endsAt).getTime()) return 'finished';
  if (time < new Date(challenge.startsAt).getTime()) return 'upcoming';
  return 'live';
};

export const getViewerRole = (
  detail: Pick<MateChallengeDetail, 'myStatus' | 'createdBy'>,
  currentUserId: string | null
): MateChallengeViewerRole => {
  if (detail.myStatus === 'invited') return 'invitee';
  if (detail.myStatus === 'in') return currentUserId && detail.createdBy === currentUserId ? 'creator' : 'member';
  return 'watcher';
};

// --- Wording ---

export const formatUnits = (units: number | null | undefined) => `${(units ?? 0).toFixed(1)} units`;

// The gap as something you can picture at the bar. Scoring stays in units.
export const formatGapInDrinks = (gapUnits: number) => {
  const pints = Math.abs(gapUnits) / UNITS_PER_PINT;
  if (pints < 0.25) return 'a sip';
  if (pints < 0.75) return 'about half a pint';
  if (pints < 1.5) return 'about a pint';
  return `about ${Math.round(pints)} pints`;
};

export type MateChallengeStanding = {
  myRank: number | null;
  myUnits: number | null;
  rivalUsername: string | null;
  rivalUnits: number | null;
};

// "about half a pint behind mads", "level with mads", "waiting for your mates".
export const describeGap = (standing: MateChallengeStanding) => {
  if (!standing.rivalUsername || standing.rivalUnits === null) return 'waiting for your mates';
  const gap = (standing.myUnits ?? 0) - standing.rivalUnits;
  if (Math.abs(gap) < 0.05) return `level with ${standing.rivalUsername}`;
  return gap > 0
    ? `${formatGapInDrinks(gap)} ahead of ${standing.rivalUsername}`
    : `${formatGapInDrinks(gap)} behind ${standing.rivalUsername}`;
};

// "2nd, about half a pint behind mads".
export const describeStanding = (standing: MateChallengeStanding) => {
  if (!standing.myRank) return null;
  return `${formatPlace(standing.myRank)}, ${describeGap(standing)}`;
};

// One member's standing on the challenge page, worked out like the list does:
// the person just above you, or second place if you lead.
export const getMemberStanding = (members: MateChallengeMember[], userId: string | null): MateChallengeStanding | null => {
  if (!userId) return null;
  const ranked = members
    .filter((member) => member.status === 'in')
    .sort((a, b) => (
      (a.rank ?? 99) - (b.rank ?? 99)
      || (b.units ?? 0) - (a.units ?? 0)
      || (a.username || '').localeCompare(b.username || '')
      || a.userId.localeCompare(b.userId)
    ));
  const index = ranked.findIndex((member) => member.userId === userId);
  if (index === -1) return null;
  const me = ranked[index];
  const rival = index === 0 ? ranked[1] : ranked[index - 1];
  return {
    myRank: me.rank,
    myUnits: me.units,
    rivalUsername: rival ? rival.username || 'a mate' : null,
    rivalUnits: rival ? rival.units : null,
  };
};

export const formatTimeLeft = (endsAt: string, now: Date) => {
  const remaining = new Date(endsAt).getTime() - now.getTime();
  if (!Number.isFinite(remaining) || remaining <= 0) return 'ended';
  const minutes = Math.ceil(remaining / 60000);
  if (minutes < 60) return `${minutes}m left`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h left`;
  return `${Math.floor(hours / 24)} days left`;
};

// --- The 06:00 day in Copenhagen ---

const COPENHAGEN = 'Europe/Copenhagen';
const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (value: number) => String(value).padStart(2, '0');

// Calendar days are "YYYY-MM-DD" keys, counted in UTC so clock changes never
// shift them.
const fromKey = (key: string) => {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
};
const toKey = (date: Date) => `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;

export const addDays = (key: string, days: number) => {
  const date = fromKey(key);
  date.setUTCDate(date.getUTCDate() + days);
  return toKey(date);
};

export const daysBetween = (fromDay: string, toDay: string) => (
  Math.round((fromKey(toDay).getTime() - fromKey(fromDay).getTime()) / 86400000)
);

const weekdayOf = (key: string) => fromKey(key).getUTCDay();

export const formatDayKey = (key: string) => {
  const date = fromKey(key);
  return `${WEEKDAYS_SHORT[date.getUTCDay()]} ${date.getUTCDate()} ${MONTHS_SHORT[date.getUTCMonth()]}`;
};

type WallClock = { dayKey: string; hour: number; minute: number };

// The date and time on a Copenhagen wall clock, whatever the phone's zone.
export const getCopenhagenWallClock = (date: Date): WallClock => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: COPENHAGEN,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value || 0);
  return { dayKey: `${get('year')}-${pad(get('month'))}-${pad(get('day'))}`, hour: get('hour') % 24, minute: get('minute') };
};

// The drinking day: before 06:00 it is still the night before.
export const getDrinkingDayKey = (now: Date) => {
  const wall = getCopenhagenWallClock(now);
  return wall.hour < 6 ? addDays(wall.dayKey, -1) : wall.dayKey;
};

// "06:00 tomorrow", "Friday 06:00", "Thu 10 Dec 06:00", seen from now.
const formatWhen = (dayKey: string, time: string, now: Date) => {
  const diff = daysBetween(getCopenhagenWallClock(now).dayKey, dayKey);
  if (diff === 0) return `${time} ${Number(time.slice(0, 2)) < 12 ? 'this morning' : 'today'}`;
  if (diff === 1) return `${time} tomorrow`;
  if (diff > 1 && diff < 7) return `${WEEKDAYS_LONG[weekdayOf(dayKey)]} ${time}`;
  return `${formatDayKey(dayKey)} ${time}`;
};

const formatInstant = (iso: string, now: Date) => {
  const wall = getCopenhagenWallClock(new Date(iso));
  return formatWhen(wall.dayKey, `${pad(wall.hour)}:${pad(wall.minute)}`, now);
};

export type MateChallengeWindowPreview = {
  startsNow: boolean;
  startDay: string;
  // The day whose 06:00 ends the challenge.
  endDay: string;
};

// The same windows the server works out, for the line above Send.
export const previewMateChallengeWindow = (
  kind: MateChallengeLengthKind,
  startDay: string,
  endDay: string,
  now: Date
): MateChallengeWindowPreview => {
  const today = getDrinkingDayKey(now);
  const weekday = weekdayOf(today);
  const daysToMonday = ((8 - weekday) % 7) || 7;
  if (kind === 'tonight') return { startsNow: true, startDay: today, endDay: addDays(today, 1) };
  if (kind === 'week') return { startsNow: true, startDay: today, endDay: addDays(today, daysToMonday) };
  if (kind === 'weekend') {
    const beforeFriday = weekday >= 1 && weekday <= 4;
    return {
      startsNow: !beforeFriday,
      startDay: beforeFriday ? addDays(today, 5 - weekday) : today,
      endDay: addDays(today, daysToMonday),
    };
  }
  return { startsNow: startDay === today, startDay, endDay: addDays(endDay, 1) };
};

export const describeWindowPreview = (preview: MateChallengeWindowPreview, now: Date) => {
  const end = formatWhen(preview.endDay, '06:00', now);
  return preview.startsNow ? `Ends ${end}` : `Starts ${formatWhen(preview.startDay, '06:00', now)}, ends ${end}`;
};

// The line under a challenge's name on its page.
export const describeChallengeWindow = (
  challenge: { startsAt: string; endsAt: string; cancelledAt?: string | null },
  now: Date
) => {
  const phase = getMateChallengePhase(challenge, now);
  if (phase === 'cancelled') return 'Called off';
  if (phase === 'finished') return `Finished ${formatInstant(challenge.endsAt, now)}`;
  if (phase === 'upcoming') return `Starts ${formatInstant(challenge.startsAt, now)}`;
  return `Ends ${formatInstant(challenge.endsAt, now)}, ${formatTimeLeft(challenge.endsAt, now)}`;
};

export const getDefaultTitle = (kind: MateChallengeLengthKind) => {
  if (kind === 'tonight') return 'Tonight';
  if (kind === 'weekend') return 'This weekend';
  if (kind === 'week') return 'This week';
  return 'Name it, like Roskilde 2027';
};

// --- Compete, the Log line, Home and Me ---

// Every card says your place, the gap and the time left.
export const describeMateChallengeCard = (challenge: MateChallengeSummary, now: Date) => {
  const phase = getMateChallengePhase(challenge, now);
  const timeLeft = formatTimeLeft(challenge.endsAt, now);

  if (challenge.role === 'watcher') {
    if (phase === 'upcoming') return `Starts ${formatInstant(challenge.startsAt, now)}`;
    if (challenge.leaderUsername && (challenge.leaderUnits ?? 0) > 0) {
      return `${challenge.leaderUsername} leads with ${formatUnits(challenge.leaderUnits)}, ${timeLeft}`;
    }
    return `Nobody has a drink in yet, ${timeLeft}`;
  }

  if (challenge.myStatus === 'invited') {
    const who = challenge.creatorUsername || 'A mate';
    return phase === 'upcoming'
      ? `${who} challenged you. Starts ${formatInstant(challenge.startsAt, now)}`
      : `${who} challenged you, ${timeLeft}`;
  }

  if (phase === 'upcoming') return `Starts ${formatInstant(challenge.startsAt, now)}`;

  if (phase === 'finished') {
    if (challenge.myRank === 1) {
      const tied = challenge.rivalUsername
        && challenge.rivalUnits !== null
        && Math.abs((challenge.myUnits ?? 0) - challenge.rivalUnits) < 0.05;
      return tied ? `You tied for first with ${challenge.rivalUsername}` : 'You won';
    }
    return `You finished ${formatPlace(challenge.myRank ?? challenge.memberCount)}. ${challenge.leaderUsername || 'A mate'} won`;
  }

  const standing = describeStanding(challenge);
  return standing ? `${standing}, ${timeLeft}` : timeLeft;
};

const timeOf = (iso: string) => new Date(iso).getTime();

// Invitations first, then running, upcoming and finished; watched ones apart.
export const groupMateChallenges = (challenges: MateChallengeSummary[], now: Date) => {
  const order = (challenge: MateChallengeSummary) => {
    if (challenge.myStatus === 'invited') return 0;
    const phase = getMateChallengePhase(challenge, now);
    if (phase === 'live') return 1;
    if (phase === 'upcoming') return 2;
    return 3;
  };
  const mine = challenges
    .filter((challenge) => challenge.role === 'member')
    .sort((a, b) => (
      order(a) - order(b)
      || (order(a) === 3 ? timeOf(b.endsAt) - timeOf(a.endsAt) : timeOf(a.endsAt) - timeOf(b.endsAt))
    ));
  const watching = challenges
    .filter((challenge) => challenge.role === 'watcher')
    .sort((a, b) => timeOf(a.endsAt) - timeOf(b.endsAt));
  return { mine, watching };
};

// The running challenge you are in that ends soonest, for the Log tab.
export const pickLiveMateChallenge = (challenges: MateChallengeSummary[], now: Date) => (
  challenges
    .filter((challenge) => (
      challenge.role === 'member'
      && challenge.myStatus === 'in'
      && getMateChallengePhase(challenge, now) === 'live'
    ))
    .sort((a, b) => timeOf(a.endsAt) - timeOf(b.endsAt))[0] || null
);

export const describeLiveLine = (challenge: MateChallengeSummary) => (
  `${challenge.title}: ${describeStanding(challenge) || 'waiting for your mates'}`
);

export const describeResultHeadline = (result: MateChallengeResult) => {
  const winners = result.podium.filter((entry) => entry.rank === 1).map((entry) => entry.username || 'A mate');
  if (winners.length === 0) return `${result.title} is over`;
  if (winners.length === 1) return `${winners[0]} won ${result.title}`;
  return `${joinNames(winners)} tied in ${result.title}`;
};

export const buildMateChallengeTrophy = (wins: number): TrophyDefinition => ({
  id: 'mate-challenge-wins',
  title: 'Mate challenges won',
  description: wins > 0
    ? `Won ${wins} ${wins === 1 ? 'mate challenge' : 'mate challenges'}.`
    : 'Win a challenge against your mates.',
  kind: 'challenge',
  earned: wins > 0,
});
```

- [ ] **Step 5: Write the link parser**

Create `src/lib/mateChallengeLaunchParams.ts`:

```ts
// Parses "?mate_challenge=<id>&notificationId=..." from push links. Kept free
// of imports so the web and Android routing code can share it.

export type MateChallengeLaunchParams = {
  challengeId: string;
  notificationId: string | null;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const getMateChallengeLaunchParamsFromSearch = (search: string): MateChallengeLaunchParams | null => {
  const params = new URLSearchParams(search);
  const challengeId = params.get('mate_challenge')?.trim() || '';
  if (!UUID_PATTERN.test(challengeId)) return null;

  return {
    challengeId,
    notificationId: params.get('notificationId')?.trim() || null,
  };
};
```

- [ ] **Step 6: Add the npm script**

In `package.json`, after the line `"test:realtime-channels": "node scripts/realtimeChannels.test.js",` add:

```json
    "test:mate-challenges": "node scripts/mateChallenges.test.js",
```

- [ ] **Step 7: Run the test and the type check**

Run: `node scripts/mateChallenges.test.js && npx tsc --noEmit -p .`
Expected: `mate challenge tests passed`, and no tsc output.

- [ ] **Step 8: Commit**

```bash
git add scripts/mateChallenges.test.js supabase/functions/_shared/mateChallengeCopy.ts src/lib/mateChallenges.ts src/lib/mateChallengeLaunchParams.ts package.json
git commit -m "feat(mate-challenges): shared copy, app helpers and the link parser

One wording module for pushes and the notifications list; pure helpers
for places, gaps in drinks, the 06:00 day, cards, grouping and the
trophy; and the ?mate_challenge= link parser, all unit-tested.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoVcVcRiWBqkMMSTcLa"
```

---

### Task 4: Push sender, API module, routes and push targets

**Files:**
- Modify: `supabase/functions/send-push/index.ts`
- Create: `src/lib/mateChallengesApi.ts`
- Modify: `src/lib/nativeNotificationRouting.ts`
- Modify: `src/navigation/RootNavigator.tsx`
- Modify: `src/lib/notificationMessages.ts`
- Modify: `scripts/mateChallenges.test.js`
- Create (minimal, filled in by Tasks 5 and 6): `src/screens/MateChallengeScreen.tsx`, `src/screens/NewMateChallengeScreen.tsx`

- [ ] **Step 1: Add the wiring checks to the test (failing)**

In `scripts/mateChallenges.test.js`, replace `console.log('mate challenge tests passed');` with:

```js
// 9. Wiring: routes, push links and pushes, notification types, and no
// screen writing to the tables directly.
const navigator = read('src/navigation/RootNavigator.tsx');
assert.match(navigator, /MateChallenge: 'compete\/mate\/:challengeId'/);
assert.match(navigator, /NewMateChallenge: 'challenge-a-mate'/);
assert.match(navigator, /pendingMateChallengeOpenRef/);
assert.match(read('src/lib/nativeNotificationRouting.ts'), /kind: 'mateChallenge'/);
const sendPush = read('supabase/functions/send-push/index.ts');
assert.match(sendPush, /import \{ buildMateChallengeCopy, MateChallengeMetadata \} from '\.\.\/_shared\/mateChallengeCopy\.ts';/);
assert.match(sendPush, /\?mate_challenge=\$\{encodeURIComponent\(record\.reference_id\)\}/);
const migration = read('supabase/migrations/20261201150000_add_mate_challenges.sql');
for (const type of ['mate_challenge_invite', 'mate_challenge_response', 'mate_challenge_cancelled', 'mate_challenge_result', 'weekly_recap', 'friday_nudge']) {
  assert.match(migration, new RegExp(`'${type}'`), `notifications allow ${type}`);
}
const walk = (dir) => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
  const relative = `${dir}/${entry.name}`;
  if (entry.isDirectory()) return entry.name === 'graphify-out' ? [] : walk(relative);
  return /\.(ts|tsx)$/.test(entry.name) ? [relative] : [];
});
for (const file of walk('src')) {
  assert.doesNotMatch(
    read(file),
    /from\('mate_challenge(s|_members)'\)\s*\.(insert|update|upsert|delete)\(/,
    `${file} changes mate challenges only through the database functions`
  );
}

console.log('mate challenge tests passed');
```

Run: `node scripts/mateChallenges.test.js`
Expected: FAIL on the `MateChallenge: 'compete/mate/:challengeId'` match.

- [ ] **Step 2: Teach the push sender the four types**

In `supabase/functions/send-push/index.ts`:

Replace:
```ts
import { buildFridayNudgeCopy, buildWeeklyRecapCopy } from '../_shared/engagementCopy.ts';
```
with:
```ts
import { buildFridayNudgeCopy, buildWeeklyRecapCopy } from '../_shared/engagementCopy.ts';
import { buildMateChallengeCopy, MateChallengeMetadata } from '../_shared/mateChallengeCopy.ts';
```

Replace:
```ts
    | 'friday_nudge'
    | 'weekly_recap';
```
with:
```ts
    | 'friday_nudge'
    | 'weekly_recap'
    | 'mate_challenge_invite'
    | 'mate_challenge_response'
    | 'mate_challenge_cancelled'
    | 'mate_challenge_result';
```

Replace:
```ts
  } else if (record.type === 'weekly_recap') {
    const recapCopy = buildWeeklyRecapCopy(record.metadata);
    title = recapCopy.title;
    bodyText = recapCopy.body;
  }
```
with:
```ts
  } else if (record.type === 'weekly_recap') {
    const recapCopy = buildWeeklyRecapCopy(record.metadata);
    title = recapCopy.title;
    bodyText = recapCopy.body;
  } else if (record.type.startsWith('mate_challenge_')) {
    const challengeCopy = buildMateChallengeCopy(record.type, actorName, record.metadata as MateChallengeMetadata | undefined);
    title = challengeCopy.title;
    bodyText = challengeCopy.body;
  }
```

Replace:
```ts
  } else if (record.type === 'weekly_recap' && record.metadata?.week_start) {
```
with:
```ts
  } else if (record.type.startsWith('mate_challenge_') && record.reference_id) {
    url = `/?mate_challenge=${encodeURIComponent(record.reference_id)}&notificationId=${encodeURIComponent(record.id)}`;
  } else if (record.type === 'weekly_recap' && record.metadata?.week_start) {
```

- [ ] **Step 3: Write the API module**

Create `src/lib/mateChallengesApi.ts`:

```ts
// Every Supabase call for mate challenges. Changes go through the database
// functions, which check the rules and word their errors for people, so
// those messages are shown as they are.
import {
  mapMateChallengeDetail,
  mapMateChallengeFeedRow,
  mapMateChallengeSummaryRow,
  MateChallengeDetail,
  MateChallengeFeedRow,
  MateChallengeLengthKind,
  MateChallengeMemberStatus,
  MateChallengeResult,
  MateChallengeSummary,
  MateChallengeSummaryRow,
  MateChallengeVisibility,
} from './mateChallenges';
import { supabase } from './supabase';
import { withTimeout } from './timeouts';

const MATE_CHALLENGES_TIMEOUT_MS = 12000;

// PostgREST says PGRST202 when a function does not exist (the migration is
// not deployed yet); Postgres itself says 42883.
const isMissingFunction = (error: unknown) => {
  const code = (error as { code?: unknown } | null)?.code;
  return code === 'PGRST202' || code === '42883';
};

const toError = (error: unknown, fallback: string) => {
  const message = (error as { message?: unknown } | null)?.message;
  const next = new Error(typeof message === 'string' && message.trim() ? message : fallback) as Error & { code?: unknown };
  next.code = (error as { code?: unknown } | null)?.code;
  return next;
};

const callRpc = async <T>(name: string, args: Record<string, unknown> | undefined, fallback: string): Promise<T> => {
  const { data, error } = await withTimeout(
    supabase.rpc(name, args),
    MATE_CHALLENGES_TIMEOUT_MS,
    'Beerva is taking too long. Try again.'
  );
  if (error) throw toError(error, fallback);
  return data as T;
};

// Null when mate challenges are not deployed yet, so Compete hides them.
export const fetchMateChallenges = async (): Promise<MateChallengeSummary[] | null> => {
  try {
    const rows = await callRpc<MateChallengeSummaryRow[] | null>('get_mate_challenges', undefined, 'Could not load mate challenges.');
    return (rows || [])
      .map(mapMateChallengeSummaryRow)
      .filter((row): row is MateChallengeSummary => Boolean(row));
  } catch (error) {
    if (isMissingFunction(error)) return null;
    throw error;
  }
};

export const fetchMateChallenge = async (challengeId: string): Promise<MateChallengeDetail> => {
  const data = await callRpc<unknown>('get_mate_challenge', { target_challenge_id: challengeId }, 'Could not load the challenge.');
  const detail = mapMateChallengeDetail(data);
  if (!detail) throw new Error('This challenge is private.');
  return detail;
};

export type NewMateChallenge = {
  inviteeIds: string[];
  lengthKind: MateChallengeLengthKind;
  startDay: string | null;
  endDay: string | null;
  title: string;
  stakes: string;
  visibility: MateChallengeVisibility;
};

export const createMateChallenge = async (input: NewMateChallenge): Promise<string> => {
  const id = await callRpc<string>('create_mate_challenge', {
    invitee_ids: input.inviteeIds,
    length_kind: input.lengthKind,
    start_day: input.startDay,
    end_day: input.endDay,
    challenge_title: input.title.trim() || null,
    challenge_stakes: input.stakes.trim() || null,
    challenge_visibility: input.visibility,
  }, 'Could not send the challenge.');
  if (typeof id !== 'string' || !id) throw new Error('Could not send the challenge.');
  return id;
};

export const inviteToMateChallenge = async (challengeId: string, inviteeIds: string[]) => {
  await callRpc<null>('invite_to_mate_challenge', { target_challenge_id: challengeId, invitee_ids: inviteeIds }, 'Could not send the invites.');
};

export const respondToMateChallenge = async (challengeId: string, response: 'in' | 'declined') => {
  await callRpc<string>('respond_to_mate_challenge', { target_challenge_id: challengeId, response }, 'Could not answer the challenge.');
};

export const leaveMateChallenge = async (challengeId: string) => {
  await callRpc<null>('leave_mate_challenge', { target_challenge_id: challengeId }, 'Could not leave the challenge.');
};

export const cancelMateChallenge = async (challengeId: string) => {
  await callRpc<null>('cancel_mate_challenge', { target_challenge_id: challengeId }, 'Could not call off the challenge.');
};

export const rematchMateChallenge = async (challengeId: string): Promise<string> => {
  const id = await callRpc<string>('rematch_mate_challenge', { target_challenge_id: challengeId }, 'Could not start a rematch.');
  if (typeof id !== 'string' || !id) throw new Error('Could not start a rematch.');
  return id;
};

// Your answer to each challenge invite, for the notifications list. Empty on
// failure: the list then shows invites without buttons.
export const fetchMyMateChallengeStatuses = async (
  userId: string,
  challengeIds: string[]
): Promise<Map<string, MateChallengeMemberStatus>> => {
  const statuses = new Map<string, MateChallengeMemberStatus>();
  if (challengeIds.length === 0) return statuses;
  try {
    const { data, error } = await withTimeout(
      supabase
        .from('mate_challenge_members')
        .select('challenge_id, status')
        .eq('user_id', userId)
        .in('challenge_id', challengeIds),
      MATE_CHALLENGES_TIMEOUT_MS,
      'Challenge invites are taking too long.'
    );
    if (error) throw error;
    ((data || []) as Array<{ challenge_id: string; status: MateChallengeMemberStatus }>)
      .forEach((row) => statuses.set(row.challenge_id, row.status));
  } catch (error) {
    console.warn('Challenge invite answers unavailable:', error);
  }
  return statuses;
};

// Settled, visible results for Home. Empty on failure so the feed never breaks.
export const fetchMateChallengeFeedPage = async (limit: number, offset: number): Promise<MateChallengeResult[]> => {
  try {
    const rows = await callRpc<MateChallengeFeedRow[] | null>(
      'get_mate_challenge_feed',
      { page_offset: offset, page_size: limit },
      'Could not load challenge results.'
    );
    return (rows || [])
      .map(mapMateChallengeFeedRow)
      .filter((row): row is MateChallengeResult => Boolean(row));
  } catch (error) {
    if (!isMissingFunction(error)) console.warn('Challenge results unavailable:', error);
    return [];
  }
};

// How many challenges this person won against mates; null when unavailable.
export const fetchMateChallengeWins = async (userId: string): Promise<number | null> => {
  try {
    const wins = await callRpc<number | string | null>('get_mate_challenge_wins', { target_user_id: userId }, 'Could not load challenge wins.');
    const parsed = Number(wins);
    return Number.isFinite(parsed) ? parsed : 0;
  } catch (error) {
    if (!isMissingFunction(error)) console.warn('Challenge wins unavailable:', error);
    return null;
  }
};
```

- [ ] **Step 4: Native push targets**

In `src/lib/nativeNotificationRouting.ts`:

Replace:
```ts
import { getChallengeLaunchParamsFromSearch } from './challengeLaunchParams';
```
with:
```ts
import { getChallengeLaunchParamsFromSearch } from './challengeLaunchParams';
import { getMateChallengeLaunchParamsFromSearch } from './mateChallengeLaunchParams';
```

Replace:
```ts
// Supported push launch markers: notifications=1, post_type, hangover=1, chug_verification=1, challenge=.
```
with:
```ts
// Supported push launch markers: notifications=1, post_type, hangover=1, chug_verification=1, challenge=, mate_challenge=.
```

Replace:
```ts
  | { kind: 'recap'; weekStart: string; notificationId?: string | null };
```
with:
```ts
  | { kind: 'recap'; weekStart: string; notificationId?: string | null }
  | { kind: 'mateChallenge'; challengeId: string; notificationId?: string | null };
```

Replace:
```ts
  const challenge = getChallengeLaunchParamsFromSearch(search);
```
with:
```ts
  const mateChallenge = getMateChallengeLaunchParamsFromSearch(search);
  if (mateChallenge) {
    return { kind: 'mateChallenge', challengeId: mateChallenge.challengeId, notificationId: mateChallenge.notificationId };
  }

  const challenge = getChallengeLaunchParamsFromSearch(search);
```

- [ ] **Step 5: Placeholder screens so the routes compile**

Create `src/screens/MateChallengeScreen.tsx`:
```tsx
import React from 'react';
import { View } from 'react-native';

// Filled in by Task 5.
export const MateChallengeScreen = () => <View />;
```

Create `src/screens/NewMateChallengeScreen.tsx`:
```tsx
import React from 'react';
import { View } from 'react-native';

// Filled in by Task 6.
export const NewMateChallengeScreen = () => <View />;
```

- [ ] **Step 6: Routes, links and push opens**

In `src/navigation/RootNavigator.tsx`:

Replace:
```tsx
import { WeeklyRecapScreen } from '../screens/WeeklyRecapScreen';
```
with:
```tsx
import { WeeklyRecapScreen } from '../screens/WeeklyRecapScreen';
import { MateChallengeScreen } from '../screens/MateChallengeScreen';
import { NewMateChallengeScreen } from '../screens/NewMateChallengeScreen';
```

Replace:
```tsx
import { getRecapLaunchParamsFromSearch, RecapLaunchParams } from '../lib/recapLaunchParams';
```
with:
```tsx
import { getRecapLaunchParamsFromSearch, RecapLaunchParams } from '../lib/recapLaunchParams';
import { getMateChallengeLaunchParamsFromSearch, MateChallengeLaunchParams } from '../lib/mateChallengeLaunchParams';
```

Replace:
```tsx
  WeeklyRecap: { weekStart?: string; notificationId?: string | null } | undefined;
};
```
with:
```tsx
  WeeklyRecap: { weekStart?: string; notificationId?: string | null } | undefined;
  MateChallenge: { challengeId: string };
  NewMateChallenge: { mateId?: string; challengeId?: string } | undefined;
};
```

Replace:
```tsx
      WeeklyRecap: 'recap/:weekStart?',
```
with:
```tsx
      WeeklyRecap: 'recap/:weekStart?',
      MateChallenge: 'compete/mate/:challengeId',
      NewMateChallenge: 'challenge-a-mate',
```

Replace:
```tsx
const clearChallengeLaunchParams = () => {
```
with:
```tsx
const getMateChallengeLaunchParamsFromUrl = (): MateChallengeLaunchParams | null => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  return getMateChallengeLaunchParamsFromSearch(window.location.search);
};

const clearMateChallengeLaunchParams = () => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  url.searchParams.delete('mate_challenge');
  url.searchParams.delete('notificationId');
  window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
};

const clearChallengeLaunchParams = () => {
```

Replace:
```tsx
  const pendingRecapOpenRef = useRef<RecapLaunchParams | null>(getRecapLaunchParamsFromUrl());
```
with:
```tsx
  const pendingRecapOpenRef = useRef<RecapLaunchParams | null>(getRecapLaunchParamsFromUrl());
  const pendingMateChallengeOpenRef = useRef<MateChallengeLaunchParams | null>(getMateChallengeLaunchParamsFromUrl());
```

Replace:
```tsx
    if (target.kind === 'record') {
```
with:
```tsx
    if (target.kind === 'mateChallenge') {
      navigationRef.navigate('MateChallenge', { challengeId: target.challengeId });
      markNotificationRead(target.notificationId);
      return true;
    }

    if (target.kind === 'record') {
```

Replace:
```tsx
    const pendingChallengeOpen = pendingChallengeOpenRef.current;
```
with:
```tsx
    const pendingMateChallengeOpen = pendingMateChallengeOpenRef.current;
    if (pendingMateChallengeOpen) {
      pendingMateChallengeOpenRef.current = null;
      navigationRef.navigate('MateChallenge', { challengeId: pendingMateChallengeOpen.challengeId });
      markNotificationRead(pendingMateChallengeOpen.notificationId);
      clearMateChallengeLaunchParams();
      return;
    }

    const pendingChallengeOpen = pendingChallengeOpenRef.current;
```

Replace:
```tsx
                  <Stack.Screen name="WeeklyRecap" component={WeeklyRecapScreen} />
```
with:
```tsx
                  <Stack.Screen name="WeeklyRecap" component={WeeklyRecapScreen} />
                  <Stack.Screen name="MateChallenge" component={MateChallengeScreen} />
                  <Stack.Screen name="NewMateChallenge" component={NewMateChallengeScreen} options={{ animation: 'slide_from_bottom' }} />
```

- [ ] **Step 7: Fallback wording for the generic notification line**

In `src/lib/notificationMessages.ts`, replace:
```ts
  return ' invited you to drink!';
};
```
with:
```ts
  if (item.type === 'mate_challenge_invite') return ' challenged you.';
  if (item.type === 'mate_challenge_response') return ' answered your challenge.';
  if (item.type === 'mate_challenge_cancelled') return ' called off a challenge.';
  if (item.type === 'mate_challenge_result') return ' finished a challenge with you.';
  return ' invited you to drink!';
};
```

- [ ] **Step 8: Run the tests and the type check**

Run: `node scripts/mateChallenges.test.js && node scripts/fridayNudge.test.js && node scripts/weeklyRecap.test.js && npx tsc --noEmit -p .`
Expected: all three tests print `passed`, and no tsc output.

- [ ] **Step 9: Commit**

```bash
git add supabase/functions/send-push/index.ts src/lib/mateChallengesApi.ts src/lib/nativeNotificationRouting.ts src/navigation/RootNavigator.tsx src/lib/notificationMessages.ts scripts/mateChallenges.test.js src/screens/MateChallengeScreen.tsx src/screens/NewMateChallengeScreen.tsx
git commit -m "feat(mate-challenges): pushes, API module, routes and push links

Pushes are worded from the shared copy and open the challenge page.
Routes /compete/mate/:id and /challenge-a-mate, push opens on web and
Android, and one API module for every call.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoVcVcRiWBqkMMSTcLa"
```

---

### Task 5: The challenge page

**Files:**
- Modify (replace the placeholder): `src/screens/MateChallengeScreen.tsx`

- [ ] **Step 1: Write the screen**

Replace the whole of `src/screens/MateChallengeScreen.tsx` with:

```tsx
import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { ArrowLeft, Eye } from 'lucide-react-native';

import { CachedImage } from '../components/CachedImage';
import { EmptyState } from '../components/EmptyState';
import { PrintIn } from '../components/PrintIn';
import { TapHandle } from '../components/compete/TapHandle';
import { getCurrentUserId } from '../lib/authSession';
import { confirmDestructive, showAlert } from '../lib/dialogs';
import { hapticSuccess } from '../lib/haptics';
import {
  cancelMateChallenge,
  fetchMateChallenge,
  leaveMateChallenge,
  rematchMateChallenge,
  respondToMateChallenge,
} from '../lib/mateChallengesApi';
import {
  describeChallengeWindow,
  describeGap,
  formatUnits,
  getMateChallengePhase,
  getMemberStanding,
  getViewerRole,
  MateChallengeDetail,
  MateChallengeMember,
  MateChallengePhase,
} from '../lib/mateChallenges';
import { formatPlace } from '../../supabase/functions/_shared/mateChallengeCopy';
import { colors } from '../theme/colors';
import { radius, spacing } from '../theme/layout';
import { usePwaParityInsets } from '../theme/usePwaParityInsets';
import { fontFamily, typography } from '../theme/typography';

const LIVE_REFRESH_MS = 60000;

type ActionVariant = 'primary' | 'quiet' | 'danger';

// One mate challenge: the standings as a tab sheet while it runs, the final
// receipt with the Winner stamp once it is over, and the actions that fit who
// you are. Watchers only watch.
export const MateChallengeScreen = ({ navigation, route }: any) => {
  const challengeId: string | undefined = route?.params?.challengeId;
  const { screenTopBarPaddingTop } = usePwaParityInsets();
  const [challenge, setChallenge] = useState<MateChallengeDetail | null>(null);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const requestIdRef = useRef(0);
  const phaseRef = useRef<MateChallengePhase | null>(null);

  const load = useCallback(async () => {
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    try {
      if (!challengeId) throw new Error('This challenge is private.');
      const [userId, detail] = await Promise.all([getCurrentUserId(), fetchMateChallenge(challengeId)]);
      if (requestId !== requestIdRef.current) return;
      const loadedAt = new Date();
      setCurrentUserId(userId);
      setChallenge(detail);
      setNow(loadedAt);
      setErrorMessage(null);
      phaseRef.current = getMateChallengePhase(detail, loadedAt);
    } catch (error) {
      if (requestId !== requestIdRef.current) return;
      setErrorMessage(error instanceof Error ? error.message : 'Could not load the challenge.');
    } finally {
      if (requestId === requestIdRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [challengeId]);

  // Standings move as people add drinks, so refresh while it runs.
  useFocusEffect(
    useCallback(() => {
      load();
      const timer = setInterval(() => {
        if (phaseRef.current === 'live' || phaseRef.current === 'upcoming') load();
      }, LIVE_REFRESH_MS);
      return () => clearInterval(timer);
    }, [load])
  );

  const goBack = useCallback(() => {
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.navigate('MainTabs', { screen: 'Legends' });
  }, [navigation]);

  const runAction = useCallback(async (key: string, action: () => Promise<void>) => {
    setBusyAction(key);
    try {
      await action();
      hapticSuccess();
      return true;
    } catch (error) {
      showAlert('That did not work', error instanceof Error ? error.message : 'Please try again.');
      return false;
    } finally {
      setBusyAction(null);
    }
  }, []);

  if (loading) {
    return (
      <View style={styles.loader}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  const topBar = (
    <View style={[styles.topBar, { paddingTop: screenTopBarPaddingTop }]}>
      <Pressable
        style={({ pressed }) => [styles.backButton, pressed ? styles.pressed : null]}
        onPress={goBack}
        accessibilityRole="button"
        accessibilityLabel="Go back"
      >
        <ArrowLeft color={colors.text} size={21} />
      </Pressable>
      <Text style={styles.screenTitle} numberOfLines={1}>Mate challenge</Text>
      <View style={styles.backButton} />
    </View>
  );

  if (!challenge) {
    const isPrivate = /private/i.test(errorMessage || '');
    return (
      <View style={styles.container}>
        {topBar}
        <EmptyState
          title={isPrivate ? 'This challenge is private' : 'Could not load the challenge'}
          text={isPrivate ? 'Only the people in it can see it.' : errorMessage || 'Please try again.'}
          actions={isPrivate
            ? [{ label: 'Back', onPress: goBack, primary: true }]
            : [{ label: 'Try again', onPress: () => { setLoading(true); load(); }, primary: true }]}
        />
      </View>
    );
  }

  const phase = getMateChallengePhase(challenge, now);
  const role = getViewerRole(challenge, currentUserId);
  const running = phase === 'live' || phase === 'upcoming';
  const standing = getMemberStanding(challenge.members, currentUserId);
  const players = challenge.members.filter((member) => member.status === 'in');
  const invited = challenge.members.filter((member) => member.status === 'invited');
  const creatorName = challenge.members.find((member) => member.userId === challenge.createdBy)?.username || 'the creator';

  const respond = async (response: 'in' | 'declined') => {
    if (await runAction(response, () => respondToMateChallenge(challenge.id, response))) load();
  };
  const leave = () => confirmDestructive(
    'Leave this challenge?',
    'You drop out of the standings. Only the person who made it can invite you back.',
    'Leave',
    async () => { if (await runAction('leave', () => leaveMateChallenge(challenge.id))) load(); }
  );
  const callOff = () => confirmDestructive(
    'Call off this challenge?',
    'Everyone who is in gets told. This cannot be undone.',
    'Call it off',
    async () => { if (await runAction('cancel', () => cancelMateChallenge(challenge.id))) load(); }
  );
  const rematch = async () => {
    let nextId = '';
    if (await runAction('rematch', async () => { nextId = await rematchMateChallenge(challenge.id); })) {
      navigation.replace('MateChallenge', { challengeId: nextId });
    }
  };

  const actionButton = (key: string, label: string, onPress: () => void, variant: ActionVariant, accessibilityLabel = label) => (
    <Pressable
      key={key}
      style={({ pressed }) => [
        styles.action,
        variant === 'primary' ? styles.actionPrimary : variant === 'danger' ? styles.actionDanger : styles.actionQuiet,
        pressed ? styles.pressed : null,
      ]}
      onPress={onPress}
      disabled={busyAction !== null}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: busyAction !== null }}
    >
      {busyAction === key ? (
        <ActivityIndicator size="small" color={variant === 'primary' ? colors.onPrimary : colors.text} />
      ) : (
        <Text style={[styles.actionText, variant === 'primary' ? styles.actionTextPrimary : null]}>{label}</Text>
      )}
    </Pressable>
  );

  const actions = (() => {
    if (running && role === 'invitee') {
      return [
        actionButton('in', 'Game on', () => respond('in'), 'primary'),
        actionButton('declined', 'Not tonight', () => respond('declined'), 'quiet'),
      ];
    }
    if (running && role === 'creator') {
      return [
        actionButton('invite', 'Invite more', () => navigation.navigate('NewMateChallenge', { challengeId: challenge.id }), 'primary'),
        actionButton('cancel', 'Call it off', callOff, 'danger', 'Cancel challenge'),
      ];
    }
    if (running && role === 'member') return [actionButton('leave', 'Leave', leave, 'quiet')];
    if (phase === 'finished' && (role === 'creator' || role === 'member')) return [actionButton('rematch', 'Rematch', rematch, 'primary')];
    return [];
  })();

  const renderSheetRow = (member: MateChallengeMember) => {
    const name = member.username || 'A mate';
    const isYou = member.userId === currentUserId;
    const isInvited = member.status === 'invited';
    const first = !isInvited && member.rank === 1;
    return (
      <View
        key={member.userId}
        style={[styles.sheetRow, isYou ? styles.sheetRowYou : null]}
        accessible
        accessibilityLabel={isInvited
          ? `${name}, invited`
          : `${formatPlace(member.rank ?? 0)}, ${name}${isYou ? ', you' : ''}, ${formatUnits(member.units)}`}
      >
        <View style={styles.rankColumn}>
          {first ? <TapHandle size={14} /> : null}
          <Text style={[styles.rankText, first ? styles.rankTextFirst : null]}>{isInvited ? '' : member.rank}</Text>
        </View>
        <View style={styles.nameColumn}>
          <CachedImage
            uri={member.avatarUrl}
            fallbackUri={`https://i.pravatar.cc/150?u=${member.userId}`}
            style={[styles.avatar, isInvited ? styles.avatarInvited : null]}
            recyclingKey={`mate-challenge-${member.userId}-${member.avatarUrl || 'fallback'}`}
            accessibilityLabel={`${name} avatar`}
          />
          <Text style={[styles.name, isInvited ? styles.nameInvited : null]} numberOfLines={1}>{name}</Text>
          {isYou ? <Text style={styles.youTag}>You</Text> : null}
        </View>
        <Text style={[styles.unitsColumn, isInvited ? styles.invitedText : styles.unitsText]}>
          {isInvited ? 'Invited' : (member.units ?? 0).toFixed(1)}
        </Text>
      </View>
    );
  };

  const renderReceiptRow = (member: MateChallengeMember, index: number, list: MateChallengeMember[]) => {
    const name = member.username || 'A mate';
    const winner = member.rank === 1;
    const isYou = member.userId === currentUserId;
    const lastWinner = winner && list[index + 1]?.rank !== 1;
    return (
      <React.Fragment key={member.userId}>
        <View
          style={styles.receiptRow}
          accessible
          accessibilityLabel={`${formatPlace(member.rank ?? index + 1)}, ${name}${isYou ? ', you' : ''}, ${formatUnits(member.units)}${winner ? ', winner' : ''}`}
        >
          <Text style={styles.receiptRank}>{formatPlace(member.rank ?? index + 1)}</Text>
          <Text style={[styles.receiptName, isYou ? styles.receiptNameYou : null]} numberOfLines={1}>{name}</Text>
          {winner ? (
            <View style={styles.winnerStamp}>
              <Text style={styles.winnerStampText}>Winner</Text>
            </View>
          ) : null}
          <Text style={styles.receiptUnits}>{(member.units ?? 0).toFixed(1)}</Text>
        </View>
        {lastWinner && challenge.stakes ? <Text style={styles.receiptStakes}>{challenge.stakes}</Text> : null}
      </React.Fragment>
    );
  };

  return (
    <View style={styles.container}>
      {topBar}
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={(
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => { setRefreshing(true); load(); }}
            tintColor={colors.primary}
          />
        )}
      >
        <View style={styles.hero}>
          <Text style={styles.title} accessibilityRole="header">{challenge.title}</Text>
          <Text style={styles.window}>{describeChallengeWindow(challenge, now)}</Text>
          {challenge.stakes ? (
            <View style={styles.stakes}>
              <Text style={styles.stakesLabel}>Stakes</Text>
              <Text style={styles.stakesText}>{challenge.stakes}</Text>
            </View>
          ) : null}
        </View>

        {standing && standing.myRank && (phase === 'live' || phase === 'finished') ? (
          <View style={styles.standing}>
            <Text style={styles.standingPlace}>{formatPlace(standing.myRank)}</Text>
            <View style={styles.standingText}>
              <Text style={styles.standingUnits}>{formatUnits(standing.myUnits)}</Text>
              <Text style={styles.standingGap}>{describeGap(standing)}</Text>
            </View>
          </View>
        ) : null}

        {actions.length > 0 ? <View style={styles.actions}>{actions}</View> : null}

        {role === 'watcher' && phase !== 'cancelled' ? (
          <View style={styles.watchNote}>
            <Eye color={colors.textMuted} size={18} />
            <Text style={styles.watchText}>You're watching. Only {creatorName} can invite people.</Text>
          </View>
        ) : null}

        {phase === 'finished' ? (
          <PrintIn printKey={challenge.id}>
            <View style={styles.receipt}>
              <Text style={styles.receiptTitle}>Final standings</Text>
              {players.map(renderReceiptRow)}
            </View>
          </PrintIn>
        ) : (
          <View style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <Text style={[styles.sheetHeaderText, styles.rankColumn]}>#</Text>
              <Text style={[styles.sheetHeaderText, styles.nameColumn]}>Mate</Text>
              <Text style={[styles.sheetHeaderText, styles.unitsColumn]}>Units</Text>
            </View>
            {players.map(renderSheetRow)}
            {invited.map(renderSheetRow)}
          </View>
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  loader: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
  pressed: {
    opacity: 0.86,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingBottom: 8,
  },
  backButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 22,
  },
  screenTitle: {
    ...typography.h3,
    flex: 1,
    textAlign: 'center',
  },
  content: {
    paddingHorizontal: 16,
    paddingBottom: 48,
    gap: spacing.lg,
  },
  hero: {
    gap: 6,
  },
  title: {
    ...typography.h1,
  },
  window: {
    ...typography.bodyMuted,
  },
  stakes: {
    marginTop: 6,
    alignSelf: 'flex-start',
    borderRadius: radius.md,
    backgroundColor: colors.paper,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 2,
  },
  stakesLabel: {
    ...typography.tiny,
    color: colors.paperMuted,
  },
  stakesText: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
    color: colors.paperInk,
  },
  standing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
    borderRadius: radius.xl,
    backgroundColor: colors.card,
    padding: 16,
  },
  standingPlace: {
    fontFamily: fontFamily.displayNumber,
    fontWeight: '400',
    fontSize: 48,
    lineHeight: 50,
    color: colors.primary,
    fontVariant: ['tabular-nums'],
    minWidth: 76,
  },
  standingText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  standingUnits: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
  },
  standingGap: {
    ...typography.caption,
    color: colors.text,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  action: {
    minHeight: 44,
    paddingHorizontal: 20,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionPrimary: {
    backgroundColor: colors.primary,
  },
  actionQuiet: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  actionDanger: {
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: colors.danger,
  },
  actionText: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
    color: colors.text,
  },
  actionTextPrimary: {
    color: colors.onPrimary,
  },
  watchNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    padding: 12,
  },
  watchText: {
    ...typography.caption,
    flex: 1,
  },
  sheet: {
    borderRadius: radius.xl,
    backgroundColor: colors.card,
    paddingVertical: 6,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSoft,
  },
  sheetHeaderText: {
    ...typography.caption,
    fontSize: 13,
  },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    paddingHorizontal: 14,
  },
  sheetRowYou: {
    backgroundColor: colors.primarySoft,
  },
  rankColumn: {
    width: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  rankText: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
    fontVariant: ['tabular-nums'],
  },
  rankTextFirst: {
    color: colors.primary,
  },
  nameColumn: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  avatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
  },
  avatarInvited: {
    opacity: 0.5,
  },
  name: {
    ...typography.body,
    flexShrink: 1,
  },
  nameInvited: {
    color: colors.textMuted,
  },
  youTag: {
    ...typography.tiny,
    color: colors.primary,
  },
  unitsColumn: {
    width: 64,
    textAlign: 'right',
  },
  unitsText: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
    fontVariant: ['tabular-nums'],
  },
  invitedText: {
    ...typography.caption,
  },
  receipt: {
    borderRadius: radius.md,
    backgroundColor: colors.paper,
    paddingHorizontal: 18,
    paddingVertical: 16,
    gap: 10,
  },
  receiptTitle: {
    ...typography.h3,
    color: colors.paperInk,
  },
  receiptRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 36,
  },
  receiptRank: {
    ...typography.body,
    fontFamily: fontFamily.bodyBold,
    color: colors.paperInk,
    width: 44,
  },
  receiptName: {
    ...typography.body,
    color: colors.paperInk,
    flexShrink: 1,
  },
  receiptNameYou: {
    fontFamily: fontFamily.bodyBold,
  },
  receiptUnits: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
    color: colors.paperInk,
    marginLeft: 'auto',
    fontVariant: ['tabular-nums'],
  },
  winnerStamp: {
    borderWidth: 2,
    borderColor: colors.primaryDark,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 1,
    transform: [{ rotate: '-4deg' }],
  },
  winnerStampText: {
    ...typography.tiny,
    fontFamily: fontFamily.bodyBold,
    color: colors.paperInk,
  },
  receiptStakes: {
    ...typography.caption,
    color: colors.paperMuted,
    paddingLeft: 54,
  },
});
```

- [ ] **Step 2: Type check**

Run: `npx tsc --noEmit -p .`
Expected: no output.

- [ ] **Step 3: Commit**

```bash
git add src/screens/MateChallengeScreen.tsx
git commit -m "feat(mate-challenges): the challenge page

Live standings as a tab sheet with invited mates greyed, your place and
the gap in drinks, actions by role (Game on, Invite more, Call it off,
Leave, Rematch), a read-only view for watchers, and the final receipt
with a Winner stamp and the stakes.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoVcVcRiWBqkMMSTcLa"
```

---

### Task 6: The form (challenge a mate, invite more)

**Files:**
- Modify (replace the placeholder): `src/screens/NewMateChallengeScreen.tsx`

- [ ] **Step 1: Write the screen**

Replace the whole of `src/screens/NewMateChallengeScreen.tsx` with:

```tsx
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { Check, Minus, Plus, X } from 'lucide-react-native';

import { CachedImage } from '../components/CachedImage';
import { EmptyState } from '../components/EmptyState';
import { getCurrentUserId } from '../lib/authSession';
import { showAlert } from '../lib/dialogs';
import { hapticLight } from '../lib/haptics';
import { createMateChallenge, fetchMateChallenge, inviteToMateChallenge } from '../lib/mateChallengesApi';
import {
  addDays,
  daysBetween,
  describeWindowPreview,
  formatDayKey,
  getDefaultTitle,
  getDrinkingDayKey,
  MATE_CHALLENGE_CUSTOM_MAX_DAYS,
  MATE_CHALLENGE_CUSTOM_START_WITHIN_DAYS,
  MATE_CHALLENGE_LENGTHS,
  MATE_CHALLENGE_MAX_PEOPLE,
  MATE_CHALLENGE_STAKES_MAX,
  MATE_CHALLENGE_TITLE_MAX,
  MateChallengeLengthKind,
  previewMateChallengeWindow,
  STAKES_SUGGESTIONS,
} from '../lib/mateChallenges';
import { fetchMutualMateOptions, MutualMateOption } from '../lib/sessionBuddies';
import { colors } from '../theme/colors';
import { radius, spacing } from '../theme/layout';
import { usePwaParityInsets } from '../theme/usePwaParityInsets';
import { fontFamily, typography } from '../theme/typography';

// Challenge your mates in as few taps as possible: who, how long, send. From
// a mate's profile they and Tonight are already picked. With a challengeId
// it invites more people to that challenge instead.
export const NewMateChallengeScreen = ({ navigation, route }: any) => {
  const presetMateId: string | undefined = route?.params?.mateId;
  const inviteToId: string | undefined = route?.params?.challengeId;
  const inviteMode = Boolean(inviteToId);
  const { screenTopBarPaddingTop } = usePwaParityInsets();
  const today = useMemo(() => getDrinkingDayKey(new Date()), []);
  const lastStart = addDays(today, MATE_CHALLENGE_CUSTOM_START_WITHIN_DAYS);
  const [mates, setMates] = useState<MutualMateOption[]>([]);
  const [seatsLeft, setSeatsLeft] = useState(MATE_CHALLENGE_MAX_PEOPLE - 1);
  const [selected, setSelected] = useState<Set<string>>(() => new Set(presetMateId ? [presetMateId] : []));
  const [lengthKind, setLengthKind] = useState<MateChallengeLengthKind>('tonight');
  const [startDay, setStartDay] = useState(today);
  const [endDay, setEndDay] = useState(() => addDays(today, 2));
  const [title, setTitle] = useState('');
  const [stakes, setStakes] = useState('');
  const [visible, setVisible] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const userId = await getCurrentUserId();
        if (!userId) throw new Error('Sign in to challenge your mates.');
        const [options, existing] = await Promise.all([
          fetchMutualMateOptions(userId),
          inviteToId ? fetchMateChallenge(inviteToId) : Promise.resolve(null),
        ]);
        if (cancelled) return;
        const taken = new Set(
          (existing?.members || [])
            .filter((member) => member.status === 'in' || member.status === 'invited')
            .map((member) => member.userId)
        );
        const available = options
          .filter((option) => !taken.has(option.id))
          .sort((a, b) => (a.username || '').localeCompare(b.username || ''));
        setMates(available);
        // Only keep a preset mate who can actually be challenged.
        setSelected((previous) => new Set([...previous].filter((id) => available.some((mate) => mate.id === id))));
        if (existing) setSeatsLeft(Math.max(0, MATE_CHALLENGE_MAX_PEOPLE - taken.size));
      } catch (error) {
        if (!cancelled) setErrorMessage(error instanceof Error ? error.message : 'Could not load your mates.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [inviteToId]);

  const toggleMate = (mateId: string) => {
    hapticLight();
    setErrorMessage(null);
    if (selected.has(mateId)) {
      const next = new Set(selected);
      next.delete(mateId);
      setSelected(next);
      return;
    }
    if (selected.size >= seatsLeft) {
      showAlert('Challenges hold up to 10 people', 'Leave someone out to add this mate.');
      return;
    }
    setSelected(new Set(selected).add(mateId));
  };

  const moveStart = (days: number) => {
    const next = addDays(startDay, days);
    if (daysBetween(today, next) < 0 || daysBetween(next, lastStart) < 0) return;
    setStartDay(next);
    if (daysBetween(next, endDay) < 0) setEndDay(next);
    else if (daysBetween(next, endDay) + 1 > MATE_CHALLENGE_CUSTOM_MAX_DAYS) setEndDay(addDays(next, MATE_CHALLENGE_CUSTOM_MAX_DAYS - 1));
  };

  const moveEnd = (days: number) => {
    const next = addDays(endDay, days);
    if (daysBetween(startDay, next) < 0 || daysBetween(startDay, next) + 1 > MATE_CHALLENGE_CUSTOM_MAX_DAYS) return;
    setEndDay(next);
  };

  const submit = async () => {
    if (selected.size === 0) {
      setErrorMessage('Pick at least one mate to challenge.');
      return;
    }
    setSending(true);
    setErrorMessage(null);
    try {
      if (inviteToId) {
        await inviteToMateChallenge(inviteToId, [...selected]);
        navigation.goBack();
        return;
      }
      const challengeId = await createMateChallenge({
        inviteeIds: [...selected],
        lengthKind,
        startDay: lengthKind === 'custom' ? startDay : null,
        endDay: lengthKind === 'custom' ? endDay : null,
        title,
        stakes,
        visibility: visible ? 'mates' : 'private',
      });
      navigation.replace('MateChallenge', { challengeId });
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not send the challenge.');
    } finally {
      setSending(false);
    }
  };

  const previewText = describeWindowPreview(previewMateChallengeWindow(lengthKind, startDay, endDay, new Date()), new Date());
  const canSend = selected.size > 0 && !sending;

  const renderDayStepper = (label: string, dayKey: string, onMove: (days: number) => void, canBack: boolean, canForward: boolean) => (
    <View style={styles.stepper}>
      <Text style={styles.stepperLabel}>{label}</Text>
      <Pressable
        style={[styles.stepButton, !canBack ? styles.stepButtonDisabled : null]}
        onPress={() => onMove(-1)}
        disabled={!canBack}
        accessibilityRole="button"
        accessibilityLabel={`${label} a day earlier`}
        accessibilityState={{ disabled: !canBack }}
      >
        <Minus color={colors.text} size={18} />
      </Pressable>
      <Text style={styles.stepperValue}>{dayKey === today ? 'Today' : formatDayKey(dayKey)}</Text>
      <Pressable
        style={[styles.stepButton, !canForward ? styles.stepButtonDisabled : null]}
        onPress={() => onMove(1)}
        disabled={!canForward}
        accessibilityRole="button"
        accessibilityLabel={`${label} a day later`}
        accessibilityState={{ disabled: !canForward }}
      >
        <Plus color={colors.text} size={18} />
      </Pressable>
    </View>
  );

  return (
    <View style={styles.container}>
      <View style={[styles.topBar, { paddingTop: screenTopBarPaddingTop }]}>
        <Pressable style={styles.closeButton} onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Close">
          <X color={colors.text} size={22} />
        </Pressable>
        <Text style={styles.screenTitle}>{inviteMode ? 'Invite more mates' : 'Challenge a mate'}</Text>
        <View style={styles.closeButton} />
      </View>

      {loading ? (
        <View style={styles.loader}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : mates.length === 0 ? (
        <EmptyState
          title={errorMessage ? 'Could not load your mates' : inviteMode ? 'Everyone is already invited' : 'No mutual mates yet'}
          text={errorMessage
            || (inviteMode
              ? 'All your mutual mates are in this challenge or invited.'
              : 'You can challenge people who follow you back. Find your mates first.')}
          actions={inviteMode || errorMessage
            ? [{ label: 'Back', onPress: () => navigation.goBack(), primary: true }]
            : [{ label: 'Find mates', onPress: () => navigation.navigate('MainTabs', { screen: 'People' }), primary: true }]}
        />
      ) : (
        <>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <Text style={styles.sectionTitle} accessibilityRole="header">Who</Text>
            <View style={styles.mateList}>
              {mates.map((mate) => {
                const checked = selected.has(mate.id);
                const name = mate.username || 'Beer Lover';
                return (
                  <Pressable
                    key={mate.id}
                    style={({ pressed }) => [styles.mateRow, checked ? styles.mateRowChecked : null, pressed ? styles.pressed : null]}
                    onPress={() => toggleMate(mate.id)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked }}
                    accessibilityLabel={name}
                  >
                    <CachedImage
                      uri={mate.avatarUrl}
                      fallbackUri={`https://i.pravatar.cc/150?u=${mate.id}`}
                      style={styles.avatar}
                      recyclingKey={`challenge-mate-${mate.id}-${mate.avatarUrl || 'fallback'}`}
                      accessibilityLabel={`${name}'s avatar`}
                    />
                    <Text style={styles.mateName} numberOfLines={1}>{name}</Text>
                    <View style={[styles.checkCircle, checked ? styles.checkCircleOn : null]}>
                      {checked ? <Check color={colors.onPrimary} size={16} /> : null}
                    </View>
                  </Pressable>
                );
              })}
            </View>

            {!inviteMode ? (
              <>
                <Text style={styles.sectionTitle} accessibilityRole="header">How long</Text>
                <View style={styles.chips}>
                  {MATE_CHALLENGE_LENGTHS.map((option) => {
                    const chosen = option.kind === lengthKind;
                    return (
                      <Pressable
                        key={option.kind}
                        style={[styles.chip, chosen ? styles.chipSelected : null]}
                        onPress={() => { hapticLight(); setLengthKind(option.kind); }}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: chosen }}
                        accessibilityLabel={option.label}
                      >
                        <Text style={[styles.chipText, chosen ? styles.chipTextSelected : null]}>{option.label}</Text>
                      </Pressable>
                    );
                  })}
                </View>
                {lengthKind === 'custom' ? (
                  <View style={styles.steppers}>
                    {renderDayStepper('Starts', startDay, moveStart, daysBetween(today, startDay) > 0, daysBetween(startDay, lastStart) > 0)}
                    {renderDayStepper('Ends', endDay, moveEnd, daysBetween(startDay, endDay) > 0, daysBetween(startDay, endDay) + 1 < MATE_CHALLENGE_CUSTOM_MAX_DAYS)}
                  </View>
                ) : null}

                <Text style={styles.sectionTitle} accessibilityRole="header">Extras</Text>
                <Text style={styles.fieldLabel}>Name</Text>
                <TextInput
                  value={title}
                  onChangeText={setTitle}
                  maxLength={MATE_CHALLENGE_TITLE_MAX}
                  placeholder={getDefaultTitle(lengthKind)}
                  placeholderTextColor={colors.textMuted}
                  style={styles.input}
                  accessibilityLabel="Challenge name"
                />
                <Text style={styles.fieldLabel}>What's at stake</Text>
                <View style={styles.chips}>
                  {STAKES_SUGGESTIONS.map((suggestion) => {
                    const chosen = stakes === suggestion;
                    return (
                      <Pressable
                        key={suggestion}
                        style={[styles.chip, chosen ? styles.chipSelected : null]}
                        onPress={() => { hapticLight(); setStakes(chosen ? '' : suggestion); }}
                        accessibilityRole="button"
                        accessibilityState={{ selected: chosen }}
                        accessibilityLabel={`Stakes: ${suggestion}`}
                      >
                        <Text style={[styles.chipText, chosen ? styles.chipTextSelected : null]}>{suggestion}</Text>
                      </Pressable>
                    );
                  })}
                </View>
                <TextInput
                  value={stakes}
                  onChangeText={setStakes}
                  maxLength={MATE_CHALLENGE_STAKES_MAX}
                  placeholder="Or write your own"
                  placeholderTextColor={colors.textMuted}
                  style={styles.input}
                  accessibilityLabel="Stakes"
                />
                <View style={styles.switchRow}>
                  <View style={styles.switchText}>
                    <Text style={styles.switchTitle}>Let my mates watch</Text>
                    <Text style={styles.switchHint}>Your mates can watch the standings. Only you can invite.</Text>
                  </View>
                  <Switch
                    value={visible}
                    onValueChange={setVisible}
                    trackColor={{ false: colors.surfaceRaised, true: colors.primaryDark }}
                    thumbColor={visible ? colors.primary : colors.textMuted}
                    accessibilityLabel="Let my mates watch"
                  />
                </View>
              </>
            ) : null}
          </ScrollView>

          <View style={styles.footer}>
            {errorMessage ? <Text style={styles.error} accessibilityRole="alert">{errorMessage}</Text> : null}
            {!inviteMode ? <Text style={styles.preview}>{previewText}</Text> : null}
            <Pressable
              style={({ pressed }) => [styles.sendButton, !canSend ? styles.sendButtonDisabled : null, pressed ? styles.pressed : null]}
              onPress={submit}
              disabled={!canSend}
              accessibilityRole="button"
              accessibilityLabel={inviteMode ? 'Send invites' : 'Send challenge'}
              accessibilityState={{ disabled: !canSend }}
            >
              {sending ? (
                <ActivityIndicator color={colors.onPrimary} size="small" />
              ) : (
                <Text style={[styles.sendText, !canSend ? styles.sendTextDisabled : null]}>{inviteMode ? 'Send invites' : 'Send challenge'}</Text>
              )}
            </Pressable>
          </View>
        </>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  loader: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.86,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingBottom: 8,
  },
  closeButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  screenTitle: {
    ...typography.h3,
    flex: 1,
    textAlign: 'center',
  },
  content: {
    paddingHorizontal: 16,
    paddingBottom: 24,
    gap: spacing.sm,
  },
  sectionTitle: {
    ...typography.h2,
    fontSize: 22,
    lineHeight: 26,
    marginTop: 10,
  },
  mateList: {
    gap: 8,
  },
  mateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingHorizontal: 12,
    borderRadius: radius.lg,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  mateRowChecked: {
    borderColor: colors.primaryBorder,
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
  },
  mateName: {
    ...typography.body,
    flex: 1,
  },
  checkCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkCircleOn: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipSelected: {
    borderColor: colors.primaryBorder,
    backgroundColor: colors.primarySoft,
  },
  chipText: {
    ...typography.body,
    fontSize: 15,
  },
  chipTextSelected: {
    fontFamily: fontFamily.bodySemiBold,
  },
  steppers: {
    gap: 8,
    marginTop: 4,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  stepperLabel: {
    ...typography.caption,
    width: 52,
  },
  stepButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepButtonDisabled: {
    opacity: 0.35,
  },
  stepperValue: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
    minWidth: 110,
    textAlign: 'center',
  },
  fieldLabel: {
    ...typography.caption,
    marginTop: 6,
  },
  input: {
    minHeight: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    backgroundColor: colors.surface,
    color: colors.text,
    fontSize: 16,
    paddingHorizontal: 14,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 10,
    paddingVertical: 8,
  },
  switchText: {
    flex: 1,
    gap: 2,
  },
  switchTitle: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
  },
  switchHint: {
    ...typography.caption,
  },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 24,
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: colors.borderSoft,
    backgroundColor: colors.background,
  },
  error: {
    ...typography.caption,
    color: colors.danger,
  },
  preview: {
    ...typography.caption,
    color: colors.text,
    textAlign: 'center',
  },
  sendButton: {
    minHeight: 50,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendButtonDisabled: {
    backgroundColor: colors.surfaceRaised,
  },
  sendText: {
    ...typography.body,
    fontFamily: fontFamily.bodyBold,
    color: colors.onPrimary,
  },
  sendTextDisabled: {
    color: colors.textMuted,
  },
});
```

- [ ] **Step 2: Type check**

Run: `npx tsc --noEmit -p .`
Expected: no output.

- [ ] **Step 3: Commit**

```bash
git add src/screens/NewMateChallengeScreen.tsx
git commit -m "feat(mate-challenges): the challenge form

Who, how long, send: mutual mates as checkboxes, Tonight picked, the
window in words above Send. Optional name, stakes chips, and a switch to
let mates watch. Also serves Invite more.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoVcVcRiWBqkMMSTcLa"
```

---

### Task 7: Compete cards and the button

**Files:**
- Create: `src/components/compete/MateChallengeCard.tsx`
- Modify: `src/screens/PubLegendsScreen.tsx`

- [ ] **Step 1: Write the card**

Create `src/components/compete/MateChallengeCard.tsx`:

```tsx
import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';

import { describeMateChallengeCard, MateChallengeSummary } from '../../lib/mateChallenges';
import { colors } from '../../theme/colors';
import { radius } from '../../theme/layout';
import { fontFamily, typography } from '../../theme/typography';

type MateChallengeCardProps = {
  challenge: MateChallengeSummary;
  now: Date;
  responding?: boolean;
  onOpen: (challenge: MateChallengeSummary) => void;
  onRespond: (challenge: MateChallengeSummary, response: 'in' | 'declined') => void;
};

// One mate challenge on Compete: your place, the gap and the time left, or
// an invitation you can answer right here.
export const MateChallengeCard = ({ challenge, now, responding = false, onOpen, onRespond }: MateChallengeCardProps) => {
  const line = describeMateChallengeCard(challenge, now);
  const invited = challenge.role === 'member' && challenge.myStatus === 'invited';

  return (
    <Pressable
      onPress={() => onOpen(challenge)}
      style={({ pressed }) => [styles.card, invited ? styles.cardInvite : null, pressed ? styles.pressed : null]}
      accessibilityRole="button"
      accessibilityLabel={`${challenge.title}. ${line}`}
    >
      <View style={styles.titleRow}>
        <Text style={styles.title} numberOfLines={1}>{challenge.title}</Text>
        <ChevronRight color={colors.textMuted} size={20} />
      </View>
      <Text style={styles.line}>{line}</Text>
      {challenge.stakes ? <Text style={styles.stakes} numberOfLines={2}>{challenge.stakes}</Text> : null}
      {invited ? (
        <View style={styles.actions}>
          <Pressable
            style={({ pressed }) => [styles.gameOn, pressed ? styles.pressed : null]}
            onPress={(event) => {
              event.stopPropagation();
              onRespond(challenge, 'in');
            }}
            disabled={responding}
            accessibilityRole="button"
            accessibilityLabel={`Game on: join ${challenge.title}`}
            accessibilityState={{ disabled: responding }}
          >
            {responding ? <ActivityIndicator color={colors.onPrimary} size="small" /> : <Text style={styles.gameOnText}>Game on</Text>}
          </Pressable>
          <Pressable
            style={({ pressed }) => [styles.notTonight, pressed ? styles.pressed : null]}
            onPress={(event) => {
              event.stopPropagation();
              onRespond(challenge, 'declined');
            }}
            disabled={responding}
            accessibilityRole="button"
            accessibilityLabel={`Not tonight: decline ${challenge.title}`}
            accessibilityState={{ disabled: responding }}
          >
            <Text style={styles.notTonightText}>Not tonight</Text>
          </Pressable>
        </View>
      ) : null}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.xl,
    backgroundColor: colors.card,
    padding: 16,
    gap: 8,
  },
  cardInvite: {
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  pressed: {
    opacity: 0.86,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  title: {
    ...typography.h2,
    fontSize: 24,
    lineHeight: 27,
    flex: 1,
    minWidth: 0,
  },
  line: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
    lineHeight: 21,
  },
  stakes: {
    ...typography.caption,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  gameOn: {
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gameOnText: {
    ...typography.body,
    fontFamily: fontFamily.bodyBold,
    color: colors.onPrimary,
  },
  notTonight: {
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notTonightText: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
  },
});
```

- [ ] **Step 2: Put mate challenges on Compete**

In `src/screens/PubLegendsScreen.tsx`:

Replace:
```tsx
import { ArrowLeft, ChevronRight, Clock, Crown, Flame, MapPin } from 'lucide-react-native';
```
with:
```tsx
import { ArrowLeft, ChevronRight, Clock, Crown, Flame, MapPin, Swords } from 'lucide-react-native';
```

Replace:
```tsx
type ChallengeListRow =
  | { kind: 'header'; key: string; title: string }
  | { kind: 'challenge'; key: string; group: ChallengeGroupKey; challenge: ChallengeSummary };
```
with:
```tsx
type ChallengeListRow =
  | { kind: 'header'; key: string; title: string }
  | { kind: 'challenge'; key: string; group: ChallengeGroupKey; challenge: ChallengeSummary }
  | { kind: 'mate-intro'; key: string }
  | { kind: 'mate'; key: string; challenge: MateChallengeSummary };
```

Replace:
```tsx
import { ChallengeCard } from '../components/compete/ChallengeCard';
```
with:
```tsx
import { ChallengeCard } from '../components/compete/ChallengeCard';
import { MateChallengeCard } from '../components/compete/MateChallengeCard';
import { showAlert } from '../lib/dialogs';
import { groupMateChallenges, MateChallengeSummary } from '../lib/mateChallenges';
import { fetchMateChallenges, respondToMateChallenge } from '../lib/mateChallengesApi';
```

Replace:
```tsx
  const [joiningChallengeIds, setJoiningChallengeIds] = useState<Set<string>>(() => new Set());
```
with:
```tsx
  const [joiningChallengeIds, setJoiningChallengeIds] = useState<Set<string>>(() => new Set());
  // Null until loaded, and while mate challenges are not deployed: hidden.
  const [mateChallenges, setMateChallenges] = useState<MateChallengeSummary[] | null>(null);
  const [respondingMateIds, setRespondingMateIds] = useState<Set<string>>(() => new Set());
```

Replace:
```tsx
      const [rows, nextStandings] = await Promise.all([fetchOfficialChallenges(), fetchChallengeStandings()]);
      setChallenges(rows);
      setStandings(nextStandings);
```
with:
```tsx
      // Mate challenges load beside the official ones; if they fail, the last
      // list stays up rather than blocking official challenges.
      const [rows, nextStandings, nextMateChallenges] = await Promise.all([
        fetchOfficialChallenges(),
        fetchChallengeStandings(),
        fetchMateChallenges().catch((error) => {
          console.warn('Mate challenges unavailable:', error);
          return undefined;
        }),
      ]);
      setChallenges(rows);
      setStandings(nextStandings);
      if (nextMateChallenges !== undefined) setMateChallenges(nextMateChallenges);
```

Replace:
```tsx
  const challengeRows = useMemo<ChallengeListRow[]>(() => groupChallenges(challenges).flatMap((group) => [
    { kind: 'header' as const, key: `group-${group.key}`, title: group.title },
    ...group.challenges.map((challenge) => ({ kind: 'challenge' as const, key: challenge.id, group: group.key, challenge })),
  ]), [challenges]);
```
with:
```tsx
  const mateNow = useMemo(() => new Date(), [mateChallenges]);

  const openMateChallenge = useCallback((challenge: MateChallengeSummary) => {
    hapticLight();
    navigation.getParent()?.navigate('MateChallenge', { challengeId: challenge.id });
  }, [navigation]);

  const openNewMateChallenge = useCallback(() => {
    hapticLight();
    navigation.getParent()?.navigate('NewMateChallenge');
  }, [navigation]);

  const handleRespondMate = useCallback(async (challenge: MateChallengeSummary, response: 'in' | 'declined') => {
    setRespondingMateIds((previous) => new Set(previous).add(challenge.id));
    try {
      await respondToMateChallenge(challenge.id, response);
      await loadChallenges();
    } catch (error) {
      showAlert('Could not answer the challenge', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setRespondingMateIds((previous) => {
        const next = new Set(previous);
        next.delete(challenge.id);
        return next;
      });
    }
  }, [loadChallenges]);

  // Mate challenges first: invitations, yours, then ones you can watch. The
  // official groups follow.
  const challengeRows = useMemo<ChallengeListRow[]>(() => {
    const mateRows: ChallengeListRow[] = [];
    if (mateChallenges) {
      const { mine, watching } = groupMateChallenges(mateChallenges, mateNow);
      mateRows.push({ kind: 'mate-intro', key: 'mate-intro' });
      mine.forEach((challenge) => mateRows.push({ kind: 'mate', key: `mate-${challenge.id}`, challenge }));
      if (watching.length > 0) {
        mateRows.push({ kind: 'header', key: 'mate-watching', title: "Your mates' challenges" });
        watching.forEach((challenge) => mateRows.push({ kind: 'mate', key: `mate-${challenge.id}`, challenge }));
      }
    }
    return [
      ...mateRows,
      ...groupChallenges(challenges).flatMap((group) => [
        { kind: 'header' as const, key: `group-${group.key}`, title: group.title },
        ...group.challenges.map((challenge) => ({ kind: 'challenge' as const, key: challenge.id, group: group.key, challenge })),
      ]),
    ];
  }, [challenges, mateChallenges, mateNow]);
```

Replace:
```tsx
  const renderChallengeRow = useCallback(({ item }: { item: ChallengeListRow }) => {
    if (item.kind === 'header') {
      return <Text style={styles.groupTitle} accessibilityRole="header">{item.title}</Text>;
    }
    return (
```
with:
```tsx
  const renderChallengeRow = useCallback(({ item }: { item: ChallengeListRow }) => {
    if (item.kind === 'header') {
      return <Text style={styles.groupTitle} accessibilityRole="header">{item.title}</Text>;
    }
    if (item.kind === 'mate-intro') {
      return (
        <View style={styles.mateIntro}>
          <Text style={[styles.groupTitle, styles.mateIntroTitle]} accessibilityRole="header">Mate challenges</Text>
          <Pressable
            style={({ pressed }) => [styles.challengeMateButton, pressed ? styles.pressed : null]}
            onPress={openNewMateChallenge}
            accessibilityRole="button"
            accessibilityLabel="Challenge a mate"
          >
            <Swords color={colors.primary} size={18} />
            <Text style={styles.challengeMateText}>Challenge a mate</Text>
          </Pressable>
        </View>
      );
    }
    if (item.kind === 'mate') {
      return (
        <MateChallengeCard
          challenge={item.challenge}
          now={mateNow}
          responding={respondingMateIds.has(item.challenge.id)}
          onOpen={openMateChallenge}
          onRespond={handleRespondMate}
        />
      );
    }
    return (
```

Replace:
```tsx
  }, [handleJoinChallenge, joiningChallengeIds, openChallenge, standings]);
```
with:
```tsx
  }, [handleJoinChallenge, handleRespondMate, joiningChallengeIds, mateNow, openChallenge, openMateChallenge, openNewMateChallenge, respondingMateIds, standings]);
```

Replace:
```tsx
          renderItem={renderChallengeRow}
          initialNumToRender={8}
          maxToRenderPerBatch={8}
```
with:
```tsx
          renderItem={renderChallengeRow}
          initialNumToRender={14}
          maxToRenderPerBatch={8}
```

Replace:
```tsx
          contentContainerStyle={[styles.listContent, { paddingTop: screenTopBarPaddingTop, paddingBottom: tabContentPaddingBottom }, challenges.length === 0 ? styles.emptyContent : null]}
```
with:
```tsx
          contentContainerStyle={[styles.listContent, { paddingTop: screenTopBarPaddingTop, paddingBottom: tabContentPaddingBottom }, challengeRows.length === 0 ? styles.emptyContent : null]}
```

Replace:
```tsx
  groupTitle: {
    ...typography.h2,
    fontSize: 22,
    lineHeight: 26,
    marginTop: 6,
  },
```
with:
```tsx
  groupTitle: {
    ...typography.h2,
    fontSize: 22,
    lineHeight: 26,
    marginTop: 6,
  },
  mateIntro: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 6,
  },
  mateIntroTitle: {
    marginTop: 0,
    flexShrink: 1,
  },
  challengeMateButton: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    backgroundColor: colors.primarySoft,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  challengeMateText: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
    fontSize: 15,
    color: colors.text,
  },
```

(`styles.pressed`, `radius` and `fontFamily` already exist in this file.)

- [ ] **Step 3: Type check and the existing Compete tests**

Run: `npx tsc --noEmit -p . && node scripts/competeRedesign.test.js && node scripts/polishRedesign.test.js`
Expected: no tsc output; both tests pass.

- [ ] **Step 4: Commit**

```bash
git add src/components/compete/MateChallengeCard.tsx src/screens/PubLegendsScreen.tsx
git commit -m "feat(mate-challenges): mate challenges on Compete

A Mate challenges group above the official ones with a Challenge a mate
button, cards that say your place, the gap and the time left,
invitations answered right on the card, and challenges you can watch.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoVcVcRiWBqkMMSTcLa"
```

---

### Task 8: Challenge from a profile, and the coaster on Me

**Files:**
- Modify: `src/screens/UserProfileScreen.tsx`
- Modify: `src/lib/challengeAwardsApi.ts`

- [ ] **Step 1: The Challenge button**

In `src/screens/UserProfileScreen.tsx`:

Replace:
```tsx
import { ArrowLeft, Beer, CalendarDays, MapPin, UserCheck, UserPlus } from 'lucide-react-native';
```
with:
```tsx
import { ArrowLeft, Beer, CalendarDays, MapPin, Swords, UserCheck, UserPlus } from 'lucide-react-native';
```

Replace:
```tsx
            {isMutual && (
              <TouchableOpacity
                style={styles.inviteButton}
                onPress={inviteToDrink}
                disabled={inviteLoading}
                activeOpacity={0.75}
              >
                {inviteLoading ? (
                  <ActivityIndicator color={colors.background} size="small" />
                ) : (
                  <Beer color={colors.background} size={18} />
                )}
                <Text style={styles.inviteButtonText}>{inviteLoading ? 'Sending' : 'Invite to drink'}</Text>
              </TouchableOpacity>
            )}
```
with:
```tsx
            {isMutual && (
              <>
                <TouchableOpacity
                  style={styles.inviteButton}
                  onPress={inviteToDrink}
                  disabled={inviteLoading}
                  activeOpacity={0.75}
                >
                  {inviteLoading ? (
                    <ActivityIndicator color={colors.background} size="small" />
                  ) : (
                    <Beer color={colors.background} size={18} />
                  )}
                  <Text style={styles.inviteButtonText}>{inviteLoading ? 'Sending' : 'Invite to drink'}</Text>
                </TouchableOpacity>
                {/* Two taps to a challenge: this, then Send. */}
                <TouchableOpacity
                  style={styles.challengeButton}
                  onPress={() => navigation.navigate('NewMateChallenge', { mateId: profileId })}
                  activeOpacity={0.75}
                  accessibilityRole="button"
                  accessibilityLabel={`Challenge ${profile?.username || 'this mate'}`}
                >
                  <Swords color={colors.onPrimary} size={18} />
                  <Text style={styles.challengeButtonText}>Challenge</Text>
                </TouchableOpacity>
              </>
            )}
```

Replace:
```tsx
  actionButtons: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
```
with:
```tsx
  actionButtons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 10,
    marginTop: 4,
  },
```

Replace:
```tsx
  inviteButtonText: {
    color: colors.background,
    fontSize: 16,
    fontWeight: '800',
  },
```
with:
```tsx
  inviteButtonText: {
    color: colors.background,
    fontSize: 16,
    fontWeight: '800',
  },
  challengeButton: {
    minHeight: 44,
    borderRadius: radius.pill,
    paddingHorizontal: 18,
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  challengeButtonText: {
    color: colors.onPrimary,
    fontSize: 16,
    fontWeight: '800',
  },
```

- [ ] **Step 2: Wins as a coaster on Me (and on mates' profiles)**

Replace the whole of `src/lib/challengeAwardsApi.ts` with:

```ts
import { ChallengeAwardRow, mapChallengeAwardRow } from './challengeAwards';
import { buildMateChallengeTrophy } from './mateChallenges';
import { fetchMateChallengeWins } from './mateChallengesApi';
import { TrophyDefinition } from './profileStats';
import { supabase } from './supabase';
import { getErrorMessage, withTimeout } from './timeouts';

const CHALLENGE_AWARDS_TIMEOUT_MS = 15000;

const fetchOfficialChallengeAwards = async (userId: string): Promise<TrophyDefinition[]> => {
  try {
    const { data, error } = await withTimeout(
      supabase.rpc('get_challenge_awards', { target_user_id: userId }),
      CHALLENGE_AWARDS_TIMEOUT_MS,
      'Challenge awards are taking too long.'
    );

    if (error) throw error;
    return ((data || []) as ChallengeAwardRow[]).map(mapChallengeAwardRow);
  } catch (error) {
    console.warn('Challenge awards unavailable:', getErrorMessage(error, 'Could not load challenge awards.'));
    return [];
  }
};

// Official awards, then the mate challenge coaster: earned once you have
// beaten your mates, a blank mat with how to earn it until then. Left out
// while mate challenges are not deployed.
export const fetchChallengeAwards = async (userId: string): Promise<TrophyDefinition[]> => {
  const [awards, mateWins] = await Promise.all([
    fetchOfficialChallengeAwards(userId),
    fetchMateChallengeWins(userId),
  ]);
  return mateWins === null ? awards : [...awards, buildMateChallengeTrophy(mateWins)];
};
```

- [ ] **Step 3: Type check and the profile tests**

Run: `npx tsc --noEmit -p . && node scripts/meRedesign.test.js && node scripts/matesRedesign.test.js && node scripts/profileStatsPanel.test.js`
Expected: no tsc output; all three pass.

- [ ] **Step 4: Commit**

```bash
git add src/screens/UserProfileScreen.tsx src/lib/challengeAwardsApi.ts
git commit -m "feat(mate-challenges): Challenge from a mate's profile, wins on Me

A Challenge button beside Invite to drink for mutual mates opens the
form with them picked. Mate challenges won is a coaster in the trophy
cabinet.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoVcVcRiWBqkMMSTcLa"
```

---

### Task 9: Notifications with Game on

**Files:**
- Create: `src/components/compete/MateChallengeNotificationCard.tsx`
- Modify: `src/screens/NotificationsScreen.tsx`

- [ ] **Step 1: The notification row**

Create `src/components/compete/MateChallengeNotificationCard.tsx`:

```tsx
import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Swords } from 'lucide-react-native';

import { CachedImage } from '../CachedImage';
import { showAlert } from '../../lib/dialogs';
import type { MateChallengeMemberStatus } from '../../lib/mateChallenges';
import { buildMateChallengeCopy, MateChallengeMetadata } from '../../../supabase/functions/_shared/mateChallengeCopy';
import { colors } from '../../theme/colors';
import { radius } from '../../theme/layout';
import { fontFamily, typography } from '../../theme/typography';

export type MateChallengeNotification = {
  id: string;
  type: string;
  actor_id: string | null;
  reference_id: string | null;
  metadata: unknown;
  read: boolean;
  profiles: { username: string | null; avatar_url: string | null } | null;
};

type MateChallengeNotificationCardProps = {
  item: MateChallengeNotification;
  // Your answer so far to this challenge, for invites.
  status: MateChallengeMemberStatus | null;
  timeAgo: string;
  onOpen: (challengeId: string) => void;
  onRespond: (challengeId: string, response: 'in' | 'declined') => Promise<void>;
};

// A challenge in the notifications list, worded exactly like its push.
// Invites can be answered right here.
export const MateChallengeNotificationCard = ({ item, status, timeAgo, onOpen, onRespond }: MateChallengeNotificationCardProps) => {
  const [busy, setBusy] = useState<'in' | 'declined' | null>(null);
  const actorName = item.profiles?.username || 'A mate';
  const metadata = item.metadata as MateChallengeMetadata | null;
  const copy = buildMateChallengeCopy(item.type, actorName, metadata);
  const challengeId = item.reference_id;
  const isInvite = item.type === 'mate_challenge_invite';
  const canRespond = isInvite && status === 'invited' && Boolean(challengeId);
  const answered = isInvite && (status === 'in' || status === 'declined') ? status : null;

  const respond = async (response: 'in' | 'declined') => {
    if (!challengeId) return;
    setBusy(response);
    try {
      await onRespond(challengeId, response);
    } catch (error) {
      showAlert('Could not answer the challenge', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={[styles.card, !item.read ? styles.unread : null]}>
      <CachedImage
        uri={item.profiles?.avatar_url}
        fallbackUri={`https://i.pravatar.cc/150?u=${item.actor_id || item.id}`}
        style={styles.avatar}
        recyclingKey={`mate-note-${item.actor_id || item.id}-${item.profiles?.avatar_url || 'fallback'}`}
        accessibilityLabel={`${actorName}'s avatar`}
      />
      <View style={styles.content}>
        <Text style={styles.title}>{copy.title}</Text>
        <Text style={styles.body}>{copy.body}</Text>
        <Text style={styles.time}>{timeAgo}</Text>
        {canRespond ? (
          <View style={styles.actions}>
            <Pressable
              style={[styles.button, styles.primary]}
              onPress={() => respond('in')}
              disabled={busy !== null}
              accessibilityRole="button"
              accessibilityLabel={`Game on: join ${metadata?.challenge_title || 'the challenge'}`}
              accessibilityState={{ disabled: busy !== null }}
            >
              {busy === 'in' ? <ActivityIndicator color={colors.onPrimary} size="small" /> : <Text style={styles.primaryText}>Game on</Text>}
            </Pressable>
            <Pressable
              style={[styles.button, styles.quiet]}
              onPress={() => respond('declined')}
              disabled={busy !== null}
              accessibilityRole="button"
              accessibilityLabel="Not tonight"
              accessibilityState={{ disabled: busy !== null }}
            >
              {busy === 'declined' ? <ActivityIndicator color={colors.text} size="small" /> : <Text style={styles.quietText}>Not tonight</Text>}
            </Pressable>
          </View>
        ) : null}
        {answered ? <Text style={styles.answered}>{answered === 'in' ? "You're in." : 'You passed on this one.'}</Text> : null}
        {challengeId ? (
          <Pressable
            style={styles.openButton}
            onPress={() => onOpen(challengeId)}
            accessibilityRole="button"
            accessibilityLabel="Open the challenge"
          >
            <Swords color={colors.primary} size={16} />
            <Text style={styles.openText}>Open challenge</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    gap: 12,
    padding: 14,
    borderRadius: radius.xl,
    backgroundColor: colors.card,
  },
  unread: {
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
  },
  content: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  title: {
    ...typography.body,
    fontFamily: fontFamily.bodyBold,
  },
  body: {
    ...typography.body,
  },
  time: {
    ...typography.caption,
    fontSize: 13,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  button: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primary: {
    backgroundColor: colors.primary,
  },
  primaryText: {
    ...typography.body,
    fontFamily: fontFamily.bodyBold,
    color: colors.onPrimary,
  },
  quiet: {
    borderWidth: 1,
    borderColor: colors.border,
  },
  quietText: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
  },
  answered: {
    ...typography.caption,
    color: colors.text,
  },
  openButton: {
    minHeight: 44,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  openText: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
    color: colors.text,
  },
});
```

- [ ] **Step 2: Use it in the list**

In `src/screens/NotificationsScreen.tsx`:

Replace:
```tsx
import { groupNotificationRows, NotificationGroupRow } from '../lib/notificationGroups';
```
with:
```tsx
import { groupNotificationRows, NotificationGroupRow } from '../lib/notificationGroups';
import { MateChallengeNotificationCard } from '../components/compete/MateChallengeNotificationCard';
import type { MateChallengeMemberStatus } from '../lib/mateChallenges';
import { fetchMyMateChallengeStatuses, respondToMateChallenge } from '../lib/mateChallengesApi';
```

Replace:
```tsx
  | 'friday_nudge'
  | 'weekly_recap';
type InviteStatus = 'pending' | 'accepted' | 'declined';
```
with:
```tsx
  | 'friday_nudge'
  | 'weekly_recap'
  | 'mate_challenge_invite'
  | 'mate_challenge_response'
  | 'mate_challenge_cancelled'
  | 'mate_challenge_result';
type InviteStatus = 'pending' | 'accepted' | 'declined';
```

Replace:
```tsx
  const [respondingInviteIds, setRespondingInviteIds] = useState<Set<string>>(() => new Set());
```
with:
```tsx
  const [respondingInviteIds, setRespondingInviteIds] = useState<Set<string>>(() => new Set());
  const [mateStatuses, setMateStatuses] = useState<Map<string, MateChallengeMemberStatus>>(() => new Map());
```

Replace:
```tsx
      setNotifications(rows);

```
with:
```tsx
      setNotifications(rows);

      // Your answer to each challenge invite, so the list knows whether to
      // offer Game on. Never fails: no answers means no buttons.
      const mateInviteIds = rows
        .filter((row) => row.type === 'mate_challenge_invite' && row.reference_id)
        .map((row) => row.reference_id as string);
      fetchMyMateChallengeStatuses(user.id, mateInviteIds).then(setMateStatuses);

```

Replace:
```tsx
  const openRecord = useCallback(() => {
    navigation.navigate('MainTabs', { screen: 'Record' });
  }, [navigation]);
```
with:
```tsx
  const openRecord = useCallback(() => {
    navigation.navigate('MainTabs', { screen: 'Record' });
  }, [navigation]);

  const openMateChallenge = useCallback((challengeId: string) => {
    navigation.navigate('MateChallenge', { challengeId });
  }, [navigation]);

  const respondToMateInvite = useCallback(async (challengeId: string, response: 'in' | 'declined') => {
    await respondToMateChallenge(challengeId, response);
    setMateStatuses((previous) => new Map(previous).set(challengeId, response));
  }, []);
```

Replace:
```tsx
    if (item.type === 'weekly_recap') {
      const recapCopy = buildWeeklyRecapCopy(item.metadata);
```
with:
```tsx
    if (item.type.startsWith('mate_challenge_')) {
      return (
        <MateChallengeNotificationCard
          item={item}
          status={item.reference_id ? mateStatuses.get(item.reference_id) || null : null}
          timeAgo={getTimeAgo(item.created_at)}
          onOpen={openMateChallenge}
          onRespond={respondToMateInvite}
        />
      );
    }

    if (item.type === 'weekly_recap') {
      const recapCopy = buildWeeklyRecapCopy(item.metadata);
```

Replace:
```tsx
  }, [currentUserId, declineBuddy, decliningBuddyIds, openAdminSubmissions, openChugVerification, openHangoverRating, openOfficialChallenge, openPost, openProfile, openRecap, openRecord, respondToInvite, respondingInviteIds]);
```
with:
```tsx
  }, [currentUserId, declineBuddy, decliningBuddyIds, mateStatuses, openAdminSubmissions, openChugVerification, openHangoverRating, openMateChallenge, openOfficialChallenge, openPost, openProfile, openRecap, openRecord, respondToInvite, respondToMateInvite, respondingInviteIds]);
```

- [ ] **Step 3: Type check and the notification tests**

Run: `npx tsc --noEmit -p . && node scripts/notifications.test.js && node scripts/homeRedesign.test.js`
Expected: no tsc output; both tests pass.

- [ ] **Step 4: Commit**

```bash
git add src/components/compete/MateChallengeNotificationCard.tsx src/screens/NotificationsScreen.tsx
git commit -m "feat(mate-challenges): challenge notifications with Game on

Challenge notifications read exactly like their push. Invites get Game
on and Not tonight right in the list, and every one opens the challenge.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoVcVcRiWBqkMMSTcLa"
```

---

### Task 10: The line on the Log tab

**Files:**
- Create: `src/components/compete/MateChallengeLiveLine.tsx`
- Modify: `src/screens/RecordScreen.tsx`

- [ ] **Step 1: The component**

Create `src/components/compete/MateChallengeLiveLine.tsx`:

```tsx
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { ChevronRight, Swords } from 'lucide-react-native';

import { describeLiveLine, pickLiveMateChallenge } from '../../lib/mateChallenges';
import { fetchMateChallenges } from '../../lib/mateChallengesApi';
import { colors } from '../../theme/colors';
import { radius } from '../../theme/layout';
import { fontFamily, typography } from '../../theme/typography';

const REFRESH_MS = 60000;

// During a night out: "Tonight: 2nd, about half a pint behind mads". Reloads
// when you add a drink (refreshKey changes) and every minute while Log is
// open. Shows nothing when you are in no running challenge.
export const MateChallengeLiveLine = ({ refreshKey }: { refreshKey?: string | number }) => {
  const navigation = useNavigation<any>();
  const [line, setLine] = useState<{ challengeId: string; text: string } | null>(null);
  const mountedRef = useRef(false);

  const load = useCallback(async () => {
    try {
      const challenges = await fetchMateChallenges();
      const live = pickLiveMateChallenge(challenges || [], new Date());
      setLine(live ? { challengeId: live.id, text: describeLiveLine(live) } : null);
    } catch (error) {
      // Keep the last line: a dropped request should not blink it away.
      console.warn('Live challenge line unavailable:', error);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
      const timer = setInterval(load, REFRESH_MS);
      return () => clearInterval(timer);
    }, [load])
  );

  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    load();
  }, [load, refreshKey]);

  if (!line) return null;

  return (
    <Pressable
      style={({ pressed }) => [styles.line, pressed ? styles.pressed : null]}
      onPress={() => navigation.navigate('MateChallenge', { challengeId: line.challengeId })}
      accessibilityRole="button"
      accessibilityLabel={`${line.text}. Open the challenge`}
    >
      <Swords color={colors.primary} size={18} />
      <Text style={styles.text} numberOfLines={2}>{line.text}</Text>
      <ChevronRight color={colors.textMuted} size={18} />
    </Pressable>
  );
};

const styles = StyleSheet.create({
  line: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.card,
  },
  pressed: {
    opacity: 0.86,
  },
  text: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
    flex: 1,
  },
});
```

- [ ] **Step 2: Show it under the live header**

In `src/screens/RecordScreen.tsx`:

Replace:
```tsx
import { LiveNightHeader } from './log/LiveNightHeader';
```
with:
```tsx
import { LiveNightHeader } from './log/LiveNightHeader';
import { MateChallengeLiveLine } from '../components/compete/MateChallengeLiveLine';
```

Replace:
```tsx
      </LiveNightHeader>

      {activeCrawl && crawlPubAction === 'next' ? (
```
with:
```tsx
      </LiveNightHeader>

      <MateChallengeLiveLine refreshKey={nightTotals.units} />

      {activeCrawl && crawlPubAction === 'next' ? (
```

(The live view sits inside `styles.content`, which already pads 16, and `styles.live` spaces its children with `gap`. So the line needs no margin of its own.)

- [ ] **Step 3: Type check and the Log tests**

Run: `npx tsc --noEmit -p . && node scripts/logRedesign.test.js && node scripts/recordScreenPerformance.test.js`
Expected: no tsc output; both tests pass.

- [ ] **Step 4: Commit**

```bash
git add src/components/compete/MateChallengeLiveLine.tsx src/screens/RecordScreen.tsx
git commit -m "feat(mate-challenges): your place on the Log tab during a night

A line under the live header shows where you stand in a running
challenge, updates when you add a drink, and opens the challenge.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoVcVcRiWBqkMMSTcLa"
```

---

### Task 11: Results on Home

**Files:**
- Create: `src/components/compete/MateChallengeResultCard.tsx`
- Modify: `src/lib/feedTypes.ts`
- Modify: `src/lib/feedApi.ts`
- Modify: `src/screens/FeedScreen.tsx`

- [ ] **Step 1: The card**

Create `src/components/compete/MateChallengeResultCard.tsx`:

```tsx
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Swords } from 'lucide-react-native';

import { describeResultHeadline, MateChallengeResult } from '../../lib/mateChallenges';
import { formatPlace } from '../../../supabase/functions/_shared/mateChallengeCopy';
import { colors } from '../../theme/colors';
import { radius, spacing } from '../../theme/layout';
import { fontFamily, typography } from '../../theme/typography';

type MateChallengeResultCardProps = {
  result: MateChallengeResult;
  onOpen: (challengeId: string) => void;
};

// A visible challenge's result on Home: who won, the top three on a receipt,
// and what was at stake. Tapping opens the challenge.
export const MateChallengeResultCard = ({ result, onOpen }: MateChallengeResultCardProps) => {
  const headline = describeResultHeadline(result);
  return (
    <Pressable
      onPress={() => onOpen(result.id)}
      style={({ pressed }) => [styles.card, pressed ? styles.pressed : null]}
      accessibilityRole="button"
      accessibilityLabel={`${headline}. Open the challenge`}
    >
      <View style={styles.kickerRow}>
        <Swords color={colors.primary} size={16} />
        <Text style={styles.kicker}>Mate challenge</Text>
      </View>
      <Text style={styles.headline}>{headline}</Text>
      <View style={styles.receipt}>
        {result.podium.map((entry) => (
          <View key={entry.userId} style={styles.row}>
            <Text style={styles.place}>{formatPlace(entry.rank ?? 0)}</Text>
            <Text style={styles.name} numberOfLines={1}>{entry.username || 'A mate'}</Text>
            <Text style={styles.units}>{(entry.units ?? 0).toFixed(1)}</Text>
          </View>
        ))}
        {result.stakes ? <Text style={styles.stakes}>{result.stakes}</Text> : null}
      </View>
      <Text style={styles.footnote}>{result.players} {result.players === 1 ? 'mate' : 'mates'} took part</Text>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    gap: spacing.sm,
  },
  pressed: {
    opacity: 0.86,
  },
  kickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  kicker: {
    ...typography.caption,
    color: colors.text,
  },
  headline: {
    ...typography.h2,
    fontSize: 24,
    lineHeight: 27,
  },
  receipt: {
    borderRadius: radius.md,
    backgroundColor: colors.paper,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 6,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  place: {
    ...typography.body,
    fontFamily: fontFamily.bodyBold,
    color: colors.paperInk,
    width: 40,
  },
  name: {
    ...typography.body,
    color: colors.paperInk,
    flex: 1,
  },
  units: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
    color: colors.paperInk,
    fontVariant: ['tabular-nums'],
  },
  stakes: {
    ...typography.caption,
    color: colors.paperMuted,
  },
  footnote: {
    ...typography.caption,
    fontSize: 13,
  },
});
```

- [ ] **Step 2: A new feed item type**

In `src/lib/feedTypes.ts`:

Replace:
```ts
import type { OfficialFeedPost } from './officialFeedPosts';
```
with:
```ts
import type { OfficialFeedPost } from './officialFeedPosts';
import type { MateChallengeResult } from './mateChallenges';
```

Replace:
```ts
  | { type: 'official_post'; id: string; publishedAt: string; post: OfficialFeedPost };
```
with:
```ts
  | { type: 'official_post'; id: string; publishedAt: string; post: OfficialFeedPost }
  | { type: 'mate_challenge'; id: string; publishedAt: string; result: MateChallengeResult };
```

- [ ] **Step 3: Page results into the feed**

In `src/lib/feedApi.ts`:

Replace:
```ts
import { fetchOfficialFeedPostsForFeedPage, fetchOfficialPostLinkedChallengeSummaries } from './officialFeedPostsApi';
```
with:
```ts
import { fetchOfficialFeedPostsForFeedPage, fetchOfficialPostLinkedChallengeSummaries } from './officialFeedPostsApi';
import { fetchMateChallengeFeedPage } from './mateChallengesApi';
```

Replace:
```ts
  officialOffset: number;
  pageSize: number;
```
with:
```ts
  officialOffset: number;
  mateOffset?: number;
  pageSize: number;
```

Replace:
```ts
  loadedOfficialPostCount: number;
```
with:
```ts
  loadedOfficialPostCount: number;
  loadedMateChallengeCount: number;
```

Replace:
```ts
  loadedOfficialPostCount: 0,
```
with:
```ts
  loadedOfficialPostCount: 0,
  loadedMateChallengeCount: 0,
```

Replace:
```ts
  officialOffset,
  pageSize,
  timeoutMs,
}: FetchFeedPageArgs): Promise<FetchFeedPageResult> => {
```
with:
```ts
  officialOffset,
  mateOffset = 0,
  pageSize,
  timeoutMs,
}: FetchFeedPageArgs): Promise<FetchFeedPageResult> => {
```

Replace:
```ts
  const [sessionsResult, crawlsResult, officialPostsResult] = await withTimeout(
```
with:
```ts
  const [sessionsResult, crawlsResult, officialPostsResult, mateResultsResult] = await withTimeout(
```

Replace:
```ts
      fetchOfficialFeedPostsForFeedPage(pageSize, officialOffset),
    ]),
```
with:
```ts
      fetchOfficialFeedPostsForFeedPage(pageSize, officialOffset),
      // One extra, like the others, to know whether more follow. Never throws.
      fetchMateChallengeFeedPage(pageSize + 1, mateOffset),
    ]),
```

Replace:
```ts
  const hasMore = rawRows.length > pageSize || crawlsResult.hasMore || officialPostsResult.length > pageSize;
```
with:
```ts
  const hasMore = rawRows.length > pageSize
    || crawlsResult.hasMore
    || officialPostsResult.length > pageSize
    || mateResultsResult.length > pageSize;
```

Replace:
```ts
  const officialPosts = officialPostsResult.slice(0, pageSize);
```
with:
```ts
  const officialPosts = officialPostsResult.slice(0, pageSize);
  const mateResults = mateResultsResult.slice(0, pageSize);
```

Replace:
```ts
  const pageOfficialPosts = officialPosts.map((post): FeedItem => ({
```
with:
```ts
  const pageMateResults = mateResults.map((result): FeedItem => ({
    type: 'mate_challenge',
    id: `mate-${result.id}`,
    publishedAt: result.endsAt,
    result,
  }));

  const pageOfficialPosts = officialPosts.map((post): FeedItem => ({
```

Replace:
```ts
    items: sortFeedItemsByPublishedAt([...hydratedPageSessions, ...hydratedPageCrawls, ...pageOfficialPosts]),
```
with:
```ts
    items: sortFeedItemsByPublishedAt([...hydratedPageSessions, ...hydratedPageCrawls, ...pageOfficialPosts, ...pageMateResults]),
```

Replace:
```ts
    loadedOfficialPostCount: officialPosts.length,
```
with:
```ts
    loadedOfficialPostCount: officialPosts.length,
    loadedMateChallengeCount: mateResults.length,
```

- [ ] **Step 4: Render it on Home**

In `src/screens/FeedScreen.tsx`:

Replace:
```tsx
import { OfficialFeedPostCard } from '../components/OfficialFeedPostCard';
```
with:
```tsx
import { OfficialFeedPostCard } from '../components/OfficialFeedPostCard';
import { MateChallengeResultCard } from '../components/compete/MateChallengeResultCard';
```

Replace:
```tsx
  const loadedOfficialPostCountRef = useRef(0);
```
with:
```tsx
  const loadedOfficialPostCountRef = useRef(0);
  const loadedMateChallengeCountRef = useRef(0);
```

Replace:
```tsx
    const officialOffset = reset ? 0 : loadedOfficialPostCountRef.current;
```
with:
```tsx
    const officialOffset = reset ? 0 : loadedOfficialPostCountRef.current;
    const mateOffset = reset ? 0 : loadedMateChallengeCountRef.current;
```

Replace:
```tsx
        officialOffset,
        pageSize: FEED_PAGE_SIZE,
```
with:
```tsx
        officialOffset,
        mateOffset,
        pageSize: FEED_PAGE_SIZE,
```

Replace:
```tsx
      loadedOfficialPostCountRef.current = officialOffset + result.loadedOfficialPostCount;
```
with:
```tsx
      loadedOfficialPostCountRef.current = officialOffset + result.loadedOfficialPostCount;
      loadedMateChallengeCountRef.current = mateOffset + result.loadedMateChallengeCount;
```

Replace:
```tsx
  const renderSession = useCallback(({ item }: { item: FeedItem }) => {
    if (item.type === 'official_post') {
```
with:
```tsx
  const renderSession = useCallback(({ item }: { item: FeedItem }) => {
    if (item.type === 'mate_challenge') {
      return (
        <MateChallengeResultCard
          result={item.result}
          onOpen={(challengeId) => navigation.navigate('MateChallenge', { challengeId })}
        />
      );
    }

    if (item.type === 'official_post') {
```

- [ ] **Step 5: Type check and the feed tests**

Run: `npx tsc --noEmit -p .`. Fix any place tsc flags that narrows `FeedItem` by excluding only `'official_post'`: it must exclude `'mate_challenge'` too. Then:

Run: `node scripts/feedApi.test.js && node scripts/feedPagination.test.js && node scripts/feedList.test.js && node scripts/postViews.test.js`
Expected: no tsc output; all four pass.

- [ ] **Step 6: Commit**

```bash
git add src/components/compete/MateChallengeResultCard.tsx src/lib/feedTypes.ts src/lib/feedApi.ts src/screens/FeedScreen.tsx
git commit -m "feat(mate-challenges): visible results on Home

Settled visible challenges reach the members' followers as a card: who
won, the top three on a receipt and the stakes. Paged like the other
feed sources; a failure leaves the feed as it was.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoVcVcRiWBqkMMSTcLa"
```

---

### Task 12: Browser checks: fixtures, click-through and audit

**Files:**
- Modify: `scripts/qa/fixtures.js`
- Modify: `scripts/qa/checkNavigation.js`
- Modify: `scripts/qa/auditScreens.js`

- [ ] **Step 1: Fixtures**

In `scripts/qa/fixtures.js`, add this block directly above `const notifications = [`. The notifications array uses `MATE`, so the block must come first:

```js
// Mate challenges: a live one tobi made (mads in, sofie invited), an
// invitation from sofie, one tobi won, one jonas made that tobi can watch,
// and a visible result for Home.
const MATE = {
  LIVE: '70000000-0000-4000-8000-000000000001',
  INVITE: '70000000-0000-4000-8000-000000000002',
  DONE: '70000000-0000-4000-8000-000000000003',
  WATCH: '70000000-0000-4000-8000-000000000004',
  FEED: '70000000-0000-4000-8000-000000000005',
  NEW: '70000000-0000-4000-8000-000000000009',
};
const hoursFromNow = (hours) => new Date(Date.now() + hours * 3600000).toISOString();
const mateSummary = (overrides) => ({
  id: null, title: null, stakes: null, length_kind: 'tonight', visibility: 'private',
  starts_at: minutesAgo(90), ends_at: hoursFromNow(3), settled_at: null, created_by: ME, creator_username: 'tobi',
  my_status: 'in', role: 'member', member_count: 2, my_rank: null, my_units: null,
  leader_user_id: null, leader_username: null, leader_units: null, rival_username: null, rival_units: null,
  ...overrides,
});
const mateChallenges = [
  mateSummary({ id: MATE.INVITE, title: 'This weekend', length_kind: 'weekend', stakes: 'Loser buys breakfast', created_by: SOFIE, creator_username: 'sofie', my_status: 'invited', member_count: 1, leader_user_id: SOFIE, leader_username: 'sofie', leader_units: 0 }),
  mateSummary({ id: MATE.LIVE, title: 'Tonight', stakes: 'Loser buys the next round', my_rank: 2, my_units: 3.4, leader_user_id: MADS, leader_username: 'mads', leader_units: 4.2, rival_username: 'mads', rival_units: 4.2 }),
  mateSummary({ id: MATE.DONE, title: 'This week', length_kind: 'week', stakes: 'Loser buys the first round', starts_at: minutesAgo(7 * 1440), ends_at: minutesAgo(600), settled_at: minutesAgo(590), my_rank: 1, my_units: 12.6, leader_user_id: ME, leader_username: 'tobi', leader_units: 12.6, rival_username: 'mads', rival_units: 9.1 }),
  mateSummary({ id: MATE.WATCH, title: 'Roskilde warm-up', length_kind: 'custom', visibility: 'mates', created_by: JONAS, creator_username: 'jonas_with_a_long_name', my_status: null, role: 'watcher', ends_at: hoursFromNow(30), leader_user_id: JONAS, leader_username: 'jonas_with_a_long_name', leader_units: 5.1 }),
];
const mateMember = (userId, status, rank, units) => ({ user_id: userId, username: profiles[userId].username, avatar_url: null, status, rank, units });
const mateDetail = (summary, members) => ({
  id: summary.id, title: summary.title, stakes: summary.stakes, length_kind: summary.length_kind, visibility: summary.visibility,
  starts_at: summary.starts_at, ends_at: summary.ends_at, cancelled_at: null, settled_at: summary.settled_at,
  created_by: summary.created_by, my_status: summary.my_status, members,
});
const mateFeed = [{
  id: MATE.FEED, title: 'Julefrokost warm-up', stakes: 'Loser buys the first round', length_kind: 'custom', ends_at: minutesAgo(200), players: 3,
  podium: [mateMember(SOFIE, 'in', 1, 8.4), mateMember(MADS, 'in', 2, 7.9), mateMember(JONAS, 'in', 3, 6.2)],
}];
const mateDetails = {
  [MATE.LIVE]: mateDetail(mateChallenges[1], [mateMember(MADS, 'in', 1, 4.2), mateMember(ME, 'in', 2, 3.4), mateMember(SOFIE, 'invited', null, null)]),
  [MATE.INVITE]: mateDetail(mateChallenges[0], [mateMember(SOFIE, 'in', 1, 0), mateMember(ME, 'invited', null, null)]),
  [MATE.DONE]: mateDetail(mateChallenges[2], [mateMember(ME, 'in', 1, 12.6), mateMember(MADS, 'in', 2, 9.1)]),
  [MATE.WATCH]: mateDetail(mateChallenges[3], [mateMember(JONAS, 'in', 1, 5.1), mateMember(KARL, 'in', 2, 3)]),
  [MATE.FEED]: mateDetail(mateSummary({ id: MATE.FEED, title: 'Julefrokost warm-up', length_kind: 'custom', visibility: 'mates', stakes: 'Loser buys the first round', starts_at: minutesAgo(3000), ends_at: minutesAgo(200), settled_at: minutesAgo(190), created_by: SOFIE, my_status: null, role: 'watcher' }), mateFeed[0].podium),
  [MATE.NEW]: mateDetail(mateSummary({ id: MATE.NEW, title: 'Tonight', starts_at: new Date().toISOString(), ends_at: hoursFromNow(8) }), [mateMember(ME, 'in', 1, 0), mateMember(MADS, 'invited', null, null)]),
};
```

In the `rpc` object, add these entries after `get_profile_stats: ...`:

```js
  get_mate_challenges: () => mateChallenges,
  get_mate_challenge: (body) => mateDetails[body?.target_challenge_id] || null,
  get_mate_challenge_feed: (body) => (Number(body?.page_offset || 0) === 0 ? mateFeed : []),
  get_mate_challenge_wins: () => 2,
  create_mate_challenge: () => MATE.NEW,
  rematch_mate_challenge: () => MATE.NEW,
  respond_to_mate_challenge: (body) => body?.response || 'in',
  invite_to_mate_challenge: () => null,
  leave_mate_challenge: () => null,
  cancel_mate_challenge: () => null,
```

In the `tables` object, add:
```js
  mate_challenge_members: () => [{ challenge_id: MATE.INVITE, user_id: ME, status: 'invited' }],
```

In the `notifications` array, add a new first entry:
```js
  { id: 'n0', user_id: ME, actor_id: SOFIE, type: 'mate_challenge_invite', reference_id: MATE.INVITE, read: false, created_at: minutesAgo(10), metadata: { challenge_id: MATE.INVITE, challenge_title: 'This weekend', stakes: 'Loser buys breakfast', rematch: false } },
```

Replace the export line with:
```js
module.exports = { ME, MADS, profiles, feedSessions, challenge, rpc, tables, activeSession, activeSessionBeers, LIVE_SESSION_ID, MATE };
```

- [ ] **Step 2: The click-through**

In `scripts/qa/checkNavigation.js`:

Replace:
```js
const { ME, profiles, feedSessions, challenge, rpc, tables, activeSession, activeSessionBeers, LIVE_SESSION_ID } = require('./fixtures');
```
with:
```js
const { ME, MADS, profiles, feedSessions, challenge, rpc, tables, activeSession, activeSessionBeers, LIVE_SESSION_ID, MATE } = require('./fixtures');
```

In `openContext`'s RPC branch, replace:
```js
      const body = request.postDataJSON ? request.postDataJSON() : null;
      if (name === 'join_challenge') {
```
with:
```js
      const body = request.postDataJSON ? request.postDataJSON() : null;
      // Every mate challenge change is recorded, so flows can check what was sent.
      if (/_mate_challenge$/.test(name) && !name.startsWith('get_')) mutations.push({ method: 'RPC', table: name, body });
      if (name === 'join_challenge') {
```

After the `const visible = async (page, text) => { ... };` helper, add:
```js
const waitForMutation = async (mutations, table) => {
  for (let attempt = 0; attempt < 40 && !mutations.some((m) => m.table === table); attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  return mutations.find((m) => m.table === table);
};
```

Insert these flows directly above the line `    assert.deepEqual(boundaryErrors, [], 'no flow hit the error screen');`:

```js
    // 31. Challenge a mate from their profile in two taps.
    {
      const { context, page, errors, mutations } = await openContext(browser);
      await page.goto(`${base}/users/${MADS}`);
      await page.getByRole('button', { name: 'Challenge mads' }).click({ timeout: 20000 });
      const madsBox = page.getByRole('checkbox', { name: 'mads' });
      await madsBox.waitFor({ timeout: 15000 });
      assert.equal(await madsBox.getAttribute('aria-checked'), 'true', 'the mate whose profile you came from is picked');
      assert.equal(await page.getByRole('radio', { name: 'Tonight' }).getAttribute('aria-checked'), 'true', 'Tonight is picked');
      await page.getByText(/^Ends 06:00 (tomorrow|this morning)$/).waitFor({ timeout: 5000 });
      await page.getByRole('button', { name: 'Send challenge' }).click();
      const created = await waitForMutation(mutations, 'create_mate_challenge');
      assert.ok(created, 'the challenge is sent');
      assert.deepEqual(created.body.invitee_ids, [MADS]);
      assert.equal(created.body.length_kind, 'tonight');
      assert.equal(created.body.challenge_visibility, 'private', 'private unless you choose otherwise');
      await page.waitForURL(`**/compete/mate/${MATE.NEW}`, { timeout: 15000 });
      await page.getByText('Invited', { exact: true }).waitFor({ timeout: 15000 });
      ok('challenge a mate from their profile in two taps: they and Tonight are picked, it is private, and it opens');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // 32. Mate challenges on Compete.
    {
      const { context, page, errors, mutations } = await openContext(browser);
      await page.goto(`${base}/compete`);
      await page.getByRole('heading', { name: 'Mate challenges', exact: true }).waitFor({ timeout: 20000 });
      await page.getByText(/^2nd, about half a pint behind mads, \dh left$/).waitFor({ timeout: 10000 });
      await page.getByText(/^sofie challenged you/).first().waitFor({ timeout: 10000 });
      await page.getByRole('heading', { name: "Your mates' challenges", exact: true }).waitFor({ timeout: 10000 });
      await page.getByRole('button', { name: /^Game on/ }).first().click();
      const answered = await waitForMutation(mutations, 'respond_to_mate_challenge');
      assert.deepEqual(answered && [answered.body.target_challenge_id, answered.body.response], [MATE.INVITE, 'in']);
      ok('Compete shows mate challenges: an invitation with Game on, your place and the gap in drinks, and ones you can watch');
      await page.getByRole('button', { name: 'Challenge a mate' }).click();
      await page.getByRole('checkbox', { name: 'sofie' }).waitFor({ timeout: 15000 });
      assert.equal(await page.getByRole('checkbox', { name: 'mads' }).getAttribute('aria-checked'), 'false', 'from Compete nobody is picked yet');
      ok('Challenge a mate on Compete opens the form with nobody picked');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // 33. The challenge page: live, watching, finished.
    {
      const { context, page, errors, mutations } = await openContext(browser);
      await page.goto(`${base}/compete/mate/${MATE.LIVE}`);
      await page.getByText('Invited', { exact: true }).waitFor({ timeout: 20000 });
      await page.getByText('about half a pint behind mads', { exact: true }).waitFor({ timeout: 10000 });
      for (const name of ['Invite more', 'Cancel challenge']) {
        assert.equal(await page.getByRole('button', { name, exact: true }).count(), 1, `${name} is there for the creator`);
      }
      ok("a live challenge shows the standings, who is invited, your gap, and the creator's actions");

      await page.goto(`${base}/compete/mate/${MATE.WATCH}`);
      await page.getByText(/^You're watching/).waitFor({ timeout: 20000 });
      assert.equal(
        await page.getByRole('button', { name: /^(Game on|Not tonight|Leave|Invite more|Cancel challenge|Rematch)/ }).count(),
        0,
        'watchers get no buttons'
      );
      ok('watching a visible challenge shows the standings and no way to join');

      await page.goto(`${base}/compete/mate/${MATE.DONE}`);
      await page.getByText('Winner', { exact: true }).waitFor({ timeout: 20000 });
      await page.getByText('Loser buys the first round', { exact: true }).first().waitFor({ timeout: 10000 });
      await page.getByRole('button', { name: 'Rematch', exact: true }).click();
      const rematch = await waitForMutation(mutations, 'rematch_mate_challenge');
      assert.equal(rematch && rematch.body.target_challenge_id, MATE.DONE);
      await page.waitForURL(`**/compete/mate/${MATE.NEW}`, { timeout: 15000 });
      ok('a finished challenge prints the receipt with the Winner stamp and the stakes, and Rematch starts a new one');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // 34. During a night out, the Log tab shows your place.
    {
      const { context, page, errors } = await openContext(browser, { activeSessionStartedAt: new Date(Date.now() - 84 * 60000).toISOString() });
      await page.goto(`${base}/log`);
      const line = page.getByRole('button', { name: /^Tonight: 2nd, about half a pint behind mads/ });
      await line.waitFor({ timeout: 20000 });
      await line.click();
      await page.waitForURL(`**/compete/mate/${MATE.LIVE}`, { timeout: 15000 });
      ok('during a night out, the Log tab shows your place in a running challenge and opens it');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // 35. Notifications, Home and Me.
    {
      const { context, page, errors, mutations } = await openContext(browser);
      await page.goto(`${base}/notifications`);
      await page.getByText('sofie challenged you: This weekend. Loser buys breakfast.', { exact: true }).waitFor({ timeout: 20000 });
      await page.getByRole('button', { name: /^Game on/ }).click();
      const answered = await waitForMutation(mutations, 'respond_to_mate_challenge');
      assert.equal(answered && answered.body.response, 'in');
      await page.getByText("You're in.", { exact: true }).waitFor({ timeout: 10000 });
      ok('a challenge invite can be answered with Game on right in the notifications');

      await page.goto(`${base}/`);
      const result = page.getByRole('button', { name: /^sofie won Julefrokost warm-up/ });
      await result.waitFor({ timeout: 20000 });
      await result.click();
      await page.waitForURL(`**/compete/mate/${MATE.FEED}`, { timeout: 15000 });
      ok('a visible challenge result shows on Home and opens the challenge');

      await page.goto(`${base}/me`);
      await page.getByText('Mate challenges won', { exact: true }).waitFor({ timeout: 20000 });
      await page.getByText('Won 2 mate challenges.', { exact: true }).waitFor({ timeout: 10000 });
      ok('wins against mates show in the trophy cabinet on Me');
      assert.deepEqual(errors, []);
      await context.close();
    }
```

- [ ] **Step 3: The audit covers the new screens**

In `scripts/qa/auditScreens.js`:

Replace:
```js
const { ME, profiles, feedSessions, challenge, rpc, tables, activeSession, activeSessionBeers, LIVE_SESSION_ID } = require('./fixtures');
```
with:
```js
const { ME, profiles, feedSessions, challenge, rpc, tables, activeSession, activeSessionBeers, LIVE_SESSION_ID, MATE } = require('./fixtures');
```

Replace:
```js
  ['log-review', '/log', { live: true, click: 'End night' }],
];
```
with:
```js
  ['log-review', '/log', { live: true, click: 'End night' }],
  ['mate-challenge', `/compete/mate/${MATE.LIVE}`],
  ['mate-challenge-finished', `/compete/mate/${MATE.DONE}`],
  ['new-mate-challenge', '/challenge-a-mate'],
];
```

- [ ] **Step 4: Build and run everything in the browser**

Run: `npm run build:web && node scripts/qa/checkNavigation.js && node scripts/qa/auditScreens.js --strict`
Expected:
- The click-through ends with `navigation checks passed (40)`: the 30 existing checks, plus 10 new `ok` lines from flows 31 to 35.
- The audit ends with `audit finished: 0 finding group(s)`.

If an existing flow fails only because a new mate challenge item now sits where it looked, narrow that flow's locator to its own content. Example: "notifications are grouped as Today, This week and Earlier" still needs all three headings. Never delete an assertion.

If the audit reports a finding on a new screen, fix the screen: contrast, a 44 px target, a name on a control, or brass over 5%. Don't add an exception.

- [ ] **Step 5: Commit**

```bash
git add scripts/qa/fixtures.js scripts/qa/checkNavigation.js scripts/qa/auditScreens.js
git commit -m "test(mate-challenges): browser flows and audit for mate challenges

Two taps from a profile, Game on on Compete and in notifications, live,
watching and finished pages, Rematch, the Log line, the Home result and
the Me coaster, plus the strict audit on the new screens.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoVcVcRiWBqkMMSTcLa"
```

---

### Task 13: Full verification and push

**Files:** none new.

- [ ] **Step 1: Every unit test**

Run:
```bash
fail=0; n=0; for f in scripts/*.test.js; do n=$((n+1)); node "$f" >/dev/null 2>&1 || { fail=$((fail+1)); echo "FAIL $f"; }; done; echo "ran $n test files, $fail failed"
```
Expected: `ran 85 test files, 0 failed`.

- [ ] **Step 2: Every Postgres check**

Run: `for f in scripts/sql/*.check.mjs; do node "$f" | tail -1 || exit 1; done`
Expected: four lines ending in `passed`.

- [ ] **Step 3: Type check, build, browser and audit**

Run: `npx tsc --noEmit -p . && npm run build:web && node scripts/qa/checkNavigation.js | tail -1 && node scripts/qa/auditScreens.js --strict | tail -1`
Expected: `navigation checks passed (40)` and `audit finished: 0 finding group(s)`.

- [ ] **Step 4: Screenshots for the user**

Capture at 390x844 and deviceScaleFactor 2, against the built app with the fixtures:
- Compete
- the live challenge page
- the finished page
- the form from a mate's profile
- the Log line

Reuse `scripts/qa/captureScreens.js` with `--extra` targets if it supports paths, otherwise a short scratchpad script modelled on it. Save the screenshots in the scratchpad and send them with SendUserFile.

- [ ] **Step 5: Push**

```bash
for i in 1 2 3 4; do git push -u origin ccr-0031fbe7-33j07b && break || sleep $((2**i)); done
```

- [ ] **Step 6: Tell the user the rollout steps**

1. `npx supabase db push`: the two new migrations, which also schedule `beerva-settle-mate-challenges`.
2. `npx supabase functions deploy send-push`: mate challenge pushes and links.
3. Merge to master if they want it live, deploy the web app, and build the APK (`npm run build:android:apk`).
