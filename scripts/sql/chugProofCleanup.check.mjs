// Chug proof clean-up on a real Postgres engine (PGlite): reviews and expiry
// queue proof files for the Storage API instead of deleting storage rows, the
// queue is private, and the scheduled job wakes the Edge Function only when
// there is something to delete.
//
// PGlite is not a project dependency. Run it with:
//   npm i --no-save @electric-sql/pglite && node scripts/sql/chugProofCleanup.check.mjs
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
const MIGRATION = '20261205130000_queue_chug_proof_cleanup.sql';

// Just enough of the real schema, plus stand-ins for pg_cron, pg_net and Vault
// that record what the migration asks of them.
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

  create schema cron;
  create table cron.job (jobname text primary key, schedule text, command text);
  create function cron.schedule(job_name text, job_schedule text, job_command text) returns bigint language sql as $$
    insert into cron.job values (job_name, job_schedule, job_command) on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command;
    select 1::bigint;
  $$;
  create function cron.unschedule(job_name text) returns boolean language sql as $$
    delete from cron.job where jobname = job_name returning true;
  $$;
  insert into cron.job values ('beerva-expire-chug-attempts', '* * * * *', 'select public.expire_stale_chug_attempts();');

  create schema net;
  create table net.requests (url text, headers jsonb);
  create function net.http_post(url text, body jsonb, headers jsonb, timeout_milliseconds integer) returns bigint language sql as $$
    insert into net.requests values (url, headers);
    select 1::bigint;
  $$;
  create schema vault;
  create table vault.decrypted_secrets (name text, decrypted_secret text);
  insert into vault.decrypted_secrets values ('beerva_push_webhook_secret', 'webhook-secret');
  create schema extensions;

  create table public.sessions (id uuid primary key default gen_random_uuid(), user_id uuid, status text);
  create table public.session_beers (id uuid primary key default gen_random_uuid(), session_id uuid references public.sessions(id), volume text);
  create table public.session_chug_attempts (
    id uuid primary key default gen_random_uuid(),
    session_id uuid not null references public.sessions(id),
    session_beer_id uuid not null references public.session_beers(id),
    user_id uuid not null,
    verifier_user_id uuid not null,
    status text not null default 'unverified' check (status in ('unverified', 'verified', 'rejected', 'expired')),
    duration_ms integer,
    ai_duration_ms integer,
    manual_start_ms integer,
    manual_end_ms integer,
    manual_duration_ms integer,
    timing_source text not null default 'ai' check (timing_source in ('ai', 'manual', 'pending_manual')),
    confidence_score double precision,
    detected_start_ms integer,
    detected_end_ms integer,
    video_path text,
    thumbnail_path text,
    verifier_note text,
    created_at timestamptz not null default now(),
    verified_at timestamptz,
    expires_at timestamptz not null default (now() + interval '24 hours'),
    constraint session_chug_attempts_timing_state_check check (
      (timing_source = 'ai' and duration_ms is not null and ai_duration_ms is not null)
      or (timing_source = 'pending_manual' and status in ('unverified', 'rejected', 'expired')
        and duration_ms is null and ai_duration_ms is null and manual_duration_ms is null)
      or (timing_source = 'manual' and duration_ms is not null and manual_duration_ms is not null)
    )
  );
`);
await db.exec(fs.readFileSync(path.join(repo, 'supabase/migrations', MIGRATION), 'utf8'));
console.log(`applied ${MIGRATION}`);

const U = {
  owner: '00000000-0000-4000-8000-000000000001',
  mate: '00000000-0000-4000-8000-000000000002',
  stranger: '00000000-0000-4000-8000-000000000003',
};
for (const id of Object.values(U)) await db.query('insert into auth.users values ($1)', [id]);

const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
const SESSION = (await one(`insert into public.sessions (user_id, status) values ($1, 'published') returning id`, [U.owner])).id;
const BEER = (await one(`insert into public.session_beers (session_id, volume) values ($1, '33cl') returning id`, [SESSION])).id;

const attempt = async ({ timing = 'ai', video, thumbnail = null, expiresIn = '24 hours' }) => (await one(
  `insert into public.session_chug_attempts
     (session_id, session_beer_id, user_id, verifier_user_id, timing_source, duration_ms, ai_duration_ms, video_path, thumbnail_path, expires_at)
   values ($1, $2, $3, $4, $5, $6, $6, $7, $8, now() + $9::interval)
   returning id`,
  [SESSION, BEER, U.owner, U.mate, timing, timing === 'ai' ? 4200 : null, video, thumbnail, expiresIn]
)).id;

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
const review = (who, id, status, start = null, end = null) => call(
  who,
  'select status, video_path, thumbnail_path, duration_ms, timing_source from public.review_chug_attempt($1, $2, null, $3, $4)',
  [id, status, start, end]
);
const queued = async () => (await db.query('select path from public.chug_proof_deletions order by path')).rows.map((row) => row.path);
const row = (id) => one('select status, video_path, thumbnail_path, duration_ms, timing_source from public.session_chug_attempts where id = $1', [id]);

// --- No SQL deletes on storage tables any more.
assert.doesNotMatch(
  fs.readFileSync(path.join(repo, 'supabase/migrations', MIGRATION), 'utf8'),
  /delete\s+from\s+storage\.objects/i
);
console.log('ok  nothing deletes storage rows with SQL');

// --- Verify: the result is kept, the proof is queued, the path is cleared.
const VERIFIED = await attempt({ video: 'users/owner/chugs/verified.mp4', thumbnail: 'users/owner/chugs/verified.jpg' });
const [verified] = await review('mate', VERIFIED, 'verified');
assert.equal(verified.status, 'verified');
assert.equal(verified.video_path, null);
assert.equal(verified.thumbnail_path, null);
assert.equal(verified.duration_ms, 4200);
assert.deepEqual(await queued(), ['users/owner/chugs/verified.jpg', 'users/owner/chugs/verified.mp4']);
console.log('ok  verifying queues the proof and its thumbnail for deletion');

// --- Only the chosen verifier may review, and a refused review queues nothing.
const OPEN = await attempt({ video: 'users/owner/chugs/open.mp4' });
await assert.rejects(review('stranger', OPEN, 'verified'), /Only the chosen verifier/);
await assert.rejects(review('owner', OPEN, 'verified'), /Only the chosen verifier/);
assert.equal((await row(OPEN)).video_path, 'users/owner/chugs/open.mp4');
assert.equal((await queued()).includes('users/owner/chugs/open.mp4'), false);
console.log('ok  a refused review changes nothing');

// --- Pending manual timing: the verifier's time is stored.
const PENDING = await attempt({ timing: 'pending_manual', video: 'users/owner/chugs/pending.mp4' });
await assert.rejects(review('mate', PENDING, 'verified'), /require manual timing/);
const [timed] = await review('mate', PENDING, 'verified', 1200, 5300);
assert.equal(timed.timing_source, 'manual');
assert.equal(timed.duration_ms, 4100);
assert.ok((await queued()).includes('users/owner/chugs/pending.mp4'));
console.log('ok  a pending attempt is verified with the verifier\'s time and its proof queued');

// --- Reject.
const REJECTED = await attempt({ video: 'users/owner/chugs/rejected.mp4' });
const [rejected] = await review('mate', REJECTED, 'rejected');
assert.equal(rejected.status, 'rejected');
assert.ok((await queued()).includes('users/owner/chugs/rejected.mp4'));
console.log('ok  rejecting queues the proof');

// --- Expiry: overdue open attempts expire and queue their proof; others are untouched.
const OVERDUE = await attempt({ video: 'users/owner/chugs/overdue.mp4', expiresIn: '-1 minute' });
const expiredCount = (await one('select public.expire_stale_chug_attempts() as n')).n;
assert.equal(expiredCount, 1);
assert.equal((await row(OVERDUE)).status, 'expired');
assert.equal((await row(OVERDUE)).video_path, null);
assert.ok((await queued()).includes('users/owner/chugs/overdue.mp4'));
assert.equal((await row(OPEN)).status, 'unverified', 'an attempt before its deadline is left alone');
assert.equal((await one('select public.expire_stale_chug_attempts() as n')).n, 0, 'running it again changes nothing');
console.log('ok  overdue attempts expire and queue their proof, once');

// --- The queue is private.
await assert.rejects(call('owner', 'select * from public.chug_proof_deletions'), /permission denied/);
await assert.rejects(call('owner', 'select public.expire_stale_chug_attempts()'), /permission denied/);
await assert.rejects(call('owner', `select public.queue_chug_proof_deletion(array['users/x/y.mp4'])`), /permission denied/);
console.log('ok  signed-in users cannot read the queue or run the sweep');

// --- The scheduled job replaces the old one and wakes the function only when needed.
assert.deepEqual(
  (await db.query('select jobname, schedule, command from cron.job')).rows,
  [{ jobname: 'beerva-chug-proof-maintenance', schedule: '7-59/15 * * * *', command: 'select public.run_chug_proof_maintenance();' }]
);
await db.exec('select public.run_chug_proof_maintenance()');
const requests = (await db.query('select url, headers from net.requests')).rows;
assert.equal(requests.length, 1);
assert.equal(requests[0].url, 'https://yzrfihijpusvjypypnip.supabase.co/functions/v1/cleanup-chug-proofs');
assert.equal(requests[0].headers['x-beerva-webhook-secret'], 'webhook-secret');
await db.exec('delete from public.chug_proof_deletions; delete from net.requests;');
await db.exec('select public.run_chug_proof_maintenance()');
assert.equal((await db.query('select * from net.requests')).rows.length, 0);
console.log('ok  every 15 minutes, off the quarter hour, and the Edge Function is called only when files are queued');

console.log('chug proof clean-up checks passed');
