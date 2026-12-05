// The service worker and its build step, run in Node against a fake Cache
// Storage and a fake server that answers missing files with index.html, the
// way Vercel serves this app. The browser flows are in scripts/qa/checkPwaUpdates.js.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { versionServiceWorker } = require('./versionServiceWorker');

const root = path.resolve(__dirname, '..');
const ORIGIN = 'https://beerva.test';
const template = fs.readFileSync(path.join(root, 'public', 'sw.js'), 'utf8');

const shellHtml = (scripts) => `<!DOCTYPE html><html><head><title>Beerva</title></head><body><div id="root"></div>${
  scripts.map((src) => `<script src="${src}" defer></script>`).join('')
}</body></html>`;

const RUNTIME = '/_expo/static/js/web/__expo-metro-runtime-11111111111111111111111111111111.js';
const ENTRY_A = '/_expo/static/js/web/index-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.js';
const ENTRY_B = '/_expo/static/js/web/index-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.js';
const LAZY = '/_expo/static/js/web/index-cccccccccccccccccccccccccccccccc.js';
const FONT = '/assets/node_modules/@expo-google-fonts/inter/400Regular/Inter_400Regular.dddddddddddddddddddddddddddddddd.ttf';
const IMAGE = '/assets/assets/logo.eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee.png';

// A build on disk, versioned by the real build step. Returns the deploy's files.
const build = ({ entry = ENTRY_A, extraFiles = {} } = {}) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beerva-sw-'));
  const files = {
    '/index.html': shellHtml([RUNTIME, entry]),
    [RUNTIME]: 'runtime();',
    [entry]: `app(${JSON.stringify(entry)});`,
    [LAZY]: 'lazy();',
    [FONT]: 'font-bytes',
    [IMAGE]: 'png-bytes',
    '/manifest.webmanifest': '{}',
    ...extraFiles,
  };
  for (const [file, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), body);
  }
  fs.writeFileSync(path.join(dir, 'sw.js'), template);
  const result = versionServiceWorker(dir);
  const sw = fs.readFileSync(path.join(dir, 'sw.js'), 'utf8');
  fs.rmSync(dir, { recursive: true, force: true });
  return { files, sw, ...result };
};

// --- Fakes -----------------------------------------------------------------

const typeOf = (url) => (url.endsWith('.js') ? 'application/javascript' : url.endsWith('.html') || url === '/' ? 'text/html; charset=utf-8' : 'application/octet-stream');
const keyOf = (request) => new URL(typeof request === 'string' ? request : request.url, ORIGIN).href;

const createCaches = () => {
  const stores = new Map();
  const log = [];
  const open = async (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const entries = stores.get(name);
    return {
      match: async (request) => entries.get(keyOf(request))?.clone(),
      put: async (request, response) => {
        log.push(`${name} ${new URL(keyOf(request)).pathname}`);
        entries.set(keyOf(request), response.clone());
      },
      add: async () => { throw new Error('cache.add is not used'); },
      delete: async (request) => entries.delete(keyOf(request)),
      keys: async () => [...entries.keys()].map((url) => ({ url })),
    };
  };
  return {
    stores,
    log,
    api: {
      open,
      keys: async () => [...stores.keys()],
      delete: async (name) => stores.delete(name),
      match: async (request) => {
        for (const entries of stores.values()) {
          const hit = entries.get(keyOf(request));
          if (hit) return hit.clone();
        }
        return undefined;
      },
    },
    paths: (name) => [...(stores.get(name)?.keys() || [])].map((url) => new URL(url).pathname).sort(),
  };
};

// The deployed site. Anything not deployed is answered with index.html.
const createServer = (files) => {
  const server = { files, requests: [], offline: false };
  server.fetch = async (request) => {
    const { pathname } = new URL(keyOf(request));
    server.requests.push(pathname);
    if (server.offline) throw new TypeError('Failed to fetch');
    const file = pathname === '/' ? '/index.html' : pathname;
    const body = server.files[file] ?? server.files['/index.html'];
    const type = server.files[file] !== undefined ? typeOf(file) : 'text/html; charset=utf-8';
    return new Response(body, { status: 200, headers: { 'Content-Type': type } });
  };
  return server;
};

const loadWorker = (sw, { caches, server }) => {
  const handlers = {};
  const worker = {
    skipWaitingCalls: 0,
    claimed: 0,
    handlers,
  };
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type, handler) => { handlers[type] = handler; },
    skipWaiting: async () => { worker.skipWaitingCalls += 1; },
    clients: { claim: async () => { worker.claimed += 1; }, matchAll: async () => [] },
    registration: { showNotification: async () => {} },
  };
  vm.runInNewContext(sw, {
    self, caches: caches.api, fetch: server.fetch, Request, Response, Headers, URL, console,
  });
  const extendable = () => {
    const waits = [];
    return { waits, waitUntil: (promise) => waits.push(promise) };
  };
  worker.install = async () => {
    const event = extendable();
    handlers.install(event);
    await Promise.all(event.waits);
  };
  worker.activate = async () => {
    const event = extendable();
    handlers.activate(event);
    await Promise.all(event.waits);
  };
  // Returns { response } when the worker answers, or { response: null } when
  // it leaves the request to the browser.
  worker.fetch = async (pathname, mode = 'no-cors') => {
    const event = extendable();
    let responded = null;
    event.request = { url: /^https?:/.test(pathname) ? pathname : `${ORIGIN}${pathname}`, method: 'GET', mode };
    event.respondWith = (promise) => { responded = promise; };
    handlers.fetch(event);
    const response = responded ? await responded : null;
    return { response, background: Promise.all(event.waits) };
  };
  return worker;
};

const cacheNameOf = (sw) => sw.match(/const CACHE_NAME = '([^']+)';/)[1];

// --- Build step --------------------------------------------------------------

const a = build();
assert.match(a.cacheName, /^beerva-shell-[0-9a-f]{16}$/, 'each build gets its own cache name');
assert.equal(cacheNameOf(a.sw), a.cacheName);
assert.deepEqual(a.assets, [FONT, RUNTIME, ENTRY_A, LAZY].sort(), 'the version is every script and font of the build, and no images');
assert.match(a.sw, new RegExp(`const VERSION_ASSETS = ${JSON.stringify(a.assets).replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')};`), 'the asset list is written into sw.js');
assert.equal(build().cacheName, a.cacheName, 'the same build gets the same cache name, so an unchanged deploy is not an update');
const b = build({ entry: ENTRY_B });
assert.notEqual(b.cacheName, a.cacheName, 'a changed build gets a new cache name');
assert.notEqual(build({ extraFiles: { '/beerva-icon-192.png': 'new icon' } }).cacheName, a.cacheName, 'any changed file makes a new version');

{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beerva-sw-'));
  fs.writeFileSync(path.join(dir, 'index.html'), shellHtml([ENTRY_A]));
  fs.writeFileSync(path.join(dir, 'sw.js'), template);
  assert.throws(() => versionServiceWorker(dir), /index\.html loads .*index-aaaa.*not in the build/, 'a build whose page loads a missing script fails');
  fs.rmSync(dir, { recursive: true, force: true });
}
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beerva-sw-'));
  fs.writeFileSync(path.join(dir, 'index.html'), shellHtml([]));
  fs.writeFileSync(path.join(dir, 'sw.js'), '// a service worker without the build placeholders\n');
  assert.throws(() => versionServiceWorker(dir), /CACHE_NAME/, 'a sw.js the build cannot version fails the build instead of shipping a worker that never updates');
  fs.rmSync(dir, { recursive: true, force: true });
}

const run = async () => {
  // --- Install -----------------------------------------------------------------
  {
    const caches = createCaches();
    const worker = loadWorker(a.sw, { caches, server: createServer(a.files) });
    await worker.install();
    assert.deepEqual(caches.paths(a.cacheName), ['/', '/manifest.webmanifest', ...a.assets].sort(), 'install caches the page with every script and font of its build (and the manifest)');
    const shellPut = caches.log.indexOf(`${a.cacheName} /`);
    assert.ok(a.assets.every((asset) => caches.log.indexOf(`${a.cacheName} ${asset}`) < shellPut), 'the page is cached after everything it needs');
    assert.equal(worker.skipWaitingCalls, 0, 'an update waits for the user (or for the app to be closed) instead of taking over a running app');
  }

  {
    // sw.js for build A, but the site has moved on to build B.
    const caches = createCaches();
    const worker = loadWorker(a.sw, { caches, server: createServer(b.files) });
    await assert.rejects(worker.install(), /different build/, 'install fails when the deployed page is from another build');
    assert.deepEqual([...caches.stores.keys()], [], 'a failed install leaves no half-filled cache behind');
  }

  {
    const caches = createCaches();
    const files = { ...a.files };
    delete files[ENTRY_A];
    const worker = loadWorker(a.sw, { caches, server: createServer(files) });
    await assert.rejects(worker.install(), /not part of the deployed build/, 'install fails when a script is gone from the server (answered with HTML)');
    assert.deepEqual([...caches.stores.keys()], [], 'and caches nothing');
  }

  {
    const caches = createCaches();
    const server = createServer(b.files);
    const old = await caches.api.open(a.cacheName);
    await old.put(RUNTIME, new Response('runtime();', { headers: { 'Content-Type': 'application/javascript' } }));
    await old.put(FONT, new Response('font-bytes'));
    const worker = loadWorker(b.sw, { caches, server });
    await worker.install();
    assert.ok(!server.requests.includes(RUNTIME) && !server.requests.includes(FONT), 'unchanged files are copied from the previous version instead of downloaded again');
    assert.ok(server.requests.includes(ENTRY_B), 'changed files are downloaded');
  }

  {
    const caches = createCaches();
    await caches.api.open('beerva-cache-1700000000000');
    const worker = loadWorker(a.sw, { caches, server: createServer(a.files) });
    await worker.install();
    assert.equal(worker.skipWaitingCalls, 1, 'replacing the old service worker (the one that could show a blank screen) happens right away, once');
  }

  {
    const caches = createCaches();
    const server = createServer(a.files);
    const worker = loadWorker(template, { caches, server });
    await worker.install();
    assert.equal(caches.paths('beerva-shell-dev').includes('/'), false, 'unbuilt (expo start), the page is never cached');
    const { response } = await worker.fetch('/', 'navigate');
    assert.equal(await response.text(), a.files['/index.html'], 'unbuilt, the page comes from the dev server');
  }

  // --- Navigation ----------------------------------------------------------------
  {
    const caches = createCaches();
    const server = createServer(a.files);
    const worker = loadWorker(a.sw, { caches, server });
    await worker.install();
    await worker.activate();

    server.files = b.files; // a new deploy
    server.requests.length = 0;
    const { response, background } = await worker.fetch('/?tab=record', 'navigate');
    await background;
    assert.equal(await response.text(), a.files['/index.html'], 'the app opens the version it has cached');
    const cached = await (await caches.api.open(a.cacheName)).match('/');
    assert.equal(await cached.text(), a.files['/index.html'], 'opening the app never overwrites the cached page with a newer one whose scripts are not cached');
    assert.deepEqual(server.requests, [], 'starting from the cache needs no network');

    const entry = await worker.fetch(ENTRY_A);
    assert.equal(entry.response.status, 200, 'the cached page\'s scripts come from the same cache, even after the server dropped them');

    const confirmed = await worker.fetch('/auth-confirmed.html', 'navigate');
    assert.equal(confirmed.response, null, 'real pages such as the email confirmation are left to the network');
  }

  {
    const caches = createCaches();
    const server = createServer(a.files);
    const worker = loadWorker(a.sw, { caches, server });
    await worker.install();
    await caches.api.delete(a.cacheName); // e.g. cleared by the startup watchdog
    const { response, background } = await worker.fetch('/', 'navigate');
    assert.equal(await response.text(), a.files['/index.html'], 'without a cached page, the network page is used');
    await background;
    assert.deepEqual(caches.paths(a.cacheName), ['/', ...a.assets].sort(), 'and the version is cached again in the background');
    assert.equal(server.requests.includes('/'), true);
  }

  {
    const caches = createCaches();
    const server = createServer(a.files);
    const worker = loadWorker(a.sw, { caches, server });
    server.offline = true;
    const { response } = await worker.fetch('/', 'navigate');
    assert.equal(response.status, 503, 'offline with nothing cached gives an error page, not a crash');
  }

  // --- MediaPipe for chug timing -------------------------------------------------
  {
    const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
    const caches = createCaches();
    const server = createServer({ ...a.files, '/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task': 'face model' });
    const worker = loadWorker(a.sw, { caches, server });
    await worker.install();
    await worker.activate();

    const first = await worker.fetch(MODEL, 'cors');
    await first.background;
    assert.equal(await first.response.text(), 'face model', 'a MediaPipe file comes from the network the first time');
    server.offline = true;
    const again = await worker.fetch(MODEL, 'cors');
    assert.equal(await again.response.text(), 'face model', 'and from the cache after that, even offline');
    const elsewhere = await worker.fetch('https://example.com/script.js');
    assert.equal(elsewhere.response, null, 'other sites are left to the browser');

    server.offline = false;
    const next = loadWorker(b.sw, { caches, server: createServer(b.files) });
    await next.install();
    await next.activate();
    assert.ok([...caches.stores.keys()].includes('beerva-mediapipe-v1'), 'an app update keeps the MediaPipe files');
    assert.ok(!caches.stores.has(a.cacheName), 'while the old app version is removed');
  }

  // --- Activate ----------------------------------------------------------------
  {
    const caches = createCaches();
    await caches.api.open('beerva-cache-1700000000000');
    await caches.api.open('beerva-shell-0000000000000000');
    const worker = loadWorker(a.sw, { caches, server: createServer(a.files) });
    await worker.install();
    await worker.activate();
    assert.deepEqual([...caches.stores.keys()], [a.cacheName], 'activating removes older versions');
    assert.equal(worker.claimed, 1);
  }

  console.log('service worker checks passed');
};

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
