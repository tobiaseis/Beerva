// Weekly recap on a real Postgres engine (PGlite): every recap check from the
// original migration, run against the recreated function, plus the per-night
// lines added in 20261201130000_weekly_recap_nights.sql.
// Run: npm i --no-save @electric-sql/pglite && node scripts/sql/weeklyRecapNights.check.mjs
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
    return tail.slice(0, tail.search(/\n\$\$;[ \t]*(\n|$)/) + 4);
  }
  throw new Error(`function ${name} not found`);
};

const db = new PGlite();
await db.exec(`
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  grant usage on schema auth to anon, authenticated;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant execute on function auth.uid() to anon, authenticated;
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
  create table public.profiles (id uuid primary key references auth.users(id), username text, avatar_url text);
  create table public.follows (follower_id uuid, following_id uuid, primary key (follower_id, following_id));
  create table public.pub_crawls (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id), status text, published_at timestamptz);
  create table public.sessions (
    id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id), status text,
    started_at timestamptz, created_at timestamptz default now(), pub_name text, hide_from_feed boolean not null default false,
    pub_crawl_id uuid references public.pub_crawls(id), volume text, quantity numeric, abv numeric
  );
  create table public.session_beers (id uuid primary key default gen_random_uuid(), session_id uuid references public.sessions(id), volume text, quantity numeric, abv numeric, consumed_at timestamptz, excluded_from_stats boolean default false);
  create table public.session_cheers (session_id uuid, user_id uuid);
  create table public.pub_crawl_cheers (pub_crawl_id uuid, user_id uuid);
  create table public.session_comments (id uuid primary key default gen_random_uuid(), session_id uuid, user_id uuid);
  create table public.pub_crawl_comments (id uuid primary key default gen_random_uuid(), pub_crawl_id uuid, user_id uuid);
  create table public.challenges (id uuid primary key default gen_random_uuid(), slug text, title text, description text, metric_type text, challenge_type text, target_value numeric, starts_at timestamptz, ends_at timestamptz, join_closes_at timestamptz, archived_at timestamptz);
  create table public.challenge_entries (challenge_id uuid, user_id uuid, joined_at timestamptz default now());
  create table public.push_subscriptions (id uuid primary key default gen_random_uuid(), user_id uuid);
  create table public.native_push_tokens (id uuid primary key default gen_random_uuid(), user_id uuid);
  create table public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, actor_id uuid, type text, reference_id uuid, metadata jsonb, read boolean not null default false, created_at timestamptz default now(),
    constraint notifications_type_check check (type in ('cheer')));
  create schema cron;
  create table cron.job (jobname text primary key, schedule text, command text);
  create function cron.schedule(job_name text, schedule text, command text) returns bigint language sql as $$ insert into cron.job values (job_name, schedule, command) on conflict (jobname) do update set schedule = excluded.schedule returning 1::bigint $$;
  create function cron.unschedule(job_name text) returns boolean language sql as $$ delete from cron.job where jobname = job_name returning true $$;
`);
for (const name of ['beerva_serving_volume_ml', 'beerva_effective_challenge_metric_type', 'beerva_challenge_progress_value', 'get_challenge_leaderboard']) {
  await db.exec(extractFunction(name));
}
for (const file of ['20261125120000_add_post_views.sql', '20261127120000_add_weekly_streaks.sql', '20261127130000_add_friday_nudge.sql', '20261127140000_add_weekly_recap.sql', '20261201130000_weekly_recap_nights.sql']) {
  const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
  await db.exec(sql);
  await db.exec(sql);
}
console.log('ok   seen-by + streak + nudge + recap migrations apply cleanly (and re-apply), with the real leaderboard functions');

const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const [{ monday }] = await q(`select public.beerva_drinking_week(now()) as monday`);
const mondayIso = monday.toISOString().slice(0, 10);
const at = (offsetDays, hour = 21) => `(('${mondayIso}'::date + ${offsetDays})::timestamp + interval '${hour} hours') at time zone 'Europe/Copenhagen'`;
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const U = { me: id(1), a: id(2), b: id(3), c: id(4), m: id(5), quiet: id(6), lurker: id(7), optedOut: id(8) };
for (const [name, uid] of Object.entries(U)) {
  await q(`insert into auth.users values ($1)`, [uid]);
  await q(`insert into public.profiles (id, username) values ($1, $2)`, [uid, name]);
}
const session = async (uid, when, pub, beers, extra = {}) => {
  const [{ id: sid }] = await q(
    `insert into public.sessions (user_id, status, started_at, pub_name, hide_from_feed, pub_crawl_id) values ($1, 'published', ${when}, $2, $3, $4) returning id`,
    [uid, pub, extra.hidden ?? false, extra.crawl ?? null]
  );
  for (const beer of beers) {
    await q(`insert into public.session_beers (session_id, volume, quantity, abv, consumed_at, excluded_from_stats) values ($1, $2, $3, $4, ${when}, $5)`,
      [sid, beer.volume, beer.quantity, beer.abv, beer.excluded ?? false]);
  }
  return sid;
};

// My week: Friday at Kroen, Saturday at Bodega, then a pub crawl stop back at Kroen.
const s1 = await session(U.me, at(4), 'Kroen', [{ volume: '50cl', quantity: 2, abv: 4.6 }, { volume: '50cl', quantity: 5, abv: 4.6, excluded: true }]);
const s2 = await session(U.me, at(5), 'Bodega', [{ volume: '33cl', quantity: 3, abv: 5 }]);
const [{ id: c1 }] = await q(`insert into public.pub_crawls (user_id, status, published_at) values ($1, 'published', ${at(5, 25)}) returning id`, [U.me]);
await session(U.me, at(5, 23), 'kroen ', [{ volume: '50cl', quantity: 1, abv: 4.6 }], { hidden: true, crawl: c1 });
await session(U.me, at(-3), 'Last Week Pub', [{ volume: '50cl', quantity: 1, abv: 4.6 }]);

await q(`insert into public.session_views (session_id, viewer_id) values ($1, $3), ($1, $4), ($2, $3)`, [s1, s2, U.a, U.b]);
await q(`insert into public.pub_crawl_views (pub_crawl_id, viewer_id) values ($1, $2), ($1, $3)`, [c1, U.c, U.a]);
await q(`insert into public.session_cheers values ($1, $2)`, [s1, U.a]);
await q(`insert into public.pub_crawl_cheers values ($1, $2)`, [c1, U.b]);
await q(`insert into public.session_comments (session_id, user_id) values ($1, $2)`, [s2, U.a]);

await q(`insert into public.follows values ($1, $2), ($1, $3), ($1, $4)`, [U.me, U.a, U.b, U.m]);
await session(U.a, at(1), 'A Pub', [{ volume: '50cl', quantity: 1, abv: 4.6 }]);
await session(U.a, at(4, 22), 'A Pub', [{ volume: '50cl', quantity: 1, abv: 4.6 }]);
await session(U.b, at(5, 20), 'B Pub', [{ volume: '50cl', quantity: 1, abv: 4.6 }]);
await session(U.m, at(-4), 'Old', [{ volume: '50cl', quantity: 1, abv: 4.6 }]);

const [{ id: ch }] = await q(`insert into public.challenges (slug, title, metric_type, challenge_type, starts_at, ends_at) values ('jule', 'Julefrokost Season', 'alcohol_units', 'leaderboard', ${at(-14)}, ${at(40)}) returning id`);
await q(`insert into public.challenge_entries (challenge_id, user_id) values ($1, $2), ($1, $3), ($1, $4)`, [ch, U.me, U.a, U.b]);

const recapFor = async (uid, week = null) => {
  await db.exec('reset role');
  await q(`select set_config('request.jwt.claim.sub', $1, false)`, [uid]);
  await db.exec('set role authenticated');
  const [{ recap }] = await q(`select public.get_weekly_recap($1::date) as recap`, [week]);
  await db.exec('reset role');
  return recap;
};

const recap = await recapFor(U.me);
console.log('recap:', JSON.stringify({ ...recap, challenges: recap.challenges.map((c) => [c.title, c.rank, c.entrants, c.progress_value]), mates: recap.mates.map((m) => [m.username, m.nights_out]) }));
assert.equal(recap.week_start, mondayIso);
assert.equal(recap.is_current_week, true);
assert.equal(recap.nights_out, 2, 'Friday and Saturday');
assert.equal(Number(recap.units), 7.8, 'invalidated drinks excluded; crawl stop included');
assert.equal(Number(recap.drinks), 6);
assert.equal(recap.posts, 3, 'two feed posts plus the crawl; the hidden stop is part of the crawl');
assert.equal(recap.pubs, 2, '"Kroen" and "kroen " are one pub');
assert.equal(recap.top_pub.toLowerCase(), 'kroen', 'case variants of one pub are merged for the top pub');
assert.equal(recap.seen_by, 3, 'a, b and c, each counted once across posts');
assert.equal(recap.cheers, 2);
assert.equal(recap.comments, 1);
assert.equal(recap.best_run, 2);
assert.equal(recap.weekly_streak, 2, 'this week and last week');
assert.equal(recap.mates_out, 2);
assert.deepEqual(recap.mates.map((m) => [m.username, m.nights_out]), [['a', 2], ['b', 1]]);
assert.deepEqual(recap.challenges.map((c) => [c.title, c.rank, c.entrants, c.metric_type]), [['Julefrokost Season', 1, 3, 'alcohol_units']]);
console.log('ok   current week: nights, units, drinks, posts, pubs, reach, cheers, comments, best run, streak, mates, challenge rank');

const lastWeek = await recapFor(U.me, mondayIso);
assert.equal(lastWeek.week_start, mondayIso, 'any date inside a week resolves to its Monday');
const previous = await recapFor(U.me, new Date(Date.parse(mondayIso) - 4 * 864e5).toISOString().slice(0, 10));
assert.equal(previous.is_current_week, false);
assert.equal(previous.nights_out, 1);
assert.equal(previous.top_pub, 'Last Week Pub');
console.log('ok   previous week resolves from any date in it and is not marked current');

// One line per night: the day, pubs in visit order (case variants merged per
// night), and that night's units, which add up to the week total.
const dayIso = (offset) => new Date(Date.parse(mondayIso) + offset * 864e5).toISOString().slice(0, 10);
const nights = recap.nights.map((night) => [night.day, night.pubs, Number(night.units)]);
console.log('nights:', JSON.stringify(nights));
assert.deepEqual(nights, [
  [dayIso(4), ['Kroen'], 3.0],
  [dayIso(5), ['Bodega', 'kroen'], 4.8],
]);
assert.equal(recap.nights.length, recap.nights_out, 'one line per night out');
assert.ok(Math.abs(recap.nights.reduce((sum, night) => sum + Number(night.units), 0) - Number(recap.units)) <= 0.05 * recap.nights.length, 'night lines add up to the week total');
assert.deepEqual(previous.nights.map((night) => [night.day, night.pubs]), [[dayIso(-3), ['Last Week Pub']]]);
assert.deepEqual((await recapFor(U.quiet)).nights, [], 'no nights, empty list');
console.log('ok   nights: one line per night with pubs in order and units that add up');

assert.equal((await recapFor(U.quiet)).nights_out, 0);
assert.equal((await recapFor(U.quiet)).mates_out, 0, 'a quiet user with no follows gets an empty recap');
await q(`select set_config('request.jwt.claim.sub', '', false)`);
await db.exec('set role authenticated');
assert.equal((await q(`select public.get_weekly_recap(null) as r`))[0].r, null, 'no signed-in user, no recap');
await db.exec('reset role');
await db.exec('set role anon');
await assert.rejects(() => db.query(`select public.get_weekly_recap(null)`), /permission denied/);
await db.exec('reset role');
console.log('ok   empty recap for quiet users; null without a user; anon refused');

// Scheduler.
for (const uid of [U.me, U.quiet, U.lurker, U.optedOut]) await q(`insert into public.push_subscriptions (user_id) values ($1)`, [uid]);
await q(`insert into public.follows values ($1, $2)`, [U.lurker, U.a]);           // stayed in, but a mate was out
await q(`insert into public.follows values ($1, $2)`, [U.optedOut, U.a]);
await q(`update public.profiles set engagement_pushes_enabled = false where id = $1`, [U.optedOut]);

const [{ local }] = await q(`select timezone('Europe/Copenhagen', now()) as local`);
const minutes = local.getUTCHours() * 60 + local.getUTCMinutes();
if (!(local.getUTCDay() === 0 && minutes >= 18 * 60 && minutes < 19 * 60 + 30)) {
  assert.equal((await q(`select public.queue_weekly_recaps() as n`))[0].n, 0);
  console.log('ok   outside Sunday 18:00-19:30 nothing is queued');
}
assert.equal((await q(`select public.queue_weekly_recaps(true) as n`))[0].n, 2);
const queued = await q(`select user_id, type, read, metadata from public.notifications order by user_id`);
assert.deepEqual(queued.map((row) => row.user_id), [U.me, U.lurker], 'me (out) and the lurker (mates out); quiet and opted-out skipped');
assert.ok(queued.every((row) => row.type === 'weekly_recap' && row.read === false), 'recaps arrive unread');
assert.deepEqual(queued[0].metadata, { week_start: mondayIso, nights_out: 2, mates_out: 2, seen_by: 3 });
assert.deepEqual(queued[1].metadata, { week_start: mondayIso, nights_out: 0, mates_out: 1, seen_by: 0 });
assert.equal((await q(`select public.queue_weekly_recaps(true) as n`))[0].n, 0, 'idempotent');
await q(`delete from public.engagement_push_log where user_id = $1`, [U.lurker]);
assert.equal((await q(`select public.queue_weekly_recaps(true, $1) as n`, [U.lurker]))[0].n, 1, 'only_user_id');
const [job] = await q(`select schedule, command from cron.job where jobname = 'beerva-weekly-recap'`);
assert.deepEqual(job, { schedule: '*/15 16-18 * * 0', command: 'select public.queue_weekly_recaps();' });
await db.exec('set role authenticated');
await assert.rejects(() => db.query(`select public.queue_weekly_recaps(true)`), /permission denied/);
await db.exec('reset role');
console.log('ok   scheduler: eligible people only, metadata for the push copy, idempotent, single-user test hook, cron line, locked down');
console.log('\nALL WEEKLY RECAP CHECKS PASSED');
