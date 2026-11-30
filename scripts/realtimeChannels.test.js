// Realtime listeners must never take the app down.
//
// supabase.channel(name) hands back the existing channel when one with that
// name is open, and adding postgres_changes listeners to a channel that is
// joining or joined throws. Home and Mates both watch who's out, so when they
// shared the name "live-mate-sessions-<user>", opening Mates threw inside an
// effect and the error screen replaced the app. Every subscription now goes
// through watchPostgresChanges, which gives each one its own channel and logs
// realtime failures instead of throwing.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');

const loadTypeScriptModule = (relativePath, mocks) => {
  const filename = path.join(root, relativePath);
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { esModuleInterop: true, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    fileName: filename,
  });
  const compiled = new Module(filename, module);
  compiled.filename = filename;
  compiled.paths = Module._nodeModulePaths(path.dirname(filename));
  const originalLoad = Module._load;
  Module._load = function mockedLoad(request, parent, isMain) {
    if (Object.prototype.hasOwnProperty.call(mocks, request)) return mocks[request];
    return originalLoad.call(this, request, parent, isMain);
  };
  try {
    compiled._compile(outputText, filename);
  } finally {
    Module._load = originalLoad;
  }
  return compiled.exports;
};

// Behaves like realtime-js 2.x: one channel per name, listeners only before
// subscribe(), and a channel stays in the list until it has finished leaving.
const createFakeClient = () => {
  const channels = new Map();
  const removed = [];
  const client = {
    channel(name) {
      if (channels.has(name)) return channels.get(name);
      const channel = {
        name,
        state: 'closed',
        listeners: [],
        on(type, filter, callback) {
          if ((this.state === 'joining' || this.state === 'joined') && type === 'postgres_changes') {
            throw new Error(`cannot add \`${type}\` callbacks for realtime:${name} after \`subscribe()\`.`);
          }
          this.listeners.push({ type, filter, callback });
          return this;
        },
        subscribe() {
          if (this.state === 'closed') this.state = 'joined';
          return this;
        },
      };
      channels.set(name, channel);
      return channel;
    },
    async removeChannel(channel) {
      removed.push(channel.name);
      channel.state = 'leaving';
      return 'ok';
    },
  };
  return { client, channels, removed };
};

const silenceWarnings = () => {
  const warnings = [];
  const original = console.warn;
  console.warn = (...args) => warnings.push(args.map(String).join(' '));
  return { warnings, restore: () => { console.warn = original; } };
};

(async () => {
  // 1. The bug: two screens watching the same table under the same name.
  {
    const { client } = createFakeClient();
    const naive = () => client.channel('live-mate-sessions-me').on('postgres_changes', { event: '*', schema: 'public', table: 'live_mate_sessions' }, () => {}).subscribe();
    naive();
    assert.throws(naive, /after `subscribe\(\)`/, 'the fake reproduces the realtime-js error');
  }

  // 2. Home and Mates each get their own channel, and both hear changes.
  {
    const { client, channels, removed } = createFakeClient();
    const { watchPostgresChanges } = loadTypeScriptModule('src/lib/realtimeChannels.ts', { './supabase': { supabase: client } });
    const filter = { event: '*', schema: 'public', table: 'live_mate_sessions' };
    const heard = [];
    const stopHome = watchPostgresChanges('live-mate-sessions-me', filter, () => heard.push('home'));
    const stopMates = watchPostgresChanges('live-mate-sessions-me', filter, () => heard.push('mates'));
    assert.equal(channels.size, 2, 'each caller gets its own channel');
    const [homeChannel, matesChannel] = [...channels.values()];
    assert.notEqual(homeChannel.name, matesChannel.name);
    assert.ok(homeChannel.name.startsWith('live-mate-sessions-me'), 'names keep their readable prefix');
    assert.deepEqual(homeChannel.listeners.map((l) => l.filter), [filter]);
    homeChannel.listeners[0].callback({});
    matesChannel.listeners[0].callback({});
    assert.deepEqual(heard, ['home', 'mates']);

    // Leaving Mates removes only its own channel; Home keeps listening.
    stopMates();
    assert.deepEqual(removed, [matesChannel.name]);
    assert.equal(homeChannel.state, 'joined');

    // Coming back while the old Mates channel is still leaving opens a new
    // one rather than reusing the leaving one, which would never rejoin.
    watchPostgresChanges('live-mate-sessions-me', filter, () => {});
    assert.equal(channels.size, 3);
    assert.equal([...channels.values()][2].state, 'joined');
    stopHome();
  }

  // 3. A realtime failure is logged, never thrown, and cleanup still works.
  {
    const broken = {
      channel() { throw new Error('realtime is down'); },
      async removeChannel() { throw new Error('should not be called'); },
    };
    const { watchPostgresChanges } = loadTypeScriptModule('src/lib/realtimeChannels.ts', { './supabase': { supabase: broken } });
    const log = silenceWarnings();
    let stop;
    try {
      stop = watchPostgresChanges('notifications-me', { event: 'INSERT', schema: 'public', table: 'notifications' }, () => {});
    } finally {
      log.restore();
    }
    assert.equal(typeof stop, 'function');
    assert.doesNotThrow(stop);
    assert.match(log.warnings.join('\n'), /realtime is down/);
  }

  // 4. A failed removeChannel is logged, not left as an unhandled rejection.
  {
    const { client } = createFakeClient();
    client.removeChannel = async () => { throw new Error('socket closed'); };
    const { watchPostgresChanges } = loadTypeScriptModule('src/lib/realtimeChannels.ts', { './supabase': { supabase: client } });
    const log = silenceWarnings();
    try {
      watchPostgresChanges('x', { event: '*', schema: 'public', table: 't' }, () => {})();
      await new Promise((resolve) => setTimeout(resolve, 0));
    } finally {
      log.restore();
    }
    assert.match(log.warnings.join('\n'), /socket closed/);
  }

  // 5. Nothing in the app opens a channel by hand any more.
  const walk = (dir) => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const relative = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return entry.name === 'graphify-out' ? [] : walk(relative);
    return /\.(ts|tsx)$/.test(entry.name) ? [relative] : [];
  });
  for (const file of walk('src')) {
    if (file === 'src/lib/realtimeChannels.ts') continue;
    assert.doesNotMatch(read(file), /\.channel\(/, `${file} opens channels through watchPostgresChanges`);
  }
  assert.match(read('src/lib/useLiveMateSessions.ts'), /watchPostgresChanges\(/);
  assert.match(read('src/lib/notificationsContext.tsx'), /watchPostgresChanges\(/);

  // 6. The browser checks run against a realtime stand-in that accepts joins,
  // so a channel bug like this one fails them instead of hiding.
  for (const file of ['scripts/qa/checkNavigation.js', 'scripts/qa/auditScreens.js', 'scripts/qa/captureScreens.js']) {
    const source = read(file);
    assert.match(source, /acceptRealtime\(/, `${file} accepts realtime joins`);
    assert.doesNotMatch(source, /routeWebSocket\([^)]*\) => ws\.close\(\)/, `${file} no longer drops realtime`);
  }
  assert.match(read('scripts/qa/checkNavigation.js'), /ErrorBoundary caught/, 'the click-through fails on errors the boundary catches');

  // 7. When something does crash, the error screen can show the message, so a
  // screenshot from a phone says what broke.
  const boundary = read('src/components/ErrorBoundary.tsx');
  assert.match(boundary, /Show details/);
  assert.match(boundary, /this\.state\.error\.message/);

  console.log('realtime channel tests passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
