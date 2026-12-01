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
