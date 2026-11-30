// Phase 7 of the bar tab redesign: polish. Keeps the checklist items that can
// be checked in source from sliding back: empty states without drawings,
// decorative motion off under reduced motion, a visible keyboard focus ring,
// 44 px touch targets on small icon controls, and no emoji or middle dots in
// UI chrome. The browser audit (scripts/qa/auditScreens.js) checks the
// rendered screens.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');
const walk = (dir) => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
  const relative = `${dir}/${entry.name}`;
  if (entry.isDirectory()) return entry.name === 'graphify-out' ? [] : walk(relative);
  return /\.tsx$/.test(entry.name) ? [relative] : [];
});
const uiFiles = walk('src');

// 1. Empty states offer next steps, not drawings.
assert.ok(!fs.existsSync(path.join(root, 'src/components/EmptyIllustration.tsx')), 'the drawn empty-state illustrations are gone');
for (const file of uiFiles) {
  assert.doesNotMatch(read(file), /EmptyIllustration/, `${file} no longer uses EmptyIllustration`);
}
for (const file of ['src/screens/FeedScreen.tsx', 'src/screens/PubLegendsScreen.tsx', 'src/screens/NotificationsScreen.tsx', 'src/screens/PubLegendDetailScreen.tsx', 'src/screens/PeopleScreen.tsx']) {
  assert.match(read(file), /<EmptyState[\s\S]*?actions=/, `${file} empty state offers an action`);
}

// 2. Decorative motion stops under reduced motion.
const reducedMotion = read('src/lib/useReducedMotion.ts');
assert.match(reducedMotion, /AccessibilityInfo\.isReduceMotionEnabled\(\)/);
assert.match(reducedMotion, /reduceMotionChanged/);
for (const file of ['src/components/PulseDot.tsx', 'src/components/PrintIn.tsx', 'src/components/Skeleton.tsx', 'src/components/TrophyUnlockModal.tsx']) {
  assert.match(read(file), /useReducedMotion\(\)/, `${file} respects reduced motion`);
}
assert.match(read('src/components/PrintIn.tsx'), /DURATION_MS = 240/, 'the receipt prints in within 250 ms');
assert.match(read('src/screens/WeeklyRecapScreen.tsx'), /<PrintIn printKey=\{recap\.weekStart\}>/);
for (const file of uiFiles) {
  assert.doesNotMatch(read(file), /Easing\.(bounce|elastic|back)/, `${file} has no bounce easing on UI state`);
}

// 3. Keyboard focus is visible on web.
assert.match(read('public/index.html'), /\[role="button"\]:focus-visible[\s\S]*?outline: 2px solid #F0A93A;/);

// 4. Small icon controls keep a 44 px touch area.
const touch44 = [
  ['src/screens/FeedScreen.tsx', 'ownerActionTouch'],
  ['src/screens/log/NightTab.tsx', 'touchTarget'],
  ['src/screens/EditSessionScreen.tsx', 'touchTarget'],
  ['src/screens/ProfileScreen.tsx', 'editBadge'],
  ['src/components/HomeContextCard.tsx', 'dismiss'],
  ['src/screens/SettingsScreen.tsx', 'iconButton'],
  ['src/screens/WeeklyRecapScreen.tsx', 'iconButton'],
  ['src/screens/ChallengeDetailScreen.tsx', 'backButton'],
  ['src/screens/NotificationsScreen.tsx', 'backButton'],
  ['src/screens/PostDetailScreen.tsx', 'backButton'],
  ['src/screens/UserProfileScreen.tsx', 'backButton'],
];
for (const [file, style] of touch44) {
  const source = read(file);
  const start = source.indexOf(`  ${style}: {`, source.indexOf('const styles = StyleSheet.create'));
  assert.ok(start > 0, `${file} has ${style}`);
  const block = source.slice(start, source.indexOf('\n  },', start));
  assert.match(block, /width: 44,[\s\S]*height: 44,|height: 44,[\s\S]*width: 44,/, `${file} ${style} is 44 x 44`);
}
for (const file of ['src/screens/NotificationsScreen.tsx', 'src/screens/PostDetailScreen.tsx', 'src/screens/UserProfileScreen.tsx']) {
  assert.match(read(file), /accessibilityLabel="Go back"/, `${file} back button has a name`);
}
assert.match(read('src/screens/ProfileScreen.tsx'), /accessibilityLabel="Edit profile"/);

// 5. No emoji or middle dots in UI chrome. The suspicious-drink detective is
// a deliberate, tested exception (see sessionFeedDetails.test.js).
const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
for (const file of uiFiles) {
  const source = read(file).replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(source, emoji, `${file} has no emoji in its UI`);
  assert.doesNotMatch(source, / · /, `${file} has no middle-dot meta strings`);
  assert.doesNotMatch(source, /→/, `${file} has no arrows glued to text`);
}

console.log('polish checks passed');
