// Design and accessibility audit of the built PWA, using the same fixture
// backend as captureScreens.js. For every screen at 360 and 390 px wide it
// reports:
//   - controls (buttons, links, tabs, switches, inputs) without a name
//   - tap targets smaller than 44 x 44 px (24 px for text-only links, WCAG 2.5.8)
//   - text below WCAG AA contrast (4.5:1, or 3:1 for large text)
//   - small labels in uppercase or letter-spaced (checklist item 1)
//   - middle dots and arrows glued to text (checklist item 2)
//   - how much of the screen is brass (checklist item 6, at most about 5%)
//
// Usage: npm run build:web && node scripts/qa/auditScreens.js [--strict]
// With --strict it exits non-zero when anything is found.
// Needs Playwright with Chromium. No request reaches the real Supabase project.

const path = require('node:path');
const { spawn } = require('node:child_process');
const { PNG } = require('pngjs');
const { ME, profiles, feedSessions, challenge, rpc, tables, activeSession, activeSessionBeers, LIVE_SESSION_ID, MATE } = require('./fixtures');
const { acceptRealtime } = require('./fakeRealtime');

let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  console.error('Playwright is not installed. Run: npm i -D playwright && npx playwright install chromium');
  process.exit(1);
}

const strict = process.argv.includes('--strict');
const root = path.resolve(__dirname, '..', '..');
const port = 4183;
const REF = 'yzrfihijpusvjypypnip';
const nowSec = Math.floor(Date.now() / 1000);
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const user = { id: ME, aud: 'authenticated', role: 'authenticated', email: 'qa@example.com', user_metadata: { username: 'tobi' }, app_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
const authSession = { access_token: `${b64({ alg: 'HS256' })}.${b64({ sub: ME, exp: nowSec + 60 * 86400 })}.sig`, refresh_token: 'qa', token_type: 'bearer', expires_in: 60 * 86400, expires_at: nowSec + 60 * 86400, user };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

const screens = [
  ['home', '/'],
  ['compete', '/compete'],
  ['log', '/log'],
  ['mates', '/mates'],
  ['me', '/me'],
  ['settings', '/settings'],
  ['notifications', '/notifications'],
  ['post-detail', `/posts/session/${feedSessions[0].id}`],
  ['challenge', `/challenges/${challenge.slug}`],
  ['recap', '/recap/2026-11-23'],
  ['user-profile', `/users/${Object.keys(profiles)[1]}`],
  // A night in progress, and its review step.
  ['log-live', '/log', { live: true }],
  ['log-review', '/log', { live: true, click: 'End night' }],
  ['mate-challenge', `/compete/mate/${MATE.LIVE}`],
  ['mate-challenge-finished', `/compete/mate/${MATE.DONE}`],
  ['new-mate-challenge', '/challenge-a-mate'],
];
const viewports = [{ width: 390, height: 844 }, { width: 360, height: 780 }];
const BRASS = [0xf0, 0xa9, 0x3a];
const BRASS_LIMIT = 0.05;
// Accepted exceptions, each with its reason. Keep this list short.
const BRASS_EXCEPTIONS = {
  log: { limit: 0.06, reason: 'the full-width "Start the night" button is the primary action, and brass marks it' },
};
const MIN_TARGET = 44;

const liveStartedAt = new Date(Date.now() - 84 * 60000).toISOString();

const handleSupabase = (route, live = false) => {
  const request = route.request();
  const url = new URL(request.url());
  const liveTable = url.pathname.slice('/rest/v1/'.length);
  if (live && liveTable === 'sessions' && url.searchParams.get('status') === 'eq.active') {
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { ...CORS, 'content-range': '0-0/*' }, body: JSON.stringify([activeSession(liveStartedAt)]) });
  }
  if (live && liveTable === 'session_beers' && url.searchParams.get('session_id') === `eq.${LIVE_SESSION_ID}`) {
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { ...CORS, 'content-range': '0-0/*' }, body: JSON.stringify(activeSessionBeers) });
  }
  const json = (body) => route.fulfill({ status: 200, contentType: 'application/json', headers: { ...CORS, 'content-range': '0-0/*' }, body: JSON.stringify(body) });
  if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
  if (url.pathname.startsWith('/auth/v1/')) return json(url.pathname.includes('/user') ? user : authSession);
  const wantsObject = (request.headers().accept || '').includes('vnd.pgrst.object');
  const reply = (rows) => json(wantsObject ? (Array.isArray(rows) ? rows[0] || null : rows) : rows);
  if (url.pathname.startsWith('/rest/v1/rpc/')) {
    const name = url.pathname.slice('/rest/v1/rpc/'.length);
    return reply(rpc[name] ? rpc[name](request.postDataJSON ? request.postDataJSON() : null) : []);
  }
  const table = url.pathname.slice('/rest/v1/'.length);
  if (request.method() !== 'GET' && request.method() !== 'HEAD') return route.fulfill({ status: 204, headers: CORS, body: '' });
  return reply(tables[table] ? tables[table](url.searchParams) : []);
};

// Runs in the page. Collects every finding for the visible viewport.
const inspectPage = ({ minTarget }) => {
  const parse = (value) => {
    const match = value && value.match(/rgba?\(([^)]+)\)/);
    if (!match) return null;
    const [r, g, b, a = '1'] = match[1].split(',').map((part) => part.trim());
    return [Number(r), Number(g), Number(b), Number(a)];
  };
  const luminance = ([r, g, b]) => {
    const channel = (value) => {
      const v = value / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  };
  const blend = (top, bottom) => {
    const a = top[3];
    return [0, 1, 2].map((i) => top[i] * a + bottom[i] * (1 - a)).concat(1);
  };
  const backgroundOf = (element) => {
    const layers = [];
    for (let node = element; node; node = node.parentElement) {
      const color = parse(getComputedStyle(node).backgroundColor);
      if (color && color[3] > 0) {
        layers.push(color);
        if (color[3] >= 1) break;
      }
    }
    let result = [21, 17, 14, 1]; // the room colour behind everything
    for (let i = layers.length - 1; i >= 0; i -= 1) result = blend(layers[i], result);
    return result;
  };
  const visible = (element) => {
    const box = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return box.width > 0 && box.height > 0 && box.bottom > 0 && box.top < window.innerHeight
      && style.visibility !== 'hidden' && Number(style.opacity) > 0.05;
  };
  const describe = (element) => (element.getAttribute('aria-label') || element.innerText || element.getAttribute('placeholder') || element.tagName).trim().replace(/\s+/g, ' ').slice(0, 60);

  const findings = { unnamed: [], smallTargets: [], lowContrast: [], shouting: [], punctuation: [] };

  // Anything a keyboard can reach counts, including pressables without a role.
  const controls = [...new Set(document.querySelectorAll('[role="button"], [role="link"], [role="tab"], [role="switch"], a[href], button, input, textarea, [tabindex="0"]'))]
    .filter(visible);
  for (const control of controls) {
    const name = (control.getAttribute('aria-label') || control.innerText || control.getAttribute('placeholder') || control.getAttribute('title') || '').trim();
    if (!name) findings.unnamed.push(control.outerHTML.slice(0, 120));
    // Text-only links (no icon, no button shape) sit inside titles and
    // sentences; WCAG 2.5.8 asks 24 px of those. Button-shaped and icon
    // controls get the full 44 px.
    const box = control.getBoundingClientRect();
    const style = getComputedStyle(control);
    const shaped = (parse(style.backgroundColor) || [0, 0, 0, 0])[3] > 0 || parseFloat(style.borderTopWidth) > 0;
    const textOnly = !shaped && !control.querySelector('svg, img') && control.tagName !== 'INPUT' && control.tagName !== 'TEXTAREA';
    const minimum = textOnly ? 24 : minTarget;
    if (box.width < minimum || box.height < minimum) {
      findings.smallTargets.push(`${describe(control)} (${Math.round(box.width)}x${Math.round(box.height)}${textOnly ? ', text link' : ''})`);
    }
  }

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const seen = new Set();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent.trim();
    const element = node.parentElement;
    if (!text || !element || seen.has(element) || !visible(element)) continue;
    seen.add(element);
    const style = getComputedStyle(element);
    const color = parse(style.color);
    if (!color) continue;
    const background = backgroundOf(element);
    const foreground = blend(color, background);
    const l1 = luminance(foreground);
    const l2 = luminance(background);
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    const size = parseFloat(style.fontSize);
    const bold = Number(style.fontWeight) >= 700 || /Bold|SemiBold|ExtraBold/.test(style.fontFamily);
    const large = size >= 24 || (bold && size >= 18.66);
    if (ratio < (large ? 3 : 4.5)) findings.lowContrast.push(`"${text.slice(0, 40)}" ${ratio.toFixed(2)}:1 at ${size}px`);
    const spacing = parseFloat(style.letterSpacing) || 0;
    if (size < 15 && (style.textTransform === 'uppercase' || spacing > 0.5)) findings.shouting.push(`"${text.slice(0, 40)}"`);
    if (/ · | – .* · |→|->/.test(text) || / - [A-Za-z#0-9]/.test(text)) findings.punctuation.push(`"${text.slice(0, 60)}"`);
  }
  return findings;
};

const brassShare = (buffer) => {
  const png = PNG.sync.read(buffer);
  let brass = 0;
  const total = png.width * png.height;
  for (let i = 0; i < png.data.length; i += 4) {
    const distance = Math.abs(png.data[i] - BRASS[0]) + Math.abs(png.data[i + 1] - BRASS[1]) + Math.abs(png.data[i + 2] - BRASS[2]);
    if (distance < 60) brass += 1;
  }
  return brass / total;
};

(async () => {
  const server = spawn(process.execPath, [path.join(root, 'scripts', 'serve-dist.js')], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const browser = await chromium.launch();
  let problems = 0;
  try {
    for (const viewport of viewports) {
     for (const live of [false, true]) {
      const context = await browser.newContext({ viewport, deviceScaleFactor: 1, serviceWorkers: 'block' });
      await context.addInitScript(([key, value, userId]) => {
        window.localStorage.setItem(key, value);
        window.localStorage.setItem(`beerva.pushReminder.seen.${userId}`, '1');
        window.localStorage.setItem('beerva.installPrompt.dismissedAt', String(Date.now()));
      }, [`sb-${REF}-auth-token`, JSON.stringify(authSession), ME]);
      await context.routeWebSocket(/.*/, (ws) => acceptRealtime(ws));
      await context.route('**/*', (route) => {
        const url = new URL(route.request().url());
        if (url.hostname === 'localhost') return route.continue();
        if (url.hostname.endsWith('supabase.co')) return handleSupabase(route, live);
        return route.abort();
      });
      const page = await context.newPage();
      for (const [name, route, options = {}] of screens) {
        if (Boolean(options.live) !== live) continue;
        await page.goto(`http://localhost:${port}${route}`);
        await page.waitForTimeout(2200);
        if (options.click) {
          await page.getByText(options.click, { exact: true }).first().click();
          await page.waitForTimeout(800);
        }
        const findings = await page.evaluate(inspectPage, { minTarget: MIN_TARGET });
        const share = brassShare(await page.screenshot());
        const label = `${name} @${viewport.width}`;
        const lines = [];
        if (findings.unnamed.length) lines.push(`unnamed controls: ${findings.unnamed.length}\n      ${findings.unnamed.join('\n      ')}`);
        if (findings.smallTargets.length) lines.push(`targets under ${MIN_TARGET}px: ${findings.smallTargets.join(', ')}`);
        if (findings.lowContrast.length) lines.push(`low contrast: ${findings.lowContrast.join(', ')}`);
        if (findings.shouting.length) lines.push(`uppercase or tracked small labels: ${findings.shouting.join(', ')}`);
        if (findings.punctuation.length) lines.push(`middle dots or glued arrows: ${findings.punctuation.join(', ')}`);
        const exception = BRASS_EXCEPTIONS[name];
        if (share > (exception ? exception.limit : BRASS_LIMIT)) lines.push(`brass covers ${(share * 100).toFixed(1)}% of the screen`);
        else if (exception && share > BRASS_LIMIT) console.log(`    accepted: brass ${(share * 100).toFixed(1)}% because ${exception.reason}`);
        problems += lines.length;
        console.log(`${lines.length ? 'FIND' : 'ok  '} ${label} (brass ${(share * 100).toFixed(1)}%)`);
        lines.forEach((line) => console.log(`    ${line}`));
      }
      await context.close();
     }
    }
  } finally {
    await browser.close();
    server.kill();
  }
  console.log(`\naudit finished: ${problems} finding group(s)`);
  if (strict && problems > 0) process.exit(1);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
