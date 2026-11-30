const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(
  path.resolve(__dirname, '..', 'src/components/ProfileStatsPanel.tsx'),
  'utf8'
);

assert.match(
  source,
  /ChevronDown[\s\S]*ChevronUp|ChevronUp[\s\S]*ChevronDown/,
  'trophy cabinet header should use chevron icons'
);

assert.match(
  source,
  /const \[trophyCabinetExpanded, setTrophyCabinetExpanded\] = useState\(true\)/,
  'trophy cabinet should default to expanded'
);

assert.match(
  source,
  /setTrophyCabinetExpanded\(\(expanded\) => !expanded\)/,
  'pressing the trophy cabinet header should toggle expansion'
);

assert.match(
  source,
  /const \[pubsModalVisible, setPubsModalVisible\] = useState\(false\)/,
  'profile stats panel should track whether the unique pubs details are visible'
);

assert.match(
  source,
  /onPress=\{\(\) => setPubsModalVisible\(true\)\}[\s\S]*accessibilityLabel="Show unique pub details"/,
  'unique pubs stat should open the top pub visits details'
);

assert.match(
  source,
  /topPubVisits\.length > 0[\s\S]*topPubVisits\.map/,
  'unique pubs details should render the top pub visits list when available'
);

assert.match(
  source,
  /accessibilityRole="button"[\s\S]*accessibilityState=\{\{ expanded: trophyCabinetExpanded \}\}/,
  'trophy cabinet header should expose button and expanded accessibility state'
);

assert.match(
  source,
  /\{trophyCabinetExpanded \? \([\s\S]*<View style=\{styles\.badges\}>[\s\S]*orderedTrophies\.map[\s\S]*\) : null\}/,
  'trophy grid should render only when the cabinet is expanded'
);

// Redesign phase 6: the best-session and nights-in-a-row tiles (with emoji on
// each side) became one Highlights block of short sentences, and the four
// stat tiles an "All time" ledger. Every number still opens its details.
assert.match(source, />Highlights</, 'highlights are one block');
assert.match(
  source,
  /Best night: <Text style=\{styles\.highlightNumber\}>\{stats\.maxSessionPints\}<\/Text>/,
  'best session reads as a sentence with the number in the display face'
);
assert.match(
  source,
  /Longest run: <Text style=\{styles\.highlightNumber\}>\{stats\.longestDayStreak\}<\/Text>/,
  'nights in a row reads as a sentence'
);
assert.match(source, /\{stats\.uniquePubs\}<\/Text> different/, 'unique pubs reads as a sentence');
assert.match(source, /onPress=\{\(\) => setInsightModal\('best-session'\)\}/, 'best night still opens its details');
assert.match(source, /onPress=\{\(\) => setInsightModal\('longest-streak'\)\}/, 'longest run still opens its details');
assert.doesNotMatch(source, /🍺|🔥/, 'no emoji standing in for icons');
assert.doesNotMatch(source, /highScoreTile|statBox/, 'no grid of identical stat tiles');
assert.match(source, />All time</, 'all-time totals are a ledger');
assert.match(source, /onPress=\{\(\) => setPintsModalVisible\(true\)\}[\s\S]*accessibilityLabel="Show true pint details"/);
assert.match(source, /onPress=\{\(\) => setUnitsModalVisible\(true\)\}[\s\S]*accessibilityLabel="Show alcohol unit details"/);
assert.match(source, /stats\.avgAbv/);

// Trophies as beer mats: earned ones printed on paper, locked ones blank with
// the requirement underneath.
assert.match(source, /trophy\.earned \? styles\.coasterEarned : styles\.coasterLocked/);
assert.match(source, /trophy\.earned \? renderTrophyIcon\(trophy\.kind, true, 30, colors\.paperInk\) : null/, 'locked mats are blank');
assert.match(source, /<Text style=\{styles\.badgeDescription\}[^>]*>\{trophy\.description\}<\/Text>/, 'every mat says what it takes');
assert.match(source, /coasterEarned: \{\s*backgroundColor: colors\.paper,/);

console.log('profile stats panel checks passed');
