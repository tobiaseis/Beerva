// Phase 4 of the bar tab redesign: Log. Checks the pure helpers (one-tap
// drinks, recent pubs, the running tab) and that the idle, live and publish
// steps are wired without dropping anything the old Record screen did.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTypeScriptModule } = require('./loadTypeScriptModule');

const root = path.resolve(__dirname, '..');
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');

const {
  pickQuickAddDrinks,
  toQuickAddDraft,
  summarizeNight,
  pickRecentPubs,
  QUICK_ADD_LIMIT,
} = loadTypeScriptModule('src/lib/logNight.ts');

// 1. One-tap drinks: your last three different known drinks, tonight first.
{
  const at = (minutes) => new Date(Date.UTC(2026, 10, 30, 20, minutes)).toISOString();
  const tonight = [
    { beer_name: 'Tuborg Classic', volume: '50cl', consumed_at: at(10) },
    { beer_name: 'gin hass', volume: '33cl', consumed_at: at(40) },
  ];
  const history = [
    { beer_name: 'Tuborg Classic', volume: '50cl', consumed_at: at(0) },
    { beer_name: 'Mystery Ale', volume: '33cl', consumed_at: at(1) },
    { beer_name: 'Carlsberg Hof', volume: '33cl', consumed_at: at(2), excluded_from_stats: true },
    { beer_name: 'Mikkeller Burst IPA', volume: '33cl', consumed_at: at(3), beverage_submission_id: 'sub-1' },
    { beer_name: 'Tuborg Classic', volume: '33cl', consumed_at: at(4) },
    { beer_name: 'Mikkeller Visions Lager', volume: 'pint', consumed_at: at(5) },
  ];
  const picks = pickQuickAddDrinks(tonight, history);
  assert.equal(QUICK_ADD_LIMIT, 3);
  assert.deepEqual(picks.map((drink) => [drink.label, drink.detail]), [
    ['Gin Hass', ''], // newest tonight; a mixed drink has a fixed counted measure
    ['Tuborg Classic', '50cl'], // tonight, so ahead of anything older
    ['Mikkeller Visions Lager', 'Pint'], // the newest drink from earlier nights
  ]);
  assert.equal(picks[0].volume, '4cl', 'mixed drinks use their counted measure');
  assert.deepEqual(toQuickAddDraft(picks[1]), { beerName: 'Tuborg Classic', volume: '50cl', quantity: 1 });

  const fromHistoryOnly = pickQuickAddDrinks([], history);
  // Same beer in another size counts as a separate option.
  assert.deepEqual(fromHistoryOnly.map((drink) => `${drink.label} ${drink.detail}`), ['Mikkeller Visions Lager Pint', 'Tuborg Classic 33cl', 'Tuborg Classic 50cl']);
  assert.equal(fromHistoryOnly[0].detail, 'Pint');
  // Unknown, suspicious and pending drinks are never offered.
  const labels = pickQuickAddDrinks([], history, undefined, 10).map((drink) => drink.label);
  assert.ok(!labels.includes('Mystery Ale'));
  assert.ok(!labels.includes('Carlsberg Pilsner'));
  assert.ok(!labels.includes('Mikkeller Burst IPA'));
  assert.deepEqual(pickQuickAddDrinks([], []), []);
}

// 2. The running tab adds up like a published post.
{
  const totals = summarizeNight([
    { volume: '50cl', quantity: 2, abv: 4.6 },
    { volume: '2cl', quantity: 1, abv: 38 },
    { volume: '50cl', quantity: 5, abv: 4.6, excluded_from_stats: true },
  ]);
  // 2 x 50cl at 4.6% is 3.0 units, 2cl at 38% is 0.5.
  assert.deepEqual(totals, { drinks: 3, units: 3.5, truePints: 1.8, averageAbv: 5.3 });
  assert.deepEqual(summarizeNight([]), { drinks: 0, units: 0, truePints: 0, averageAbv: null });
}

// 3. Recent pubs: newest first, one chip each, only saved places.
{
  const pub = (id, name) => ({ id, name, city: 'Aalborg' });
  const pubsById = new Map([['p1', pub('p1', 'Kroen')], ['p2', pub('p2', 'Bodega')], ['p3', pub('p3', 'Ølbaren')]]);
  const sessions = [
    { pub_id: 'p2', pub_name: 'Bodega' },
    { pub_id: null, pub_name: 'Old free text pub' },
    { pub_id: 'p1', pub_name: 'Kroen' },
    { pub_id: 'p2', pub_name: 'Bodega' },
    { pub_id: 'gone', pub_name: 'Deleted place' },
    { pub_id: 'p3', pub_name: 'Ølbaren' },
  ];
  assert.deepEqual(pickRecentPubs(sessions, pubsById).map((p) => p.name), ['Bodega', 'Kroen', 'Ølbaren']);
  assert.deepEqual(pickRecentPubs(sessions, pubsById, 2).map((p) => p.name), ['Bodega', 'Kroen']);
}

// 4. Wiring.
{
  const record = read('src/screens/RecordScreen.tsx');
  const header = read('src/screens/log/LiveNightHeader.tsx');
  const quickAdd = read('src/screens/log/QuickAddDrinks.tsx');
  const tab = read('src/screens/log/NightTab.tsx');
  const chips = read('src/screens/log/PubChipRow.tsx');

  // Idle: start a night, with nearby and recent pubs, roulette and a crawl toggle.
  assert.match(record, />Start a night</);
  assert.match(record, /Where are you drinking\?/);
  assert.match(record, /<PubChipRow\s+title="Nearby"/);
  assert.match(record, /<PubChipRow\s+title="Your recent pubs"/);
  assert.match(record, /pickRecentPubs\(logHistory\.sessions, logHistory\.pubsById\)/);
  assert.match(record, /<PubRouletteModal/);
  assert.match(record, /accessibilityRole="switch"[\s\S]*?accessibilityLabel="Make it a pub crawl"/);
  assert.match(record, /startAsCrawl/);
  assert.match(record, /convertActiveSessionToPubCrawl\(session\.id/, 'a crawl can start straight from idle');
  assert.match(chips, /onPress=\{\(\) => onSelect\(pub\)\}/);

  // Live: big timer, one-tap drinks, the tab as a receipt with its controls.
  assert.match(record, /<LiveNightHeader/);
  assert.match(header, /formatLiveDuration\(startedAt/);
  assert.match(header, /setInterval/);
  assert.match(record, /<QuickAddDrinks/);
  assert.match(record, /onAdd=\{addQuickDrink\}/);
  assert.match(record, /const addQuickDrink = async \(drink: QuickAddDrink\)[\s\S]*?addBeerToSession\(toQuickAddDraft\(drink\)\)/, 'one tap adds the drink');
  assert.match(quickAdd, /accessibilityLabel=\{`Add another \$\{drink\.label\}/);
  assert.match(quickAdd, /onPress=\{onOther\}/);
  assert.match(record, /submitLabel="Add Drink"/, 'the full drink form stays for anything else');
  assert.match(record, /<NightTab/);
  assert.match(tab, /<Receipt/);
  assert.match(tab, /onPress=\{\(\) => onIncrement\?\.\(beer\)\}/);
  assert.match(tab, /onPress=\{\(\) => onDecrement\?\.\(beer\)\}/);
  assert.match(tab, /onPress=\{\(\) => onRemove\?\.\(beer\)\}/);
  assert.match(tab, /canDecrementBeerQuantity\(beer\)/);
  assert.match(tab, /<SubmissionStatusChip/, 'pending drinks still show their review state');
  assert.match(tab, /label="Units"/, 'live units total');
  assert.match(record, /<ChugBottleButton onPress=\{openChugFlow\} \/>/);
  assert.match(record, /<DrinkingBuddiesPicker/);
  assert.match(record, /<AppButton\s+label=\{activeCrawl \? 'Post crawl' : 'Post night'\}\s+onPress=\{activeCrawl \? handleEndPubCrawl : endSession\}/, 'one tap on the brass button posts the night or the crawl');
  assert.match(record, /Move to next bar/);
  assert.match(record, /styles\.crawlConvertButton/);

  // Posting: no separate review step. The caption, photos and buddies all
  // live on the night itself, so one tap posts it.
  for (const gone of ['publishOpen', 'openPublish', 'renderPublish', 'Back to the night', 'label="End night"', "'Post your night'", "'Post the crawl'"]) {
    assert.ok(!record.includes(gone), `the review step is gone: ${gone}`);
  }
  assert.match(record, /renderCaptionComposer\(\)/);

  // A night without a photo asks before posting, like a crawl does.
  assert.match(
    record,
    /const endSession = async \(\) => \{[\s\S]{0,400}!existingImageUrl && selectedImages\.length === 0 && photoWarningBypassAction\.current !== 'end'[\s\S]{0,80}askAboutMissingPhoto\('end'\)/,
    'Post night asks first when there is no photo'
  );
  assert.match(record, /else if \(action === 'end'\) \(activeCrawl \? handleEndPubCrawl : endSession\)\(\);/, 'Post anyway posts a night or a crawl');
  assert.match(record, /photoWarningKind === 'end'\s*\? 'Are you sure you want to post without a photo\?'\s*: 'Are you sure you want to move on without a photo\?'/, 'the warning says what happens next');
  assert.match(record, /photoWarningKind === 'end' \? 'Post anyway' : 'Move on'/);
  assert.match(record, /const askAboutMissingPhoto = [\s\S]{0,80}setPhotoWarningKind\(action\);\s*setPhotoWarningAction\(action\);/, 'the warning keeps its words while it fades out');

  // Hard to miss: a big Add a photo card while the night has no photo, in
  // place of the small Photo chip. Once there are photos, the strip shows
  // them with its own add tile.
  assert.match(record, /\{selectedImages\.length === 0 \? renderPhotoCard\(\) : renderPhotoStrip\(\)\}/);
  assert.match(record, /accessibilityLabel="Add a photo of tonight"/);
  assert.ok(!record.includes('accessibilityLabel="Add a photo"'), 'the small Photo chip is gone');
  const cardHeight = Number((record.match(/photoCard: \{[^}]*?minHeight: (\d+)/) || [])[1]);
  assert.ok(cardHeight >= 72, `the photo card is big enough to notice (${cardHeight}px)`);

  // The sheets' close buttons are 44 px and say what they do.
  const closeSize = Number((record.match(/photoChoiceClose: \{\s*width: (\d+)/) || [])[1]);
  assert.ok(closeSize >= 44, `sheet close buttons are at least 44 px (${closeSize}px)`);
  const closeButtons = record.split('style={styles.photoChoiceClose}').slice(1);
  assert.ok(closeButtons.length >= 4 && closeButtons.every((rest) => rest.slice(0, 300).includes('accessibilityLabel="Close"')), 'every sheet close button is named Close');
  // Crawl stops keep their own caption during the night.
  assert.match(record, /activeCrawl \|\| captionOpen \? renderCaptionComposer\(\)/);

  // No celebratory pop-ups for things the screen already shows.
  for (const alert of ["showAlert('Posted'", "showAlert('Crawl Finished'", "showAlert('Session started'", "showAlert('Pub Crawl Started'"]) {
    assert.ok(!record.includes(alert), `${alert} is gone`);
  }
  assert.match(record, /navigation\.navigate\('Feed', \{ newlyUnlockedTrophies, allTrophiesUnlocked \}\)/, 'trophies still show once, after posting');
}

console.log('log redesign checks passed');
