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
  assert.deepEqual(pick('2026-12-14T19:00:00Z'), { kind: 'wrapped', key: 'wrapped:2026' }, 'launch evening: Wrapped first');
  assert.equal(pick('2027-01-20T12:00:00Z').kind, 'wrapped', 'still there in January');
  assert.equal(pick('2026-12-14T19:00:00Z', ['wrapped:2026']).kind, 'recap', 'hidden: the next card shows');
  assert.notEqual(pick('2026-12-14T04:59:00Z').kind, 'wrapped', 'not before 14 December 06:00');
  assert.notEqual(pick('2027-02-01T05:00:00Z').kind, 'wrapped', 'gone from 1 February 06:00');
  console.log('ok   home card: Wrapped outranks the rest from 14 Dec 06:00 to 1 Feb 06:00, until hidden');

  const feed = read('src/screens/FeedScreen.tsx');
  assert.match(feed, /homeCard\.kind === 'wrapped'[\s\S]*title="Your 2026 Wrapped is here"[\s\S]*navigation\.navigate\('Wrapped'\)/);
  assert.match(read('src/components/HomeContextCard.tsx'), /wrapped: PartyPopper,/);
  const profile = read('src/screens/ProfileScreen.tsx');
  assert.match(profile, /<WrappedProfileRow onOpen=\{\(\) => navigation\.navigate\('Wrapped'\)\} \/>\s*<ThisWeekReceipt/, 'the profile row sits above This week');
  assert.match(read('src/components/me/WrappedProfileRow.tsx'), /if \(!isWrappedOpen\(now\)\) return null;/, 'the row only shows while Wrapped is open');
  console.log('ok   entry points: home card and profile row open Wrapped');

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
