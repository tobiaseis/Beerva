// Click-through check for the redesigned navigation, run against the built PWA
// with the same fixture backend as captureScreens.js. Fails loudly if a tab,
// an old URL, Settings, the push hint redirect or the live Log tab breaks.
//
// Usage: npm run build:web && node scripts/qa/checkNavigation.js
// Needs Playwright with Chromium. No request reaches the real Supabase project.

const assert = require('node:assert/strict');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { ME, MADS, profiles, feedSessions, challenge, rpc, tables, activeSession, activeSessionBeers, LIVE_SESSION_ID, MATE, commentCheers, wrappedRow } = require('./fixtures');
const { acceptRealtime } = require('./fakeRealtime');
const fs = require('node:fs');
const os = require('node:os');
const { PNG } = require('pngjs');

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
// Valid for 60 days, so flows that move the clock forward stay signed in.
const TOKEN_TTL = 60 * 86400;
const authSession = { access_token: `${b64({ alg: 'HS256' })}.${b64({ sub: ME, exp: nowSec + TOKEN_TTL })}.sig`, refresh_token: 'qa', token_type: 'bearer', expires_in: TOKEN_TTL, expires_at: nowSec + TOKEN_TTL, user };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

const CRAWL_LIVE_ID = '50000000-0000-4000-8000-000000000001';
const crawlRow = (startedAt) => ({ id: CRAWL_LIVE_ID, user_id: ME, status: 'active', started_at: startedAt, ended_at: null, published_at: null, hangover_score: null, created_at: startedAt });

const boundaryErrors = [];

const openContext = async (browser, { activeSessionStartedAt = null, isAdmin = false, fixedTime = null, crawl = false, rpcOverrides = {}, missingRpcs = [], tableOverrides = {}, reducedMotion = false } = {}) => {
  // A function lets a flow start or end the night on the server mid-run.
  const liveStartedAt = () => (typeof activeSessionStartedAt === 'function' ? activeSessionStartedAt() : activeSessionStartedAt);
  const mutations = [];
  // Every read, as path and query, so a flow can check what was fetched.
  const reads = [];
  const written = new Map();
  // Comment cheers change per browser, so a second tap takes the cheer back
  // like the real server does.
  const commentCheerState = new Map(Object.entries(commentCheers).map(([id, state]) => [id, { ...state }]));
  const realtimeJoins = [];
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', reducedMotion: reducedMotion ? 'reduce' : 'no-preference' });
  await context.addInitScript(([key, value, userId]) => {
    window.localStorage.setItem(key, value);
    window.localStorage.setItem(`beerva.pushReminder.seen.${userId}`, '1');
    window.localStorage.setItem('beerva.installPrompt.dismissedAt', String(Date.now()));
  }, [`sb-${REF}-auth-token`, JSON.stringify(authSession), ME]);
  // Realtime joins are accepted, as the real server does, so channels go live
  // and a channel bug crashes here rather than only on phones.
  await context.routeWebSocket(/.*/, (ws) => acceptRealtime(ws, realtimeJoins));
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
      const body = request.postDataJSON ? request.postDataJSON() : null;
      // Every mate challenge change is recorded, so flows can check what was sent.
      if (/_mate_challenge$/.test(name) && !name.startsWith('get_')) mutations.push({ method: 'RPC', table: name, body });
      if (name === 'join_challenge') {
        mutations.push({ method: 'RPC', table: name, body });
        return route.fulfill({ status: 204, headers: CORS, body: '' });
      }
      if (name === 'convert_session_to_pub_crawl') {
        mutations.push({ method: 'RPC', table: name, body });
        return reply(crawlRow(new Date().toISOString()));
      }
      if (name === 'get_comment_cheers') {
        return reply((body?.comment_ids || [])
          .filter((id) => commentCheerState.has(id))
          .map((id) => ({ comment_id: id, cheers_count: commentCheerState.get(id).count, has_cheered: commentCheerState.get(id).cheered })));
      }
      if (name === 'toggle_comment_cheer') {
        mutations.push({ method: 'RPC', table: name, body });
        const current = commentCheerState.get(body?.target_comment_id) || { count: 0, cheered: false };
        const next = { count: current.count + (current.cheered ? -1 : 1), cheered: !current.cheered };
        commentCheerState.set(body?.target_comment_id, next);
        return reply({ cheered: next.cheered, cheers_count: next.count });
      }
      // A function that is not on the server yet answers as PostgREST does.
      if (missingRpcs.includes(name)) {
        return route.fulfill({ status: 404, contentType: 'application/json', headers: CORS, body: JSON.stringify({ code: 'PGRST202', message: `Could not find the function public.${name}`, details: null, hint: null }) });
      }
      const handler = rpcOverrides[name] || rpc[name];
      return reply(handler ? handler(body) : []);
    }
    const table = url.pathname.slice('/rest/v1/'.length);
    if (request.method() === 'GET') reads.push(`${table}${url.search}`);
    const overridden = request.method() === 'GET' && tableOverrides[table] ? tableOverrides[table](url.searchParams) : undefined;
    if (overridden) return reply(overridden);
    const activeStartedAt = liveStartedAt();
    if (table === 'sessions' && url.searchParams.get('status') === 'eq.active') {
      if (!activeStartedAt) return reply([]);
      const live = activeSession(activeStartedAt);
      return reply([crawl ? { ...live, pub_crawl_id: CRAWL_LIVE_ID, crawl_stop_order: 2, is_crawl_stop: true } : live]);
    }
    // A crawl in progress: stop 1 at Bodega is done, stop 2 is tonight's live session.
    if (table === 'pub_crawls' && url.searchParams.get('status') === 'eq.active') {
      return reply(crawl && activeStartedAt ? [crawlRow(activeStartedAt)] : []);
    }
    if (table === 'sessions' && (url.searchParams.get('pub_crawl_id') || '').includes(CRAWL_LIVE_ID)) {
      const startedAt = activeStartedAt || new Date().toISOString();
      return reply([
        { id: 'stop-1', pub_crawl_id: CRAWL_LIVE_ID, crawl_stop_order: 1, pub_id: 'pub-bodega', pub_name: 'Bodega', image_url: null, comment: null, started_at: startedAt, ended_at: startedAt, published_at: null, created_at: startedAt },
        { id: LIVE_SESSION_ID, pub_crawl_id: CRAWL_LIVE_ID, crawl_stop_order: 2, pub_id: null, pub_name: 'Kroen', image_url: null, comment: null, started_at: startedAt, ended_at: null, published_at: null, created_at: startedAt },
      ]);
    }
    if (activeStartedAt && table === 'session_beers' && url.searchParams.get('session_id') === `eq.${LIVE_SESSION_ID}` && request.method() === 'GET') {
      return reply(activeSessionBeers);
    }
    if (table === 'profiles' && (url.searchParams.get('select') || '').includes('is_admin')) {
      return reply([{ ...profiles[ME], is_admin: isAdmin }]);
    }
    if (request.method() !== 'GET' && request.method() !== 'HEAD') {
      // Writes are recorded so flows can check exactly what the app sent. When
      // the app asks for the written row back, echo it with an id.
      const body = request.postDataJSON ? request.postDataJSON() : null;
      mutations.push({ method: request.method(), table, params: url.search, body });
      if ((request.headers().prefer || '').includes('return=representation')) {
        // Like PostgREST: an update returns the whole stored row, not just the
        // changed fields.
        const row = Array.isArray(body) ? body[0] : body;
        const id = (url.searchParams.get('id') || '').replace(/^eq\./, '') || `qa-${table}-${mutations.length}`;
        const stored = written.get(id) || activeSessionBeers.find((beer) => beer.id === id) || {};
        const next = { ...stored, id, created_at: stored.created_at || new Date().toISOString(), ...row };
        written.set(id, next);
        return reply([next]);
      }
      return route.fulfill({ status: 204, headers: CORS, body: '' });
    }
    return reply(tables[table] ? tables[table](url.searchParams) : []);
  });
  const page = await context.newPage();
  // Home's context card depends on the day and hour, so move the clock when a
  // flow needs a particular one. It keeps ticking from there: a frozen clock
  // stalls the splash animation.
  if (fixedTime) await page.clock.setSystemTime(new Date(fixedTime));
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  // The error boundary catches render and effect errors, so they never reach
  // pageerror. React still logs them; count those as errors too, here and in
  // the run-wide check at the end.
  page.on('console', (message) => {
    if (message.type() !== 'error' || !/ErrorBoundary caught/.test(message.text())) return;
    const text = message.text().split('\n')[0];
    errors.push(text);
    boundaryErrors.push(text);
  });
  // Alerts (web uses window.alert) are recorded and dismissed, so a flow can
  // check that no pop-up appeared, or report the one that did.
  const dialogs = [];
  page.on('dialog', (dialog) => {
    dialogs.push(dialog.message());
    dialog.dismiss().catch(() => {});
  });
  return { context, page, errors, mutations, reads, dialogs, realtimeJoins };
};

const visible = async (page, text) => {
  const locator = page.getByText(text, { exact: true }).first();
  await locator.waitFor({ state: 'visible', timeout: 15000 });
  const box = await locator.boundingBox();
  return Boolean(box && box.height > 0 && box.y < 844);
};

const waitForMutation = async (mutations, table) => {
  for (let attempt = 0; attempt < 40 && !mutations.some((m) => m.table === table); attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  return mutations.find((m) => m.table === table);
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

    // 1b. Home and Mates back and forth. Both show who's out and listen for
    // changes over realtime. They once shared one channel name, and opening
    // Mates after Home threw and put up the error screen.
    {
      const { context, page, errors, realtimeJoins } = await openContext(browser);
      await page.goto(`${base}/`);
      await page.getByRole('tab').first().waitFor({ timeout: 20000 });
      for (let round = 0; round < 3; round += 1) {
        await page.getByRole('tab', { name: /^Mates/ }).click();
        await page.getByPlaceholder('Search users').waitFor({ timeout: 15000 });
        await page.getByRole('tab', { name: /^Home/ }).click();
        await page.getByText('Beerva', { exact: true }).first().waitFor({ timeout: 15000 });
      }
      await page.waitForTimeout(500);
      assert.equal(await page.getByText('Something went wrong', { exact: true }).count(), 0, 'no error screen');
      const liveMateChannels = new Set(realtimeJoins.filter((topic) => topic.includes('live-mate-sessions')));
      assert.ok(liveMateChannels.size >= 2, `Home and Mates each joined their own live mates channel: ${[...liveMateChannels].join(', ')}`);
      assert.deepEqual(errors, []);
      ok('switching between Home and Mates keeps both listening, with no error screen');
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

    // 7. Home: Out now strip opens a mate's live photos, and See all opens the list.
    {
      const { context, page, errors } = await openContext(browser, {
        rpcOverrides: {
          get_live_session_photos: () => [{ id: 'live-photo-1', session_id: '30000000-0000-4000-8000-000000000001', image_url: `${base}/apple-splash-1170-2532.png`, is_keeper: true, expires_at: null, created_at: new Date().toISOString() }],
        },
      });
      await page.goto(`${base}/`);
      await page.getByText('Out now', { exact: true }).waitFor({ timeout: 20000 });
      assert.equal(await page.getByLabel(/^Open live mates/).count(), 1, 'the header button is gone; only See all opens the list');
      await page.getByLabel('mads is out at Kroen. See their live photos').click();
      await page.getByText('Live preview', { exact: true }).waitFor({ timeout: 15000 });
      ok('tapping a face in Out now opens that mate\'s live photos');
      // A small line with their pints and time out sits under the name, right above the photo.
      const pints = page.getByText('2.1 true pints', { exact: true }).last();
      await pints.waitFor({ timeout: 10000 });
      const outFor = page.getByText(/^1h 1\dm out$/).last();
      const photo = page.locator('img[src*="apple-splash-1170-2532"]').first();
      await photo.waitFor({ timeout: 10000 });
      const eyebrowBox = await page.getByText('Live preview', { exact: true }).boundingBox();
      const pintsBox = await pints.boundingBox();
      const outBox = await outFor.boundingBox();
      const photoBox = await photo.boundingBox();
      assert.ok(pintsBox.y > eyebrowBox.y && pintsBox.y + pintsBox.height <= photoBox.y, `the stats sit above the photo: ${JSON.stringify({ pintsBox, photoBox })}`);
      assert.ok(Math.abs(outBox.y - pintsBox.y) < 3 && outBox.x > pintsBox.x, 'pints and time out share one line');
      assert.ok(pintsBox.height <= 20, `the stats are small: ${pintsBox.height}px`);
      ok('the live preview shows pints and time out in one small line above the photo');
      await page.keyboard.press('Escape');
      await page.goto(`${base}/`);
      await page.getByText('See all', { exact: true }).click();
      await page.getByText('Live mates', { exact: true }).waitFor({ timeout: 15000 });
      ok('See all opens the full live mates list');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // 8. Home: one context card at a time, chosen by the clock.
    {
      // Monday morning: last week's recap. Opening it hides it, and the challenge takes its place.
      const monday = await openContext(browser, { fixedTime: '2026-11-30T09:00:00Z' });
      await monday.page.goto(`${base}/`);
      await monday.page.getByText('Your week is ready', { exact: true }).waitFor({ timeout: 20000 });
      assert.equal(await monday.page.getByText(challenge.title, { exact: true }).count(), 0, 'only one card shows');
      await monday.page.getByLabel('See your week', { exact: true }).click();
      await monday.page.waitForURL(/\/recap\/2026-11-23/, { timeout: 15000 });
      await monday.page.goBack();
      await monday.page.getByText(challenge.title, { exact: true }).waitFor({ timeout: 15000 });
      assert.equal(await monday.page.getByText('Your week is ready', { exact: true }).count(), 0, 'an opened recap steps aside');
      await monday.page.reload();
      await monday.page.getByText(challenge.title, { exact: true }).waitFor({ timeout: 20000 });
      assert.equal(await monday.page.getByText('Your week is ready', { exact: true }).count(), 0, 'the opened recap stays hidden after a reload');
      ok('Monday shows last week\'s recap; once opened, the challenge card takes over, even after a reload');
      await monday.context.close();

      // Thursday evening, not out yet this week: streak at risk, which opens Log.
      const thursday = await openContext(browser, { fixedTime: '2026-12-03T19:00:00Z' });
      await thursday.page.goto(`${base}/`);
      await thursday.page.getByText('Keep your 5-week streak', { exact: true }).waitFor({ timeout: 20000 });
      await thursday.page.getByText('Keep your 5-week streak', { exact: true }).click();
      await thursday.page.waitForURL(/\/log$/, { timeout: 15000 });
      ok('Thursday warns about the weekly streak and the card opens Log');
      await thursday.context.close();

      // Wednesday: the challenge, with rank and units in words.
      const wednesday = await openContext(browser, { fixedTime: '2026-12-02T12:00:00Z' });
      await wednesday.page.goto(`${base}/`);
      await wednesday.page.getByText('You\'re #2 with 33.8 units', { exact: true }).waitFor({ timeout: 20000 });
      await wednesday.page.getByLabel(`${challenge.title} challenge progress`).click();
      await wednesday.page.waitForURL(new RegExp(`/challenges/${challenge.slug}`), { timeout: 15000 });
      ok('midweek shows the challenge card, which opens the challenge');
      await wednesday.context.close();
    }

    // 9. Posts lead with the place; own fresh posts without photos get a nudge.
    {
      const { context, page, errors } = await openContext(browser);
      await page.goto(`${base}/`);
      await page.getByLabel('Open Kroen in Maps').first().waitFor({ timeout: 20000 });
      await page.getByText('Kroen to Ølbaren', { exact: true }).waitFor({ timeout: 15000 });
      await page.getByLabel('Show more session stats').first().click();
      await page.getByText('Units', { exact: true }).first().waitFor({ timeout: 15000 });
      await page.getByText('True pints', { exact: true }).first().waitFor({ timeout: 15000 });
      ok('session and crawl cards lead with the place, and More stats opens the receipt');
      await page.getByLabel('Add a photo to this post').click();
      await page.waitForURL(new RegExp(`/sessions/${feedSessions[1].id}/edit`), { timeout: 15000 });
      ok('Add a photo opens the editor for your own post');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // 10. Notifications are grouped by day, with actions kept.
    {
      const { context, page, errors } = await openContext(browser);
      await page.goto(`${base}/notifications`);
      for (const title of ['Today', 'This week', 'Earlier']) {
        await page.getByRole('heading', { name: title, exact: true }).waitFor({ timeout: 15000 });
      }
      assert.ok(await visible(page, 'See your week'), 'the recap action is still inline');
      ok('notifications are grouped as Today, This week and Earlier');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // 11. Log idle: start a night at a recent pub; the crawl switch changes the button.
    {
      const { context, page, errors, mutations } = await openContext(browser);
      await page.goto(`${base}/log`);
      await page.getByText('Start a night', { exact: true }).waitFor({ timeout: 20000 });
      await page.getByLabel('Drink at Bodega, Aalborg').click();
      await page.getByRole('switch', { name: 'Make it a pub crawl' }).click();
      await page.getByText('Start the crawl', { exact: true }).waitFor({ timeout: 5000 });
      await page.getByRole('switch', { name: 'Make it a pub crawl' }).click();
      await page.getByText('Start the night', { exact: true }).click();
      await page.getByText('hours out', { exact: true }).waitFor({ timeout: 15000 });
      const insert = mutations.find((m) => m.method === 'POST' && m.table === 'sessions');
      assert.ok(insert, 'starting a night inserts a session');
      assert.equal(insert.body.pub_id, 'pub-bodega', 'the recent pub chip starts the night at that saved pub');
      assert.equal(insert.body.status, 'active');
      await page.waitForFunction(() => true, null, { timeout: 100 });
      for (let attempt = 0; attempt < 20 && !mutations.some((m) => m.table === 'notifications'); attempt += 1) await page.waitForTimeout(150);
      const told = mutations.find((m) => m.table === 'notifications');
      assert.ok(told && JSON.stringify(told.body).includes('session_started'), 'mates are told the night started');
      assert.ok(await visible(page, 'Your mates know you\'re out.'), 'the live screen says mates were told, instead of a pop-up');
      ok('Log idle: a recent pub chip and Start the night begin a live night at that pub');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // 12. Log live: one tap adds a recent drink; one tap on Post night publishes.
    {
      const startedAt = new Date(Date.now() - 84 * 60000).toISOString();
      const { context, page, errors, mutations, dialogs } = await openContext(browser, { activeSessionStartedAt: startedAt });
      await page.goto(`${base}/log`);
      await page.getByText('Another round?', { exact: true }).waitFor({ timeout: 20000 });
      assert.ok(await visible(page, '1:24'), 'the big timer shows time out');
      // Photo first: Add a photo and Caption sit right above Another round?,
      // the same size as the drink tiles, and on the first screen.
      const photoTile = page.getByLabel('Add a photo of tonight');
      await photoTile.waitFor({ timeout: 10000 });
      const photoBox = await photoTile.boundingBox();
      const captionBox = await page.getByLabel('Write a caption').boundingBox();
      const roundBox = await page.getByText('Another round?', { exact: true }).boundingBox();
      const drinkBox = await page.getByLabel(/^Add another Gin Hass/).boundingBox();
      assert.ok(photoBox && photoBox.y >= 0 && photoBox.y + photoBox.height <= 844, `Add a photo is on the first screen: ${JSON.stringify(photoBox)}`);
      assert.ok(photoBox.y + photoBox.height <= roundBox.y, `the tiles sit above Another round?: ${JSON.stringify({ photoBox, roundBox })}`);
      assert.ok(captionBox && Math.abs(captionBox.y - photoBox.y) < 2 && captionBox.x > photoBox.x, `Caption sits to the right of Add a photo: ${JSON.stringify(captionBox)}`);
      assert.ok(photoBox.height >= 72 && Math.abs(photoBox.width - drinkBox.width) < 2, `the tiles are as big as the drink tiles: ${JSON.stringify({ photoBox, drinkBox })}`);
      const tileColour = (locator) => locator.evaluate((el) => getComputedStyle(el).backgroundColor);
      assert.notEqual(await tileColour(photoTile), await tileColour(page.getByLabel(/^Add another Gin Hass/)), 'the action tiles have their own colour');
      ok('Add a photo and Caption are drink-sized tiles above Another round?, on the first screen');
      await page.getByLabel('Add another Gin Hass').click();
      await page.getByText('Gin Hass', { exact: true }).nth(1).waitFor({ timeout: 15000 });
      const added = mutations.find((m) => m.method === 'POST' && m.table === 'session_beers');
      assert.ok(added, 'one tap inserts a drink');
      assert.equal(added.body.session_id, LIVE_SESSION_ID);
      assert.equal(added.body.beer_name, 'Gin Hass');
      assert.equal(added.body.volume, '4cl');
      assert.equal(added.body.quantity, 1);
      assert.equal(mutations.filter((m) => m.table === 'session_beers' && m.method === 'POST').length, 1, 'one tap, one drink');
      await page.getByText('4 drinks', { exact: true }).waitFor({ timeout: 5000 });
      ok('one tap on a recent drink adds it to the tab, and the totals update');

      await page.getByLabel('Add one more Tuborg Classic').click();
      await page.waitForTimeout(500);
      const stepped = mutations.find((m) => m.method === 'PATCH' && m.table === 'session_beers');
      assert.equal(stepped && stepped.body.quantity, 3, 'the stepper on the tab still changes the quantity');
      ok('the tab keeps its plus and minus steppers');

      assert.equal(await page.getByText('End night', { exact: true }).count(), 0, 'there is no separate End night step');
      assert.ok(await page.getByText('Post night', { exact: true }).count() === 1, 'Post night is on the live night');
      await page.getByLabel('Write a caption').click();
      const captionInput = page.getByPlaceholder('How was it? Tag your mates with @');
      await captionInput.fill('Julefrokost warm-up');
      const inputBox = await captionInput.boundingBox();
      const roundNow = await page.getByText('Another round?', { exact: true }).boundingBox();
      assert.ok(inputBox && roundNow && inputBox.y < roundNow.y, 'the caption opens right under its tile, above the drinks');
      assert.ok(await page.getByText('Caption added', { exact: true }).count() === 1, 'the tile says the caption is there');
      ok('the Caption tile opens the caption right under the tiles');
      await page.getByText('Post night', { exact: true }).click();
      await page.getByText('Are you sure you want to post without a photo?', { exact: true }).waitFor({ timeout: 10000 });
      assert.equal(mutations.filter((m) => m.table === 'sessions' && m.body && m.body.status === 'published').length, 0, 'nothing is posted while it asks');
      await page.getByRole('button', { name: 'Add a photo', exact: true }).click();
      await page.getByText('Add Photo', { exact: true }).waitFor({ timeout: 10000 });
      ok('Post night without a photo asks first, and Add a photo opens the photo picker');
      // The picker opens over the fading warning; its Close is the top one.
      await page.getByRole('button', { name: 'Close', exact: true }).last().click();
      await page.getByText('Add Photo', { exact: true }).waitFor({ state: 'hidden', timeout: 10000 });
      await page.getByText('Post night', { exact: true }).click();
      await page.getByText('Are you sure you want to post without a photo?', { exact: true }).waitFor({ timeout: 10000 });
      await page.getByText('Post anyway', { exact: true }).click();
      try {
        await page.waitForURL((url) => url.pathname === '/', { timeout: 20000, waitUntil: 'commit' });
      } catch (error) {
        throw new Error(`posting did not land on Home. Dialogs: ${JSON.stringify(dialogs)}. Writes: ${JSON.stringify(mutations.map((m) => `${m.method} ${m.table}`))}`);
      }
      const published = mutations.find((m) => m.method === 'PATCH' && m.table === 'sessions' && m.body && m.body.status === 'published');
      assert.ok(published, 'posting publishes the session');
      assert.equal(published.body.comment, 'Julefrokost warm-up');
      ok('Post anyway publishes the night with its caption and lands on Home');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // 13. A crawl in progress keeps its per-stop caption, next bar and photo
    // warning, and one tap on Post crawl posts it.
    {
      const startedAt = new Date(Date.now() - 150 * 60000).toISOString();
      const postedAt = new Date().toISOString();
      const { context, page, errors, dialogs } = await openContext(browser, {
        activeSessionStartedAt: startedAt,
        crawl: true,
        rpcOverrides: { publish_pub_crawl: () => ({ ...crawlRow(startedAt), status: 'published', ended_at: postedAt, published_at: postedAt }) },
      });
      await page.goto(`${base}/log`);
      await page.getByText('Pub crawl, stop 2', { exact: true }).waitFor({ timeout: 20000 });
      // With a running mate challenge, its line sits under the live header, so
      // bring the caption into view before checking it.
      await page.getByText('Caption for stop 2', { exact: true }).first().scrollIntoViewIfNeeded();
      assert.ok(await visible(page, 'Caption for stop 2'), 'each stop keeps its own caption during the crawl');
      assert.ok(await visible(page, 'Wrong pub? Change it'), 'the current stop can still be changed');
      // A crawl's row is Add a photo + Next bar, above Another round?.
      const crawlPhotoBox = await page.getByLabel('Add a photo of tonight').boundingBox();
      const nextBarTileBox = await page.getByLabel('Move to next bar').boundingBox();
      const crawlRoundBox = await page.getByText(/^(Another round|First round|What are you drinking)\?$/).first().boundingBox();
      assert.ok(crawlPhotoBox && nextBarTileBox && Math.abs(nextBarTileBox.y - crawlPhotoBox.y) < 2 && nextBarTileBox.x > crawlPhotoBox.x, `Next bar sits to the right of Add a photo: ${JSON.stringify({ crawlPhotoBox, nextBarTileBox })}`);
      assert.ok(nextBarTileBox.height >= 72 && nextBarTileBox.y + nextBarTileBox.height <= crawlRoundBox.y, 'Next bar is a big tile above the drinks');
      assert.equal(await page.getByLabel('Write a caption').count(), 0, 'a crawl has no Caption tile; the stop caption is always open');
      ok('a crawl shows Add a photo and Next bar tiles above the drinks');
      await page.getByLabel('Move to next bar').click();
      await page.getByText('Are you sure you want to move on without a photo?', { exact: true }).waitFor({ timeout: 10000 });
      await page.getByText('Move on', { exact: true }).click();
      const nextBar = page.getByText('Where to next?', { exact: true });
      await nextBar.waitFor({ timeout: 10000 });
      // The picker opens near the top. The screen scrolls up to it rather
      // than leaving it off screen.
      let nextBarBox = null;
      for (let tries = 0; tries < 20; tries += 1) {
        nextBarBox = await nextBar.boundingBox();
        if (nextBarBox && nextBarBox.y >= 0 && nextBarBox.y + nextBarBox.height <= 844) break;
        await page.waitForTimeout(100);
      }
      assert.ok(nextBarBox && nextBarBox.y >= 0 && nextBarBox.y + nextBarBox.height <= 844, `Where to next? is on screen: ${JSON.stringify(nextBarBox)}`);
      ok('Move to next bar scrolls up to Where to next?');
      assert.equal(await page.getByLabel('Move to next bar').count(), 0, 'Next bar hides while Where to next? is open');
      ok('a crawl keeps the stop caption, change pub, the no-photo check and Where to next');
      await page.getByText('Cancel', { exact: true }).first().click();
      await page.getByText('Post crawl', { exact: true }).click();
      await page.getByText('Are you sure you want to post without a photo?', { exact: true }).waitFor({ timeout: 10000 });
      const publishCall = page.waitForRequest((request) => request.url().includes('/rpc/publish_pub_crawl'), { timeout: 15000 });
      await page.getByText('Post anyway', { exact: true }).click();
      const published = await publishCall;
      assert.equal(published.postDataJSON().target_crawl_id, CRAWL_LIVE_ID, 'Post crawl publishes this crawl');
      await page.waitForURL((url) => url.pathname === '/', { timeout: 20000, waitUntil: 'commit' });
      ok('Post crawl without a photo asks first; Post anyway posts it and lands on Home');
      assert.deepEqual(dialogs, []);
      assert.deepEqual(errors, []);
      await context.close();
    }

    // 14. "Make it a pub crawl" from idle starts a crawl and tells mates about the crawl only.
    {
      const { context, page, errors, mutations } = await openContext(browser);
      await page.goto(`${base}/log`);
      await page.getByText('Start a night', { exact: true }).waitFor({ timeout: 20000 });
      await page.getByLabel('Drink at Bodega, Aalborg').click();
      await page.getByRole('switch', { name: 'Make it a pub crawl' }).click();
      await page.getByText('Start the crawl', { exact: true }).click();
      await page.getByText(/^Pub crawl, stop \d$/).waitFor({ timeout: 15000 });
      const insert = mutations.find((m) => m.method === 'POST' && m.table === 'sessions');
      const convert = mutations.find((m) => m.table === 'convert_session_to_pub_crawl');
      assert.ok(convert, 'the new night is converted to a crawl');
      assert.ok(insert, 'the night is created first');
      assert.match(convert.body.target_session_id, /^qa-sessions-/, 'the crawl is made from the night that was just created');
      for (let attempt = 0; attempt < 20 && !mutations.some((m) => m.table === 'notifications'); attempt += 1) await page.waitForTimeout(150);
      const notified = JSON.stringify(mutations.filter((m) => m.table === 'notifications').map((m) => m.body));
      assert.ok(notified.includes('pub_crawl_started'), 'mates hear about the crawl');
      assert.ok(!notified.includes('session_started'), 'and not about a plain night as well');
      ok('Make it a pub crawl starts the night as a crawl, with one crawl notification');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // 14b. Coming back to Log keeps the screen as it was, with no spinner, and
    // still notices a night that started or ended somewhere else.
    {
      // Watches for a full-screen spinner from the tab tap until a while after.
      const spinnerAfterTap = async (page, tab) => {
        await page.evaluate(() => {
          window.__logSpinner = false;
          const until = performance.now() + 800;
          const faded = (el) => {
            for (let node = el; node; node = node.parentElement) if (getComputedStyle(node).opacity === '0') return true;
            return false;
          };
          const tick = () => {
            const big = Array.from(document.querySelectorAll('[role="progressbar"]')).some((el) => {
              const box = el.getBoundingClientRect();
              return box.width >= 30 && box.height >= 30 && !faded(el);
            });
            if (big) window.__logSpinner = true;
            if (performance.now() < until) requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        });
        await page.getByRole('tab', { name: tab }).click();
        await page.waitForTimeout(900);
        return page.evaluate(() => window.__logSpinner);
      };

      let startedAt = new Date(Date.now() - 84 * 60000).toISOString();
      const { context, page, errors, dialogs } = await openContext(browser, { activeSessionStartedAt: () => startedAt });
      await page.goto(`${base}/log`);
      await page.getByText('Another round?', { exact: true }).waitFor({ timeout: 20000 });
      await page.getByLabel('Write a caption').click();
      await page.getByPlaceholder('How was it? Tag your mates with @').fill('Back in a sec');
      // Inactive tabs only fade out, so wait a moment rather than for Home's text.
      await page.getByRole('tab', { name: /^Home/ }).click();
      await page.waitForTimeout(400);
      assert.equal(await spinnerAfterTap(page, /^Live night/), false, 'no spinner when coming back to the night');
      assert.ok(await visible(page, 'Another round?'), 'the live night is still open');
      assert.equal(await page.getByPlaceholder('How was it? Tag your mates with @').inputValue(), 'Back in a sec', 'the caption is kept');
      ok('coming back to Log mid-night shows it at once, caption as it was');

      // The night ends on another phone.
      await page.getByRole('tab', { name: /^Home/ }).click();
      startedAt = null;
      await page.getByRole('tab', { name: /^Live night/ }).click();
      await page.getByText('Where are you drinking?', { exact: true }).waitFor({ timeout: 10000 });
      await page.getByRole('tab', { name: /^Home/ }).click();
      await page.waitForTimeout(400);
      // The tab may still read Live night until its timer catches up.
      assert.equal(await spinnerAfterTap(page, /^(Log|Live night)/), false, 'no spinner when coming back to an idle Log');
      assert.ok(await visible(page, 'Where are you drinking?'), 'the idle Log is shown');

      // A night starts on another phone.
      await page.getByRole('tab', { name: /^Me/ }).click();
      startedAt = new Date(Date.now() - 10 * 60000).toISOString();
      await page.getByRole('tab', { name: /^(Log|Live night)/ }).click();
      await page.getByText('Another round?', { exact: true }).waitFor({ timeout: 10000 });
      ok('coming back to Log notices a night ended or started elsewhere');
      assert.deepEqual(dialogs, [], 'no pop-ups');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // 15. Compete: grouped challenges, movement since Monday, join from the list.
    {
      const { context, page, errors, mutations } = await openContext(browser);
      await page.goto(`${base}/compete`);
      await page.getByText('Your challenges', { exact: true }).waitFor({ timeout: 20000 });
      const order = [];
      for (const title of ['Your challenges', 'Open to join', 'Finished']) {
        const box = await page.getByRole('heading', { name: title, exact: true }).boundingBox();
        order.push(box ? box.y : -1);
      }
      assert.ok(order.every((top) => top >= 0) && order[0] < order[1] && order[1] < order[2], `groups in order: ${order}`);
      await page.getByLabel('Up 1 place since Monday').waitFor({ timeout: 10000 });
      // Mate challenges sit above the official ones, so scroll to your challenge.
      await page.getByText('6 nights out', { exact: true }).first().scrollIntoViewIfNeeded();
      assert.ok(await visible(page, '6 nights out'), 'your nights out show on your challenge');
      await page.getByLabel('Join Dry January Dodgers').click();
      for (let attempt = 0; attempt < 20 && !mutations.some((m) => m.table === 'join_challenge'); attempt += 1) await page.waitForTimeout(150);
      const joined = mutations.find((m) => m.table === 'join_challenge');
      assert.equal(joined && joined.body.target_challenge_id, '99999999-0000-4000-8000-000000000002', 'Join on the open card joins that challenge');
      ok('Compete groups challenges (yours, open, finished), shows movement since Monday and nights out');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // 16. Challenge detail: the tab sheet with columns, first place, your row, and the scope toggle.
    {
      const { context, page, errors } = await openContext(browser);
      await page.goto(`${base}/challenges/${challenge.slug}`);
      await page.getByText('Nights', { exact: true }).waitFor({ timeout: 20000 });
      assert.ok(await visible(page, 'Units'), 'the total column is named after the metric');
      await page.getByLabel('First place').first().waitFor({ timeout: 5000 });
      await page.getByText('You', { exact: true }).waitFor({ timeout: 5000 });
      await page.getByLabel('#2, tobi, you, 6 nights out, 33.8 units').waitFor({ timeout: 5000 });
      await page.getByLabel('Up 1 place since Monday').waitFor({ timeout: 5000 });
      await page.getByLabel('Show global leaderboard').click();
      await page.getByText(/^of \d+ in total$/).waitFor({ timeout: 5000 });
      assert.equal(await page.getByLabel('Up 1 place since Monday').count(), 0, 'movement is among mates, so it hides on the global board');
      ok('challenge detail shows the tab sheet, first place, your row, movement, and the local/global toggle');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // 17. Me: this week as a receipt that opens the full recap; highlights open details; trophies as mats.
    {
      const { context, page, errors } = await openContext(browser);
      await page.goto(`${base}/me`);
      await page.getByText('This week', { exact: true }).waitFor({ timeout: 20000 });
      await page.getByText('Highlights', { exact: true }).waitFor({ timeout: 10000 });
      await page.getByText('All time', { exact: true }).waitFor({ timeout: 10000 });
      await page.getByText('Trophy cabinet', { exact: true }).waitFor({ timeout: 10000 });
      await page.getByLabel('Show unique pub details').click();
      await page.getByText('Unique pubs', { exact: false }).first().waitFor({ timeout: 10000 });
      await page.keyboard.press('Escape');
      await page.goto(`${base}/me`);
      await page.getByLabel(/^This week: 3 nights out, 18\.4 units, seen by 12\. Open your week$/).click();
      await page.waitForURL(/\/recap/, { timeout: 15000 });
      ok('Me shows This week, Highlights, All time and the trophy cabinet; This week opens the recap');

      // 18. The recap is one receipt with a line per night.
      await page.getByText('Fri 27 Nov', { exact: true }).waitFor({ timeout: 15000 });
      await page.getByLabel('Sat 28 Nov, Bodega, Kroen, 8.9 units').waitFor({ timeout: 5000 });
      for (const label of ['Nights out', 'Seen by', 'Weekly streak', 'Who was out']) {
        await page.getByText(label, { exact: true }).first().waitFor({ state: 'attached', timeout: 5000 });
      }
      await page.getByLabel('Previous week').waitFor({ timeout: 5000 });
      ok('the recap shows a line per night (day, pubs, units), the totals, reach, streak and who was out');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // 17b. Me's pints chart and top pubs come from the server's monthly and
    // per-pub totals, not from downloading every drink.
    {
      const rpcCalls = [];
      const { context, page, errors, reads } = await openContext(browser, {
        rpcOverrides: {
          get_profile_pint_timeline: (body) => {
            rpcCalls.push(['get_profile_pint_timeline', body]);
            return [
              { month_key: '2026-12', pints: 1.04 },
              { month_key: '2026-11', pints: 6 },
              { month_key: '2026-10', pints: 14.25 },
            ];
          },
          get_profile_pub_visits: (body) => {
            rpcCalls.push(['get_profile_pub_visits', body]);
            return [
              { pub_key: 'pub-kroen', pub_id: 'pub-kroen', pub_name: 'Kroen', visit_count: 9 },
              { pub_key: 'bodega', pub_id: null, pub_name: ' Bodega ', visit_count: 9 },
              { pub_key: 'nameless', pub_id: null, pub_name: null, visit_count: 2 },
            ];
          },
        },
      });
      await page.goto(`${base}/me`);
      await page.getByText('All time', { exact: true }).waitFor({ timeout: 20000 });
      await page.getByLabel('Show unique pub details').click();
      await page.getByText('9 visits', { exact: true }).first().waitFor({ timeout: 10000 });
      const pubNames = await page.getByText(/^(Kroen|Bodega|Unknown pub)$/).allInnerTexts();
      assert.deepEqual(pubNames.slice(-3), ['Bodega', 'Kroen', 'Unknown pub'], 'ranked by visits, then name');
      await page.goto(`${base}/me`);
      await page.getByLabel('Show true pint details').click();
      await page.getByText('Pints by month', { exact: true }).waitFor({ timeout: 10000 });
      for (const text of ['Oct 26', '14.3', 'Nov 26', '6', 'Dec 26', '1']) {
        await page.getByText(text, { exact: true }).last().waitFor({ timeout: 5000 });
      }
      const [timelineCall] = rpcCalls.filter(([name]) => name === 'get_profile_pint_timeline');
      assert.equal(timelineCall[1].target_user_id, ME);
      assert.ok(timelineCall[1].client_timezone, 'the chart asks for months in the phone\'s time zone');
      assert.ok(rpcCalls.some(([name]) => name === 'get_profile_pub_visits'));
      const historyDownloads = reads.filter((read) => read.startsWith('session_beers?') && read.includes('sessions.user_id'));
      assert.deepEqual(historyDownloads, [], 'no download of every drink');
      ok('Me draws the pints chart and top pubs from server totals, without downloading every drink');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // 17c. Before the migration is applied the server functions are missing:
    // Me still draws the chart and top pubs, from the drinks, as it used to.
    {
      const night = (id, pubId, pubName, at) => ({ id, user_id: ME, pub_id: pubId, pub_name: pubName, status: 'published', started_at: at, created_at: at });
      const kroenOne = night('history-1', 'pub-kroen', 'Kroen', '2026-10-09T18:00:00+00:00');
      const kroenTwo = night('history-2', 'pub-kroen', 'Kroen', '2026-10-16T18:00:00+00:00');
      const bodega = night('history-3', null, 'Bodega', '2026-11-13T18:00:00+00:00');
      const drink = (session, volume, quantity, consumedAt, excluded = false) => ({ session_id: session.id, volume, quantity, excluded_from_stats: excluded, consumed_at: consumedAt, sessions: session });
      const history = [
        drink(kroenOne, 'Pint', 2, '2026-10-09T19:00:00+00:00'),
        drink(kroenTwo, '4cl', 1, '2026-10-16T19:00:00+00:00'),
        drink(bodega, '50cl', 3, '2026-11-13T19:00:00+00:00'),
        drink(bodega, '50cl', 9, '2026-11-13T20:00:00+00:00', true),
      ];
      const { context, page, errors, reads } = await openContext(browser, {
        missingRpcs: ['get_profile_pint_timeline', 'get_profile_pub_visits'],
        tableOverrides: { session_beers: (params) => (params.get('sessions.user_id') === `eq.${ME}` ? history : undefined) },
      });
      await page.goto(`${base}/me`);
      await page.getByText('All time', { exact: true }).waitFor({ timeout: 20000 });
      await page.getByLabel('Show unique pub details').click();
      await page.getByText('2 visits', { exact: true }).first().waitFor({ timeout: 10000 });
      const pubNames = await page.getByText(/^(Kroen|Bodega)$/).allInnerTexts();
      assert.deepEqual(pubNames.slice(-2), ['Kroen', 'Bodega'], 'Kroen (2 nights) above Bodega (1)');
      await page.goto(`${base}/me`);
      await page.getByLabel('Show true pint details').click();
      await page.getByText('Pints by month', { exact: true }).waitFor({ timeout: 10000 });
      // October: two pints and a 4cl shot = 1,176 ml. November: three 50cl; the ignored nine are left out.
      for (const text of ['Oct 26', '2.1', 'Nov 26', '2.6']) {
        await page.getByText(text, { exact: true }).last().waitFor({ timeout: 5000 });
      }
      const historyDownloads = reads.filter((read) => read.startsWith('session_beers?') && read.includes('sessions.user_id'));
      assert.equal(historyDownloads.length >= 2, true, 'fell back to the drink-by-drink queries');
      ok('Me still draws the pints chart and top pubs from the drinks while the server functions are missing');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // 19. Mates: out now, suggestions, follow back, following, invite; a search shows only results.
    {
      const { context, page, errors, mutations, dialogs } = await openContext(browser);
      await page.goto(`${base}/mates`);
      for (const title of ['Out now', 'Suggested for you', 'Follows you', 'More people']) {
        await page.getByRole('heading', { name: title, exact: true }).waitFor({ state: 'attached', timeout: 20000 });
      }
      await page.getByRole('heading', { name: /^Following \(\d+\)$/ }).waitFor({ state: 'attached', timeout: 5000 });
      await page.getByText('Followed by 2 of your mates', { exact: true }).waitFor({ timeout: 5000 });
      await page.getByLabel("Open nina's profile").waitFor({ state: 'attached', timeout: 5000 });
      assert.equal(await page.getByLabel("Open tobi's profile").count(), 0, 'you are never listed as your own mate');
      await page.getByText('Also drinks at Kroen', { exact: true }).waitFor({ state: 'attached', timeout: 5000 });
      await page.getByLabel('mads is out at Kroen. Open their profile').waitFor({ timeout: 5000 });
      await page.getByLabel('Follow back karl').click();
      for (let attempt = 0; attempt < 20 && !mutations.some((m) => m.table === 'follows' && m.method === 'POST'); attempt += 1) await page.waitForTimeout(150);
      const followed = mutations.find((m) => m.table === 'follows' && m.method === 'POST');
      assert.equal(followed && followed.body.following_id, '00000000-0000-4000-8000-00000000000d', 'Follow back follows that person');
      await page.getByLabel('Invite a mate to Beerva').click();
      for (let attempt = 0; attempt < 20 && dialogs.length === 0; attempt += 1) await page.waitForTimeout(150);
      assert.ok(dialogs.some((message) => /beerva\.vercel\.app|Invite copied/.test(message)), `the invite link is shared or copied: ${JSON.stringify(dialogs)}`);
      ok('Mates shows out now, suggestions with reasons, follow back, following and more people; invite shares a link');

      await page.getByPlaceholder('Search users').fill('sof');
      // The search is debounced, so wait for the sections to give way to results.
      await page.getByRole('heading', { name: 'Suggested for you', exact: true }).waitFor({ state: 'detached', timeout: 10000 });
      await page.getByLabel("Open sofie's profile").waitFor({ timeout: 10000 });
      assert.equal(await page.getByRole('heading').count(), 0, 'a search shows only results, no sections');
      ok('searching Mates shows just the matching people');
      assert.deepEqual(errors, []);
      await context.close();
    }
    // 31. Challenge a mate from their profile in two taps.
    {
      const { context, page, errors, mutations } = await openContext(browser);
      await page.goto(`${base}/users/${MADS}`);
      await page.getByRole('button', { name: 'Challenge mads' }).click({ timeout: 20000 });
      // The mate whose profile you came from arrives as a chip.
      await page.getByRole('button', { name: 'Remove mads' }).waitFor({ timeout: 15000 });
      assert.equal(await page.getByRole('radio', { name: 'Tonight' }).getAttribute('aria-checked'), 'true', 'Tonight is picked');
      await page.getByText(/^Ends 06:00 (tomorrow|this morning)$/).waitFor({ timeout: 5000 });
      await page.getByRole('button', { name: 'Send challenge' }).click();
      const created = await waitForMutation(mutations, 'create_mate_challenge');
      assert.ok(created, 'the challenge is sent');
      assert.deepEqual(created.body.invitee_ids, [MADS]);
      assert.equal(created.body.length_kind, 'tonight');
      assert.equal(created.body.challenge_visibility, 'private', 'private unless you choose otherwise');
      await page.waitForURL(`**/compete/mate/${MATE.NEW}`, { timeout: 15000 });
      await page.getByText('Invited', { exact: true }).waitFor({ timeout: 15000 });
      ok('challenge a mate from their profile in two taps: they and Tonight are picked, it is private, and it opens');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // 32. Mate challenges on Compete.
    {
      const { context, page, errors, mutations } = await openContext(browser);
      await page.goto(`${base}/compete`);
      await page.getByRole('heading', { name: 'Mate challenges', exact: true }).waitFor({ timeout: 20000 });
      await page.getByText(/^2nd, about half a pint behind mads, \dh left$/).waitFor({ timeout: 10000 });
      await page.getByText(/^sofie challenged you/).first().waitFor({ timeout: 10000 });
      await page.getByRole('heading', { name: "Your mates' challenges", exact: true }).waitFor({ timeout: 10000 });
      await page.getByRole('button', { name: /^Game on/ }).first().click();
      const answered = await waitForMutation(mutations, 'respond_to_mate_challenge');
      assert.deepEqual(answered && [answered.body.target_challenge_id, answered.body.response], [MATE.INVITE, 'in']);
      ok('Compete shows mate challenges: an invitation with Game on, your place and the gap in drinks, and ones you can watch');
      await page.getByRole('button', { name: 'Challenge a mate' }).click();
      await page.getByLabel('Search your mates').waitFor({ timeout: 15000 });
      await page.waitForFunction(() => document.activeElement && document.activeElement.getAttribute('aria-label') === 'Search your mates', null, { timeout: 5000 });
      assert.equal(await page.getByRole('button', { name: /^Remove / }).count(), 0, 'from Compete nobody is picked yet');
      await page.getByRole('button', { name: /^Add / }).first().waitFor({ timeout: 10000 });
      ok('Challenge a mate on Compete opens the search focused, with nobody picked and mates already suggested');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // 33. The challenge page: live, watching, finished.
    {
      const { context, page, errors, mutations } = await openContext(browser);
      await page.goto(`${base}/compete/mate/${MATE.LIVE}`);
      await page.getByText('Invited', { exact: true }).waitFor({ timeout: 20000 });
      await page.getByText('about half a pint behind mads', { exact: true }).waitFor({ timeout: 10000 });
      for (const name of ['Invite more', 'Cancel challenge']) {
        assert.equal(await page.getByRole('button', { name, exact: true }).count(), 1, `${name} is there for the creator`);
      }
      ok("a live challenge shows the standings, who is invited, your gap, and the creator's actions");

      await page.goto(`${base}/compete/mate/${MATE.WATCH}`);
      await page.getByText(/^You're watching/).waitFor({ timeout: 20000 });
      assert.equal(
        await page.getByRole('button', { name: /^(Game on|Not tonight|Leave|Invite more|Cancel challenge|Rematch)/ }).count(),
        0,
        'watchers get no buttons'
      );
      ok('watching a visible challenge shows the standings and no way to join');

      await page.goto(`${base}/compete/mate/${MATE.DONE}`);
      await page.getByText('Winner', { exact: true }).waitFor({ timeout: 20000 });
      await page.getByText('Loser buys the first round', { exact: true }).first().waitFor({ timeout: 10000 });
      await page.getByRole('button', { name: 'Rematch', exact: true }).click();
      const rematch = await waitForMutation(mutations, 'rematch_mate_challenge');
      assert.equal(rematch && rematch.body.target_challenge_id, MATE.DONE);
      await page.waitForURL(`**/compete/mate/${MATE.NEW}`, { timeout: 15000 });
      ok('a finished challenge prints the receipt with the Winner stamp and the stakes, and Rematch starts a new one');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // 34. During a night out, the Log tab shows your place.
    {
      const { context, page, errors } = await openContext(browser, { activeSessionStartedAt: new Date(Date.now() - 84 * 60000).toISOString() });
      await page.goto(`${base}/log`);
      const line = page.getByRole('button', { name: /^Tonight: 2nd, about half a pint behind mads/ });
      await line.waitFor({ timeout: 20000 });
      await line.click();
      await page.waitForURL(`**/compete/mate/${MATE.LIVE}`, { timeout: 15000 });
      ok('during a night out, the Log tab shows your place in a running challenge and opens it');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // 35. Notifications, Home and Me.
    {
      const { context, page, errors, mutations } = await openContext(browser);
      await page.goto(`${base}/notifications`);
      await page.getByText('sofie challenged you: This weekend. Loser buys breakfast.', { exact: true }).waitFor({ timeout: 20000 });
      await page.getByRole('button', { name: /^Game on/ }).click();
      const answered = await waitForMutation(mutations, 'respond_to_mate_challenge');
      assert.equal(answered && answered.body.response, 'in');
      await page.getByText("You're in.", { exact: true }).waitFor({ timeout: 10000 });
      ok('a challenge invite can be answered with Game on right in the notifications');

      await page.goto(`${base}/`);
      const result = page.getByRole('button', { name: /^sofie won Julefrokost warm-up/ });
      await result.waitFor({ timeout: 20000 });
      await result.click();
      await page.waitForURL(`**/compete/mate/${MATE.FEED}`, { timeout: 15000 });
      ok('a visible challenge result shows on Home and opens the challenge');

      await page.goto(`${base}/me`);
      await page.getByText('Mate challenges won', { exact: true }).waitFor({ timeout: 20000 });
      await page.getByText('Won 2 mate challenges.', { exact: true }).waitFor({ timeout: 10000 });
      ok('wins against mates show in the trophy cabinet on Me');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // 36. The mate search: smart picks, type to find, chips to drop.
    {
      const { context, page, errors } = await openContext(browser);
      await page.goto(`${base}/challenge-a-mate`);
      const search = page.getByLabel('Search your mates');
      await search.waitFor({ timeout: 20000 });
      const firstPick = page.getByRole('button', { name: /^Add / }).first();
      await firstPick.waitFor({ timeout: 10000 });
      await page.getByRole('button', { name: 'Add mads, out now' }).waitFor({ timeout: 10000 });
      assert.equal(await firstPick.getAttribute('aria-label'), 'Add mads, out now', 'mates who are out now come first');
      await search.fill('so');
      await page.getByRole('button', { name: 'Add sofie' }).click();
      await page.getByRole('button', { name: 'Remove sofie' }).waitFor({ timeout: 5000 });
      assert.equal(await search.inputValue(), '', 'picking clears the search');
      assert.equal(await page.getByRole('button', { name: 'Add sofie' }).count(), 0, 'a picked mate is not suggested again');
      await page.getByRole('button', { name: 'Remove sofie' }).click();
      await page.getByRole('button', { name: 'Remove sofie' }).waitFor({ state: 'detached', timeout: 5000 });
      await search.fill('zz');
      await page.getByText('No mate called "zz". You can only challenge mates who follow you back.', { exact: true }).waitFor({ timeout: 5000 });
      ok('the mate search suggests who is out first, finds mates as you type, and picks and drops them as chips');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // 37. Admin: an official post photo is cropped to 4:5 and previewed as the feed shows it.
    {
      // A 1200 x 800 landscape test photo, so the 4:5 crop has to cut it.
      const photo = new PNG({ width: 1200, height: 800 });
      for (let y = 0; y < photo.height; y += 1) {
        for (let x = 0; x < photo.width; x += 1) {
          const index = (photo.width * y + x) << 2;
          photo.data[index] = Math.round((x / photo.width) * 255);
          photo.data[index + 1] = 120;
          photo.data[index + 2] = Math.round((y / photo.height) * 255);
          photo.data[index + 3] = 255;
        }
      }
      const photoPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'beerva-qa-')), 'landscape.png');
      fs.writeFileSync(photoPath, PNG.sync.write(photo));

      const { context, page, errors } = await openContext(browser, { isAdmin: true });
      await page.goto(`${base}/admin?initialSegment=official-posts`);
      await page.getByRole('button', { name: 'Create official post' }).click({ timeout: 20000 });
      await page.getByPlaceholder('Official Beerva announcement').fill('Julefrokost night');
      const chooser = page.waitForEvent('filechooser');
      await page.getByText('Choose photo', { exact: true }).click();
      await (await chooser).setFiles(photoPath);
      await page.getByRole('heading', { name: 'Crop photo', exact: true }).waitFor({ timeout: 15000 });
      const frame = await page.getByLabel('Photo crop frame').boundingBox();
      assert.ok(frame && Math.abs(frame.width / frame.height - 0.8) < 0.02, `the crop frame is 4:5 (${frame && (frame.width / frame.height).toFixed(3)})`);
      await page.getByRole('button', { name: 'Zoom photo in' }).click();
      await page.getByRole('button', { name: 'Use photo' }).click();
      await page.getByRole('heading', { name: 'Crop photo', exact: true }).waitFor({ state: 'detached', timeout: 15000 });
      const preview = page.getByLabel('Preview of the post in the feed');
      await preview.getByText('Julefrokost night', { exact: true }).waitFor({ timeout: 10000 });
      assert.ok(await preview.locator('img').count() > 0, 'the preview shows the cropped photo');
      ok('admins crop an official post photo to 4:5 and see the post as the feed will show it');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // 38. Wrapped: the story player taps, holds, pauses and remembers the week.
    {
      const { context, page, errors } = await openContext(browser, { fixedTime: '2026-12-16T19:00:00Z' });
      let calls = 0;
      await page.route('**/rest/v1/rpc/get_wrapped', (route) => {
        calls += 1;
        return route.fallback();
      });
      await page.goto(`${base}/wrapped`);
      await page.getByText('Tap to start', { exact: true }).waitFor({ timeout: 20000 });
      const next = page.getByRole('button', { name: 'Next card' });
      const previous = page.getByRole('button', { name: 'Previous card' });
      await next.click();
      await page.getByText('You went out', { exact: true }).waitFor({ timeout: 5000 });
      await page.getByText('Counted up to Mon 14 Dec. It updates every Monday.', { exact: true }).waitFor({ timeout: 5000 });
      await previous.click();
      await page.getByText('Tap to start', { exact: true }).waitFor({ timeout: 5000 });
      ok('Wrapped opens at /wrapped, taps right to go on and left to go back');

      // The intro card moves on by itself after 7 seconds.
      await next.click();
      await page.getByText('You went out', { exact: true }).waitFor({ timeout: 5000 });
      await page.getByText('You drank', { exact: true }).waitFor({ timeout: 9000 });
      ok('a card moves on by itself after 7 seconds');

      // Pausing keeps the card past its 7 seconds; the button says Play.
      await page.getByRole('button', { name: 'Pause' }).click();
      await page.getByRole('button', { name: 'Play' }).waitFor({ timeout: 2000 });
      await page.waitForTimeout(8000);
      assert.ok(await page.getByText('You drank', { exact: true }).isVisible(), 'a paused card stays');
      await page.getByRole('button', { name: 'Play' }).click();
      await page.getByRole('button', { name: 'Pause' }).waitFor({ timeout: 2000 });
      ok('Pause holds the card and the button turns into Play');

      // Holding the right side pauses as well.
      await next.click();
      await page.getByText('You drank more pints than', { exact: true }).waitFor({ timeout: 5000 });
      const box = await next.boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(8000);
      assert.ok(await page.getByText('You drank more pints than', { exact: true }).isVisible(), 'holding keeps the card');
      await page.mouse.up();
      ok('holding a card pauses it');

      // The week's copy is saved: a reload shows it without a second fetch.
      assert.equal(calls, 1, 'one get_wrapped call');
      const saved = await page.evaluate((key) => window.localStorage.getItem(key), `beerva.wrapped.2026.${ME}`);
      assert.ok(saved && JSON.parse(saved).cutoff === wrappedRow.cutoff, 'the Wrapped is saved with its cutoff');
      await page.reload();
      await page.getByText('Tap to start', { exact: true }).waitFor({ timeout: 20000 });
      assert.equal(calls, 1, 'the saved copy is used for the rest of the week');
      ok('the Wrapped is fetched once a week and saved on the device');

      await page.getByRole('button', { name: 'Close Wrapped' }).click();
      await page.getByRole('tab', { name: /^Home/ }).waitFor({ timeout: 10000 });
      ok('Close leaves Wrapped');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // 39. Wrapped with reduced motion: final numbers at once and no auto-advance.
    {
      const { context, page, errors } = await openContext(browser, { fixedTime: '2026-12-16T19:00:00Z', reducedMotion: true });
      await page.goto(`${base}/wrapped`);
      await page.getByText('Tap to start', { exact: true }).waitFor({ timeout: 20000 });
      assert.equal(await page.getByRole('button', { name: 'Pause' }).count(), 0, 'nothing to pause');
      await page.waitForTimeout(8000);
      assert.ok(await page.getByText('Tap to start', { exact: true }).isVisible(), 'the intro waits for a tap');
      await page.getByRole('button', { name: 'Next card' }).click();
      await page.getByText('47', { exact: true }).waitFor({ timeout: 2000 });
      ok('reduced motion shows the final numbers at once and waits for a tap');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // 40. Wrapped for someone with fewer than three nights.
    {
      const { context, page, errors } = await openContext(browser, {
        fixedTime: '2026-12-16T19:00:00Z',
        rpcOverrides: { get_wrapped: () => ({ year: 2026, cutoff: wrappedRow.cutoff, is_final: false, eligible: false, nights_out: 2 }) },
      });
      await page.goto(`${base}/wrapped`);
      await page.getByText('Not enough nights for a Wrapped yet.', { exact: true }).waitFor({ timeout: 20000 });
      await page.getByText('Three nights out in 2026 unlocks it. It updates every Monday.', { exact: true }).waitFor({ timeout: 5000 });
      ok('fewer than three nights shows the not-enough-nights card');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // 41. Wrapped launch: the home card, the Me row and the push link open it.
    {
      const { context, page, errors, mutations } = await openContext(browser, { fixedTime: '2026-12-14T19:00:00Z' });
      await page.goto(`${base}/`);
      await page.getByText('Your 2026 Wrapped is here', { exact: true }).waitFor({ timeout: 20000 });
      await page.getByRole('button', { name: 'Open your 2026 Wrapped' }).click();
      await page.getByText('Tap to start', { exact: true }).waitFor({ timeout: 20000 });
      assert.equal(new URL(page.url()).pathname, '/wrapped');
      await page.getByRole('button', { name: 'Close Wrapped' }).click();
      await page.getByRole('tab', { name: /^Home/ }).waitFor({ timeout: 10000 });
      assert.equal(await page.getByText('Your 2026 Wrapped is here', { exact: true }).count(), 0, 'opening it hides the home card');
      ok('on launch evening Home leads with the Wrapped card, and it opens /wrapped');

      await page.getByRole('tab', { name: /^Me/ }).click();
      await page.getByRole('button', { name: 'Your 2026 Wrapped. Open it' }).click({ timeout: 20000 });
      await page.getByText('Tap to start', { exact: true }).waitFor({ timeout: 20000 });
      ok('Me has a Your 2026 Wrapped row');

      await page.goto(`${base}/?wrapped=2026&notificationId=n-wrapped`);
      await page.getByText('Tap to start', { exact: true }).waitFor({ timeout: 20000 });
      assert.equal(new URL(page.url()).pathname, '/wrapped', 'the push link lands on Wrapped');
      assert.ok(mutations.some((m) => m.table === 'notifications' && m.method === 'PATCH' && m.params.includes('n-wrapped')), 'the push is marked read');
      ok('the launch push link opens Wrapped and marks the notification read');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // 42. Wrapped share: the last card shares a 1080 x 1920 PNG (a download on desktop).
    {
      const { context, page, errors } = await openContext(browser, { fixedTime: '2026-12-16T19:00:00Z', reducedMotion: true });
      await page.goto(`${base}/wrapped`);
      await page.getByText('Tap to start', { exact: true }).waitFor({ timeout: 20000 });
      const next = page.getByRole('button', { name: 'Next card' });
      while (await page.getByRole('button', { name: 'Share your Wrapped' }).count() === 0) {
        await next.click();
      }
      const download = page.waitForEvent('download', { timeout: 20000 });
      await page.getByRole('button', { name: 'Share your Wrapped' }).click();
      const file = await download;
      assert.equal(file.suggestedFilename(), 'beerva-wrapped-2026.png');
      const image = PNG.sync.read(fs.readFileSync(await file.path()));
      assert.equal(image.width, 1080);
      assert.equal(image.height, 1920);
      const pixel = (x, y) => Array.from(image.data.slice((image.width * y + x) * 4, (image.width * y + x) * 4 + 3));
      assert.deepEqual(pixel(10, 1910), [30, 23, 18], 'the stout ground fills the image');
      let lager = 0;
      for (let y = 200; y < 700; y += 2) {
        for (let x = 0; x < 1080; x += 2) {
          const [r, g, b] = pixel(x, y);
          if (Math.abs(r - 242) < 12 && Math.abs(g - 169) < 12 && Math.abs(b - 59) < 12) lager += 1;
        }
      }
      assert.ok(lager > 500, `the personality name is drawn in lager (${lager} pixels)`);
      assert.equal(await page.getByText("Couldn't share the image. Try again.", { exact: true }).count(), 0);
      await page.getByRole('button', { name: 'Share your Wrapped' }).waitFor({ timeout: 5000 });
      ok('Share your Wrapped saves a 1080 x 1920 PNG of the share card');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // 43. Cheering comments, on the post page and in the feed's comment
    // sheet. A second tap takes the cheer back; your own comment has no button.
    {
      const { context, page, errors, mutations, dialogs } = await openContext(browser);
      const sofieCommentId = `${feedSessions[0].id}-c1`;
      await page.goto(`${base}/posts/session/${feedSessions[0].id}`);
      const cheer = page.getByRole('button', { name: "Cheer sofie's comment, 2 cheers" });
      await cheer.waitFor({ timeout: 20000 });
      await page.getByText('On my way 🍻', { exact: true }).waitFor({ timeout: 5000 });
      assert.equal(await page.getByRole('button', { name: /tobi's comment/ }).count(), 0, 'your own comment has no cheer button');
      assert.equal(await cheer.getAttribute('aria-pressed'), 'false');
      // The button changes at once; each save is awaited so the next tap is
      // not dropped as a double tap and the recorded calls are complete.
      const saved = () => page.waitForResponse((response) => response.url().includes('/rpc/toggle_comment_cheer'));
      let save = saved();
      await cheer.click();
      await save;
      const takeBack = page.getByRole('button', { name: "Take back cheers on sofie's comment, 3 cheers" });
      await takeBack.waitFor({ timeout: 5000 });
      assert.equal(await takeBack.getAttribute('aria-pressed'), 'true');
      save = saved();
      await takeBack.click();
      await save;
      await page.getByRole('button', { name: "Cheer sofie's comment, 2 cheers" }).waitFor({ timeout: 5000 });
      assert.deepEqual(
        mutations.filter((mutation) => mutation.table === 'toggle_comment_cheer').map((mutation) => mutation.body),
        [
          { comment_kind: 'session', target_comment_id: sofieCommentId },
          { comment_kind: 'session', target_comment_id: sofieCommentId },
        ]
      );
      ok("on the post page, a mate's comment is cheered and the cheer taken back; your own has no button");

      await page.goto(`${base}/`);
      await page.getByRole('button', { name: "Open comments for mads's session" }).click({ timeout: 20000 });
      await page.getByRole('button', { name: "Cheer sofie's comment, 2 cheers" }).click({ timeout: 10000 });
      await page.getByRole('button', { name: "Take back cheers on sofie's comment, 3 cheers" }).waitFor({ timeout: 5000 });
      ok("in the feed's comment sheet, a comment is cheered the same way");
      assert.deepEqual(dialogs, [], 'no error pop-up');
      assert.deepEqual(errors, []);
      await context.close();
    }

    assert.deepEqual(boundaryErrors, [], 'no flow hit the error screen');
  } finally {
    await browser.close();
    server.kill();
  }
  console.log(`\nnavigation checks passed (${results.length})`);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
