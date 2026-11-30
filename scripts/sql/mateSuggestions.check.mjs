// Mate suggestions on a real Postgres engine (PGlite).
// Run: npm i --no-save @electric-sql/pglite && node scripts/sql/mateSuggestions.check.mjs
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
const db = new PGlite();
await db.exec(`
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  grant usage on schema auth to anon, authenticated;
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  grant execute on function auth.uid() to anon, authenticated;
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  create table public.profiles (id uuid primary key, username text, avatar_url text);
  create table public.follows (follower_id uuid, following_id uuid, primary key (follower_id, following_id));
  create table public.sessions (
    id uuid primary key default gen_random_uuid(), user_id uuid, status text, pub_id uuid, pub_name text,
    started_at timestamptz, created_at timestamptz default now()
  );
`);
await db.exec(fs.readFileSync(path.join(repo, 'supabase/migrations/20261201140000_add_mate_suggestions.sql'), 'utf8'));
console.log('applied 20261201140000_add_mate_suggestions.sql');

const names = ['me', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k'];
const U = Object.fromEntries(names.map((name, index) => [name, `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`]));
for (const [name, id] of Object.entries(U)) {
  await db.query('insert into public.profiles values ($1, $2, null)', [id, name]);
}
const follow = (from, to) => db.query('insert into public.follows values ($1, $2)', [U[from], U[to]]);
const night = (who, pub, daysAgo, extra = {}) => db.query(
  `insert into public.sessions (user_id, status, pub_id, pub_name, started_at) values ($1, $2, $3, $4, now() - ($5 || ' days')::interval)`,
  [U[who], extra.status || 'published', extra.pubId || null, pub, String(daysAgo)]
);
const KROEN_ID = '99999999-0000-4000-8000-000000000001';

// I follow a and b. a follows c and d, b follows c: c is followed by 2 mates, d by 1.
await follow('me', 'a'); await follow('me', 'b');
await follow('a', 'c'); await follow('a', 'd'); await follow('b', 'c');
await follow('a', 'me'); // a mate following me back does not matter
await follow('b', 'e'); await follow('e', 'me'); // e follows me already: excluded
await follow('a', 'b'); // someone I already follow: excluded
// Pubs: I posted from Kroen (saved place) and "Bodega".
await night('me', 'Kroen', 3, { pubId: KROEN_ID });
await night('me', 'Bodega', 10);
await night('f', 'Kroen', 5, { pubId: KROEN_ID }); // same saved pub
await night('h', 'bodega ', 20); // same pub by name, any case
await night('h', 'Kroen', 2, { pubId: KROEN_ID }); // two shared pubs: ranks first among regulars
await night('g', 'Kroen', 300, { pubId: KROEN_ID }); // too long ago
await night('i', 'Kroen', 1, { pubId: KROEN_ID, status: 'active' }); // not posted
await night('c', 'Kroen', 1, { pubId: KROEN_ID }); // already suggested via mates: listed once
await night('a', 'Kroen', 1, { pubId: KROEN_ID }); // already followed
await night('j', 'Elsewhere', 1); // no shared pub

const as = async (who) => {
  await db.exec('reset role');
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [who ? U[who] : '']);
  await db.exec('set role authenticated');
};
const suggestions = async (who, limit = 10) => {
  await as(who);
  const { rows } = await db.query('select * from public.get_mate_suggestions($1)', [limit]);
  await db.exec('reset role');
  return rows.map((row) => [row.username, row.reason, row.mutual_count, row.shared_pub]);
};

const mine = await suggestions('me');
console.log('suggestions:', JSON.stringify(mine));
assert.deepEqual(mine, [
  ['c', 'mates_follow', 2, null],
  ['d', 'mates_follow', 1, null],
  ['h', 'same_pubs', 0, 'Kroen'],
  ['f', 'same_pubs', 0, 'Kroen'],
]);
console.log('ok  mates-of-mates first (by how many mates follow them), then pub regulars (by shared pubs)');

const ids = mine.map((row) => row[0]);
for (const excluded of ['me', 'a', 'b', 'e', 'g', 'i', 'j', 'k']) {
  assert.ok(!ids.includes(excluded), `${excluded} is not suggested`);
}
console.log('ok  never you, people you follow, people who follow you, old, unposted or unrelated');

assert.equal((await suggestions('me', 2)).length, 2, 'the limit applies');
assert.equal((await suggestions('me', 500)).length, 4, 'a huge limit is capped and harmless');
assert.deepEqual(await suggestions('k'), [], 'someone with no follows and no posts gets nothing');
assert.deepEqual(await suggestions(null), [], 'signed out: nothing');
await db.exec('set role anon');
await assert.rejects(db.query('select * from public.get_mate_suggestions(10)'), /permission denied/);
await db.exec('reset role');
console.log('ok  limits, empty cases, and anon is refused');
console.log('\nmate suggestion checks passed');
