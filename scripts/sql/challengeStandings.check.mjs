// Runs the challenge standings migration on a real Postgres engine (PGlite)
// with the real leaderboard, nights-out and drinking-week functions taken from
// the repo's migrations.
//
// PGlite is not a project dependency. Run it with:
//   npm i --no-save @electric-sql/pglite && node scripts/sql/challengeStandings.check.mjs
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

const db = new PGlite();
await db.exec(`
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  grant usage on schema auth to anon, authenticated;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  grant execute on function auth.uid() to anon, authenticated;
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  create table public.profiles (id uuid primary key references auth.users(id), username text, avatar_url text);
  create table public.follows (follower_id uuid, following_id uuid, primary key (follower_id, following_id));
  create table public.challenges (
    id uuid primary key, slug text unique, title text, description text, metric_type text, challenge_type text,
    target_value numeric, starts_at timestamptz, ends_at timestamptz, join_closes_at timestamptz, archived_at timestamptz
  );
  create table public.challenge_entries (challenge_id uuid references public.challenges(id), user_id uuid, joined_at timestamptz, primary key (challenge_id, user_id));
  create table public.sessions (
    id uuid primary key default gen_random_uuid(), user_id uuid, status text,
    started_at timestamptz, created_at timestamptz default now(), volume text, quantity numeric, abv numeric
  );
  create table public.session_beers (
    id uuid primary key default gen_random_uuid(), session_id uuid references public.sessions(id) on delete cascade,
    volume text, quantity numeric, abv numeric, consumed_at timestamptz, excluded_from_stats boolean default false
  );
`);
for (const name of ['beerva_serving_volume_ml', 'beerva_effective_challenge_metric_type', 'beerva_challenge_progress_value', 'is_mutual_follower', 'get_challenge_leaderboard', 'get_challenge_nights_out', 'beerva_drinking_day', 'beerva_drinking_week']) {
  const { file, sql } = extractFunction(name);
  await db.exec(sql);
  console.log(`load ${name} from ${file}`);
}
await db.exec(fs.readFileSync(path.join(migrationsDir, '20261201120000_add_challenge_standings.sql'), 'utf8'));
console.log('applied 20261201120000_add_challenge_standings.sql');

const [A, B, C, E, F] = ['a', 'b', 'c', 'e', 'f'].map((letter) => `${letter.repeat(8)}-0000-4000-8000-000000000001`);
const CH = '11111111-0000-4000-8000-000000000001'; // started before Monday
const CH2 = '22222222-0000-4000-8000-000000000001'; // started after Monday
const CH3 = '33333333-0000-4000-8000-000000000001'; // A never joined
const CH4 = '44444444-0000-4000-8000-000000000001'; // archived
await db.exec(`
  insert into auth.users values ('${A}'), ('${B}'), ('${C}'), ('${E}'), ('${F}');
  insert into public.profiles values ('${A}', 'tobi', null), ('${B}', 'mads', null), ('${C}', 'sofie', null), ('${E}', 'stranger', null), ('${F}', 'late', null);
  -- A is mutual with B, C and F. E only follows A, so E is not a mate.
  insert into public.follows values ('${A}', '${B}'), ('${B}', '${A}'), ('${A}', '${C}'), ('${C}', '${A}'), ('${A}', '${F}'), ('${F}', '${A}'), ('${E}', '${A}');
  insert into public.challenges values
    ('${CH}', 'jul', 'Julefrokost', '', 'alcohol_units', 'leaderboard', null, '2026-11-27 06:00 Europe/Copenhagen', '2027-01-01 06:00 Europe/Copenhagen', '2027-01-01 06:00 Europe/Copenhagen', null),
    ('${CH2}', 'dec', 'December', '', 'alcohol_units', 'leaderboard', null, '2026-12-01 06:00 Europe/Copenhagen', '2027-01-01 06:00 Europe/Copenhagen', '2027-01-01 06:00 Europe/Copenhagen', null),
    ('${CH3}', 'other', 'Other', '', 'alcohol_units', 'leaderboard', null, '2026-11-01 06:00 Europe/Copenhagen', '2027-01-01 06:00 Europe/Copenhagen', '2027-01-01 06:00 Europe/Copenhagen', null),
    ('${CH4}', 'old', 'Archived', '', 'alcohol_units', 'leaderboard', null, '2026-11-01 06:00 Europe/Copenhagen', '2027-01-01 06:00 Europe/Copenhagen', '2027-01-01 06:00 Europe/Copenhagen', '2026-11-20');
  insert into public.challenge_entries values
    ('${CH}', '${A}', '2026-11-27 07:00+01'), ('${CH}', '${B}', '2026-11-27 08:00+01'), ('${CH}', '${C}', '2026-11-27 09:00+01'),
    ('${CH}', '${E}', '2026-11-27 10:00+01'), ('${CH}', '${F}', '2026-12-01 12:00+01'),
    ('${CH2}', '${A}', '2026-12-01 07:00+01'), ('${CH2}', '${B}', '2026-12-01 08:00+01'),
    ('${CH3}', '${B}', '2026-11-27 08:00+01'), ('${CH4}', '${A}', '2026-11-02 08:00+01');
`);
const night = async (userId, at, pints, extra = {}) => {
  const { rows } = await db.query(`insert into public.sessions (user_id, status, started_at) values ($1, $2, $3) returning id`, [userId, extra.status || 'published', at]);
  await db.query(`insert into public.session_beers (session_id, volume, quantity, abv, consumed_at, excluded_from_stats) values ($1, '50cl', $2, 4.6, $3, $4)`, [rows[0].id, pints, at, extra.excluded || false]);
};
// Before Monday 30 Nov 06:00: A leads the mates.
await night(A, '2026-11-28 21:00+01', 4);
await night(B, '2026-11-28 22:00+01', 2);
await night(C, '2026-11-29 20:00+01', 1);
await night(E, '2026-11-28 20:00+01', 10); // not a mate: never in A's ranks
await night(A, '2026-11-30 05:30+01', 1); // Sunday night, before 06:00 Monday: counts for Monday's standing
// This week: B and C overtake A; late joiner F goes top.
await night(B, '2026-12-02 21:00+01', 5);
await night(C, '2026-12-02 21:30+01', 5);
await night(F, '2026-12-02 22:00+01', 20);
await night(A, '2026-12-02 22:00+01', 3, { excluded: true }); // invalidated: never counts
await night(A, '2026-12-03 19:00+01', 2, { status: 'active' }); // not posted: never counts

const as = async (userId) => {
  await db.exec('reset role');
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [userId || '']);
  await db.exec('set role authenticated');
};
const standings = async (userId, at = '2026-12-03 20:00+01') => {
  await as(userId);
  const { rows } = await db.query(`select * from public.get_challenge_standings_at($1)`, [at]);
  return Object.fromEntries(rows.map((row) => [row.challenge_id, row]));
};

// 1. The as-of board with no cutoff is exactly today's leaderboard.
await as(A);
const today = (await db.query(`select rank, user_id, progress_value from public.get_challenge_leaderboard($1)`, [CH])).rows;
const asOfForever = (await db.query(`select rank, user_id, progress_value from public.get_challenge_leaderboard_as_of($1, 'infinity')`, [CH])).rows;
assert.deepEqual(asOfForever, today);
console.log('ok  as-of leaderboard without a cutoff equals get_challenge_leaderboard');

// 2. At Monday 06:00: drinks before the cutoff only, late joiners absent.
const monday = (await db.query(`select rank, user_id, round(progress_value::numeric, 2) as units from public.get_challenge_leaderboard_as_of($1, '2026-11-30 06:00 Europe/Copenhagen')`, [CH])).rows;
assert.deepEqual(monday.map((row) => row.user_id), [E, A, B, C], 'E has most units, then A (incl. Sunday 05:30), B, C; F had not joined');
assert.ok(!monday.some((row) => row.user_id === F));
console.log('ok  Monday board counts drinks before 06:00 Monday and leaves out later joiners');

// 3. A's standing among mates: #1 on Monday, #4 now (F, B, C passed), so down 3.
let mine = await standings(A);
assert.deepEqual(Object.keys(mine).sort(), [CH, CH2].sort(), 'only joined, non-archived challenges');
assert.equal(mine[CH].current_rank, 4);
assert.equal(mine[CH].week_start_rank, 1);
assert.equal(mine[CH].rank_movement, -3);
assert.equal(mine[CH].nights_out, 2, 'Saturday plus the Sunday night; invalidated and unposted nights do not count');
console.log('ok  A: rank 4 now, 1 at Monday, movement -3, 2 nights out');

// 4. A challenge that started after Monday has no Monday standing.
assert.equal(mine[CH2].week_start_rank, null);
assert.equal(mine[CH2].rank_movement, null);
assert.equal(mine[CH2].current_rank, 2, 'B drank on 2 Dec inside the December window, A did not');
console.log('ok  a challenge that started midweek has no movement yet');

// 5. B (mates: A only) moved up one.
mine = await standings(B);
assert.equal(mine[CH].week_start_rank, 2);
assert.equal(mine[CH].current_rank, 1);
assert.equal(mine[CH].rank_movement, 1);
assert.ok(mine[CH3], 'B sees the challenge only B joined');
console.log('ok  B: up 1 since Monday');

// 6. The late joiner has a current rank but no Monday rank.
mine = await standings(F);
assert.equal(mine[CH].current_rank, 1);
assert.equal(mine[CH].week_start_rank, null);
assert.equal(mine[CH].rank_movement, null);
console.log('ok  someone who joined midweek has no movement yet');

// 7. On a Monday morning before 06:00 the week has not turned: cutoff is last Monday.
mine = await standings(A, '2026-11-30 05:00+01');
// The cutoff is then Monday 23 Nov 06:00, before the challenge began on 27 Nov.
assert.equal(mine[CH].week_start_rank, null);
assert.equal(mine[CH].rank_movement, null);
mine = await standings(A, '2026-11-30 06:30+01');
assert.equal(mine[CH].week_start_rank, 1, 'just after 06:00 the cutoff is this Monday, when A led the mates (E is not a mate)');
console.log('ok  before 06:00 Monday the previous drinking week still applies');

// 8. Signed out: nothing. Anon cannot call it.
mine = await standings(null);
assert.deepEqual(mine, {});
await db.exec('reset role');
await db.exec('set role anon');
await assert.rejects(db.query('select * from public.get_challenge_standings()'), /permission denied/);
await db.exec('reset role');
console.log('ok  no viewer, no rows; anon is refused');

// 9. The no-argument wrapper runs (uses now()).
await as(A);
const live = (await db.query('select * from public.get_challenge_standings()')).rows;
assert.ok(Array.isArray(live));
console.log(`ok  get_challenge_standings() runs at now() (${live.length} rows)`);
console.log('\nstandings checks passed');
