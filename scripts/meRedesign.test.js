// Phase 6 of the bar tab redesign, part one: Me and the weekly recap. Checks
// the recap's per-night lines (client side; the SQL is checked on Postgres by
// scripts/sql/weeklyRecapNights.check.mjs) and the Me screen's new blocks.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const { loadTypeScriptModule } = require('./loadTypeScriptModule');

const root = path.resolve(__dirname, '..');
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');

// weeklyRecap.ts imports the Supabase client; stub it for the pure helpers.
const originalLoad = Module._load;
Module._load = function load(request, parent, isMain) {
  if (request === './supabase') return { supabase: {} };
  return originalLoad.call(this, request, parent, isMain);
};
const { mapWeeklyRecap, formatNightDay } = loadTypeScriptModule('src/lib/weeklyRecap.ts');
Module._load = originalLoad;

// 1. Night lines.
{
  const recap = mapWeeklyRecap({
    week_start: '2026-11-23', week_end: '2026-11-29', nights_out: 2,
    nights: [
      { day: '2026-11-27', pubs: ['Kroen', ' ', null], units: '6.24' },
      { day: '2026-11-28', pubs: [], units: 3 },
      { day: null, pubs: ['Ghost'], units: 1 },
    ],
  });
  assert.deepEqual(recap.nights, [
    { day: '2026-11-27', pubs: ['Kroen'], units: 6.2 },
    { day: '2026-11-28', pubs: [], units: 3 },
  ], 'blank pubs and nights without a day are dropped; units round to one decimal');
  assert.deepEqual(mapWeeklyRecap({ week_start: '2026-11-23' }).nights, [], 'an older backend without nights gives an empty list');
  assert.equal(formatNightDay('2026-11-27'), 'Fri 27 Nov');
  assert.equal(formatNightDay('2027-01-01'), 'Fri 1 Jan');
  assert.equal(formatNightDay('2026-11-30'), 'Mon 30 Nov');
}

// 2. The recap is one receipt.
{
  const screen = read('src/screens/WeeklyRecapScreen.tsx');
  assert.match(screen, /<Receipt>[\s\S]*recap\.nights\.map\(\(night\) =>[\s\S]*formatNightDay\(night\.day\)[\s\S]*night\.pubs\.join\(', '\)[\s\S]*night\.units\.toFixed\(1\)/, 'one line per night: day, pubs, units');
  for (const label of ['Nights out', 'Drinks', 'Units', 'Seen by', 'Cheers', 'Comments', 'Weekly streak']) {
    assert.ok(screen.includes(`label="${label}"`), `the receipt keeps ${label}`);
  }
  assert.match(screen, /navigation\.navigate\('ChallengeDetail', \{ challengeSlug: challenge\.slug \}\)/, 'challenge standing still opens the challenge');
  assert.match(screen, /Who was out/);
  assert.match(screen, /goToWeek\(-1\)[\s\S]*goToWeek\(1\)/, 'week arrows stay');
  assert.doesNotMatch(screen, /·|🔥|StatTile/, 'no middle dots, emoji or stat tiles');
}

// 3. Me.
{
  const me = read('src/screens/ProfileScreen.tsx');
  const receipt = read('src/components/me/ThisWeekReceipt.tsx');
  assert.match(me, /<ThisWeekReceipt onOpen=\{\(\) => navigation\.navigate\('WeeklyRecap'\)\} \/>/);
  assert.doesNotMatch(me, /See your week →/, 'no arrow glued to link text');
  assert.match(receipt, /fetchWeeklyRecap\(null\)/, 'this week, from the same recap RPC');
  for (const label of ['Nights out', 'Units', 'Seen by']) {
    assert.ok(receipt.includes(`label="${label}"`), `This week shows ${label}`);
  }
  assert.match(me, /<WeeklyStreakBadge/, 'the weekly streak line stays in the header');
  assert.match(me, /navigation\.navigate\('Settings'\)/, 'gear for Settings');
  assert.doesNotMatch(me, / · /, 'no middle-dot meta strings');
}

console.log('me redesign checks passed');
