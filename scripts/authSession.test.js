const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');

const loadTypeScriptModule = (relativePath, mocks = {}) => {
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
  compiledModule.require = (request) => {
    if (Object.prototype.hasOwnProperty.call(mocks, request)) {
      return mocks[request];
    }
    return Module.prototype.require.call(compiledModule, request);
  };
  compiledModule._compile(outputText, filename);
  return compiledModule.exports;
};

const STORAGE_KEY = 'sb-yzrfihijpusvjypypnip-auth-token';

const makeSupabase = (session) => ({
  './supabaseConfig': { SUPABASE_AUTH_STORAGE_KEY: STORAGE_KEY },
  './supabase': {
    supabase: {
      auth: {
        getSession: async () => ({ data: { session }, error: null }),
        // Throw if anyone uses the network call instead of the cached session.
        getUser: async () => {
          throw new Error('authSession must not call auth.getUser()');
        },
      },
    },
  },
});

(async () => {
  const withUser = loadTypeScriptModule('src/lib/authSession.ts', makeSupabase({
    user: { id: 'user-123' },
  }));
  assert.equal(await withUser.getCurrentUserId(), 'user-123', 'returns cached session user id');
  const user = await withUser.getCurrentUser();
  assert.equal(user && user.id, 'user-123', 'returns cached session user');

  const noSession = loadTypeScriptModule('src/lib/authSession.ts', makeSupabase(null));
  assert.equal(await noSession.getCurrentUserId(), null, 'returns null when there is no session');
  assert.equal(await noSession.getCurrentUser(), null, 'returns null user when there is no session');

  // readStoredSession: the session saved on this device, read without waiting
  // for supabase-js (which may be busy refreshing it over the network).
  const { readStoredSession } = noSession;
  const storageWith = (value) => ({ getItem: (key) => (key === STORAGE_KEY ? value : null) });
  const saved = { access_token: 'a', refresh_token: 'r', expires_at: 1, expires_in: 3600, token_type: 'bearer', user: { id: 'user-1' } };
  assert.deepEqual(readStoredSession(storageWith(JSON.stringify(saved))), saved, 'reads the saved session, even an expired one');
  assert.equal(readStoredSession(storageWith(null)), null, 'nothing saved');
  assert.equal(readStoredSession(storageWith('{not json')), null, 'unreadable');
  assert.equal(readStoredSession(storageWith(JSON.stringify({ ...saved, refresh_token: undefined }))), null, 'a session that cannot be refreshed is no session');
  assert.equal(readStoredSession(storageWith(JSON.stringify({ ...saved, user: null }))), null, 'a session without a user is no session');
  assert.equal(readStoredSession({ getItem: () => { throw new Error('denied'); } }), null, 'blocked storage');
  assert.equal(readStoredSession(null), null, 'no storage (native)');

  const { loadTypeScriptModule: loadWithImports } = require('./loadTypeScriptModule');
  const config = loadWithImports('src/lib/supabaseConfig.ts');
  assert.equal(
    config.SUPABASE_AUTH_STORAGE_KEY,
    `sb-${new URL(config.SUPABASE_URL).hostname.split('.')[0]}-auth-token`,
    "the storage key is supabase-js's own default, so sessions saved before still count"
  );
  assert.equal(config.SUPABASE_AUTH_STORAGE_KEY, STORAGE_KEY);
  const supabaseSource = fs.readFileSync(path.join(root, 'src/lib/supabase.ts'), 'utf8');
  assert.match(supabaseSource, /storageKey: SUPABASE_AUTH_STORAGE_KEY/, 'the client saves the session where readStoredSession looks');
  assert.match(supabaseSource, /fetch: createSupabaseFetch\(/, 'the client uses the fetch that times out stalled auth requests');

  const rootNavigatorSource = fs.readFileSync(path.join(root, 'src/navigation/RootNavigator.tsx'), 'utf8');
  assert.match(rootNavigatorSource, /useState<Session \| null>\(storedSession\)/, 'startup shows the saved session straight away');
  assert.match(rootNavigatorSource, /if \(!next && Platform\.OS === 'web' && readStoredSession\(\)\) return;/, 'a failed refresh never signs the user out while the session is still saved');

  const source = fs.readFileSync(path.join(root, 'src/lib/authSession.ts'), 'utf8');
  const codeOnly = source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
  assert.match(codeOnly, /getSession\(\)/, 'helper should read the cached session');
  assert.doesNotMatch(codeOnly, /getUser\(\)/, 'helper should not call the getUser network method');

  // Opening a tab should not wait on an auth server round trip before its
  // own queries can start: the loads read the user from the saved session.
  const loadPaths = [
    ['src/screens/RecordScreen.tsx', 'const fetchActiveSession = useCallback(', '\n  }, ['],
    ['src/screens/ProfileScreen.tsx', 'const fetchProfile = async () => {', '\n  };\n'],
    ['src/screens/PeopleScreen.tsx', 'const fetchPeople = useCallback(', '\n  }, ['],
    ['src/lib/notificationsContext.tsx', 'const refresh = useCallback(', '\n  }, ['],
  ];
  for (const [file, start, end] of loadPaths) {
    const fileSource = fs.readFileSync(path.join(root, file), 'utf8');
    const from = fileSource.indexOf(start);
    assert.ok(from >= 0, `${file} still has ${start}`);
    const body = fileSource.slice(from, fileSource.indexOf(end, from));
    assert.match(body, /await getCurrentUser\(\)/, `${file} reads the user from the saved session`);
    assert.doesNotMatch(body, /auth\.getUser\(\)/, `${file} does not wait on auth.getUser() to load`);
  }

  console.log('auth session checks passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
