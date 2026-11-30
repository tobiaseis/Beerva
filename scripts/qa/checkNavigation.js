// Click-through check for the redesigned navigation, run against the built PWA
// with the same fixture backend as captureScreens.js. Fails loudly if a tab,
// an old URL, Settings, the push hint redirect or the live Log tab breaks.
//
// Usage: npm run build:web && node scripts/qa/checkNavigation.js
// Needs Playwright with Chromium. No request reaches the real Supabase project.

const assert = require('node:assert/strict');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { ME, profiles, rpc, tables } = require('./fixtures');

let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  console.error('Playwright is not installed. Run: npm i -D playwright && npx playwright install chromium');
  process.exit(1);
}

const root = path.resolve(__dirname, '..', '..');
const port = 4182;
const REF = 'yzrfihijpusvjypypnip';
const nowSec = Math.floor(Date.now() / 1000);
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const user = { id: ME, aud: 'authenticated', role: 'authenticated', email: 'qa@example.com', user_metadata: { username: 'tobi' }, app_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
const authSession = { access_token: `${b64({ alg: 'HS256' })}.${b64({ sub: ME, exp: nowSec + 86400 })}.sig`, refresh_token: 'qa', token_type: 'bearer', expires_in: 86400, expires_at: nowSec + 86400, user };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

const openContext = async (browser, { activeSessionStartedAt = null, isAdmin = false } = {}) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await context.addInitScript(([key, value, userId]) => {
    window.localStorage.setItem(key, value);
    window.localStorage.setItem(`beerva.pushReminder.seen.${userId}`, '1');
    window.localStorage.setItem('beerva.installPrompt.dismissedAt', String(Date.now()));
  }, [`sb-${REF}-auth-token`, JSON.stringify(authSession), ME]);
  await context.routeWebSocket(/.*/, (ws) => ws.close());
  await context.route('**/*', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.hostname === 'localhost') return route.continue();
    if (!url.hostname.endsWith('supabase.co')) return route.abort();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const json = (body) => route.fulfill({ status: 200, contentType: 'application/json', headers: { ...CORS, 'content-range': '0-0/*' }, body: JSON.stringify(body) });
    if (url.pathname.startsWith('/auth/v1/')) return json(url.pathname.includes('/user') ? user : authSession);
    const wantsObject = (request.headers().accept || '').includes('vnd.pgrst.object');
    const reply = (rows) => json(wantsObject ? (Array.isArray(rows) ? rows[0] || null : rows) : rows);
    if (url.pathname.startsWith('/rest/v1/rpc/')) {
      const name = url.pathname.slice('/rest/v1/rpc/'.length);
      return reply(rpc[name] ? rpc[name](request.postDataJSON ? request.postDataJSON() : null) : []);
    }
    const table = url.pathname.slice('/rest/v1/'.length);
    if (table === 'sessions' && url.searchParams.get('status') === 'eq.active') {
      return reply(activeSessionStartedAt ? [{ id: 'live-1', user_id: ME, pub_name: 'Kroen', status: 'active', started_at: activeSessionStartedAt, pub_crawl_id: null }] : []);
    }
    if (table === 'profiles' && (url.searchParams.get('select') || '').includes('is_admin')) {
      return reply([{ ...profiles[ME], is_admin: isAdmin }]);
    }
    if (request.method() !== 'GET' && request.method() !== 'HEAD') return route.fulfill({ status: 204, headers: CORS, body: '' });
    return reply(tables[table] ? tables[table](url.searchParams) : []);
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  return { context, page, errors };
};

const visible = async (page, text) => {
  const locator = page.getByText(text, { exact: true }).first();
  await locator.waitFor({ state: 'visible', timeout: 15000 });
  const box = await locator.boundingBox();
  return Boolean(box && box.height > 0 && box.y < 844);
};

(async () => {
  const server = spawn(process.execPath, [path.join(root, 'scripts', 'serve-dist.js')], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const browser = await chromium.launch();
  const base = `http://localhost:${port}`;
  const results = [];
  const ok = (name) => { results.push(name); console.log(`ok   ${name}`); };
  try {
    // 1. Tabs: labelled, in order, each opens its screen at its new URL.
    {
      const { context, page, errors } = await openContext(browser);
      await page.goto(`${base}/`);
      await page.getByRole('tab').first().waitFor({ timeout: 20000 });
      const labels = await page.getByRole('tab').allInnerTexts();
      assert.deepEqual(labels.map((label) => label.trim()), ['Home', 'Compete', 'Log', 'Mates', 'Me']);
      for (const label of ['Home', 'Compete', 'Log', 'Mates', 'Me']) {
        assert.ok(await visible(page, label), `${label} label is visible`);
        // A squashed label still has a box; require a full line of 11px text.
        const box = await page.getByRole('tab').getByText(label, { exact: true }).first().boundingBox();
        assert.ok(box && box.height >= 12, `${label} label is ${box && box.height}px tall, so it is clipped`);
      }
      ok('tab bar shows Home, Compete, Log, Mates, Me as visible labels');

      const expectations = [
        ['Compete', '/compete', 'Challenges'],
        ['Log', '/log', 'Where are you drinking?'],
        ['Mates', '/mates', 'Mates'],
        ['Me', '/me', 'tobi'],
        ['Home', '/', 'Beerva'],
      ];
      for (const [tab, expectedPath, marker] of expectations) {
        await page.getByRole('tab', { name: new RegExp(`^${tab}`) }).click();
        await page.getByText(marker, { exact: true }).first().waitFor({ timeout: 15000 });
        assert.equal(new URL(page.url()).pathname, expectedPath, `${tab} lives at ${expectedPath}`);
      }
      ok('each tab opens its screen at /, /compete, /log, /mates, /me');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // 2. Old URLs still open the right screens.
    {
      const { context, page, errors } = await openContext(browser);
      for (const [oldPath, marker] of [['/legends', 'Challenges'], ['/record', 'Where are you drinking?'], ['/people', 'Search users'], ['/profile', 'tobi']]) {
        await page.goto(`${base}${oldPath}`);
        if (marker === 'Search users') {
          await page.getByPlaceholder('Search users').waitFor({ timeout: 15000 });
        } else {
          await page.getByText(marker, { exact: true }).first().waitFor({ timeout: 15000 });
        }
      }
      ok('old URLs /legends, /record, /people, /profile still open their screens');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // 3. Compete opens on challenges; Pub Legends is one tap away.
    {
      const { context, page } = await openContext(browser);
      await page.goto(`${base}/compete`);
      await page.getByText('Julefrokost Season 2026').first().waitFor({ timeout: 15000 });
      await page.getByText('Pub Legends', { exact: true }).first().click();
      await page.getByText('Friends on Watch').first().waitFor({ timeout: 15000 });
      ok('Compete opens on challenges, and Pub Legends is one tap away');
      await context.close();
    }

    // 4. Settings from Me, with everything that moved there; admin only for admins.
    {
      const { context, page, errors } = await openContext(browser);
      await page.goto(`${base}/me`);
      await page.getByLabel('Settings', { exact: true }).click();
      await page.getByText('Notifications', { exact: true }).waitFor({ timeout: 15000 });
      assert.equal(new URL(page.url()).pathname, '/settings');
      assert.ok(await visible(page, 'Weekend reminders & weekly recap on'));
      assert.ok(await visible(page, 'Log out'));
      assert.equal(await page.getByText('Admin tools', { exact: true }).count(), 0, 'non-admins do not see admin tools');
      await page.getByLabel('Go back').click();
      await page.getByText('tobi', { exact: true }).first().waitFor({ timeout: 15000 });
      ok('Me → Settings shows notifications, weekend reminders and log out; back returns to Me');
      assert.deepEqual(errors, []);
      await context.close();

      const admin = await openContext(browser, { isAdmin: true });
      await admin.page.goto(`${base}/settings`);
      await admin.page.getByText('Admin tools', { exact: true }).waitFor({ timeout: 15000 });
      ok('admins see Admin tools in Settings');
      await admin.context.close();
    }

    // 5. Old push-reminder links to the hint on Me forward to Settings.
    {
      const { context, page } = await openContext(browser);
      await page.goto(`${base}/me?showPushReminderHint=true`);
      await page.waitForURL(/\/settings/, { timeout: 15000 });
      ok('a link to the push hint on Me forwards to Settings');
      await context.close();
    }

    // 6. The Log tab becomes a live timer while a night is running.
    {
      const startedAt = new Date(Date.now() - 84 * 60000 - 20000).toISOString();
      const { context, page } = await openContext(browser, { activeSessionStartedAt: startedAt });
      await page.goto(`${base}/`);
      await page.getByRole('tab', { name: /Live night, 1 hour 24 minutes/ }).waitFor({ timeout: 15000 });
      assert.ok(await visible(page, '1:24'), 'the live timer label is visible');
      ok('the Log tab shows a live 1:24 timer during a night out');
      await context.close();
    }
  } finally {
    await browser.close();
    server.kill();
  }
  console.log(`\nnavigation checks passed (${results.length})`);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
