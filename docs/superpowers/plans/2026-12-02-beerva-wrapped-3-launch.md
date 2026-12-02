# Beerva Wrapped 2026, Plan 3: Sharing and Launch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship Beerva Wrapped 2026 on Monday 14 December: a shareable 1080 x 1920 image of the last card, a Home card and a Me row that open Wrapped, and one launch push that evening.

**Architecture:** The share card's content is drawn a second time, off to the side, as a fixed 1080 px poster, and captured to a PNG: with `react-native-view-shot` and `expo-sharing` on Android, and with `html2canvas` plus the Web Share API (or a download) in the PWA. Metro picks the right file by its `.web.ts` ending. The Home card and the Me row only check the date, so nothing extra is fetched when the app starts. The launch push is one `wrapped` notification per eligible person, queued by a pg_cron job on launch evening and sent by the existing `send-push` function, with the existing `engagement_push_log` stopping repeats.

**Tech Stack:** react-native-view-shot 4.0.3, expo-sharing ~14.0.8, html2canvas 1.4.1, Supabase Postgres with pg_cron, the `send-push` edge function, Node assertion tests, PGlite, Playwright QA.

**Spec:** `docs/superpowers/specs/2026-12-02-beerva-wrapped-design.md`

**Plan order:** Plan 3 of 3. It needs Plan 1 (`2026-12-02-beerva-wrapped-1-data.md`) and Plan 2 (`2026-12-02-beerva-wrapped-2-player.md`): `isWrappedOpen` and `build_wrapped` from Plan 1; `ShareCardContent`, `CardShell`, `PushDown`, the player's `renderCardActions` slot and the QA harness options from Plan 2.

---

## Decisions Baked Into This Plan

| Decision | Default | Where to change |
| --- | --- | --- |
| Share image | 1080 x 1920 PNG named `beerva-wrapped-2026.png`. It shows the share card with no one's photos. | `wrappedShareImage.ts`, Task 5 |
| Capture on Android | `captureRef` to a temporary PNG, then the share sheet | `wrappedShare.ts`, Task 5 |
| Capture on the web | `html2canvas` directly. `react-native-view-shot`'s web `captureRef` calls `findNodeHandle`, which react-native-web 0.21 no longer supports. The web shares the file where the browser can, and downloads it otherwise. | `wrappedShare.web.ts`, Task 5 |
| When the poster is captured | Once the personality picture has loaded, or after 3 s if that never happens. A stout cover hides it meanwhile. | `WrappedScreen.tsx`, Task 5 |
| Home card | Outranks every other Home card from 14 Dec 06:00 to 1 Feb 06:00 Copenhagen, until opened or hidden | `pickHomeContextCard`, Task 4 |
| Me row | Shows during the same window | `WrappedProfileRow`, Task 4 |
| Launch push | Monday 14 December 2026, 18:00 to 19:30 Copenhagen, to eligible people with engagement pushes on and a device to send to, once each | `queue_wrapped_launch`, Task 2 |
| Push schedule | pg_cron every 15 minutes, 16:00 to 18:45 UTC on Mondays. The job removes itself from 15 December. | Task 2 |
| Push link | `/?wrapped=2026&notificationId=<id>` | `send-push`, Task 3 |
| Personality balance | Before launch, run the mix query. If one type is over 40%, raise its threshold. | Task 7 |

## File Structure

| File | Responsibility |
| --- | --- |
| `package.json`, `package-lock.json` (modify) | `expo-sharing`, `react-native-view-shot`, `html2canvas`, `test:wrapped-launch` |
| `supabase/migrations/20261202130000_add_wrapped_launch.sql` (create) | `wrapped` notification type and push-log kind, `queue_wrapped_launch`, the launch cron job |
| `scripts/sql/wrapped.check.mjs` (modify) | Checks the launch migration and the mix query on PGlite |
| `scripts/sql/wrappedPersonalityMix.sql` (create) | How the personalities split across everyone eligible |
| `supabase/functions/_shared/engagementCopy.ts` (modify) | `buildWrappedLaunchCopy`, shared by the push and the notifications list |
| `supabase/functions/send-push/index.ts` (modify) | Sends the `wrapped` notification with its link |
| `src/lib/wrappedLaunchParams.ts` (create) | Reads `?wrapped=2026` |
| `src/lib/nativeNotificationRouting.ts` (modify) | Android push taps open Wrapped |
| `src/navigation/RootNavigator.tsx` (modify) | Web push links and Android push taps open Wrapped and mark the push read |
| `src/screens/NotificationsScreen.tsx` (modify) | The launch notification with an "Open your Wrapped" button |
| `src/lib/homeContext.ts`, `src/components/HomeContextCard.tsx`, `src/screens/FeedScreen.tsx` (modify) | The Wrapped Home card |
| `src/components/me/WrappedProfileRow.tsx` (create), `src/screens/ProfileScreen.tsx` (modify) | The Me row |
| `src/lib/wrappedShareImage.ts` (create) | Image size, file name, result type |
| `src/lib/wrappedShare.ts` (create) | Android capture and share sheet |
| `src/lib/wrappedShare.web.ts` (create) | Web capture, share or download |
| `src/components/wrapped/SharePoster.tsx` (create) | The 1080 px poster |
| `src/components/wrapped/ShareActions.tsx` (create) | The share button and its error line |
| `src/screens/WrappedScreen.tsx` (modify) | Puts the button on the last card and runs the capture |
| `scripts/wrappedLaunch.test.js` (create) | Node tests for this plan |
| `scripts/homeRedesign.test.js`, `scripts/featureReachability.test.js` (modify) | Know about the Wrapped card and the new ways in |
| `scripts/qa/checkNavigation.js` (modify) | Launch-evening and share flows |

All commands run from the repository root.

---

### Task 1: Dependencies

**Files:**
- Modify: `package.json`, `package-lock.json`

- [ ] **Step 1: Install the native share packages**

Run: `npx expo install expo-sharing react-native-view-shot`
Expected: `package.json` gains `"expo-sharing": "~14.0.8"` and `"react-native-view-shot": "4.0.3"` in `dependencies`.

- [ ] **Step 2: Install html2canvas at an exact version**

Run: `npm install --save-exact html2canvas@1.4.1`
Expected: `package.json` gains `"html2canvas": "1.4.1"` in `dependencies`.

- [ ] **Step 3: Put PGlite back**

The two installs remove packages that are not in `package.json`, including PGlite from Plan 1.

Run: `npm i --no-save @electric-sql/pglite`
Expected: `added 1 package`.

- [ ] **Step 4: Check the versions and the types**

Run: `npm ls expo-sharing react-native-view-shot html2canvas`
Expected: `expo-sharing@14.0.8`, `react-native-view-shot@4.0.3` and `html2canvas@1.4.1`, with no `invalid` or `missing`.

Run: `npx tsc --noEmit -p .`
Expected: no output.

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json
git commit -m "chore(wrapped): add expo-sharing, react-native-view-shot and html2canvas"
```

---

### Task 2: Launch migration and the personality mix query

**Files:**
- Create: `supabase/migrations/20261202130000_add_wrapped_launch.sql`
- Create: `scripts/sql/wrappedPersonalityMix.sql`
- Modify: `scripts/sql/wrapped.check.mjs` (end of file)

- [ ] **Step 1: Write the failing check**

The check adds the tables the launch migration touches, as small stand-ins, then runs the migration twice.

In `scripts/sql/wrapped.check.mjs`, replace:

```js
console.log('\nALL WRAPPED CHECKS PASSED');
```

with:

```js
// Launch push: one 'wrapped' notification per eligible person with
// engagement pushes on and a device to send to, never twice.
await db.exec(`
  alter table public.profiles add column engagement_pushes_enabled boolean not null default true;
  create table public.notifications (
    id uuid primary key default gen_random_uuid(), user_id uuid not null, actor_id uuid, type text not null,
    reference_id uuid, metadata jsonb, read boolean not null default false, created_at timestamptz not null default now(),
    constraint notifications_type_check check (type in ('cheer', 'weekly_recap', 'mate_challenge_result'))
  );
  create table public.push_subscriptions (user_id uuid not null);
  create table public.native_push_tokens (user_id uuid not null);
  create table public.engagement_push_log (
    user_id uuid not null, kind text not null check (kind in ('friday_nudge', 'weekly_recap')), week_start date not null,
    notification_id uuid references public.notifications(id) on delete set null, created_at timestamptz not null default now(),
    primary key (user_id, kind, week_start)
  );
  create schema cron;
  create table cron.job (jobid serial primary key, jobname text unique, schedule text, command text);
  create function cron.schedule(job_name text, job_schedule text, job_command text) returns bigint language sql as
    $$ insert into cron.job (jobname, schedule, command) values (job_name, job_schedule, job_command) returning jobid::bigint $$;
  create function cron.unschedule(job_name text) returns boolean language sql as
    $$ with gone as (delete from cron.job where jobname = job_name returning 1) select exists (select 1 from gone) $$;
`);
const launchSql = fs.readFileSync(path.join(migrationsDir, '20261202130000_add_wrapped_launch.sql'), 'utf8');
await db.exec(launchSql);
await db.exec(launchSql);
console.log('ok   launch migration applies cleanly (and re-applies)');

await q(`insert into public.notifications (user_id, type) values ($1, 'wrapped'), ($1, 'mate_challenge_result')`, [ME]);
await assert.rejects(() => q(`insert into public.notifications (user_id, type) values ($1, 'wrapped_typo')`, [ME]), /notifications_type_check/);
await q(`delete from public.notifications`);
await q(`insert into public.push_subscriptions values ($1), ($2), ($3)`, [ME, FEW, LOW]);
await q(`insert into public.native_push_tokens values ($1)`, [ADMIN]);
await q(`update public.profiles set engagement_pushes_enabled = false where id = $1`, [LOW]);

const inWindow = await one(`
  select timezone('Europe/Copenhagen', now())::date = date '2026-12-14'
     and timezone('Europe/Copenhagen', now())::time >= time '18:00'
     and timezone('Europe/Copenhagen', now())::time < time '19:30'
`);
if (!inWindow) {
  assert.equal(await one(`select public.queue_wrapped_launch()`), 0, 'outside Monday 14 December 18:00-19:30 nothing is sent');
}
assert.equal(await one(`select public.queue_wrapped_launch(true)`), 1, 'only ME: FEW and ADMIN have under 3 nights, LOW turned pushes off');
const sent = await q(`select user_id, actor_id, type, reference_id, metadata from public.notifications`);
assert.deepEqual(sent, [{ user_id: ME, actor_id: ME, type: 'wrapped', reference_id: null, metadata: { year: 2026 } }]);
const logged = await q(`select kind, week_start::text as week_start, notification_id is not null as linked from public.engagement_push_log`);
assert.deepEqual(logged, [{ kind: 'wrapped', week_start: '2026-12-14', linked: true }]);
assert.equal(await one(`select public.queue_wrapped_launch(true)`), 0, 'never twice');
await q(`update public.profiles set engagement_pushes_enabled = true where id = $1`, [LOW]);
assert.equal(await one(`select public.queue_wrapped_launch(true, $1)`, [FEW]), 0, 'only_user_id: FEW is not eligible');
assert.equal(await one(`select public.queue_wrapped_launch(true, $1)`, [LOW]), 1, 'only_user_id: LOW now gets it');
console.log('ok   launch push: eligible people with pushes on, once each');

const job = await q(`select schedule, command from cron.job where jobname = 'beerva-wrapped-launch'`);
assert.equal(job.length, 1, 'one cron job, even after re-applying');
assert.equal(job[0].schedule, '*/15 16-18 * * 1');
assert.match(job[0].command, /select public\.queue_wrapped_launch\(\);/);
assert.match(job[0].command, /cron\.unschedule\('beerva-wrapped-launch'\)[\s\S]*2026-12-15 00:00/, 'the job removes itself after launch day');
await assert.rejects(() => asUser(ME, `select public.queue_wrapped_launch(true)`), /permission denied/);
console.log('ok   launch cron: Mondays 16-18 UTC every 15 minutes, gone after launch day; clients cannot queue');

const mix = await q(fs.readFileSync(path.join(repo, 'scripts/sql/wrappedPersonalityMix.sql'), 'utf8'));
assert.ok(mix.length > 0, 'the mix query lists the eligible people by type');
const knownTypes = ['loyalist', 'explorer', 'pub_crawler', 'night_owl', 'weekend_warrior', 'party_starter', 'regular'];
assert.ok(mix.every((row) => knownTypes.includes(row.personality)), 'only known types');
assert.ok(Math.abs(mix.reduce((sum, row) => sum + Number(row.percent), 0) - 100) < 0.5, 'percentages add up to 100');
console.log(`ok   personality mix query: ${mix.map((row) => `${row.personality} ${row.percent}%`).join(', ')}`);

console.log('\nALL WRAPPED CHECKS PASSED');
```

- [ ] **Step 2: Run the check to see it fail**

Run: `node scripts/sql/wrapped.check.mjs`
Expected: Plan 1's `ok` lines, then FAIL with `Error: ENOENT: no such file or directory, open '.../supabase/migrations/20261202130000_add_wrapped_launch.sql'`

- [ ] **Step 3: Write the migration**

Create `supabase/migrations/20261202130000_add_wrapped_launch.sql`:

```sql
-- Beerva Wrapped launch push: one 'wrapped' notification per eligible person
-- on Monday 14 December 2026, 18:00-19:30 Copenhagen time. send-push turns it
-- into a push that opens /?wrapped=2026.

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
      'wrapped'
    ));
end;
$$;

alter table public.engagement_push_log drop constraint if exists engagement_push_log_kind_check;
alter table public.engagement_push_log
  add constraint engagement_push_log_kind_check
  check (kind in ('friday_nudge', 'weekly_recap', 'wrapped'));

create or replace function public.queue_wrapped_launch(
  force boolean default false,
  only_user_id uuid default null
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  launch_week constant date := date '2026-12-14';
  local_now timestamp := timezone('Europe/Copenhagen', now());
  queued integer := 0;
  candidate record;
  claimed_user uuid;
  new_notification_id uuid;
begin
  if not coalesce(force, false) and (
    local_now::date <> launch_week
    or local_now::time < time '18:00'
    or local_now::time >= time '19:30'
  ) then
    return 0;
  end if;

  for candidate in
    select p.id as user_id
    from public.profiles p
    where p.engagement_pushes_enabled
      and (only_user_id is null or p.id = only_user_id)
      and (
        exists (select 1 from public.push_subscriptions ps where ps.user_id = p.id)
        or exists (select 1 from public.native_push_tokens nt where nt.user_id = p.id)
      )
      and not exists (
        select 1
        from public.engagement_push_log l
        where l.user_id = p.id
          and l.kind = 'wrapped'
          and l.week_start = launch_week
      )
  loop
    -- Only people with a Wrapped to see: three nights out by the launch cutoff.
    if not coalesce((public.build_wrapped(candidate.user_id, 2026, now()) ->> 'eligible')::boolean, false) then
      continue;
    end if;

    claimed_user := null;
    insert into public.engagement_push_log (user_id, kind, week_start)
    values (candidate.user_id, 'wrapped', launch_week)
    on conflict (user_id, kind, week_start) do nothing
    returning user_id into claimed_user;

    if claimed_user is null then
      continue;
    end if;

    insert into public.notifications (user_id, actor_id, type, reference_id, metadata)
    values (candidate.user_id, candidate.user_id, 'wrapped', null, jsonb_build_object('year', 2026))
    returning id into new_notification_id;

    update public.engagement_push_log
    set notification_id = new_notification_id
    where engagement_push_log.user_id = candidate.user_id
      and engagement_push_log.kind = 'wrapped'
      and engagement_push_log.week_start = launch_week;

    queued := queued + 1;
  end loop;

  return queued;
end;
$$;

revoke execute on function public.queue_wrapped_launch(boolean, uuid) from public, anon, authenticated;

comment on function public.queue_wrapped_launch(boolean, uuid) is
  'Queues one wrapped notification per eligible user on Monday 14 December 2026 between 18:00 and 19:30 Copenhagen time. For testing: force skips the time check, only_user_id limits it to one user.';

-- Every 15 minutes, 16:00-18:59 UTC on Mondays: covers 18:00-19:30
-- Copenhagen (UTC+1 in December). The function only acts on 14 December 2026,
-- and the job removes itself the first Monday after.
do $$
begin
  if exists (select 1 from cron.job where jobname = 'beerva-wrapped-launch') then
    perform cron.unschedule('beerva-wrapped-launch');
  end if;

  perform cron.schedule(
    'beerva-wrapped-launch',
    '*/15 16-18 * * 1',
    $job$
      select public.queue_wrapped_launch();
      select cron.unschedule('beerva-wrapped-launch')
      where timezone('Europe/Copenhagen', now()) >= timestamp '2026-12-15 00:00';
    $job$
  );
end;
$$;

notify pgrst, 'reload schema';
```

- [ ] **Step 4: Write the mix query**

Create `scripts/sql/wrappedPersonalityMix.sql`:

```sql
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
```

- [ ] **Step 5: Run the check to see it pass**

Run: `node scripts/sql/wrapped.check.mjs`
Expected: Plan 1's `ok` lines, then:

```
ok   launch migration applies cleanly (and re-applies)
ok   launch push: eligible people with pushes on, once each
ok   launch cron: Mondays 16-18 UTC every 15 minutes, gone after launch day; clients cannot queue
ok   personality mix query: loyalist 50.0%, party_starter 50.0%

ALL WRAPPED CHECKS PASSED
```

- [ ] **Step 6: Commit**

```bash
git add supabase/migrations/20261202130000_add_wrapped_launch.sql scripts/sql/wrappedPersonalityMix.sql scripts/sql/wrapped.check.mjs
git commit -m "feat(wrapped): queue the launch push on Monday 14 December"
```

---

### Task 3: Launch push copy and links

**Files:**
- Create: `scripts/wrappedLaunch.test.js`
- Create: `src/lib/wrappedLaunchParams.ts`
- Modify: `package.json` (`scripts`)
- Modify: `supabase/functions/_shared/engagementCopy.ts` (end of file)
- Modify: `supabase/functions/send-push/index.ts` (import, `NotificationRow`, copy, link)
- Modify: `src/lib/nativeNotificationRouting.ts` (import, target type, URL check)
- Modify: `src/navigation/RootNavigator.tsx` (import, URL helpers, pending ref, push target, pending open)
- Modify: `src/screens/NotificationsScreen.tsx` (import, type, open handler, card)
- Modify: `scripts/featureReachability.test.js` (`features`)

- [ ] **Step 1: Write the failing test**

Create `scripts/wrappedLaunch.test.js`. Tasks 4 and 5 add their sections above the `const pkg` line.

```js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const ts = require('typescript');

const { loadTypeScriptModule } = require('./loadTypeScriptModule');

const root = path.resolve(__dirname, '..');
const read = (relativePath) => {
  const fullPath = path.join(root, relativePath);
  return fs.existsSync(fullPath) ? fs.readFileSync(fullPath, 'utf8') : '';
};

const loadWithMocks = (relativePath, mocks) => {
  const filename = path.join(root, relativePath);
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { esModuleInterop: true, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    fileName: filename,
  });
  const compiled = new Module(filename, module);
  compiled.filename = filename;
  compiled.paths = Module._nodeModulePaths(path.dirname(filename));
  compiled.require = (request) => (
    Object.prototype.hasOwnProperty.call(mocks, request) ? mocks[request] : Module.prototype.require.call(compiled, request)
  );
  compiled._compile(outputText, filename);
  return compiled.exports;
};

const setGlobal = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });

const main = async () => {
  // ---------------------------------------------------------------- push and links

  const copy = loadTypeScriptModule('supabase/functions/_shared/engagementCopy.ts');
  assert.deepEqual(copy.buildWrappedLaunchCopy(), {
    title: 'Your 2026 Wrapped 🍻',
    body: 'Beerva Wrapped 2026 is here. See your year in pints.',
  });
  const sendPush = read('supabase/functions/send-push/index.ts');
  assert.match(sendPush, /\| 'wrapped'/, 'send-push knows the type');
  assert.match(sendPush, /record\.type === 'wrapped'\) \{\s*const wrappedCopy = buildWrappedLaunchCopy\(\);/);
  assert.match(sendPush, /url = `\/\?wrapped=2026&notificationId=\$\{encodeURIComponent\(record\.id\)\}`;/);
  console.log('ok   push: launch copy shared with the app, link to /?wrapped=2026');

  const { getWrappedLaunchParamsFromSearch } = loadTypeScriptModule('src/lib/wrappedLaunchParams.ts');
  assert.deepEqual(getWrappedLaunchParamsFromSearch('?wrapped=2026&notificationId=n1'), { notificationId: 'n1' });
  assert.deepEqual(getWrappedLaunchParamsFromSearch('?wrapped=2026'), { notificationId: null });
  assert.equal(getWrappedLaunchParamsFromSearch('?wrapped=2025'), null);
  assert.equal(getWrappedLaunchParamsFromSearch('?recap=2026-12-07'), null);

  const routing = loadWithMocks('src/lib/nativeNotificationRouting.ts', { 'react-native': { Platform: { OS: 'android' } } });
  assert.deepEqual(
    routing.getNativeNotificationTargetFromUrl('beerva://open/?wrapped=2026&notificationId=n9'),
    { kind: 'wrapped', notificationId: 'n9' }
  );
  const navigator = read('src/navigation/RootNavigator.tsx');
  assert.match(navigator, /const pendingWrappedOpenRef = useRef<WrappedLaunchParams \| null>\(getWrappedLaunchParamsFromUrl\(\)\);/);
  assert.match(navigator, /target\.kind === 'wrapped'\) \{\s*navigationRef\.navigate\('Wrapped', \{ notificationId: target\.notificationId \}\);\s*markNotificationRead\(target\.notificationId\);/);
  assert.match(navigator, /navigationRef\.navigate\('Wrapped', \{ notificationId: pendingWrappedOpen\.notificationId \}\);\s*markNotificationRead\(pendingWrappedOpen\.notificationId\);\s*clearWrappedLaunchParams\(\);/);
  const notifications = read('src/screens/NotificationsScreen.tsx');
  assert.match(notifications, /\| 'wrapped'/);
  assert.match(notifications, /item\.type === 'wrapped'[\s\S]*buildWrappedLaunchCopy\(\)[\s\S]*openWrapped\(item\.id\)/);
  console.log('ok   links: ?wrapped=2026 on the web, the Android push and the notifications list all open Wrapped');

  const pkg = JSON.parse(read('package.json') || '{}');
  assert.equal(pkg.scripts['test:wrapped-launch'], 'node scripts/wrappedLaunch.test.js');
  assert.match(pkg.dependencies['expo-sharing'] || '', /^~14\.0\./);
  assert.equal(pkg.dependencies['react-native-view-shot'], '4.0.3');
  assert.equal(pkg.dependencies.html2canvas, '1.4.1');
  console.log('\nwrapped launch tests passed');
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
```

In `package.json`, replace:

```json
    "test:wrapped-player": "node scripts/wrappedPlayer.test.js",
```

with:

```json
    "test:wrapped-player": "node scripts/wrappedPlayer.test.js",
    "test:wrapped-launch": "node scripts/wrappedLaunch.test.js",
```

In `scripts/featureReachability.test.js`, replace:

```js
  ['Admin: preview Wrapped before launch', 'src/screens/AdminToolsScreen.tsx', /navigation\.navigate\('Wrapped'\)/],
```

with:

```js
  ['Admin: preview Wrapped before launch', 'src/screens/AdminToolsScreen.tsx', /navigation\.navigate\('Wrapped'\)/],
  ['Notifications: Wrapped launch', 'src/screens/NotificationsScreen.tsx', /navigation\.navigate\('Wrapped', \{ notificationId \}\)/],
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `npm run test:wrapped-launch`
Expected: FAIL with `TypeError: copy.buildWrappedLaunchCopy is not a function`

Run: `npm run test:feature-reachability`
Expected: FAIL with `AssertionError [ERR_ASSERTION]: Notifications: Wrapped launch lost its home in src/screens/NotificationsScreen.tsx`

- [ ] **Step 3: Add the push copy**

In `supabase/functions/_shared/engagementCopy.ts`, replace:

```ts
  return { title, body: 'Your weekly recap is ready.' };
};
```

with:

```ts
  return { title, body: 'Your weekly recap is ready.' };
};

// The one Wrapped launch push, Monday 14 December 2026.
export const buildWrappedLaunchCopy = (): EngagementCopy => ({
  title: 'Your 2026 Wrapped 🍻',
  body: 'Beerva Wrapped 2026 is here. See your year in pints.',
});
```

- [ ] **Step 4: Send it from send-push**

In `supabase/functions/send-push/index.ts`, replace:

```ts
import { buildFridayNudgeCopy, buildWeeklyRecapCopy } from '../_shared/engagementCopy.ts';
```

with:

```ts
import { buildFridayNudgeCopy, buildWeeklyRecapCopy, buildWrappedLaunchCopy } from '../_shared/engagementCopy.ts';
```

In the same file, replace:

```ts
    | 'weekly_recap'
    | 'mate_challenge_invite'
```

with:

```ts
    | 'weekly_recap'
    | 'wrapped'
    | 'mate_challenge_invite'
```

In the same file, replace:

```ts
  } else if (record.type.startsWith('mate_challenge_')) {
```

with:

```ts
  } else if (record.type === 'wrapped') {
    const wrappedCopy = buildWrappedLaunchCopy();
    title = wrappedCopy.title;
    bodyText = wrappedCopy.body;
  } else if (record.type.startsWith('mate_challenge_')) {
```

In the same file, replace:

```ts
  } else if (record.type === 'weekly_recap' && record.metadata?.week_start) {
```

with:

```ts
  } else if (record.type === 'wrapped') {
    url = `/?wrapped=2026&notificationId=${encodeURIComponent(record.id)}`;
  } else if (record.type === 'weekly_recap' && record.metadata?.week_start) {
```

- [ ] **Step 5: Read the link**

Create `src/lib/wrappedLaunchParams.ts`:

```ts
// Parses "?wrapped=2026&notificationId=..." from push links. Kept free of
// imports so the web and Android routing code can share it.

export type WrappedLaunchParams = {
  notificationId: string | null;
};

export const getWrappedLaunchParamsFromSearch = (search: string): WrappedLaunchParams | null => {
  const params = new URLSearchParams(search);
  if (params.get('wrapped')?.trim() !== '2026') return null;
  return { notificationId: params.get('notificationId')?.trim() || null };
};
```

- [ ] **Step 6: Route Android push taps**

In `src/lib/nativeNotificationRouting.ts`, replace:

```ts
import { getRecapLaunchParamsFromSearch } from './recapLaunchParams';

// Supported push launch markers: notifications=1, post_type, hangover=1, chug_verification=1, challenge=, mate_challenge=.
```

with:

```ts
import { getRecapLaunchParamsFromSearch } from './recapLaunchParams';
import { getWrappedLaunchParamsFromSearch } from './wrappedLaunchParams';

// Supported push launch markers: notifications=1, post_type, hangover=1, chug_verification=1, challenge=, mate_challenge=, recap=, wrapped=2026.
```

In the same file, replace:

```ts
  | { kind: 'recap'; weekStart: string; notificationId?: string | null }
```

with:

```ts
  | { kind: 'recap'; weekStart: string; notificationId?: string | null }
  | { kind: 'wrapped'; notificationId?: string | null }
```

In the same file, replace:

```ts
  const recap = getRecapLaunchParamsFromSearch(search);
```

with:

```ts
  const wrapped = getWrappedLaunchParamsFromSearch(search);
  if (wrapped) {
    return { kind: 'wrapped', notificationId: wrapped.notificationId };
  }

  const recap = getRecapLaunchParamsFromSearch(search);
```

- [ ] **Step 7: Open Wrapped from web links and push taps**

In `src/navigation/RootNavigator.tsx`, replace:

```tsx
import { getRecapLaunchParamsFromSearch, RecapLaunchParams } from '../lib/recapLaunchParams';
```

with:

```tsx
import { getRecapLaunchParamsFromSearch, RecapLaunchParams } from '../lib/recapLaunchParams';
import { getWrappedLaunchParamsFromSearch, WrappedLaunchParams } from '../lib/wrappedLaunchParams';
```

In the same file, replace:

```tsx
const getMateChallengeLaunchParamsFromUrl = (): MateChallengeLaunchParams | null => {
```

with:

```tsx
const getWrappedLaunchParamsFromUrl = (): WrappedLaunchParams | null => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  return getWrappedLaunchParamsFromSearch(window.location.search);
};

const clearWrappedLaunchParams = () => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  url.searchParams.delete('wrapped');
  url.searchParams.delete('notificationId');
  window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
};

const getMateChallengeLaunchParamsFromUrl = (): MateChallengeLaunchParams | null => {
```

In the same file, replace:

```tsx
  const pendingRecapOpenRef = useRef<RecapLaunchParams | null>(getRecapLaunchParamsFromUrl());
```

with:

```tsx
  const pendingRecapOpenRef = useRef<RecapLaunchParams | null>(getRecapLaunchParamsFromUrl());
  const pendingWrappedOpenRef = useRef<WrappedLaunchParams | null>(getWrappedLaunchParamsFromUrl());
```

In the same file, replace:

```tsx
    if (target.kind === 'recap') {
```

with:

```tsx
    if (target.kind === 'wrapped') {
      navigationRef.navigate('Wrapped', { notificationId: target.notificationId });
      markNotificationRead(target.notificationId);
      return true;
    }

    if (target.kind === 'recap') {
```

In the same file, replace:

```tsx
    const pendingRecapOpen = pendingRecapOpenRef.current;
```

with:

```tsx
    const pendingWrappedOpen = pendingWrappedOpenRef.current;
    if (pendingWrappedOpen) {
      pendingWrappedOpenRef.current = null;
      navigationRef.navigate('Wrapped', { notificationId: pendingWrappedOpen.notificationId });
      markNotificationRead(pendingWrappedOpen.notificationId);
      clearWrappedLaunchParams();
      return;
    }

    const pendingRecapOpen = pendingRecapOpenRef.current;
```

- [ ] **Step 8: Show it in the notifications list**

In `src/screens/NotificationsScreen.tsx`, replace:

```tsx
import { buildFridayNudgeCopy, buildWeeklyRecapCopy } from '../../supabase/functions/_shared/engagementCopy';
```

with:

```tsx
import { buildFridayNudgeCopy, buildWeeklyRecapCopy, buildWrappedLaunchCopy } from '../../supabase/functions/_shared/engagementCopy';
```

In the same file, replace:

```tsx
  | 'weekly_recap'
  | 'mate_challenge_invite'
```

with:

```tsx
  | 'weekly_recap'
  | 'wrapped'
  | 'mate_challenge_invite'
```

In the same file, replace:

```tsx
  const openRecord = useCallback(() => {
```

with:

```tsx
  const openWrapped = useCallback((notificationId: string) => {
    navigation.navigate('Wrapped', { notificationId });
  }, [navigation]);

  const openRecord = useCallback(() => {
```

In the same file, replace:

```tsx
    if (item.type === 'friday_nudge') {
```

with:

```tsx
    if (item.type === 'wrapped') {
      const wrappedCopy = buildWrappedLaunchCopy();
      return (
        <View style={[styles.card, !item.read && styles.unreadCard]}>
          <View style={styles.avatarContainer}>
            <View style={styles.officialAvatar}>
              <Image source={beervaLogo} style={styles.officialLogo} />
            </View>
          </View>
          <View style={styles.content}>
            <Text style={styles.username}>{wrappedCopy.title}</Text>
            <Text style={styles.officialNotificationBody}>{wrappedCopy.body}</Text>
            <Text style={styles.time}>{getTimeAgo(item.created_at)}</Text>
            <TouchableOpacity
              style={styles.hangoverActionButton}
              onPress={() => openWrapped(item.id)}
              activeOpacity={0.76}
              accessibilityRole="button"
              accessibilityLabel="Open your Wrapped"
            >
              <PartyPopper color={colors.background} size={16} />
              <Text style={styles.hangoverActionText}>Open your Wrapped</Text>
            </TouchableOpacity>
          </View>
        </View>
      );
    }

    if (item.type === 'friday_nudge') {
```

`PartyPopper`, `beervaLogo` and these styles are already used by the official-post card in this file.

- [ ] **Step 9: Run the tests and the type check**

Run: `npm run test:wrapped-launch`
Expected:

```
ok   push: launch copy shared with the app, link to /?wrapped=2026
ok   links: ?wrapped=2026 on the web, the Android push and the notifications list all open Wrapped

wrapped launch tests passed
```

Run: `npm run test:feature-reachability && npm run test:native-notification-routing && npm run test:notifications`
Expected: `feature reachability checks passed (16 screens, 80 features)`, then the other two suites pass.

Run: `npx tsc --noEmit -p .`
Expected: no output.

- [ ] **Step 10: Commit**

```bash
git add scripts/wrappedLaunch.test.js package.json src/lib/wrappedLaunchParams.ts supabase/functions/_shared/engagementCopy.ts supabase/functions/send-push/index.ts src/lib/nativeNotificationRouting.ts src/navigation/RootNavigator.tsx src/screens/NotificationsScreen.tsx scripts/featureReachability.test.js
git commit -m "feat(wrapped): launch push copy and links that open Wrapped"
```

---

### Task 4: Home card and Me row

**Files:**
- Create: `src/components/me/WrappedProfileRow.tsx`
- Modify: `src/lib/homeContext.ts` (imports, `HomeContextCard` type, `pickHomeContextCard`)
- Modify: `src/components/HomeContextCard.tsx` (import, kind, icons, comment)
- Modify: `src/screens/FeedScreen.tsx` (`renderHomeContextCard`)
- Modify: `src/screens/ProfileScreen.tsx` (import, row)
- Modify: `scripts/homeRedesign.test.js` (year-boundary case)
- Modify: `scripts/featureReachability.test.js` (`features`)
- Modify: `scripts/wrappedLaunch.test.js`

- [ ] **Step 1: Write the failing test**

In `scripts/wrappedLaunch.test.js`, replace:

```js
  const pkg = JSON.parse(read('package.json') || '{}');
```

with:

```js
  // ---------------------------------------------------------------- home card

  const { pickHomeContextCard } = loadTypeScriptModule('src/lib/homeContext.ts');
  const pick = (iso, dismissedKeys = []) => pickHomeContextCard({
    now: new Date(iso),
    weeklyStreak: { weeklyStreak: 3, activeThisWeek: false },
    hasActiveChallenge: true,
    dismissedKeys,
  });
  assert.deepEqual(pick('2026-12-14T19:00:00Z'), { kind: 'wrapped', key: 'wrapped:2026' }, 'launch evening: Wrapped first');
  assert.equal(pick('2027-01-20T12:00:00Z').kind, 'wrapped', 'still there in January');
  assert.equal(pick('2026-12-14T19:00:00Z', ['wrapped:2026']).kind, 'recap', 'hidden: the next card shows');
  assert.notEqual(pick('2026-12-14T04:59:00Z').kind, 'wrapped', 'not before 14 December 06:00');
  assert.notEqual(pick('2027-02-01T05:00:00Z').kind, 'wrapped', 'gone from 1 February 06:00');
  console.log('ok   home card: Wrapped outranks the rest from 14 Dec 06:00 to 1 Feb 06:00, until hidden');

  const feed = read('src/screens/FeedScreen.tsx');
  assert.match(feed, /homeCard\.kind === 'wrapped'[\s\S]*title="Your 2026 Wrapped is here"[\s\S]*navigation\.navigate\('Wrapped'\)/);
  assert.match(read('src/components/HomeContextCard.tsx'), /wrapped: PartyPopper,/);
  const profile = read('src/screens/ProfileScreen.tsx');
  assert.match(profile, /<WrappedProfileRow onOpen=\{\(\) => navigation\.navigate\('Wrapped'\)\} \/>\s*<ThisWeekReceipt/, 'the profile row sits above This week');
  assert.match(read('src/components/me/WrappedProfileRow.tsx'), /if \(!isWrappedOpen\(now\)\) return null;/, 'the row only shows while Wrapped is open');
  console.log('ok   entry points: home card and profile row open Wrapped');

  const pkg = JSON.parse(read('package.json') || '{}');
```

In `scripts/featureReachability.test.js`, replace:

```js
  ['Notifications: Wrapped launch', 'src/screens/NotificationsScreen.tsx', /navigation\.navigate\('Wrapped', \{ notificationId \}\)/],
```

with:

```js
  ['Home: your Wrapped card', 'src/screens/FeedScreen.tsx', /navigation\.navigate\('Wrapped'\)/],
  ['Me: your Wrapped row', 'src/screens/ProfileScreen.tsx', /<WrappedProfileRow onOpen=\{\(\) => navigation\.navigate\('Wrapped'\)\}/],
  ['Notifications: Wrapped launch', 'src/screens/NotificationsScreen.tsx', /navigation\.navigate\('Wrapped', \{ notificationId \}\)/],
```

- [ ] **Step 2: Run the test to see it fail**

Run: `npm run test:wrapped-launch`
Expected: the two `ok` lines from Task 3, then FAIL with `AssertionError [ERR_ASSERTION]: launch evening: Wrapped first`

- [ ] **Step 3: Pick the Wrapped card first**

In `src/lib/homeContext.ts`, replace:

```ts
// Europe/Copenhagen drinking day, the same one streaks and recaps use.

export type HomeContextCard =
```

with:

```ts
// Europe/Copenhagen drinking day, the same one streaks and recaps use.

import { isWrappedOpen } from './wrapped';

export const WRAPPED_HOME_CARD_KEY = 'wrapped:2026';

export type HomeContextCard =
  | { kind: 'wrapped'; key: typeof WRAPPED_HOME_CARD_KEY }
```

In the same file, replace:

```ts
  const drinkingDay = getDrinkingDay(now);

  if (drinkingDay) {
```

with:

```ts
  const drinkingDay = getDrinkingDay(now);

  // Wrapped outranks everything while it is open, until it is hidden. Only
  // the date is checked: nothing is fetched for it at startup.
  if (isWrappedOpen(now) && !dismissed.has(WRAPPED_HOME_CARD_KEY)) {
    return { kind: 'wrapped', key: WRAPPED_HOME_CARD_KEY };
  }

  if (drinkingDay) {
```

- [ ] **Step 4: Give the card its icon**

In `src/components/HomeContextCard.tsx`, replace:

```tsx
import { CalendarCheck, ChevronRight, Flame, Trophy, X } from 'lucide-react-native';
```

with:

```tsx
import { CalendarCheck, ChevronRight, Flame, PartyPopper, Trophy, X } from 'lucide-react-native';
```

In the same file, replace:

```tsx
export type HomeContextCardKind = 'recap' | 'streak' | 'challenge';
```

with:

```tsx
export type HomeContextCardKind = 'wrapped' | 'recap' | 'streak' | 'challenge';
```

In the same file, replace:

```tsx
const ICONS = {
  recap: CalendarCheck,
```

with:

```tsx
const ICONS = {
  wrapped: PartyPopper,
  recap: CalendarCheck,
```

In the same file, replace:

```tsx
// The single card above the feed: your week, a streak at risk, or the
// challenge you're in. Home shows at most one, picked by pickHomeContextCard.
```

with:

```tsx
// The single card above the feed: your Wrapped, your week, a streak at risk,
// or the challenge you're in. Home shows at most one, picked by pickHomeContextCard.
```

- [ ] **Step 5: Show it on Home**

In `src/screens/FeedScreen.tsx`, replace:

```tsx
  // One card at a time above the feed: your week, a streak at risk, or the
  // challenge you're in (see pickHomeContextCard for the order).
  const renderHomeContextCard = useCallback(() => {
    if (!homeCard) return null;

```

with:

```tsx
  // One card at a time above the feed: your Wrapped, your week, a streak at
  // risk, or the challenge you're in (see pickHomeContextCard for the order).
  const renderHomeContextCard = useCallback(() => {
    if (!homeCard) return null;

    if (homeCard.kind === 'wrapped') {
      return (
        <HomeContextCard
          kind="wrapped"
          title="Your 2026 Wrapped is here"
          body="Your year in pints, pubs and hangovers. Tap to play."
          accessibilityLabel="Open your 2026 Wrapped"
          onPress={() => {
            dismissHomeCard(homeCard.key);
            navigation.navigate('Wrapped');
          }}
          onDismiss={() => dismissHomeCard(homeCard.key)}
        />
      );
    }

```

Opening the card hides it too, so the next visit to Home shows the usual card again.

- [ ] **Step 6: Add the Me row**

Create `src/components/me/WrappedProfileRow.tsx`:

```tsx
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';

import { wrappedColors } from '../wrapped/wrappedTheme';
import { isWrappedOpen } from '../../lib/wrapped';
import { fontFamily } from '../../theme/typography';

// "Your 2026 Wrapped" on your own profile, in Wrapped's own colours, while
// Wrapped is open. Only the date is checked; nothing is fetched here.
export const WrappedProfileRow = ({ onOpen, now = new Date() }: { onOpen: () => void; now?: Date }) => {
  if (!isWrappedOpen(now)) return null;
  return (
    <TouchableOpacity
      onPress={onOpen}
      activeOpacity={0.82}
      accessibilityRole="button"
      accessibilityLabel="Your 2026 Wrapped. Open it"
      style={styles.row}
    >
      <View style={styles.copy}>
        <Text style={styles.title}>Your 2026 Wrapped</Text>
        <Text style={styles.body}>Your year in pints. It updates every Monday.</Text>
      </View>
      <ChevronRight color={wrappedColors.ink} size={20} strokeWidth={2.5} />
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  row: {
    alignSelf: 'stretch',
    marginHorizontal: 16,
    marginTop: 4,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 16,
    backgroundColor: wrappedColors.lager,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  copy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  title: {
    color: wrappedColors.ink,
    fontFamily: fontFamily.displayBlack,
    fontWeight: '400',
    fontSize: 26,
    lineHeight: 28,
  },
  body: {
    color: wrappedColors.ink,
    fontFamily: fontFamily.bodyMedium,
    fontWeight: '500',
    fontSize: 14,
    lineHeight: 19,
  },
});
```

In `src/screens/ProfileScreen.tsx`, replace:

```tsx
import { ThisWeekReceipt } from '../components/me/ThisWeekReceipt';
```

with:

```tsx
import { ThisWeekReceipt } from '../components/me/ThisWeekReceipt';
import { WrappedProfileRow } from '../components/me/WrappedProfileRow';
```

In the same file, replace:

```tsx
      <ThisWeekReceipt onOpen={() => navigation.navigate('WeeklyRecap')} />
```

with:

```tsx
      <WrappedProfileRow onOpen={() => navigation.navigate('Wrapped')} />

      <ThisWeekReceipt onOpen={() => navigation.navigate('WeeklyRecap')} />
```

- [ ] **Step 7: Update the Home test's year boundary**

From 14 December to 1 February the Wrapped card comes first, so the existing check for Monday 4 January must hide it to reach the recap.

In `scripts/homeRedesign.test.js`, replace:

```js
  // Year boundary: Monday 4 Jan 2027 shows the week of 28 Dec.
  assert.equal(pick('2027-01-04T10:00:00Z').weekStart, '2026-12-28');
```

with:

```js
  // Year boundary: Monday 4 Jan 2027 shows the week of 28 Dec (once the
  // Wrapped card, which outranks it until February, is hidden).
  assert.equal(pick('2027-01-04T10:00:00Z', { dismissedKeys: ['wrapped:2026'] }).weekStart, '2026-12-28');
```

- [ ] **Step 8: Run the tests and the type check**

Run: `npm run test:wrapped-launch`
Expected: four `ok` lines, the last two:

```
ok   home card: Wrapped outranks the rest from 14 Dec 06:00 to 1 Feb 06:00, until hidden
ok   entry points: home card and profile row open Wrapped
```

then `wrapped launch tests passed`.

Run: `npm run test:home-redesign && npm run test:feature-reachability`
Expected: both pass; the second prints `feature reachability checks passed (16 screens, 82 features)`.

Run: `npx tsc --noEmit -p .`
Expected: no output.

- [ ] **Step 9: Commit**

```bash
git add src/lib/homeContext.ts src/components/HomeContextCard.tsx src/screens/FeedScreen.tsx src/components/me/WrappedProfileRow.tsx src/screens/ProfileScreen.tsx scripts/homeRedesign.test.js scripts/featureReachability.test.js scripts/wrappedLaunch.test.js
git commit -m "feat(wrapped): Home card and Me row while Wrapped is open"
```

---

### Task 5: The share image

**Files:**
- Create: `src/lib/wrappedShareImage.ts`
- Create: `src/lib/wrappedShare.ts`
- Create: `src/lib/wrappedShare.web.ts`
- Create: `src/components/wrapped/SharePoster.tsx`
- Create: `src/components/wrapped/ShareActions.tsx`
- Modify: `src/screens/WrappedScreen.tsx` (whole file)
- Modify: `scripts/featureReachability.test.js` (`features`)
- Modify: `scripts/wrappedLaunch.test.js`

- [ ] **Step 1: Write the failing test**

In `scripts/wrappedLaunch.test.js`, replace:

```js
  const pkg = JSON.parse(read('package.json') || '{}');
```

with:

```js
  // ---------------------------------------------------------------- share image

  const { SHARE_IMAGE, SHARE_FILE_NAME } = loadTypeScriptModule('src/lib/wrappedShareImage.ts');
  assert.deepEqual(SHARE_IMAGE, { width: 1080, height: 1920 });
  assert.equal(SHARE_FILE_NAME, 'beerva-wrapped-2026.png');

  // Android: view-shot writes a 1080 x 1920 PNG, expo-sharing opens the sheet.
  const captures = [];
  const sharing = { available: true, calls: [] };
  const nativeShare = loadWithMocks('src/lib/wrappedShare.ts', {
    'react-native-view-shot': { captureRef: async (view, options) => { captures.push(options); return 'file:///tmp/wrapped.png'; } },
    'expo-sharing': {
      isAvailableAsync: async () => sharing.available,
      shareAsync: async (uri, options) => sharing.calls.push({ uri, options }),
    },
  });
  assert.equal(await nativeShare.shareWrappedImage({ current: {} }), 'shared');
  assert.deepEqual(captures.pop(), { format: 'png', quality: 1, result: 'tmpfile', width: 1080, height: 1920 });
  assert.deepEqual(sharing.calls.pop(), { uri: 'file:///tmp/wrapped.png', options: { mimeType: 'image/png', dialogTitle: 'Share your Wrapped', UTI: 'public.png' } });
  sharing.available = false;
  await assert.rejects(() => nativeShare.shareWrappedImage({ current: {} }), /not available/);

  // Web: html2canvas draws the poster node at scale 1; the PNG goes to the
  // share sheet when the browser has one, otherwise it downloads.
  const drawn = [];
  const canvasOf = (width, height) => ({
    width,
    height,
    getContext: () => ({ drawImage: (source, x, y, w, h) => drawn.push({ from: [source.width, source.height], to: [w, h] }) }),
    toBlob: (callback, type) => callback(new Blob(['png bytes'], { type })),
  });
  let rendered = canvasOf(1080, 1920);
  const html2canvasCalls = [];
  const webShare = loadWithMocks('src/lib/wrappedShare.web.ts', {
    html2canvas: { __esModule: true, default: async (element, options) => { html2canvasCalls.push({ element, options }); return rendered; } },
  });
  const links = [];
  setGlobal('document', {
    createElement: (tag) => (tag === 'canvas'
      ? canvasOf(0, 0)
      : { click() { links.push({ href: this.href, download: this.download }); }, remove() {} }),
    body: { appendChild: () => {} },
  });
  setGlobal('URL', Object.assign(function URLStub() {}, { createObjectURL: () => 'blob:wrapped', revokeObjectURL: () => {} }));
  const node = { id: 'poster-node' };

  setGlobal('navigator', {});
  assert.equal(await webShare.shareWrappedImage({ current: node }), 'downloaded', 'no share sheet: the PNG downloads');
  assert.equal(html2canvasCalls[0].element, node, 'the poster node is drawn');
  assert.deepEqual(html2canvasCalls[0].options, { backgroundColor: null, scale: 1, useCORS: true, logging: false });
  assert.deepEqual(links.pop(), { href: 'blob:wrapped', download: 'beerva-wrapped-2026.png' });
  assert.deepEqual(drawn, [], 'already 1080 x 1920: no resize');

  const shared = [];
  setGlobal('navigator', { canShare: () => true, share: async (data) => shared.push(data) });
  rendered = canvasOf(2160, 3840);
  assert.equal(await webShare.shareWrappedImage({ current: node }), 'shared', 'phones: the share sheet with the file');
  assert.deepEqual(drawn.pop(), { from: [2160, 3840], to: [1080, 1920] }, 'a larger drawing is scaled to 1080 x 1920');
  assert.equal(shared[0].files[0].name, 'beerva-wrapped-2026.png');
  assert.equal(shared[0].files[0].type, 'image/png');

  setGlobal('navigator', { canShare: () => true, share: async () => { throw Object.assign(new Error('closed'), { name: 'AbortError' }); } });
  assert.equal(await webShare.shareWrappedImage({ current: node }), 'cancelled', 'closing the share sheet is not an error');
  setGlobal('navigator', { canShare: () => true, share: async () => { throw new Error('blocked'); } });
  await assert.rejects(() => webShare.shareWrappedImage({ current: node }), /blocked/);
  await assert.rejects(() => webShare.shareWrappedImage({ current: null }), /not on screen/);
  console.log('ok   share: 1080 x 1920 PNG; share sheet on Android; share sheet, download or cancel on the web');

  const poster = read('src/components/wrapped/SharePoster.tsx');
  assert.match(poster, /Platform\.OS === 'web' \? SHARE_IMAGE\.width : SHARE_IMAGE\.width \/ PixelRatio\.get\(\)/, '1080 device pixels wide');
  assert.match(poster, /<CardShell kind="share" topInset=\{0\}>/, 'no room for player controls');
  assert.match(poster, /onImageLoad=\{onReady\}/, 'captured once the picture has loaded');
  const screen = read('src/screens/WrappedScreen.tsx');
  assert.match(screen, /kind === 'share' \? <ShareActions state=\{shareState\} onShare=\{startShare\} \/> : null/);
  assert.match(screen, /shareState === 'preparing' && state\.status === 'ready'[\s\S]*<SharePoster ref=\{posterRef\}/);
  assert.match(read('src/components/wrapped/ShareActions.tsx'), /Couldn't share the image\. Try again\./);
  console.log('ok   share card: button on the last card, poster drawn behind the player, error message');

  const pkg = JSON.parse(read('package.json') || '{}');
```

In `scripts/featureReachability.test.js`, replace:

```js
  ['Notifications: Wrapped launch', 'src/screens/NotificationsScreen.tsx', /navigation\.navigate\('Wrapped', \{ notificationId \}\)/],
```

with:

```js
  ['Notifications: Wrapped launch', 'src/screens/NotificationsScreen.tsx', /navigation\.navigate\('Wrapped', \{ notificationId \}\)/],
  ['Wrapped: share image', 'src/screens/WrappedScreen.tsx', /shareWrappedImage\(posterRef\)/],
```

- [ ] **Step 2: Run the test to see it fail**

Run: `npm run test:wrapped-launch`
Expected: the four `ok` lines so far, then FAIL with `Error: ENOENT: no such file or directory, open '.../src/lib/wrappedShareImage.ts'`

- [ ] **Step 3: Image size and file name**

Create `src/lib/wrappedShareImage.ts`:

```ts
// The share image: a 9:16 story, the size Instagram and Snapchat expect.
// Shared by the Android and web share code and the poster.
export const SHARE_IMAGE = { width: 1080, height: 1920 } as const;
export const SHARE_FILE_NAME = 'beerva-wrapped-2026.png';

export type WrappedShareResult = 'shared' | 'downloaded' | 'cancelled';
```

- [ ] **Step 4: Android capture**

Create `src/lib/wrappedShare.ts`. Metro uses this file on Android and the `.web.ts` file in the PWA.

```ts
import type { RefObject } from 'react';
import type { View } from 'react-native';
import * as Sharing from 'expo-sharing';
import { captureRef } from 'react-native-view-shot';

import { SHARE_IMAGE, WrappedShareResult } from './wrappedShareImage';

// Android: captures the poster view as a 1080 x 1920 PNG and opens the share
// sheet. The web build uses wrappedShare.web.ts instead.
export const shareWrappedImage = async (poster: RefObject<View | null>): Promise<WrappedShareResult> => {
  const uri = await captureRef(poster, { format: 'png', quality: 1, result: 'tmpfile', ...SHARE_IMAGE });
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device.');
  await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: 'Share your Wrapped', UTI: 'public.png' });
  return 'shared';
};
```

- [ ] **Step 5: Web capture**

Create `src/lib/wrappedShare.web.ts`:

```ts
import type { RefObject } from 'react';
import type { View } from 'react-native';
import html2canvas from 'html2canvas';

import { SHARE_FILE_NAME, SHARE_IMAGE, WrappedShareResult } from './wrappedShareImage';

const toPngBlob = (canvas: HTMLCanvasElement) => new Promise<Blob>((resolve, reject) => {
  canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The image could not be made.'))), 'image/png');
});

// Web: draws the poster (a DOM node in react-native-web) into a 1080 x 1920
// PNG, then opens the share sheet with the file where the browser has one
// (phones), otherwise downloads it.
export const shareWrappedImage = async (poster: RefObject<View | null>): Promise<WrappedShareResult> => {
  const element = poster.current as unknown as HTMLElement | null;
  if (!element) throw new Error('The share card is not on screen.');

  let canvas = await html2canvas(element, { backgroundColor: null, scale: 1, useCORS: true, logging: false });
  if (canvas.width !== SHARE_IMAGE.width || canvas.height !== SHARE_IMAGE.height) {
    const sized = document.createElement('canvas');
    sized.width = SHARE_IMAGE.width;
    sized.height = SHARE_IMAGE.height;
    sized.getContext('2d')?.drawImage(canvas, 0, 0, sized.width, sized.height);
    canvas = sized;
  }
  const blob = await toPngBlob(canvas);
  const file = new File([blob], SHARE_FILE_NAME, { type: 'image/png' });

  const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
  if (typeof nav.share === 'function' && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: 'My 2026 on Beerva' });
      return 'shared';
    } catch (error) {
      if ((error as Error)?.name === 'AbortError') return 'cancelled';
      throw error;
    }
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = SHARE_FILE_NAME;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'downloaded';
};
```

- [ ] **Step 6: The poster**

Create `src/components/wrapped/SharePoster.tsx`. It draws the same `ShareCardContent` as the last card, at 1080 device pixels wide, with no room for player controls.

```tsx
import React, { forwardRef } from 'react';
import { PixelRatio, Platform, StyleSheet, View } from 'react-native';

import type { Wrapped } from '../../lib/wrapped';
import { SHARE_IMAGE } from '../../lib/wrappedShareImage';
import { CardShell, PushDown } from './CardShell';
import { ShareCardContent } from './cards';
import { WrappedCardProvider } from './WrappedCardContext';
import { Small } from './WrappedText';

type SharePosterProps = {
  wrapped: Wrapped;
  // Called once the personality picture has loaded: safe to capture.
  onReady: () => void;
};

// The share card as the image people post: 1080 px wide in device pixels, no
// player controls, no share button. Drawn behind the player while sharing.
export const SharePoster = forwardRef<View, SharePosterProps>(({ wrapped, onReady }, ref) => {
  const width = Platform.OS === 'web' ? SHARE_IMAGE.width : SHARE_IMAGE.width / PixelRatio.get();
  const height = (width * SHARE_IMAGE.height) / SHARE_IMAGE.width;
  return (
    <View ref={ref} collapsable={false} pointerEvents="none" style={[styles.poster, { width, height }]}>
      <WrappedCardProvider width={width} reduceMotion>
        <CardShell kind="share" topInset={0}>
          <ShareCardContent wrapped={wrapped} onImageLoad={onReady} />
          <PushDown>
            <Small>Beerva Wrapped 2026</Small>
          </PushDown>
        </CardShell>
      </WrappedCardProvider>
    </View>
  );
});

SharePoster.displayName = 'SharePoster';

const styles = StyleSheet.create({
  poster: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
});
```

- [ ] **Step 7: The share button**

Create `src/components/wrapped/ShareActions.tsx`:

```tsx
import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Share2 } from 'lucide-react-native';

import { fontFamily } from '../../theme/typography';
import { wrappedColors } from './wrappedTheme';

export type ShareState = 'idle' | 'preparing' | 'error';

// The share card's button, laid over the bottom of the card by the player.
export const ShareActions = ({ state, onShare }: { state: ShareState; onShare: () => void }) => {
  const busy = state === 'preparing';
  return (
    <View style={styles.wrap}>
      {state === 'error' ? (
        <Text style={styles.error} accessibilityRole="alert">Couldn't share the image. Try again.</Text>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Share your Wrapped"
        accessibilityState={{ busy, disabled: busy }}
        disabled={busy}
        onPress={onShare}
        style={({ pressed }) => [styles.button, { opacity: pressed || busy ? 0.75 : 1 }]}
      >
        {busy ? <ActivityIndicator color={wrappedColors.ink} /> : <Share2 color={wrappedColors.ink} size={18} strokeWidth={2.4} />}
        <Text style={styles.label}>{busy ? 'Making your image' : 'Share your Wrapped'}</Text>
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    gap: 8,
  },
  button: {
    height: 48,
    borderRadius: 24,
    backgroundColor: wrappedColors.foam,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  label: {
    color: wrappedColors.ink,
    fontFamily: fontFamily.bodyBold,
    fontWeight: '700',
    fontSize: 16,
    lineHeight: 20,
  },
  error: {
    color: wrappedColors.foam,
    fontFamily: fontFamily.bodySemiBold,
    fontWeight: '600',
    fontSize: 14,
    lineHeight: 19,
    textAlign: 'center',
  },
});
```

- [ ] **Step 8: Wire it into the screen**

Replace `src/screens/WrappedScreen.tsx` with:

```tsx
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StatusBar, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { X } from 'lucide-react-native';

import { CardShell } from '../components/wrapped/CardShell';
import { ShareActions, ShareState } from '../components/wrapped/ShareActions';
import { SharePoster } from '../components/wrapped/SharePoster';
import { WrappedCardProvider } from '../components/wrapped/WrappedCardContext';
import { PlayerButton, WrappedPlayer } from '../components/wrapped/WrappedPlayer';
import { Body, Head } from '../components/wrapped/WrappedText';
import { getWrappedCardSize, wrappedColors } from '../components/wrapped/wrappedTheme';
import { getCurrentUserId } from '../lib/authSession';
import { useReducedMotion } from '../lib/useReducedMotion';
import { WrappedCardKind } from '../lib/wrapped';
import { loadWrapped, WrappedLoad } from '../lib/wrappedApi';
import { shareWrappedImage } from '../lib/wrappedShare';
import { fontFamily } from '../theme/typography';

type ScreenState = { status: 'loading' } | WrappedLoad;

// Capture anyway if the picture's load event never comes.
const POSTER_READY_FALLBACK_MS = 3000;

const MessageCard = ({ title, body, onClose, action }: {
  title: string;
  body: string;
  onClose: () => void;
  action?: { label: string; onPress: () => void };
}) => (
  <CardShell kind="share">
    <View style={styles.messageClose}>
      <PlayerButton label="Close Wrapped" color={wrappedColors.foam} onPress={onClose}>
        <X color={wrappedColors.foam} size={20} strokeWidth={2.5} />
      </PlayerButton>
    </View>
    <View style={styles.message}>
      <Head accessibilityRole="header">{title}</Head>
      <Body>{body}</Body>
      {action ? (
        <Pressable
          accessibilityRole="button"
          onPress={action.onPress}
          style={({ pressed }) => [styles.action, { opacity: pressed ? 0.75 : 1 }]}
        >
          <Head style={styles.actionLabel}>{action.label}</Head>
        </Pressable>
      ) : null}
    </View>
  </CardShell>
);

export const WrappedScreen = () => {
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const [state, setState] = useState<ScreenState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    getCurrentUserId()
      .then((userId) => (userId ? loadWrapped(userId) : { status: 'closed' as const }))
      .then((next) => {
        if (!cancelled) setState(next);
      })
      .catch((error) => {
        if (!cancelled) setState({ status: 'error', error });
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  // Sharing: the poster is drawn behind the player, captured once its picture
  // has loaded, then removed again.
  const [shareState, setShareState] = useState<ShareState>('idle');
  const posterRef = useRef<View>(null);
  const captured = useRef(false);

  const capturePoster = useCallback(() => {
    if (captured.current || !posterRef.current) return;
    captured.current = true;
    requestAnimationFrame(() => {
      shareWrappedImage(posterRef)
        .then(() => setShareState('idle'))
        .catch((error) => {
          console.warn('Wrapped share failed:', error);
          setShareState('error');
        });
    });
  }, []);

  useEffect(() => {
    if (shareState !== 'preparing') return undefined;
    const timer = setTimeout(capturePoster, POSTER_READY_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [capturePoster, shareState]);

  const startShare = useCallback(() => {
    captured.current = false;
    setShareState('preparing');
  }, []);

  const renderCardActions = useCallback((kind: WrappedCardKind) => (
    kind === 'share' ? <ShareActions state={shareState} onShare={startShare} /> : null
  ), [shareState, startShare]);

  const close = useCallback(() => {
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.navigate('MainTabs');
  }, [navigation]);

  const card = getWrappedCardSize(
    window.width - insets.left - insets.right,
    window.height - insets.top - insets.bottom
  );

  let content: React.ReactNode;
  if (state.status === 'loading' || (state.status === 'ready' && state.wrapped.eligible)) {
    content = (
      <WrappedPlayer
        wrapped={state.status === 'ready' ? state.wrapped : null}
        width={card.width}
        height={card.height}
        reduceMotion={reduceMotion}
        onClose={close}
        renderCardActions={renderCardActions}
      />
    );
  } else {
    const message = state.status === 'ready'
      ? { title: 'Not enough nights for a Wrapped yet.', body: 'Three nights out in 2026 unlocks it. It updates every Monday.' }
      : state.status === 'closed'
        ? { title: 'Beerva Wrapped opens on Monday 14 December.', body: 'Your year in pints, ready to share.' }
        : { title: 'Your Wrapped didn’t load.', body: 'Check your connection and try again.' };
    content = (
      <WrappedCardProvider width={card.width} reduceMotion={reduceMotion}>
        <View style={[styles.messageFrame, { width: card.width, height: card.height }]}>
          <MessageCard
            title={message.title}
            body={message.body}
            onClose={close}
            action={state.status === 'error' ? { label: 'Try again', onPress: () => setAttempt((value) => value + 1) } : undefined}
          />
        </View>
      </WrappedCardProvider>
    );
  }

  return (
    <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }]}>
      <StatusBar barStyle="light-content" />
      {shareState === 'preparing' && state.status === 'ready' ? (
        <>
          <SharePoster ref={posterRef} wrapped={state.wrapped} onReady={capturePoster} />
          <View style={styles.posterCover} pointerEvents="none" />
        </>
      ) : null}
      {content}
    </View>
  );
};

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: wrappedColors.stout,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  // Hides the poster while it is captured.
  posterCover: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: wrappedColors.stout,
  },
  messageFrame: {
    overflow: 'hidden',
  },
  messageClose: {
    position: 'absolute',
    top: 10,
    right: 10,
  },
  message: {
    marginTop: 'auto',
    marginBottom: 'auto',
    gap: 16,
  },
  action: {
    alignSelf: 'flex-start',
    height: 48,
    paddingHorizontal: 24,
    borderRadius: 24,
    backgroundColor: wrappedColors.foam,
    justifyContent: 'center',
  },
  actionLabel: {
    color: wrappedColors.ink,
    fontFamily: fontFamily.display,
    fontSize: 20,
    lineHeight: 22,
  },
});
```

- [ ] **Step 9: Run the tests and the type check**

Run: `npm run test:wrapped-launch`
Expected: six `ok` lines, the last two:

```
ok   share: 1080 x 1920 PNG; share sheet on Android; share sheet, download or cancel on the web
ok   share card: button on the last card, poster drawn behind the player, error message
```

then `wrapped launch tests passed`.

Run: `npm run test:wrapped-player && npm run test:feature-reachability`
Expected: `wrapped player tests passed` and `feature reachability checks passed (16 screens, 83 features)`.

Run: `npx tsc --noEmit -p .`
Expected: no output.

- [ ] **Step 10: Commit**

```bash
git add src/lib/wrappedShareImage.ts src/lib/wrappedShare.ts src/lib/wrappedShare.web.ts src/components/wrapped/SharePoster.tsx src/components/wrapped/ShareActions.tsx src/screens/WrappedScreen.tsx scripts/featureReachability.test.js scripts/wrappedLaunch.test.js
git commit -m "feat(wrapped): share the last card as a 1080 x 1920 image"
```

---

### Task 6: Browser checks and the full suite

**Files:**
- Modify: `scripts/qa/checkNavigation.js`

- [ ] **Step 1: Add the flows**

Flow 42 opens the share card with reduced motion and checks the downloaded PNG pixel by pixel: the stout ground at the bottom and the lager personality name near the top.

In `scripts/qa/checkNavigation.js`, replace:

```js
    assert.deepEqual(boundaryErrors, [], 'no flow hit the error screen');
```

with:

```js
    // 41. Wrapped launch: the home card, the Me row and the push link open it.
    {
      const { context, page, errors, mutations } = await openContext(browser, { fixedTime: '2026-12-14T19:00:00Z' });
      await page.goto(`${base}/`);
      await page.getByText('Your 2026 Wrapped is here', { exact: true }).waitFor({ timeout: 20000 });
      await page.getByRole('button', { name: 'Open your 2026 Wrapped' }).click();
      await page.getByText('Tap to start', { exact: true }).waitFor({ timeout: 20000 });
      assert.equal(new URL(page.url()).pathname, '/wrapped');
      await page.getByRole('button', { name: 'Close Wrapped' }).click();
      await page.getByRole('tab', { name: /^Home/ }).waitFor({ timeout: 10000 });
      assert.equal(await page.getByText('Your 2026 Wrapped is here', { exact: true }).count(), 0, 'opening it hides the home card');
      ok('on launch evening Home leads with the Wrapped card, and it opens /wrapped');

      await page.getByRole('tab', { name: /^Me/ }).click();
      await page.getByRole('button', { name: 'Your 2026 Wrapped. Open it' }).click({ timeout: 20000 });
      await page.getByText('Tap to start', { exact: true }).waitFor({ timeout: 20000 });
      ok('Me has a Your 2026 Wrapped row');

      await page.goto(`${base}/?wrapped=2026&notificationId=n-wrapped`);
      await page.getByText('Tap to start', { exact: true }).waitFor({ timeout: 20000 });
      assert.equal(new URL(page.url()).pathname, '/wrapped', 'the push link lands on Wrapped');
      assert.ok(mutations.some((m) => m.table === 'notifications' && m.method === 'PATCH' && m.params.includes('n-wrapped')), 'the push is marked read');
      ok('the launch push link opens Wrapped and marks the notification read');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // 42. Wrapped share: the last card shares a 1080 x 1920 PNG (a download on desktop).
    {
      const { context, page, errors } = await openContext(browser, { fixedTime: '2026-12-16T19:00:00Z', reducedMotion: true });
      await page.goto(`${base}/wrapped`);
      await page.getByText('Tap to start', { exact: true }).waitFor({ timeout: 20000 });
      const next = page.getByRole('button', { name: 'Next card' });
      while (await page.getByRole('button', { name: 'Share your Wrapped' }).count() === 0) {
        await next.click();
      }
      const download = page.waitForEvent('download', { timeout: 20000 });
      await page.getByRole('button', { name: 'Share your Wrapped' }).click();
      const file = await download;
      assert.equal(file.suggestedFilename(), 'beerva-wrapped-2026.png');
      const image = PNG.sync.read(fs.readFileSync(await file.path()));
      assert.equal(image.width, 1080);
      assert.equal(image.height, 1920);
      const pixel = (x, y) => Array.from(image.data.slice((image.width * y + x) * 4, (image.width * y + x) * 4 + 3));
      assert.deepEqual(pixel(10, 1910), [30, 23, 18], 'the stout ground fills the image');
      let lager = 0;
      for (let y = 200; y < 700; y += 2) {
        for (let x = 0; x < 1080; x += 2) {
          const [r, g, b] = pixel(x, y);
          if (Math.abs(r - 242) < 12 && Math.abs(g - 169) < 12 && Math.abs(b - 59) < 12) lager += 1;
        }
      }
      assert.ok(lager > 500, `the personality name is drawn in lager (${lager} pixels)`);
      assert.equal(await page.getByText("Couldn't share the image. Try again.", { exact: true }).count(), 0);
      await page.getByRole('button', { name: 'Share your Wrapped' }).waitFor({ timeout: 5000 });
      ok('Share your Wrapped saves a 1080 x 1920 PNG of the share card');
      assert.deepEqual(errors, []);
      await context.close();
    }

    assert.deepEqual(boundaryErrors, [], 'no flow hit the error screen');
```

- [ ] **Step 2: Build and run**

Run: `npm run build:web`
Expected: ends with `Exported: dist` and the service-worker line.

Run: `npm run qa:navigation`
Expected: every earlier line still `ok`, plus:

```
ok   on launch evening Home leads with the Wrapped card, and it opens /wrapped
ok   Me has a Your 2026 Wrapped row
ok   the launch push link opens Wrapped and marks the notification read
ok   Share your Wrapped saves a 1080 x 1920 PNG of the share card

navigation checks passed (54)
```

- [ ] **Step 3: Run every Node test**

Run: `for f in scripts/*.test.js; do node "$f" > /dev/null || echo "FAILED $f"; done`
Expected: no `FAILED` lines.

Run: `node scripts/sql/wrapped.check.mjs`
Expected: ends with `ALL WRAPPED CHECKS PASSED`.

- [ ] **Step 4: Commit**

```bash
git add scripts/qa/checkNavigation.js
git commit -m "test(wrapped): browser checks for launch evening and the share image"
```

---

### Task 7: Deploy and launch

**Files:** none

- [ ] **Step 1: Apply the migrations**

Run: `npx supabase db push`
Expected: `Applying migration 20261202130000_add_wrapped_launch.sql...` and no errors. (Plan 1's `20261202120000_add_wrapped.sql` goes first if it is not applied yet.)

- [ ] **Step 2: Deploy send-push**

Run: `npx supabase functions deploy send-push`
Expected: `Deployed Functions on project ...: send-push`.

- [ ] **Step 3: Build the Android app**

The share packages are native, so the APK needs a new build with a higher version code. In `app.json`, raise `expo.android.versionCode` by one. It is 2 today, so replace:

```json
      "versionCode": 2,
```

with:

```json
      "versionCode": 3,
```

Run: `npm run test:android-apk-config`
Expected: passes.

```bash
git add app.json
git commit -m "chore(wrapped): version the Android build with the share packages"
```

Run: `npm run build:android:apk`
Expected: EAS builds the `preview` profile and prints a link to the APK. Install it on a phone over the old one.

- [ ] **Step 4: Preview as an admin**

Sign in as an admin on the PWA and on the phone. Open Admin Tools, tap the party-popper button, and tap through every card. On the last card, tap "Share your Wrapped": the phone should open the share sheet with the image; a desktop browser should download `beerva-wrapped-2026.png`.

- [ ] **Step 5: Check the personality mix (week of 7 December)**

Run `scripts/sql/wrappedPersonalityMix.sql` in the Supabase SQL editor. If one type is over 40%, raise its threshold in `public.wrapped_pick_personality` with a new migration, push it, and run the query again.

- [ ] **Step 6: Check the launch job**

In the SQL editor:

```sql
select jobname, schedule from cron.job where jobname = 'beerva-wrapped-launch';
```

Expected: one row, `*/15 16-18 * * 1`.

- [ ] **Step 7: Launch day, Monday 14 December**

- From 06:00 Copenhagen, Wrapped opens for everyone, and the Home card and Me row appear.
- Between 18:00 and 19:30 the push goes out. Afterwards, check that it went out once per person:

```sql
select count(*) as sent from public.engagement_push_log where kind = 'wrapped';
```

- From 15 December the cron job removes itself. Wrapped keeps updating every Monday until 1 January and stays open until 1 February.

---

## Done When

- `npm run test:wrapped-launch`, `npm run test:wrapped-player`, `npm run test:wrapped`, `npm run test:home-redesign` and `npm run test:feature-reachability` pass, along with every other `scripts/*.test.js`.
- `node scripts/sql/wrapped.check.mjs` ends with `ALL WRAPPED CHECKS PASSED`.
- `npx tsc --noEmit -p .` prints nothing.
- `npm run qa:navigation` passes with 54 checks.
- The migration and `send-push` are deployed, the new APK (version code 3) is installed, and an admin has shared a Wrapped image from both the phone and the PWA.
