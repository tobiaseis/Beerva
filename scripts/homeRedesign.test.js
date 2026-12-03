// Phase 3 of the bar tab redesign: Home. Checks the pure helpers (which card
// Home shows, how a crawl names its route, how notifications are grouped) and
// that the new pieces are wired in without dropping anything the old Home had.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTypeScriptModule } = require('./loadTypeScriptModule');

const root = path.resolve(__dirname, '..');
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');

// 1. Which card Home shows: recap, then streak at risk, then the challenge.
{
  const { pickHomeContextCard, getStreakNudgeCopy, formatChallengeCardLine } = loadTypeScriptModule('src/lib/homeContext.ts');
  const streakAtRisk = { weeklyStreak: 5, activeThisWeek: false };
  const streakSafe = { weeklyStreak: 5, activeThisWeek: true };
  const noStreak = { weeklyStreak: 0, activeThisWeek: false };
  const pick = (iso, extra = {}) => pickHomeContextCard({
    now: new Date(iso),
    weeklyStreak: noStreak,
    hasActiveChallenge: false,
    dismissedKeys: [],
    ...extra,
  });

  // Copenhagen is UTC+1 in winter. Sunday 29 Nov 2026 18:30 local.
  assert.deepEqual(pick('2026-11-29T17:30:00Z'), { kind: 'recap', key: 'recap:2026-11-23', weekStart: '2026-11-23' });
  // Sunday 17:30 local: too early for the recap, but the streak is at risk.
  assert.deepEqual(
    pick('2026-11-29T16:30:00Z', { weeklyStreak: streakAtRisk }),
    { kind: 'streak', key: 'streak:2026-11-23', weeks: 5, weekday: 7 }
  );
  // Monday 01:00 local still belongs to Sunday night.
  assert.equal(pick('2026-11-30T00:00:00Z').weekStart, '2026-11-23');
  // Monday morning and all of Tuesday show last week's recap.
  assert.equal(pick('2026-11-30T09:00:00Z').weekStart, '2026-11-23');
  assert.equal(pick('2026-12-01T22:00:00Z').weekStart, '2026-11-23');
  // Wednesday: no recap. The challenge shows if there is one.
  assert.equal(pick('2026-12-02T09:00:00Z'), null);
  assert.deepEqual(pick('2026-12-02T09:00:00Z', { hasActiveChallenge: true }), { kind: 'challenge', key: 'challenge' });
  // Thursday evening, not out yet this week: streak at risk.
  assert.deepEqual(
    pick('2026-12-03T19:00:00Z', { weeklyStreak: streakAtRisk, hasActiveChallenge: true }),
    { kind: 'streak', key: 'streak:2026-11-30', weeks: 5, weekday: 4 }
  );
  // Already out this week, or no streak to lose: no streak card.
  assert.deepEqual(pick('2026-12-03T19:00:00Z', { weeklyStreak: streakSafe, hasActiveChallenge: true }).kind, 'challenge');
  assert.equal(pick('2026-12-03T19:00:00Z', { weeklyStreak: noStreak }), null);
  // Wednesday is too early to nag.
  assert.equal(pick('2026-12-02T19:00:00Z', { weeklyStreak: streakAtRisk }), null);
  // The recap wins over the streak on Sunday evening.
  assert.equal(pick('2026-11-29T18:00:00Z', { weeklyStreak: streakAtRisk }).kind, 'recap');
  // A dismissed card steps aside for the next one.
  assert.deepEqual(
    pick('2026-11-30T09:00:00Z', { hasActiveChallenge: true, dismissedKeys: ['recap:2026-11-23'] }),
    { kind: 'challenge', key: 'challenge' }
  );
  assert.equal(pick('2026-12-03T19:00:00Z', { weeklyStreak: streakAtRisk, dismissedKeys: ['streak:2026-11-30'] }), null);
  // Summer time (UTC+2): Sunday 28 Jun 2026 18:10 local.
  assert.equal(pick('2026-06-28T16:10:00Z').weekStart, '2026-06-22');
  assert.equal(pick('2026-06-28T15:50:00Z'), null);
  // Year boundary: Monday 4 Jan 2027 shows the week of 28 Dec (once the
  // Wrapped card, which outranks it until February, is hidden).
  assert.equal(pick('2027-01-04T10:00:00Z', { dismissedKeys: ['wrapped:2026'] }).weekStart, '2026-12-28');

  assert.deepEqual(getStreakNudgeCopy(5, 4), {
    title: 'Keep your 5-week streak',
    body: 'You haven\'t been out this week yet. One night out by Sunday keeps it going.',
  });
  assert.equal(getStreakNudgeCopy(1, 7).title, 'Keep your 1-week streak');
  assert.equal(getStreakNudgeCopy(3, 7).body, 'You haven\'t been out this week yet. One night out today keeps it going.');

  assert.equal(formatChallengeCardLine(2, '33.8 units'), 'You\'re #2 with 33.8 units');
  assert.equal(formatChallengeCardLine(null, '0.0 units'), '0.0 units so far');
}

// 2. A crawl names its route by place, without glued arrows.
{
  const { getCrawlPlaceTitle, getCrawlVia, formatCrawlTally } = loadTypeScriptModule('src/lib/postPlace.ts');
  assert.equal(getCrawlPlaceTitle([]), 'Pub crawl');
  assert.equal(getCrawlPlaceTitle(['Kroen']), 'Kroen');
  assert.equal(getCrawlPlaceTitle(['Kroen', 'Bodega']), 'Kroen to Bodega');
  assert.equal(getCrawlPlaceTitle(['Kroen', ' ', 'Bodega', 'Ølbaren']), 'Kroen to Ølbaren');
  assert.equal(getCrawlVia(['Kroen', 'Bodega']), null);
  assert.equal(getCrawlVia(['A', 'B', 'C']), 'via B');
  assert.equal(getCrawlVia(['A', 'B', 'C', 'D']), 'via B and C');
  assert.equal(getCrawlVia(['A', 'B', 'C', 'D', 'E']), 'via B, C and D');
  assert.equal(getCrawlVia(['A', 'B', 'C', 'D', 'E', 'F']), 'via B, C and 2 more');
  assert.equal(formatCrawlTally({ barCount: 3, drinkCount: 7, truePints: 4.24 }), '3 bars, 7 drinks, 4.2 true pints');
  assert.equal(formatCrawlTally({ barCount: 1, drinkCount: 1, truePints: 1 }), '1 bar, 1 drink, 1 true pint');

  const { isWithinPhotoNudgeWindow } = loadTypeScriptModule('src/lib/postPlace.ts');
  const now = new Date('2026-11-30T12:00:00Z');
  assert.equal(isWithinPhotoNudgeWindow('2026-11-30T01:00:00Z', now), true);
  assert.equal(isWithinPhotoNudgeWindow('2026-11-28T12:30:00Z', now), true);
  assert.equal(isWithinPhotoNudgeWindow('2026-11-28T11:30:00Z', now), false, 'old posts are left alone');
  assert.equal(isWithinPhotoNudgeWindow(null, now), false);
}

// 3. Notifications are grouped as Today, This week and Earlier.
{
  const { groupNotificationRows } = loadTypeScriptModule('src/lib/notificationGroups.ts');
  const now = new Date(2026, 10, 30, 14, 0); // local time, so the test is time zone proof
  const at = (day, hour) => new Date(2026, 10, day, hour, 0).toISOString();
  const items = [
    { id: 'a', created_at: at(30, 9) },
    { id: 'b', created_at: at(30, 0) },
    { id: 'c', created_at: at(29, 23) },
    { id: 'd', created_at: at(24, 8) },
    { id: 'e', created_at: at(23, 23) },
    { id: 'f', created_at: null },
  ];
  const rows = groupNotificationRows(items, now);
  assert.deepEqual(rows.map((row) => (row.kind === 'header' ? `# ${row.title}` : row.notification.id)), [
    '# Today', 'a', 'b',
    '# This week', 'c', 'd',
    '# Earlier', 'e', 'f',
  ]);
  assert.deepEqual(rows.map((row) => row.key), ['header-today', 'a', 'b', 'header-week', 'c', 'd', 'header-earlier', 'e', 'f']);
  // Empty groups get no header, and nothing at all gives nothing.
  assert.deepEqual(groupNotificationRows([{ id: 'x', created_at: at(1, 12) }], now).map((row) => row.key), ['header-earlier', 'x']);
  assert.deepEqual(groupNotificationRows([], now), []);
  // A timestamp slightly in the future (clock skew) still counts as today.
  assert.equal(groupNotificationRows([{ id: 'y', created_at: new Date(2026, 10, 30, 14, 5).toISOString() }], now)[0].title, 'Today');
}

// 4. Wiring: Home keeps every feature and gains the new pieces.
{
  const feed = read('src/screens/FeedScreen.tsx');
  const crawlCard = read('src/components/PubCrawlFeedCard.tsx');
  const notifications = read('src/screens/NotificationsScreen.tsx');

  // "Out now" strip replaces the header button; the sheet and preview stay.
  const strip = read('src/components/OutNowStrip.tsx');
  assert.match(strip, /if \(sessions\.length === 0\) return null;/, 'the strip hides when nobody is out');
  assert.match(strip, /onPress=\{\(\) => onPreviewSession\(session\)\}/, 'each avatar opens that mate\'s live photos');
  assert.match(strip, /onPress=\{onSeeAll\}/, 'See all opens the full list');
  assert.match(strip, /<PulseDot \/>/, 'the live dot is the shared pulse, which respects reduced motion');
  assert.match(read('src/components/PulseDot.tsx'), /useReducedMotion\(\)/);
  assert.match(feed, /<OutNowStrip\s+sessions=\{liveMateSessions\}\s+onPreviewSession=\{openLiveSessionPreview\}\s+onSeeAll=\{\(\) => setLiveMateSheetVisible\(true\)\}/);
  assert.doesNotMatch(feed, /LiveMateButton/, 'the header button is gone');
  assert.match(feed, /<LiveMateSessionsSheet/);
  assert.match(feed, /<LiveSessionPhotoPreviewModal/);
  assert.match(feed, /<View style=\{styles\.headerActions\}>[\s\S]*navigation\.navigate\('Notifications'\)/, 'the bell stays in the header');

  // One context card at a time.
  assert.match(feed, /useHomeContextCard\(/);
  assert.match(feed, /<HomeContextCard/);
  assert.match(feed, /navigation\.navigate\('WeeklyRecap', \{ weekStart: homeCard\.weekStart \}\)/, 'the recap card opens that week');
  assert.match(feed, /navigation\.navigate\('Record'\)/, 'the streak card opens Log');
  assert.match(feed, /navigation\.navigate\('ChallengeDetail', \{ challengeSlug: activeChallengeSummary\.slug \}\)/, 'the challenge card opens the challenge');
  assert.doesNotMatch(feed, /\{activeChallengeSummary\.title\} - /, 'no dash-joined meta string');
  const hook = read('src/lib/useHomeContextCard.ts');
  assert.match(hook, /AsyncStorage/, 'dismissed cards are remembered');
  assert.match(hook, /useWeeklyStreak\(/, 'the streak card reads the weekly streak');

  // Post cards lead with the place, in the display face.
  for (const [label, source] of [['session card', feed], ['crawl card', crawlCard]]) {
    assert.match(source, /<Text style=\{styles\.placeTitle\}/, `${label} shows the place as its title`);
    const block = source.slice(source.indexOf('  placeTitle: {'));
    assert.match(block.slice(0, 300), /fontFamily: fontFamily\.display/, `${label} place title uses the display face`);
    assert.match(source, /<Receipt>/, `${label} More stats is a receipt`);
    assert.doesNotMatch(source, /styles\.detailPill/, `${label} has no stat pills left`);
  }
  assert.match(feed, /onPress=\{\(\) => openMaps\(item\.pub_name\)\}/, 'the place still opens Maps');
  assert.match(feed, /showPhotoNudge = isOwnPost && sessionPhotoUrls\.length === 0 && isWithinPhotoNudgeWindow\(item\.created_at, new Date\(\)\)/, 'own recent posts without photos get the nudge');
  assert.match(feed, /showPhotoNudge \? \([\s\S]*?onPress=\{\(\) => onEditSession\(item\)\}/, 'the nudge opens the post editor, where photos are added');
  assert.match(feed, /Add a photo/);
  assert.match(feed, /<ReceiptRow label="Units" value=\{formatStatNumber\(units\)\} \/>/);
  assert.match(feed, /<ReceiptRow label="Drinks"/);
  assert.match(feed, /<ReceiptRow label="True pints"/);
  assert.match(feed, /<ReceiptRow label="Avg ABV"/);
  assert.match(crawlCard, /getCrawlPlaceTitle\(/);
  assert.match(crawlCard, /formatCrawlTally\(summary\)/);
  assert.doesNotMatch(crawlCard, /' - '|\} - \$\{/, 'no dash-joined tally');
  assert.match(crawlCard, /<ReceiptRow label="Units" value=\{formatStatNumber\(summary\.units\)\} \/>/);
  assert.match(crawlCard, /<ReceiptRow label="Bars"/);

  const receipt = read('src/components/Receipt.tsx');
  assert.match(receipt, /colors\.paper\b/, 'the receipt is printed on paper');
  assert.match(receipt, /colors\.paperInk/);
  assert.match(receipt, /tabular-nums/, 'receipt numbers line up');
  assert.match(receipt, /export const ReceiptRow/);
  assert.match(receipt, /export const ReceiptLine/);

  // Notifications grouped, actions kept.
  assert.match(notifications, /groupNotificationRows\(notifications, /);
  assert.match(notifications, /data=\{listRows\}/);
  assert.match(notifications, /row\.kind === 'header'/);
  for (const action of ['Rate hangover', 'See your week', 'Log a night', 'I\'ll be there', 'View challenge']) {
    assert.ok(notifications.includes(action), `notifications keep the "${action}" action`);
  }
}

console.log('home redesign checks passed');
