// Browser checks for how the installed PWA starts and updates across deploys,
// and for startup when the Supabase token refresh is slow.
//
// Each "deploy" is a copy of dist with its own entry bundle name and its own
// service worker version, served the way Vercel serves this app: a file that
// is no longer deployed is answered with index.html (vercel.json rewrites
// everything to /). Each user is a Chromium profile on disk, so the service
// worker and its caches survive closing the app, as on a phone.
//
// Usage: npm run build:web && node scripts/qa/checkPwaUpdates.js
// Needs Playwright with Chromium. No request reaches the real Supabase project.

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { versionServiceWorker } = require('../versionServiceWorker');
const { ME, rpc, tables } = require('./fixtures');
const { acceptRealtime } = require('./fakeRealtime');

let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  console.error('Playwright is not installed. Run: npm i -D playwright && npx playwright install chromium');
  process.exit(1);
}

const root = path.resolve(__dirname, '..', '..');
const dist = path.join(root, 'dist');
const port = 4183;
const BASE = `http://localhost:${port}`;
const REF = 'yzrfihijpusvjypypnip';
const LOGIN = 'input[placeholder="Email"]';
const SIGNED_IN = '[aria-label="Me: your profile"]';
const RECOVERY = '#beerva-boot-recovery';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

if (!fs.existsSync(path.join(dist, 'index.html'))) {
  console.error('dist/ is missing. Run: npm run build:web');
  process.exit(1);
}

const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'beerva-pwa-updates-'));
let profileCount = 0;
const newProfile = () => path.join(workDir, `profile-${(profileCount += 1)}`);

// --- Deploys ---------------------------------------------------------------

const entryScriptOf = (html) => {
  const sources = [...html.matchAll(/<script src="([^"]+)"/g)].map((match) => match[1]);
  return sources[sources.length - 1];
};

// A copy of dist whose entry bundle has new contents, and so a new name, like
// a real deploy of a code change.
const makeDeploy = (name, { withoutEntryBundle = false } = {}) => {
  const dir = path.join(workDir, `deploy-${name}`);
  fs.cpSync(dist, dir, { recursive: true });
  fs.copyFileSync(path.join(root, 'public', 'sw.js'), path.join(dir, 'sw.js'));
  const htmlPath = path.join(dir, 'index.html');
  const html = fs.readFileSync(htmlPath, 'utf8');
  const entry = entryScriptOf(html);
  const code = `${fs.readFileSync(path.join(dir, entry), 'utf8')}\n// deploy ${name}\n`;
  const renamed = entry.replace(/[0-9a-f]{32}\.js$/, `${crypto.createHash('md5').update(code).digest('hex')}.js`);
  fs.rmSync(path.join(dir, entry));
  fs.writeFileSync(path.join(dir, renamed), code);
  fs.writeFileSync(htmlPath, html.replace(entry, renamed));
  versionServiceWorker(dir);
  // A broken deploy: the page loads a bundle the server does not have.
  if (withoutEntryBundle) fs.rmSync(path.join(dir, renamed));
  return { name, dir, entry: renamed };
};

let live = null;
const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
};

const server = http.createServer((request, response) => {
  const url = new URL(request.url, BASE);
  let file = path.join(live.dir, path.normalize(decodeURIComponent(url.pathname)));
  if (!file.startsWith(live.dir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    file = path.join(live.dir, 'index.html');
  }
  const headers = { 'Content-Type': contentTypes[path.extname(file)] || 'application/octet-stream' };
  if (url.pathname === '/sw.js') headers['Cache-Control'] = 'no-cache, no-store, must-revalidate';
  else if (file.endsWith('index.html')) headers['Cache-Control'] = 'no-cache';
  else headers['Cache-Control'] = 'public, max-age=0, must-revalidate';
  response.writeHead(200, headers);
  fs.createReadStream(file).pipe(response);
});

// --- Opening the app ---------------------------------------------------------

const quietPrompts = (context) => context.addInitScript(() => {
  window.localStorage.setItem('beerva.installPrompt.dismissedAt', String(Date.now()));
});

// Opens the app in a user's profile. Closing the context is closing the app;
// the service worker and its caches stay on disk.
const openApp = async (profile) => {
  const context = await chromium.launchPersistentContext(profile, { headless: true, viewport: { width: 390, height: 844 } });
  await quietPrompts(context);
  const supabaseRequests = [];
  await context.route(/supabase\.co/, (route) => {
    supabaseRequests.push(route.request().url());
    return route.abort();
  });
  const page = context.pages()[0] || await context.newPage();
  const run = { context, page, loads: 0, scripts: [], supabaseRequests };
  page.on('domcontentloaded', () => { run.loads += 1; });
  page.on('response', (response) => {
    const { pathname } = new URL(response.url());
    if (pathname.startsWith('/_expo/static/js/')) run.scripts.push({ pathname, status: response.status() });
  });
  await page.goto(`${BASE}/`, { waitUntil: 'commit' });
  return run;
};

const waitUntil = async (condition, timeout, message) => {
  const started = Date.now();
  while (!(await condition())) {
    if (Date.now() - started > timeout) throw new Error(message);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
};

const screenOf = (page) => page.evaluate(() => {
  const rootElement = document.getElementById('root');
  if (!rootElement || !rootElement.children.length) return 'blank screen';
  if (document.querySelector('input[placeholder="Email"]')) return 'login screen';
  if (document.querySelector('[aria-label="Me: your profile"]')) return 'app';
  if (document.querySelector('[role="progressbar"]')) return 'loading spinner';
  return 'splash';
}).catch(() => 'navigating');

const waitForLogin = async (run, timeout = 20000) => {
  try {
    await run.page.waitForSelector(LOGIN, { timeout });
  } catch {
    const failed = run.scripts.filter((script) => script.status !== 200).map((script) => `${script.status} ${script.pathname}`);
    throw new Error(`the app did not start: ${await screenOf(run.page)} after ${timeout / 1000}s${failed.length ? `; failed scripts: ${failed.join(', ')}` : ''}`);
  }
};

// Installed, active and controlling the page.
const waitForServiceWorker = (run) => run.page.evaluate(async () => {
  await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) {
    await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
  }
});

const hasWaitingUpdate = (run) => run.page.evaluate(async () => {
  const registration = await navigator.serviceWorker.getRegistration();
  return Boolean(registration && registration.waiting);
}).catch(() => false);

const ran = (run, deploy) => run.scripts.some((script) => script.pathname.endsWith(deploy.entry) && script.status === 200);
const assertNoFailedScripts = (run, from = 0) => {
  const failed = run.scripts.slice(from).filter((script) => script.status !== 200);
  assert.deepEqual(failed, [], 'every startup script loads');
};
const updateBanner = (page) => page.getByText('Update Available', { exact: true });

// --- Signed-in startup -------------------------------------------------------

const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const nowSec = () => Math.floor(Date.now() / 1000);
const user = { id: ME, aud: 'authenticated', role: 'authenticated', email: 'qa@example.com', user_metadata: { username: 'tobi' }, app_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
const sessionExpiringAt = (expiresAt, refreshToken) => ({
  access_token: `${b64({ alg: 'HS256' })}.${b64({ sub: ME, exp: expiresAt })}.sig`,
  refresh_token: refreshToken,
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: expiresAt,
  user,
});

// A signed-in user whose access token expired an hour ago, so startup has to
// refresh it. `answerRefresh` decides what the token endpoint does.
const openSignedIn = async (browser, answerRefresh) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await quietPrompts(context);
  await context.addInitScript(([key, value, userId]) => {
    if (window.sessionStorage.getItem('qa-seeded')) return;
    window.sessionStorage.setItem('qa-seeded', '1');
    window.localStorage.setItem(key, value);
    window.localStorage.setItem(`beerva.pushReminder.seen.${userId}`, '1');
  }, [`sb-${REF}-auth-token`, JSON.stringify(sessionExpiringAt(nowSec() - 3600, 'qa-refresh')), ME]);
  await context.routeWebSocket(/.*/, (ws) => acceptRealtime(ws, []));
  const refreshRequests = [];
  await context.route('**/*', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.hostname === 'localhost') return route.continue();
    if (!url.hostname.endsWith('supabase.co')) return route.abort();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { ...CORS, 'content-range': '0-0/*' }, body: JSON.stringify(body) });
    if (url.pathname === '/auth/v1/token') {
      refreshRequests.push(Date.now());
      return answerRefresh(route, json);
    }
    if (url.pathname.startsWith('/auth/v1/')) return json(user);
    const wantsObject = (request.headers().accept || '').includes('vnd.pgrst.object');
    const reply = (rows) => json(wantsObject ? (Array.isArray(rows) ? rows[0] || null : rows) : rows);
    if (url.pathname.startsWith('/rest/v1/rpc/')) {
      const name = url.pathname.slice('/rest/v1/rpc/'.length);
      return reply(rpc[name] ? rpc[name](request.postDataJSON ? request.postDataJSON() : null) : []);
    }
    if (request.method() !== 'GET' && request.method() !== 'HEAD') return route.fulfill({ status: 204, headers: CORS, body: '' });
    const table = url.pathname.slice('/rest/v1/'.length);
    return reply(tables[table] ? tables[table](url.searchParams) : []);
  });
  const page = await context.newPage();
  await page.goto(`${BASE}/`, { waitUntil: 'commit' });
  return { context, page, refreshRequests };
};

// --- Checks ------------------------------------------------------------------

const results = [];
const check = async (name, flow) => {
  const started = Date.now();
  try {
    await flow();
    results.push({ name, ok: true });
    console.log(`ok   ${name} (${((Date.now() - started) / 1000).toFixed(0)}s)`);
  } catch (error) {
    results.push({ name, ok: false });
    console.log(`FAIL ${name}\n     ${error.message.split('\n')[0]}`);
  }
};

(async () => {
  await new Promise((resolve) => server.listen(port, resolve));
  const A = makeDeploy('a');
  const B = makeDeploy('b');
  const C = makeDeploy('c');
  const broken = makeDeploy('broken', { withoutEntryBundle: true });
  const browser = await chromium.launch();

  try {
    await check('opened once, then a deploy: the app still starts, offers the update, and Refresh applies it', async () => {
      const profile = newProfile();
      live = A;
      let run = await openApp(profile);
      await waitForLogin(run);
      await waitForServiceWorker(run);
      await run.context.close();

      live = B;
      run = await openApp(profile);
      await waitForLogin(run);
      await updateBanner(run.page).waitFor({ timeout: 20000 });
      assert.equal(run.loads, 1, 'the app does not reload itself while starting');
      assertNoFailedScripts(run);
      assert.ok(ran(run, A), 'the version on the phone keeps running until the user updates');
      assert.deepEqual(run.supabaseRequests.filter((url) => !url.includes('/realtime/')), [], 'signed out, startup needs no Supabase request');

      await run.page.getByText('Refresh', { exact: true }).click();
      await waitUntil(() => run.loads === 2, 10000, 'Refresh did not reload into the new version');
      await waitForLogin(run);
      assert.ok(ran(run, B), 'after Refresh the new version runs');
      await run.context.close();

      run = await openApp(profile);
      await waitForLogin(run);
      assert.ok(ran(run, B), 'the next open starts the new version');
      await run.page.waitForTimeout(3000);
      assert.equal(await updateBanner(run.page).count(), 0, 'no update banner once up to date');
      assert.equal(run.loads, 1);
      await run.context.close();
    });

    await check('two deploys between opens: the app starts every time, without a blank screen or a reload', async () => {
      const profile = newProfile();
      live = A;
      let run = await openApp(profile);
      await waitForLogin(run);
      await waitForServiceWorker(run);
      await run.context.close();

      live = B;
      run = await openApp(profile);
      await waitForLogin(run);
      // Opened briefly: B is downloaded in the background, then the app is closed.
      await waitUntil(() => hasWaitingUpdate(run), 20000, 'the new version was not downloaded in the background');
      await run.context.close();

      live = C;
      run = await openApp(profile);
      await waitForLogin(run);
      assertNoFailedScripts(run);
      assert.ok(ran(run, B), 'the downloaded version starts (the app was closed, so it can switch)');
      await run.page.waitForTimeout(3000);
      assert.equal(run.loads, 1, 'no reload while starting');
      await waitUntil(() => hasWaitingUpdate(run), 20000, 'the newest version was not downloaded in the background');
      await run.context.close();

      run = await openApp(profile);
      await waitForLogin(run);
      assertNoFailedScripts(run);
      assert.ok(ran(run, C), 'the newest version starts on the next open');
      await run.context.close();
    });

    await check('a startup file missing from the cache and the server: one automatic repair, then a Reload button, never a loop', async () => {
      const profile = newProfile();
      live = A;
      let run = await openApp(profile);
      await waitForLogin(run);
      await waitForServiceWorker(run);
      // The cached entry bundle is lost (as if the phone evicted it) and the
      // server no longer has it either.
      await run.page.evaluate(async (entry) => {
        for (const name of await caches.keys()) {
          const cache = await caches.open(name);
          await cache.delete(entry);
        }
      }, A.entry);
      await run.context.close();

      live = broken;
      run = await openApp(profile);
      await run.page.waitForSelector(RECOVERY, { timeout: 30000 });
      assert.equal(run.loads, 2, 'exactly one automatic repair reload');
      await run.page.waitForTimeout(5000);
      assert.equal(run.loads, 2, 'no reload loop');

      live = C;
      const afterRepair = run.scripts.length;
      await run.page.locator(RECOVERY).getByText('Reload', { exact: true }).click();
      await waitForLogin(run);
      assertNoFailedScripts(run, afterRepair);
      await run.context.close();
    });

    await check('first visit to a deploy whose entry bundle is missing: one automatic repair, then a Reload button', async () => {
      live = broken;
      const run = await openApp(newProfile());
      await run.page.waitForSelector(RECOVERY, { timeout: 30000 });
      await run.page.waitForTimeout(5000);
      assert.equal(run.loads, 2, 'exactly one automatic repair reload, no loop');
      live = A;
      await run.page.locator(RECOVERY).getByText('Reload', { exact: true }).click();
      await waitForLogin(run);
      await run.context.close();
    });

    await check('signed in, token expired, refresh never answers: the app shows, never the login screen, and the refresh is retried', async () => {
      live = A;
      const { context, page, refreshRequests } = await openSignedIn(browser, () => {});
      await page.waitForSelector(SIGNED_IN, { timeout: 10000 }).catch(async () => {
        throw new Error(`no app after 10s: ${await screenOf(page)}`);
      });
      const until = Date.now() + 25000;
      while (Date.now() < until) {
        assert.equal(await page.locator(LOGIN).count(), 0, 'the login screen never shows while still signed in');
        await page.waitForTimeout(500);
      }
      assert.ok(refreshRequests.length >= 2, `a stalled refresh times out and is retried (saw ${refreshRequests.length} request)`);
      await context.close();
    });

    await check('signed in, token expired, refresh takes 8s: the app shows without waiting for it', async () => {
      live = A;
      const { context, page } = await openSignedIn(browser, async (route, json) => {
        await new Promise((resolve) => setTimeout(resolve, 8000));
        return json(sessionExpiringAt(nowSec() + 3600, 'qa-refresh-2')).catch(() => {});
      });
      const started = Date.now();
      await page.waitForSelector(SIGNED_IN, { timeout: 10000 });
      assert.ok(Date.now() - started < 6000, `the app showed after ${Date.now() - started}ms, it waited for the refresh`);
      await context.close();
    });

    await check('signed in, refresh token revoked: the user is signed out', async () => {
      live = A;
      const { context, page } = await openSignedIn(browser, (route, json) => json({ code: 400, error_code: 'refresh_token_already_used', msg: 'Invalid Refresh Token: Already Used' }, 400));
      await page.waitForSelector(LOGIN, { timeout: 15000 });
      await context.close();
    });
  } finally {
    await browser.close();
    server.close();
    fs.rmSync(workDir, { recursive: true, force: true });
  }

  const failed = results.filter((result) => !result.ok);
  console.log(`\n${results.length - failed.length}/${results.length} PWA update checks passed`);
  if (failed.length) process.exit(1);
})().catch((error) => {
  console.error(error);
  fs.rmSync(workDir, { recursive: true, force: true });
  process.exit(1);
});
