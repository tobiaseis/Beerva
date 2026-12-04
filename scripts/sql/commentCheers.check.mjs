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

// --- The type list keeps every older type, Wrapped's launch push included
// (20261202130000_add_wrapped_launch.sql runs before this migration).
for (const type of ['mate_challenge_result', 'wrapped']) {
  await db.query('insert into public.notifications (user_id, actor_id, type) values ($1, $2, $3)', [U.me, U.mads, type]);
}
console.log('ok  older notification types are still allowed, wrapped included');

console.log('\ncomment cheer checks passed');
