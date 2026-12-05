import { createClient } from 'jsr:@supabase/supabase-js@2';

// Deletes chug proof videos queued by review_chug_attempt and
// expire_stale_chug_attempts. Storage files must be removed through the
// Storage API: a SQL delete on storage.objects leaves the file behind and is
// now rejected by Supabase. Called by the beerva-chug-proof-maintenance job.
const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const webhookSecret = Deno.env.get('WEBHOOK_SECRET') || '';
const CHUG_VIDEO_BUCKET = 'chug_videos';
const BATCH_SIZE = 100;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json' },
});

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (webhookSecret && req.headers.get('x-beerva-webhook-secret') !== webhookSecret) {
    return json({ error: 'Unauthorized' }, 401);
  }

  const supabase = createClient(supabaseUrl, serviceKey);
  const { data, error } = await supabase
    .from('chug_proof_deletions')
    .select('path')
    .order('queued_at', { ascending: true })
    .limit(BATCH_SIZE);

  if (error) return json({ error: error.message }, 500);
  const paths = (data || []).map((row: { path: string }) => row.path);
  if (!paths.length) return json({ removed: 0 });

  // remove() also succeeds for paths that are already gone, so every queued
  // path is finished once it returns without an error.
  const { error: removeError } = await supabase.storage.from(CHUG_VIDEO_BUCKET).remove(paths);
  if (removeError) return json({ error: removeError.message }, 502);

  const { error: dequeueError } = await supabase
    .from('chug_proof_deletions')
    .delete()
    .in('path', paths);

  if (dequeueError) return json({ error: dequeueError.message }, 500);
  return json({ removed: paths.length, more: paths.length === BATCH_SIZE });
});
