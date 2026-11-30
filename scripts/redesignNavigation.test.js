const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const ts = require('typescript');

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

const main = async () => {
  const navigator = read('src/navigation/RootNavigator.tsx');

  // Tabs: Home · Compete · Log · Mates · Me. Internal route names stay the same
  // so every existing navigate('MainTabs', { screen: ... }) call keeps working.
  const tabOrder = [...navigator.matchAll(/<Tab\.Screen\s+name="(\w+)"/g)].map((match) => match[1]);
  assert.deepEqual(tabOrder, ['Feed', 'Legends', 'Record', 'People', 'Profile'], 'tab order is Home, Compete, Log, Mates, Me');
  assert.match(navigator, /tabBarLabel:\s*'Home'/);
  assert.match(navigator, /tabBarLabel:\s*'Compete'/);
  assert.match(navigator, /tabBarLabel:\s*liveClock\.label \?\? 'Log'/, 'the Log tab shows the live timer while a night is running');
  assert.match(navigator, /tabBarLabel:\s*'Mates'/);
  assert.match(navigator, /tabBarLabel:\s*'Me'/);
  assert.match(navigator, /tabBarItemStyle:\s*\{\s*paddingVertical:\s*0,/, 'web tab labels have room to show');
  assert.match(navigator, /const liveClock = useActiveSessionClock\(\);/);

  // URLs: new paths, old ones kept as aliases.
  assert.match(navigator, /Feed:\s*''/);
  assert.match(navigator, /Legends:\s*\{\s*path:\s*'compete',\s*alias:\s*\['legends'\]\s*\}/);
  assert.match(navigator, /Record:\s*\{\s*path:\s*'log',\s*alias:\s*\['record'\]\s*\}/);
  assert.match(navigator, /People:\s*\{\s*path:\s*'mates',\s*alias:\s*\['people'\]\s*\}/);
  assert.match(navigator, /Profile:\s*\{\s*path:\s*'me',\s*alias:\s*\['profile'\]\s*\}/);

  // Settings.
  assert.match(navigator, /Settings:\s*\{ showPushReminderHint\?: boolean \} \| undefined;/);
  assert.match(navigator, /Settings:\s*'settings'/);
  assert.match(navigator, /<Stack\.Screen name="Settings" component=\{SettingsScreen\} \/>/);
  assert.match(navigator, /navigationRef\.navigate\('Settings', \{ showPushReminderHint: true \}\)/, 'the push reminder points at the push switch in Settings');

  const settings = read('src/screens/SettingsScreen.tsx');
  assert.ok(settings, 'Settings screen should exist');
  assert.match(settings, /enablePushNotifications\(\)/, 'push can be turned on');
  assert.match(settings, /disablePushNotifications\(\)/, 'push can be turned off');
  assert.match(settings, /getPushSupportInfo\(\)/, 'unsupported devices get the reason');
  assert.match(settings, /This is the button/, 'the push reminder hint still shows');
  assert.match(settings, /engagement_pushes_enabled: next/, 'weekend reminders can be turned off');
  assert.match(settings, /Weekend reminders & weekly recap/);
  assert.match(settings, /profile\?\.is_admin === true/, 'admins still reach admin tools');
  assert.match(settings, /navigation\.navigate\('AdminTools'\)/);
  assert.match(settings, /supabase\.auth\.signOut\(\)/, 'people can still log out');

  const me = read('src/screens/ProfileScreen.tsx');
  assert.match(me, /navigation\.navigate\('Settings'\)/, 'Me has a way into Settings');
  assert.match(me, /accessibilityLabel="Settings"/);
  assert.match(me, /navigation\.navigate\('Settings', \{ showPushReminderHint: true \}\)/, 'old links to the hint on Me forward to Settings');
  assert.doesNotMatch(me, /enablePushNotifications|signOut\(\)/, 'settings no longer live in the profile body');

  // Compete: challenges first.
  const compete = read('src/screens/PubLegendsScreen.tsx');
  assert.match(compete, /useState<'pub-legends' \| 'challenges'>\('challenges'\)/, 'Compete opens on challenges');
  assert.match(compete, /<Text style=\{styles\.title\}>Compete<\/Text>/);
  const header = compete.slice(compete.indexOf('const renderHeader'));
  assert.ok(header.indexOf('setActiveSegment(\'challenges\')') < header.indexOf('setActiveSegment(\'pub-legends\')'), 'the Challenges segment comes first');

  // PWA shortcut.
  const manifest = JSON.parse(read('public/manifest.json'));
  assert.equal(manifest.shortcuts[0].short_name, 'Log');
  assert.equal(manifest.shortcuts[0].url, '/?tab=record', 'the shortcut keeps its working link');

  // Live clock.
  let rows = [];
  const calls = [];
  const clock = loadWithMocks('src/lib/activeSessionClock.ts', {
    './supabase': {
      supabase: {
        from: (table) => {
          const query = { table, filters: {} };
          const builder = {
            select: () => builder,
            eq: (column, value) => { query.filters[column] = value; return builder; },
            order: () => builder,
            limit: () => builder,
            maybeSingle: async () => ({ data: rows.find((row) => row.table === table) || null, error: null }),
            then: (resolve) => resolve({ data: rows.filter((row) => row.table === table), error: null }),
          };
          calls.push(query);
          return builder;
        },
      },
    },
    './authSession': { getCurrentUserId: async () => 'me' },
  });
  const now = Date.parse('2026-11-30T21:00:00Z');
  assert.equal(clock.formatLiveDuration('2026-11-30T20:58:00Z', now), '0:02');
  assert.equal(clock.formatLiveDuration('2026-11-30T19:36:00Z', now), '1:24');
  assert.equal(clock.formatLiveDuration('2026-11-30T08:55:00Z', now), '12:05');
  assert.equal(clock.formatLiveDuration('2026-11-29T08:00:00Z', now), '24h+');
  assert.equal(clock.formatLiveDuration('2026-11-30T21:05:00Z', now), '0:00', 'clock skew never goes negative');
  assert.equal(clock.formatLiveDuration('nonsense', now), null);
  assert.equal(clock.describeLiveDuration('2026-11-30T19:36:00Z', now), 'Live night, 1 hour 24 minutes');

  rows = [];
  assert.equal(await clock.fetchActiveSessionStart(), null, 'no active session');
  rows = [{ table: 'sessions', started_at: '2026-11-30T19:36:00Z', pub_crawl_id: null }];
  assert.equal(await clock.fetchActiveSessionStart(), '2026-11-30T19:36:00Z');
  assert.deepEqual(calls.find((call) => call.table === 'sessions').filters, { user_id: 'me', status: 'active' });
  rows = [
    { table: 'sessions', started_at: '2026-11-30T20:30:00Z', pub_crawl_id: 'crawl-1' },
    { table: 'pub_crawls', started_at: '2026-11-30T18:00:00Z' },
  ];
  assert.equal(await clock.fetchActiveSessionStart(), '2026-11-30T18:00:00Z', 'a crawl times the whole night, not the current stop');

  let heard = 0;
  const unsubscribe = clock.subscribeActiveSessionChanged(() => { heard += 1; });
  clock.notifyActiveSessionChanged();
  unsubscribe();
  clock.notifyActiveSessionChanged();
  assert.equal(heard, 1, 'listeners hear changes until they unsubscribe');

  assert.match(read('src/screens/RecordScreen.tsx'), /notifyActiveSessionChanged\(\);\s*\}, \[activeSession\?\.id\]\);/, 'Log announces when a night starts or ends');
  const hook = read('src/lib/useActiveSessionClock.ts');
  assert.match(hook, /subscribeActiveSessionChanged\(/);
  assert.match(hook, /AppState\.addEventListener\('change'/, 'the tab refreshes when the app comes back');
};

main()
  .then(() => console.log('redesign navigation checks passed'))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
