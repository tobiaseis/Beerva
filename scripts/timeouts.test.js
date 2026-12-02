const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');

const loadTypeScriptModule = (relativePath) => {
  const filename = path.join(root, relativePath);
  const source = fs.readFileSync(filename, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      esModuleInterop: true,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
    },
    fileName: filename,
  });

  const compiledModule = new Module(filename, module);
  compiledModule.filename = filename;
  compiledModule.paths = Module._nodeModulePaths(path.dirname(filename));
  compiledModule._compile(outputText, filename);
  return compiledModule.exports;
};

const run = async () => {
  const { TimeoutError, fetchWithTimeout, withRetryableTimeout, withTimeout } = loadTypeScriptModule('src/lib/timeouts.ts');

  let timedOut = false;
  await assert.rejects(
    withTimeout(new Promise(() => {}), 5, 'Too slow.', () => {
      timedOut = true;
    }),
    (error) => error instanceof TimeoutError && error.message === 'Too slow.'
  );
  assert.equal(timedOut, true, 'withTimeout should call its timeout cleanup hook');

  const signals = [];
  let attempts = 0;
  const result = await withRetryableTimeout(
    (signal) => {
      attempts += 1;
      signals.push(signal);
      return attempts === 1 ? new Promise(() => {}) : Promise.resolve('saved');
    },
    5,
    'Too slow.'
  );

  assert.equal(result, 'saved');
  assert.equal(attempts, 2);
  assert.equal(signals[0].aborted, true, 'timed-out attempts should be aborted before retrying');
  assert.equal(signals[1].aborted, false, 'successful attempts should remain active');

  // fetchWithTimeout: a stalled connection fails instead of hanging.
  const stalledFetch = (input, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(init.signal.reason || new Error('aborted')));
  });
  await assert.rejects(
    fetchWithTimeout(stalledFetch, 20)('https://example.supabase.co/auth/v1/token', {}),
    (error) => error instanceof TimeoutError,
    'a request with no answer gives up after the timeout'
  );

  const caller = new AbortController();
  const callerAborted = fetchWithTimeout(stalledFetch, 10000)('https://example.test', { signal: caller.signal });
  caller.abort(new Error('caller gave up'));
  await assert.rejects(callerAborted, /caller gave up/, "the caller's own abort still works");

  const seenInits = [];
  const answered = await fetchWithTimeout(async (input, init) => {
    seenInits.push(init);
    return 'response';
  }, 50)('https://example.test', { method: 'POST', headers: { a: 'b' } });
  assert.equal(answered, 'response');
  assert.equal(seenInits[0].method, 'POST', 'request options are passed through');
  assert.deepEqual(seenInits[0].headers, { a: 'b' });

  // createSupabaseFetch: only auth requests get the timeout. Uploads can take
  // long on purpose, and queries have their own timeouts in the app.
  const { loadTypeScriptModule: loadWithImports } = require('./loadTypeScriptModule');
  const { createSupabaseFetch } = loadWithImports('src/lib/supabaseFetch.ts');
  const supabaseFetch = createSupabaseFetch(stalledFetch, 20);
  await assert.rejects(
    supabaseFetch('https://example.supabase.co/auth/v1/token?grant_type=refresh_token', { signal: new AbortController().signal }),
    (error) => error instanceof Error && error.name === 'TimeoutError',
    'a stalled token refresh times out, so supabase-js retries it instead of blocking every request'
  );
  await assert.rejects(
    supabaseFetch(new Request('https://example.supabase.co/auth/v1/user'), { signal: new AbortController().signal }),
    (error) => error instanceof Error && error.name === 'TimeoutError',
    'also when the auth request is a Request object'
  );
  const uploadInit = { signal: new AbortController().signal };
  const upload = supabaseFetch('https://example.supabase.co/storage/v1/object/photos/a.jpg', uploadInit);
  const raced = await Promise.race([upload.then(() => 'answered', () => 'failed'), new Promise((resolve) => setTimeout(() => resolve('still going'), 80))]);
  assert.equal(raced, 'still going', 'other Supabase requests are left alone');

  console.log('timeout retry checks passed');
};

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
