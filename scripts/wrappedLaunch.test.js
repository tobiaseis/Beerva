const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const ts = require('typescript');

const { loadTypeScriptModule } = require('./loadTypeScriptModule');

const root = path.resolve(__dirname, '..');
const read = (relativePath) => {
  const fullPath = path.join(root, relativePath);
  return fs.existsSync(fullPath) ? fs.readFileSync(fullPath, 'utf8') : '';
};

const loadWithMocks = (relativePath, mocks) => {
  const filename = path.join(root, relativePath);
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { esModuleInterop: true, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    fileName: filename,
  });
  const compiled = new Module(filename, module);
  compiled.filename = filename;
  compiled.paths = Module._nodeModulePaths(path.dirname(filename));
  compiled.require = (request) => (
    Object.prototype.hasOwnProperty.call(mocks, request) ? mocks[request] : Module.prototype.require.call(compiled, request)
  );
  compiled._compile(outputText, filename);
  return compiled.exports;
};

const setGlobal = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });

const main = async () => {
  // ---------------------------------------------------------------- push and links

  const copy = loadTypeScriptModule('supabase/functions/_shared/engagementCopy.ts');
  assert.deepEqual(copy.buildWrappedLaunchCopy(), {
    title: 'Your 2026 Wrapped 🍻',
    body: 'Beerva Wrapped 2026 is here. See your year in pints.',
  });
  const sendPush = read('supabase/functions/send-push/index.ts');
  assert.match(sendPush, /\| 'wrapped'/, 'send-push knows the type');
  assert.match(sendPush, /record\.type === 'wrapped'\) \{\s*const wrappedCopy = buildWrappedLaunchCopy\(\);/);
  assert.match(sendPush, /url = `\/\?wrapped=2026&notificationId=\$\{encodeURIComponent\(record\.id\)\}`;/);
  console.log('ok   push: launch copy shared with the app, link to /?wrapped=2026');

  const { getWrappedLaunchParamsFromSearch } = loadTypeScriptModule('src/lib/wrappedLaunchParams.ts');
  assert.deepEqual(getWrappedLaunchParamsFromSearch('?wrapped=2026&notificationId=n1'), { notificationId: 'n1' });
  assert.deepEqual(getWrappedLaunchParamsFromSearch('?wrapped=2026'), { notificationId: null });
  assert.equal(getWrappedLaunchParamsFromSearch('?wrapped=2025'), null);
  assert.equal(getWrappedLaunchParamsFromSearch('?recap=2026-12-07'), null);

  const routing = loadWithMocks('src/lib/nativeNotificationRouting.ts', { 'react-native': { Platform: { OS: 'android' } } });
  assert.deepEqual(
    routing.getNativeNotificationTargetFromUrl('beerva://open/?wrapped=2026&notificationId=n9'),
    { kind: 'wrapped', notificationId: 'n9' }
  );
  const navigator = read('src/navigation/RootNavigator.tsx');
  assert.match(navigator, /const pendingWrappedOpenRef = useRef<WrappedLaunchParams \| null>\(getWrappedLaunchParamsFromUrl\(\)\);/);
  assert.match(navigator, /target\.kind === 'wrapped'\) \{\s*navigationRef\.navigate\('Wrapped', \{ notificationId: target\.notificationId \}\);\s*markNotificationRead\(target\.notificationId\);/);
  assert.match(navigator, /navigationRef\.navigate\('Wrapped', \{ notificationId: pendingWrappedOpen\.notificationId \}\);\s*markNotificationRead\(pendingWrappedOpen\.notificationId\);\s*clearWrappedLaunchParams\(\);/);
  const notifications = read('src/screens/NotificationsScreen.tsx');
  assert.match(notifications, /\| 'wrapped'/);
  assert.match(notifications, /item\.type === 'wrapped'[\s\S]*buildWrappedLaunchCopy\(\)[\s\S]*openWrapped\(item\.id\)/);
  console.log('ok   links: ?wrapped=2026 on the web, the Android push and the notifications list all open Wrapped');

  // ---------------------------------------------------------------- home card

  const { pickHomeContextCard } = loadTypeScriptModule('src/lib/homeContext.ts');
  const pick = (iso, dismissedKeys = []) => pickHomeContextCard({
    now: new Date(iso),
    weeklyStreak: { weeklyStreak: 3, activeThisWeek: false },
    hasActiveChallenge: true,
    dismissedKeys,
  });
  assert.deepEqual(pick('2026-12-13T17:00:00Z'), { kind: 'wrapped', key: 'wrapped:2026' }, 'launch evening: Wrapped first');
  assert.deepEqual(pick('2026-12-14T19:00:00Z'), { kind: 'wrapped', key: 'wrapped:2026' }, 'and the day after');
  assert.equal(pick('2027-01-20T12:00:00Z').kind, 'wrapped', 'still there in January');
  assert.equal(pick('2026-12-14T19:00:00Z', ['wrapped:2026']).kind, 'recap', 'hidden: the next card shows');
  assert.equal(pick('2026-12-13T17:00:00Z', ['wrapped:2026']).kind, 'recap', 'launch evening, hidden: the weekly recap shows');
  assert.notEqual(pick('2026-12-13T16:59:00Z').kind, 'wrapped', 'not before 13 December 18:00');
  assert.notEqual(pick('2027-02-01T05:00:00Z').kind, 'wrapped', 'gone from 1 February 06:00');
  console.log('ok   home card: Wrapped outranks the rest from 13 Dec 18:00 to 1 Feb 06:00, until hidden');

  const feed = read('src/screens/FeedScreen.tsx');
  assert.match(feed, /homeCard\.kind === 'wrapped'[\s\S]*title="Your 2026 Wrapped is here"[\s\S]*navigation\.navigate\('Wrapped'\)/);
  assert.match(read('src/components/HomeContextCard.tsx'), /wrapped: PartyPopper,/);
  const profile = read('src/screens/ProfileScreen.tsx');
  assert.match(profile, /<WrappedProfileRow onOpen=\{\(\) => navigation\.navigate\('Wrapped'\)\} \/>\s*<ThisWeekReceipt/, 'the profile row sits above This week');
  assert.match(read('src/components/me/WrappedProfileRow.tsx'), /if \(!isWrappedOpen\(now\)\) return null;/, 'the row only shows while Wrapped is open');
  console.log('ok   entry points: home card and profile row open Wrapped');

  // ---------------------------------------------------------------- share image

  const { SHARE_IMAGE, SHARE_FILE_NAME } = loadTypeScriptModule('src/lib/wrappedShareImage.ts');
  assert.deepEqual(SHARE_IMAGE, { width: 1080, height: 1920 });
  assert.equal(SHARE_FILE_NAME, 'beerva-wrapped-2026.png');

  // Android: view-shot writes a 1080 x 1920 PNG, expo-sharing opens the sheet.
  const captures = [];
  const sharing = { available: true, calls: [] };
  const nativeShare = loadWithMocks('src/lib/wrappedShare.ts', {
    'react-native-view-shot': { captureRef: async (view, options) => { captures.push(options); return 'file:///tmp/wrapped.png'; } },
    'expo-sharing': {
      isAvailableAsync: async () => sharing.available,
      shareAsync: async (uri, options) => sharing.calls.push({ uri, options }),
    },
  });
  assert.equal(await nativeShare.shareWrappedImage({ current: {} }), 'shared');
  assert.deepEqual(captures.pop(), { format: 'png', quality: 1, result: 'tmpfile', width: 1080, height: 1920 });
  assert.deepEqual(sharing.calls.pop(), { uri: 'file:///tmp/wrapped.png', options: { mimeType: 'image/png', dialogTitle: 'Share your Wrapped', UTI: 'public.png' } });
  sharing.available = false;
  await assert.rejects(() => nativeShare.shareWrappedImage({ current: {} }), /not available/);

  // Web: html2canvas draws the poster node at scale 1; the PNG goes to the
  // share sheet when the browser has one, otherwise it downloads.
  const drawn = [];
  const canvasOf = (width, height) => ({
    width,
    height,
    getContext: () => ({ drawImage: (source, x, y, w, h) => drawn.push({ from: [source.width, source.height], to: [w, h] }) }),
    toBlob: (callback, type) => callback(new Blob(['png bytes'], { type })),
  });
  let rendered = canvasOf(1080, 1920);
  const html2canvasCalls = [];
  const webShare = loadWithMocks('src/lib/wrappedShare.web.ts', {
    html2canvas: { __esModule: true, default: async (element, options) => { html2canvasCalls.push({ element, options }); return rendered; } },
  });
  const links = [];
  setGlobal('document', {
    createElement: (tag) => (tag === 'canvas'
      ? canvasOf(0, 0)
      : { click() { links.push({ href: this.href, download: this.download }); }, remove() {} }),
    body: { appendChild: () => {} },
  });
  setGlobal('URL', Object.assign(function URLStub() {}, { createObjectURL: () => 'blob:wrapped', revokeObjectURL: () => {} }));
  const node = { id: 'poster-node' };

  setGlobal('navigator', {});
  assert.equal(await webShare.shareWrappedImage({ current: node }), 'downloaded', 'no share sheet: the PNG downloads');
  assert.equal(html2canvasCalls[0].element, node, 'the poster node is drawn');
  assert.deepEqual(html2canvasCalls[0].options, { backgroundColor: null, scale: 1, useCORS: true, logging: false });
  assert.deepEqual(links.pop(), { href: 'blob:wrapped', download: 'beerva-wrapped-2026.png' });
  assert.deepEqual(drawn, [], 'already 1080 x 1920: no resize');

  const shared = [];
  setGlobal('navigator', { canShare: () => true, share: async (data) => shared.push(data) });
  rendered = canvasOf(2160, 3840);
  assert.equal(await webShare.shareWrappedImage({ current: node }), 'shared', 'phones: the share sheet with the file');
  assert.deepEqual(drawn.pop(), { from: [2160, 3840], to: [1080, 1920] }, 'a larger drawing is scaled to 1080 x 1920');
  assert.equal(shared[0].files[0].name, 'beerva-wrapped-2026.png');
  assert.equal(shared[0].files[0].type, 'image/png');

  setGlobal('navigator', { canShare: () => true, share: async () => { throw Object.assign(new Error('closed'), { name: 'AbortError' }); } });
  assert.equal(await webShare.shareWrappedImage({ current: node }), 'cancelled', 'closing the share sheet is not an error');
  setGlobal('navigator', { canShare: () => true, share: async () => { throw new Error('blocked'); } });
  await assert.rejects(() => webShare.shareWrappedImage({ current: node }), /blocked/);
  await assert.rejects(() => webShare.shareWrappedImage({ current: null }), /not on screen/);
  console.log('ok   share: 1080 x 1920 PNG; share sheet on Android; share sheet, download or cancel on the web');

  const poster = read('src/components/wrapped/SharePoster.tsx');
  assert.match(poster, /Platform\.OS === 'web' \? SHARE_IMAGE\.width : SHARE_IMAGE\.width \/ PixelRatio\.get\(\)/, '1080 device pixels wide');
  assert.match(poster, /<CardShell kind="share" topInset=\{0\}>/, 'no room for player controls');
  assert.match(poster, /onImageLoad=\{onReady\}/, 'captured once the picture has loaded');
  const screen = read('src/screens/WrappedScreen.tsx');
  assert.match(screen, /kind === 'share' \? <ShareActions state=\{shareState\} onShare=\{startShare\} \/> : null/);
  assert.match(screen, /shareState === 'preparing' && state\.status === 'ready'[\s\S]*<SharePoster ref=\{posterRef\}/);
  assert.match(read('src/components/wrapped/ShareActions.tsx'), /Couldn't share the image\. Try again\./);
  console.log('ok   share card: button on the last card, poster drawn behind the player, error message');

  const pkg = JSON.parse(read('package.json') || '{}');
  assert.equal(pkg.scripts['test:wrapped-launch'], 'node scripts/wrappedLaunch.test.js');
  assert.match(pkg.dependencies['expo-sharing'] || '', /^~14\.0\./);
  assert.equal(pkg.dependencies['react-native-view-shot'], '4.0.3');
  assert.equal(pkg.dependencies.html2canvas, '1.4.1');
  console.log('\nwrapped launch tests passed');
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
