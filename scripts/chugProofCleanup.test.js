const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (relativePath) => fs.readFileSync(path.resolve(__dirname, '..', relativePath), 'utf8');
const migration = read('supabase/migrations/20261205130000_queue_chug_proof_cleanup.sql');
const edgeFunction = read('supabase/functions/cleanup-chug-proofs/index.ts');
const config = read('supabase/config.toml');

assert.doesNotMatch(migration, /delete\s+from\s+storage\.objects/i, 'proof files must not be deleted with SQL');
assert.match(migration, /create table if not exists public\.chug_proof_deletions/, 'proof files should be queued for deletion');
assert.match(migration, /alter table public\.chug_proof_deletions enable row level security/, 'the queue should be private');
assert.match(migration, /create or replace function public\.review_chug_attempt\(/, 'the review RPC should be redefined');
assert.match(migration, /perform public\.queue_chug_proof_deletion\(array\[attempt\.video_path, attempt\.thumbnail_path\]\)/, 'a review should queue its proof');
assert.match(migration, /create or replace function public\.expire_stale_chug_attempts\(\)/, 'the expiry sweep should be redefined');
assert.match(migration, /cron\.unschedule\('beerva-expire-chug-attempts'\)/, 'the old every-minute job should be removed');
assert.match(migration, /cron\.schedule\(\s*'beerva-chug-proof-maintenance',\s*'7-59\/15 \* \* \* \*'/, 'maintenance should run every 15 minutes, off the quarter hour');
assert.match(migration, /functions\/v1\/cleanup-chug-proofs/, 'maintenance should call the clean-up Edge Function');

assert.match(edgeFunction, /\.storage\.from\(CHUG_VIDEO_BUCKET\)\.remove\(paths\)/, 'the Edge Function should delete through the Storage API');
assert.match(edgeFunction, /\.from\('chug_proof_deletions'\)\s*\.delete\(\)\s*\.in\('path', paths\)/, 'deleted paths should leave the queue');
assert.match(edgeFunction, /x-beerva-webhook-secret/, 'the Edge Function should check the webhook secret');
assert.match(config, /\[functions\.cleanup-chug-proofs\]\s*verify_jwt = false/, 'the Edge Function should be configured like the other scheduled functions');

console.log('chug proof clean-up checks passed');
