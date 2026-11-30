// Screenshot harness for design work. Serves the built PWA (`npm run build:web`),
// answers every Supabase request with fixture data from ./fixtures.js, and
// captures a fixed list of screens at phone sizes.
//
// Usage:
//   npm run build:web
//   node scripts/qa/captureScreens.js --out <dir> [--extra settings]
//
// Needs Playwright with Chromium (`npm i -D playwright && npx playwright install chromium`).
// No request ever reaches the real Supabase project: supabase.co is answered
// locally and every other non-localhost request is aborted.

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { ME, profiles, feedSessions, challenge, rpc, tables } = require('./fixtures');
const { acceptRealtime } = require('./fakeRealtime');

let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  console.error('Playwright is not installed. Run: npm i -D playwright && npx playwright install chromium');
  process.exit(1);
}

const args = process.argv.slice(2);
const argValue = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : null;
};
const outDir = path.resolve(argValue('--out') || path.join(require('node:os').tmpdir(), 'beerva-screens'));
const extras = new Set((argValue('--extra') || '').split(',').filter(Boolean));
const port = Number(argValue('--port') || 4180);
const root = path.resolve(__dirname, '..', '..');

const REF = 'yzrfihijpusvjypypnip';
const nowSec = Math.floor(Date.now() / 1000);
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const user = { id: ME, aud: 'authenticated', role: 'authenticated', email: 'qa@example.com', user_metadata: { username: 'tobi' }, app_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
const authSession = { access_token: `${b64({ alg: 'HS256' })}.${b64({ sub: ME, exp: nowSec + 86400 })}.sig`, refresh_token: 'qa', token_type: 'bearer', expires_in: 86400, expires_at: nowSec + 86400, user };

const screens = [
  { name: 'home', path: '/' },
  { name: 'compete', path: '/legends' },
  { name: 'log', path: '/record' },
  { name: 'mates', path: '/people' },
  { name: 'me', path: '/profile', fullPage: true },
  { name: 'notifications', path: '/notifications' },
  { name: 'post-detail', path: `/posts/session/${feedSessions[0].id}` },
  { name: 'challenge', path: `/challenges/${challenge.slug}` },
  { name: 'recap', path: '/recap/2026-11-23' },
  { name: 'user-profile', path: `/users/${Object.keys(profiles)[1]}` },
];
if (extras.has('settings')) screens.push({ name: 'settings', path: '/settings' });
const viewports = [{ label: '390', width: 390, height: 844 }, { label: '360', width: 360, height: 780 }];

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const json = (route, body) => route.fulfill({ status: 200, contentType: 'application/json', headers: { ...CORS, 'content-range': '0-0/*' }, body: JSON.stringify(body) });

const handleSupabase = (route) => {
  const request = route.request();
  const url = new URL(request.url());
  if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
  if (url.pathname.startsWith('/auth/v1/')) return json(route, url.pathname.includes('/user') ? user : authSession);
  const wantsObject = (request.headers().accept || '').includes('vnd.pgrst.object');
  const reply = (rows) => json(route, wantsObject ? (Array.isArray(rows) ? rows[0] || null : rows) : rows);
  if (url.pathname.startsWith('/rest/v1/rpc/')) {
    const name = url.pathname.slice('/rest/v1/rpc/'.length);
    const body = request.postDataJSON ? request.postDataJSON() : null;
    return reply(rpc[name] ? rpc[name](body) : []);
  }
  const table = url.pathname.slice('/rest/v1/'.length);
  if (request.method() !== 'GET' && request.method() !== 'HEAD') return route.fulfill({ status: 204, headers: CORS, body: '' });
  return reply(tables[table] ? tables[table](url.searchParams) : []);
};

const waitForServer = async () => {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const response = await fetch(`http://localhost:${port}/`, { headers: { accept: 'text/html' } });
      if (response.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error('serve-dist did not start');
};

(async () => {
  if (!fs.existsSync(path.join(root, 'dist', 'index.html'))) {
    console.error('No dist/ build found. Run: npm run build:web');
    process.exit(1);
  }
  fs.mkdirSync(outDir, { recursive: true });
  const server = spawn(process.execPath, [path.join(root, 'scripts', 'serve-dist.js')], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
  const browser = await chromium.launch();
  const failures = [];
  try {
    await waitForServer();
    for (const viewport of viewports) {
      const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, deviceScaleFactor: 2, serviceWorkers: 'block' });
      await context.addInitScript(([key, value, userId]) => {
        window.localStorage.setItem(key, value);
        window.localStorage.setItem(`beerva.pushReminder.seen.${userId}`, '1');
        window.localStorage.setItem('beerva.installPrompt.dismissedAt', String(Date.now()));
      }, [`sb-${REF}-auth-token`, JSON.stringify(authSession), ME]);
      await context.routeWebSocket(/.*/, (ws) => acceptRealtime(ws));
      await context.route('**/*', (route) => {
        const url = new URL(route.request().url());
        if (url.hostname === 'localhost') return route.continue();
        if (url.hostname.endsWith('supabase.co')) return handleSupabase(route);
        return route.abort();
      });
      const page = await context.newPage();
      page.on('pageerror', (error) => failures.push(`${viewport.label} ${page.url()}: ${error.message}`));
      for (const screen of screens) {
        await page.goto(`http://localhost:${port}${screen.path}`);
        await page.waitForTimeout(2200);
        const file = path.join(outDir, `${screen.name}-${viewport.label}.png`);
        await page.screenshot({ path: file, fullPage: Boolean(screen.fullPage) });
        console.log(`captured ${path.relative(process.cwd(), file)}`);
      }
      await context.close();
    }
  } finally {
    await browser.close();
    server.kill();
  }
  if (failures.length) {
    console.error('page errors:\n  ' + failures.join('\n  '));
    process.exit(1);
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
