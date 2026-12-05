// The pints chart and top pubs on Me and mates' profiles: totals from the
// server functions when they are there, and the old drink-by-drink path when
// they are missing (not migrated yet), fail, or answer in an unexpected shape.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const migrationPath = 'supabase/migrations/20261205120000_add_profile_history_rpcs.sql';

const loadWithSupabase = (supabase) => {
  const cache = new Map();
  const load = (relativePath) => {
    if (cache.has(relativePath)) return cache.get(relativePath);
    const filename = path.join(root, relativePath);
    const { outputText } = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
      compilerOptions: { esModuleInterop: true, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
      fileName: filename,
    });
    const compiled = new Module(filename, module);
    compiled.filename = filename;
    compiled.paths = Module._nodeModulePaths(path.dirname(filename));
    compiled.require = (request) => {
      if (request === './supabase') return { supabase };
      if (request.startsWith('.')) {
        const tsPath = `${path.resolve(path.dirname(filename), request)}.ts`;
        if (fs.existsSync(tsPath)) return load(path.relative(root, tsPath));
      }
      return Module.prototype.require.call(compiled, request);
    };
    compiled._compile(outputText, filename);
    cache.set(relativePath, compiled.exports);
    return compiled.exports;
  };
  return load('src/lib/profileStatsApi.ts');
};

// A Supabase stand-in: rpc answers from `rpcAnswers`; table reads answer the
// drink rows and are recorded, so a test can see whether history was fetched.
const fakeSupabase = (rpcAnswers, drinkRows = []) => {
  const calls = { rpc: [], from: [] };
  return {
    calls,
    client: {
      rpc: async (name, args) => {
        calls.rpc.push({ name, args });
        const answer = rpcAnswers[name];
        if (!answer) throw new Error(`unexpected rpc ${name}`);
        return answer;
      },
      from: (table) => {
        calls.from.push(table);
        const builder = {
          select: () => builder,
          eq: () => builder,
          order: () => builder,
          then: (resolve, reject) => Promise.resolve({ data: drinkRows, error: null }).then(resolve, reject),
        };
        return builder;
      },
    },
  };
};

const missing = (name) => ({ data: null, error: { code: 'PGRST202', message: `Could not find the function public.${name}` } });
const USER = '00000000-0000-4000-8000-000000000001';

(async () => {
  const originalWarn = console.warn;
  console.warn = () => {};
  try {
    // 1. Server totals: months oldest first with labels, rounded once; no drinks downloaded.
    {
      const fake = fakeSupabase({
        get_profile_pint_timeline: {
          data: [
            { month_key: '2026-12', pints: 1.04 },
            { month_key: '2026-11', pints: 6 },
            { month_key: '2026-10', pints: 14.25 },
          ],
          error: null,
        },
      });
      const api = loadWithSupabase(fake.client);
      const timeline = await api.fetchPintTimeline(USER);
      assert.deepEqual(timeline, [
        { key: '2026-10', label: 'Oct 26', pints: 14.3 },
        { key: '2026-11', label: 'Nov 26', pints: 6 },
        { key: '2026-12', label: 'Dec 26', pints: 1 },
      ]);
      assert.equal(fake.calls.rpc[0].args.target_user_id, USER);
      assert.equal(typeof fake.calls.rpc[0].args.client_timezone, 'string', 'months are asked for in the phone\'s time zone');
      assert.ok(fake.calls.rpc[0].args.client_timezone.length > 0);
      assert.deepEqual(fake.calls.from, [], 'no drinks downloaded when the server has the totals');
    }

    // 2. Server pub totals, ranked as before: visits, then name, then id; top five.
    {
      const fake = fakeSupabase({
        get_profile_pub_visits: {
          data: [
            { pub_key: 'pub-kroen', pub_id: 'pub-kroen', pub_name: 'Kroen', visit_count: 9 },
            { pub_key: 'bodega', pub_id: null, pub_name: ' Bodega ', visit_count: 9 },
            { pub_key: 'nameless', pub_id: null, pub_name: null, visit_count: 4 },
            { pub_key: 'a', pub_id: null, pub_name: 'A', visit_count: 1 },
            { pub_key: 'b', pub_id: null, pub_name: 'B', visit_count: 1 },
            { pub_key: 'c', pub_id: null, pub_name: 'C', visit_count: 2 },
          ],
          error: null,
        },
      });
      const api = loadWithSupabase(fake.client);
      assert.deepEqual(await api.fetchTopPubVisits(USER), [
        { id: 'bodega', name: 'Bodega', visitCount: 9 },
        { id: 'pub-kroen', name: 'Kroen', visitCount: 9 },
        { id: 'nameless', name: 'Unknown pub', visitCount: 4 },
        { id: 'c', name: 'C', visitCount: 2 },
        { id: 'a', name: 'A', visitCount: 1 },
      ]);
      assert.deepEqual(fake.calls.from, []);
    }

    // 3. Function missing (app shipped before the migration): the old path, same result.
    {
      const drinks = [
        { session_id: 's1', volume: 'Pint', quantity: 2, excluded_from_stats: false, consumed_at: '2026-10-10T20:00:00+00:00', sessions: { user_id: USER, pub_id: 'pub-kroen', pub_name: 'Kroen', status: 'published', started_at: '2026-10-10T19:00:00+00:00', created_at: '2026-10-10T19:00:00+00:00' } },
        { session_id: 's1', volume: '4cl', quantity: 1, excluded_from_stats: false, consumed_at: '2026-10-10T21:00:00+00:00', sessions: { user_id: USER, pub_id: 'pub-kroen', pub_name: 'Kroen', status: 'published', started_at: '2026-10-10T19:00:00+00:00', created_at: '2026-10-10T19:00:00+00:00' } },
        { session_id: 's2', volume: '50cl', quantity: 9, excluded_from_stats: true, consumed_at: '2026-11-02T20:00:00+00:00', sessions: { user_id: USER, pub_id: null, pub_name: 'Bodega', status: 'published', started_at: '2026-11-02T19:00:00+00:00', created_at: '2026-11-02T19:00:00+00:00' } },
      ];
      const fake = fakeSupabase({
        get_profile_pint_timeline: missing('get_profile_pint_timeline'),
        get_profile_pub_visits: missing('get_profile_pub_visits'),
      }, drinks);
      const api = loadWithSupabase(fake.client);
      assert.deepEqual(await api.fetchPintTimeline(USER), [{ key: '2026-10', label: 'Oct 26', pints: 2.1 }]);
      assert.deepEqual(await api.fetchTopPubVisits(USER), [{ id: 'pub-kroen', name: 'Kroen', visitCount: 1 }]);
      assert.deepEqual(fake.calls.from, ['session_beers', 'session_beers'], 'falls back to the drink-by-drink queries');
    }

    // 4. An answer in an unexpected shape is not trusted: the old path is used.
    {
      for (const badTimeline of [
        { data: [{ month_key: '2026-10', pints: '14.25' }], error: null },
        { data: [{ month_key: 'October', pints: 1 }], error: null },
        { data: { month_key: '2026-10', pints: 1 }, error: null },
        { data: null, error: null },
      ]) {
        const fake = fakeSupabase({ get_profile_pint_timeline: badTimeline }, []);
        const api = loadWithSupabase(fake.client);
        assert.deepEqual(await api.fetchPintTimeline(USER), []);
        assert.deepEqual(fake.calls.from, ['session_beers'], `fell back for ${JSON.stringify(badTimeline.data)}`);
      }
      for (const badPubs of [
        { data: [{ pub_key: '', pub_id: null, pub_name: 'X', visit_count: 1 }], error: null },
        { data: [{ pub_key: 'x', pub_id: null, pub_name: 'X', visit_count: '3' }], error: null },
        { data: [{ pub_key: 'x', pub_id: 7, pub_name: 'X', visit_count: 3 }], error: null },
      ]) {
        const fake = fakeSupabase({ get_profile_pub_visits: badPubs }, []);
        const api = loadWithSupabase(fake.client);
        assert.deepEqual(await api.fetchTopPubVisits(USER), []);
        assert.deepEqual(fake.calls.from, ['session_beers'], `fell back for ${JSON.stringify(badPubs.data)}`);
      }
    }

    // 5. A network error on the server call also falls back rather than breaking Me.
    {
      const fake = fakeSupabase({}, []);
      fake.client.rpc = async () => { throw new Error('Failed to fetch'); };
      const api = loadWithSupabase(fake.client);
      assert.deepEqual(await api.fetchPintTimeline(USER), []);
      assert.deepEqual(await api.fetchTopPubVisits(USER), []);
      assert.deepEqual(fake.calls.from, ['session_beers', 'session_beers']);
    }
  } finally {
    console.warn = originalWarn;
  }

  // 6. The migration: additive, same visibility as the app's own queries, same counting rules.
  const sql = fs.readFileSync(path.join(root, migrationPath), 'utf8');
  const code = sql.replace(/--.*$/gm, '');
  assert.match(code, /create or replace function public\.get_profile_pint_timeline\(\s*target_user_id uuid,\s*client_timezone text/i);
  assert.match(code, /create or replace function public\.get_profile_pub_visits\(target_user_id uuid\)/i);
  assert.doesNotMatch(code, /security definer/i, 'runs with the caller\'s permissions, like the app\'s own queries');
  assert.doesNotMatch(code, /\b(alter|drop|truncate|delete|update|insert)\b/i, 'only adds functions: no table or data changes');
  assert.equal((code.match(/sessions\.status = 'published'/g) || []).length, 2, 'published nights only');
  assert.equal((code.match(/coalesce\(session_beers\.excluded_from_stats, false\) = false/g) || []).length, 2, 'drinks an admin ignored are left out');
  assert.match(code, /public\.beerva_serving_volume_ml\(session_beers\.volume\)::numeric/, 'shared serving parser, summed exactly');
  assert.match(code, /\/ 568\b/, '568 ml to the pint');
  assert.match(code, /limit 12/, 'last 12 months with drinks');
  assert.match(code, /revoke execute on function public\.get_profile_pint_timeline\(uuid, text\) from public, anon;/);
  assert.match(code, /revoke execute on function public\.get_profile_pub_visits\(uuid\) from public, anon;/);
  assert.match(code, /grant execute on function public\.get_profile_pint_timeline\(uuid, text\) to authenticated;/);
  assert.match(code, /grant execute on function public\.get_profile_pub_visits\(uuid\) to authenticated;/);
  assert.match(code, /notify pgrst, 'reload schema';/);

  console.log('profile history RPC checks passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
