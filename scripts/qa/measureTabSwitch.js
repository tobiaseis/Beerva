// Times how long each main tab takes to show its content after a tap, on the
// built PWA, with every Supabase request answered by the QA fixtures after a
// phone-like network delay and the CPU slowed down like a mid-range phone.
// Each tab is opened twice: the first visit mounts the screen, the second is
// a return to a screen that is already loaded.
//
// Usage: npm run build:web && node scripts/qa/measureTabSwitch.js
// Options (env): LATENCY_MS (default 250), CPU_RATE (default 4), RUNS (default 3),
//                PORT (default 4184).
// No request reaches the real Supabase project.

const path = require('node:path');
const { spawn } = require('node:child_process');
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
const latencyMs = Number(process.env.LATENCY_MS || 250);
const cpuRate = Number(process.env.CPU_RATE || 4);
const runs = Number(process.env.RUNS || 3);
const port = Number(process.env.PORT || 4184);

const REF = 'yzrfihijpusvjypypnip';
const nowSec = Math.floor(Date.now() / 1000);
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const user = { id: ME, aud: 'authenticated', role: 'authenticated', email: 'qa@example.com', user_metadata: { username: 'tobi' }, app_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
const TOKEN_TTL = 60 * 86400;
const authSession = { access_token: `${b64({ alg: 'HS256' })}.${b64({ sub: ME, exp: nowSec + TOKEN_TTL })}.sig`, refresh_token: 'qa', token_type: 'bearer', expires_in: TOKEN_TTL, expires_at: nowSec + TOKEN_TTL, user };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

// Text that only shows once the tab has its data: before that each of these
// screens shows a spinner or skeleton in its place.
// Inactive tabs stay laid out under the active one (only faded out), so each
// marker must be text that no other tab shows.
const TABS = [
  ['Compete', 'Julefrokost Season 2026'],
  ['Log', 'Where are you drinking?'],
  ['Mates', 'Follows you'],
  ['Me', 'Joined January 2026'],
  ['Home', '3 drinks across 2 kinds'],
];

const openContext = async (browser) => {
  const requests = [];
  let inFlight = 0;
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await context.addInitScript(([key, value, userId]) => {
    window.localStorage.setItem(key, value);
    window.localStorage.setItem(`beerva.pushReminder.seen.${userId}`, '1');
    window.localStorage.setItem('beerva.installPrompt.dismissedAt', String(Date.now()));
  }, [`sb-${REF}-auth-token`, JSON.stringify(authSession), ME]);
  await context.routeWebSocket(/.*/, (ws) => acceptRealtime(ws, []));
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.hostname === 'localhost') return route.continue();
    if (!url.hostname.endsWith('supabase.co')) return route.abort();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    requests.push({ at: Date.now(), path: url.pathname });
    inFlight += 1;
    await new Promise((resolve) => setTimeout(resolve, latencyMs));
    inFlight -= 1;
    const json = (body) => route.fulfill({ status: 200, contentType: 'application/json', headers: { ...CORS, 'content-range': '0-0/*' }, body: JSON.stringify(body) });
    if (url.pathname.startsWith('/auth/v1/')) return json(url.pathname.includes('/user') ? user : authSession);
    const wantsObject = (request.headers().accept || '').includes('vnd.pgrst.object');
    const reply = (rows) => json(wantsObject ? (Array.isArray(rows) ? rows[0] || null : rows) : rows);
    if (url.pathname.startsWith('/rest/v1/rpc/')) {
      const name = url.pathname.slice('/rest/v1/rpc/'.length);
      const body = request.postDataJSON ? request.postDataJSON() : null;
      const handler = rpc[name];
      return reply(handler ? handler(body) : []);
    }
    const table = url.pathname.slice('/rest/v1/'.length);
    if (table === 'sessions' && url.searchParams.get('status') === 'eq.active') return reply([]);
    if (request.method() !== 'GET' && request.method() !== 'HEAD') {
      return route.fulfill({ status: 204, headers: CORS, body: '' });
    }
    return reply(tables[table] ? tables[table](url.searchParams) : []);
  });
  const page = await context.newPage();
  if (cpuRate > 1) {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuRate });
  }
  return { context, page, requests, inFlightCount: () => inFlight };
};

const waitForNetworkIdle = async (inFlightCount, quietMs = 600) => {
  let quietSince = Date.now();
  for (;;) {
    if (inFlightCount() > 0) quietSince = Date.now();
    if (Date.now() - quietSince >= quietMs) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
};

// Watches, frame by frame, for the marker to be on screen and reports the time
// from the tap (pointerdown on the tab) until then.
const armMarkerWatch = (page, marker) => page.evaluate((text) => {
  window.__tabTap = null;
  document.addEventListener('pointerdown', () => { window.__tabTap = performance.now(); }, { capture: true, once: true });
  window.__tabReady = new Promise((resolve) => {
    const faded = (el) => {
      for (let node = el; node; node = node.parentElement) {
        if (getComputedStyle(node).opacity === '0') return true;
      }
      return false;
    };
    const shown = () => Array.from(document.querySelectorAll('div, span')).some((el) => (
      el.childElementCount === 0 && el.textContent === text && el.getClientRects().length > 0 && !faded(el)
    ));
    const check = () => {
      if (window.__tabTap !== null && shown()) resolve(performance.now() - window.__tabTap);
      else requestAnimationFrame(check);
    };
    requestAnimationFrame(check);
  });
}, marker);

const measureRun = async (browser, base) => {
  const { context, page, requests, inFlightCount } = await openContext(browser);
  await page.goto(`${base}/`);
  await page.getByText('3 drinks across 2 kinds', { exact: true }).first().waitFor({ timeout: 60000 });
  await waitForNetworkIdle(inFlightCount, 1000);
  const results = [];
  for (const visit of ['first visit', 'return visit']) {
    for (const [tab, marker] of TABS) {
      await armMarkerWatch(page, marker);
      const before = requests.length;
      await page.getByRole('tab', { name: new RegExp(`^${tab}`) }).click();
      const ms = await page.evaluate(() => window.__tabReady);
      await waitForNetworkIdle(inFlightCount);
      results.push({ tab, visit, ms, requests: requests.length - before });
    }
  }
  await context.close();
  return results;
};

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

(async () => {
  const server = spawn(process.execPath, [path.join(root, 'scripts', 'serve-dist.js')], {
    env: { ...process.env, PORT: String(port) },
    cwd: root,
    stdio: 'ignore',
  });
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const browser = await chromium.launch();
  try {
    const all = [];
    for (let run = 0; run < runs; run += 1) all.push(await measureRun(browser, `http://localhost:${port}`));
    console.log(`Tab switch timing: ${latencyMs} ms per Supabase request, CPU ${cpuRate}x slower, median of ${runs} runs`);
    console.log('tab       visit          tap->content   requests');
    all[0].forEach((row, index) => {
      const ms = median(all.map((r) => r[index].ms));
      const reqs = median(all.map((r) => r[index].requests));
      console.log(`${row.tab.padEnd(9)} ${row.visit.padEnd(14)} ${`${Math.round(ms)} ms`.padStart(9)}   ${String(reqs).padStart(8)}`);
    });
  } finally {
    await browser.close();
    server.kill();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
