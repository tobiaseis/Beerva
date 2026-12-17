// "Nothing lost" guard for the redesign: every screen keeps a way in, and every
// feature keeps a home. When a later phase moves a feature, update its row here
// to the new home in the same change, never delete it.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');
const walk = (dir) => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
  const relative = `${dir}/${entry.name}`;
  if (entry.isDirectory()) return entry.name === 'graphify-out' ? [] : walk(relative);
  return /\.(ts|tsx)$/.test(entry.name) ? [relative] : [];
});
const sources = Object.fromEntries(walk('src').map((file) => [file, read(file)]));
const navigator = sources['src/navigation/RootNavigator.tsx'];

// 1. Every stack screen is registered and reachable from somewhere else.
const stackScreens = [...navigator.matchAll(/<Stack\.Screen name="(\w+)" component=\{(\w+)\}/g)].map((match) => ({ name: match[1], component: match[2] }));
const expectedStack = ['MainTabs', 'UserProfile', 'PubLegendDetail', 'ChallengeDetail', 'Notifications', 'PostDetail', 'EditSession', 'HangoverRating', 'ChugVerification', 'FakeBeer', 'AdminTools', 'Settings', 'WeeklyRecap', 'MateChallenge', 'NewMateChallenge', 'Wrapped'];
assert.deepEqual(stackScreens.map((screen) => screen.name).sort(), [...expectedStack].sort(), 'no stack screen was added or dropped without updating this guard');
stackScreens.filter((screen) => screen.name !== 'MainTabs').forEach((screen) => {
  const entryPoints = Object.entries(sources)
    .filter(([file, source]) => !file.endsWith(`/${screen.component}.tsx`) && new RegExp(`navigate\\(\\s*'${screen.name}'`).test(source))
    .map(([file]) => file);
  assert.ok(entryPoints.length > 0, `${screen.name} has no entry point left`);
});

// 2. All five tabs, under their new names, keep their screens.
const tabs = Object.fromEntries([...navigator.matchAll(/<Tab\.Screen\s+name="(\w+)"\s+component=\{(\w+)\}/g)].map((match) => [match[1], match[2]]));
assert.deepEqual(tabs, { Feed: 'FeedScreen', Legends: 'PubLegendsScreen', Record: 'RecordScreen', People: 'PeopleScreen', Profile: 'ProfileScreen' });

// 3. Features and where they live now.
const features = [
  ['Home: notifications bell', 'src/screens/FeedScreen.tsx', /navigation\.navigate\('Notifications'\)/],
  ['Home: unread badge on the Home tab', 'src/navigation/RootNavigator.tsx', /tabBarBadge: unreadCount > 0/],
  ['Home: mates out now', 'src/screens/FeedScreen.tsx', /<OutNowStrip/],
  ['Home: full live mates list', 'src/screens/FeedScreen.tsx', /<LiveMateSessionsSheet/],
  ['Home: live session photo preview', 'src/screens/FeedScreen.tsx', /<LiveSessionPhotoPreviewModal/],
  ['Home: active challenge banner', 'src/screens/FeedScreen.tsx', /activeChallengeSummary/],
  ['Home: your week card', 'src/screens/FeedScreen.tsx', /navigation\.navigate\('WeeklyRecap'/],
  ['Home: streak at risk card', 'src/screens/FeedScreen.tsx', /getStreakNudgeCopy\(/],
  ['Home: open the pub in Maps', 'src/screens/FeedScreen.tsx', /openMaps\(item\.pub_name\)/],
  ['Home: more stats receipt', 'src/screens/FeedScreen.tsx', /<Receipt>[\s\S]*Drinking buddies:/],
  ['Home: add a photo nudge', 'src/screens/FeedScreen.tsx', /Add a photo/],
  ['Home: cheers', 'src/screens/FeedScreen.tsx', /const toggleCheers = /],
  ['Home: comments with mentions', 'src/screens/FeedScreen.tsx', /<MentionComposer/],
  ['Home: who cheered', 'src/screens/FeedScreen.tsx', /const openCheers = /],
  ['Home: seen by', 'src/screens/FeedScreen.tsx', /<PostViewersModal/],
  ['Home: post view tracking', 'src/screens/FeedScreen.tsx', /usePostViewTracking\(/],
  ['Home: edit and delete own posts', 'src/screens/FeedScreen.tsx', /navigation\.navigate\('EditSession'/],
  ['Home: fake beer easter egg', 'src/screens/FeedScreen.tsx', /navigation\.navigate\('FakeBeer'\)/],
  ['Home: pull to refresh and paging', 'src/screens/FeedScreen.tsx', /onEndReached=\{loadMoreSessions\}/],
  ['Compete: challenges list and join', 'src/screens/PubLegendsScreen.tsx', /fetchOfficialChallenges\(\)[\s\S]*joinChallenge/],
  ['Compete: pub legends', 'src/screens/PubLegendsScreen.tsx', /loadLegends\(\)/],
  ['Compete: friends on watch', 'src/screens/PubLegendsScreen.tsx', /loadFriendLeaderboards/],
  ['Compete: challenge detail', 'src/screens/PubLegendsScreen.tsx', /navigate\('ChallengeDetail'/],
  ['Compete: pub legend detail', 'src/screens/PubLegendsScreen.tsx', /navigate\('PubLegendDetail'/],
  ['Compete: challenges grouped yours, open, finished', 'src/screens/PubLegendsScreen.tsx', /groupChallenges\(challenges\)/],
  ['Compete: rank movement since Monday', 'src/components/compete/ChallengeCard.tsx', /<MovementChip movement=\{standing\?\.rankMovement\} \/>/],
  ['Compete: friends on watch drill-down', 'src/screens/PubLegendsScreen.tsx', /openFriendLeaderboard\(mode\)/],
  ['Challenge: local and global leaderboards', 'src/screens/ChallengeDetailScreen.tsx', /setLeaderboardScope\(scope\.key\)/],
  ['Challenge: join from detail', 'src/screens/ChallengeDetailScreen.tsx', /onPress=\{handleJoin\}/],
  ['Challenge: live refresh while active', 'src/screens/ChallengeDetailScreen.tsx', /CHALLENGE_AUTO_REFRESH_INTERVAL_MS/],
  ['Log: start a session', 'src/screens/RecordScreen.tsx', /const startSession = async/],
  ['Log: end a session', 'src/screens/RecordScreen.tsx', /const endSession = async/],
  ['Log: pub roulette', 'src/screens/RecordScreen.tsx', /<PubRouletteModal/],
  ['Log: add drinks', 'src/screens/RecordScreen.tsx', /<BeerDraftForm/],
  ['Log: chug attempts', 'src/screens/RecordScreen.tsx', /<ChugBottleButton/],
  ['Log: drinking buddies', 'src/screens/RecordScreen.tsx', /<DrinkingBuddiesPicker/],
  ['Log: caption with mentions', 'src/screens/RecordScreen.tsx', /<MentionComposer/],
  ['Log: live timer on the tab', 'src/navigation/RootNavigator.tsx', /useActiveSessionClock\(\)/],
  ['Log: recent pubs and nearby pubs', 'src/screens/RecordScreen.tsx', /<PubChipRow\s+title="Nearby"[\s\S]*<PubChipRow\s+title="Your recent pubs"/],
  ['Log: add a new place (pub or other)', 'src/screens/RecordScreen.tsx', /addTypedPub\('pub'\)[\s\S]*addTypedPub\('other'\)/],
  ['Log: start as a pub crawl', 'src/screens/RecordScreen.tsx', /accessibilityLabel="Make it a pub crawl"/],
  ['Log: turn a night into a crawl', 'src/screens/RecordScreen.tsx', /onPress=\{\(\) => turnIntoPubCrawl\(\)\}/],
  ['Log: change crawl pub and next stop', 'src/screens/RecordScreen.tsx', /handleChangeCurrentCrawlPub[\s\S]*handleNextCrawlStop/],
  ['Log: big live timer', 'src/screens/RecordScreen.tsx', /<LiveNightHeader/],
  ['Log: one-tap repeat drinks', 'src/screens/RecordScreen.tsx', /<QuickAddDrinks/],
  ['Log: tab with quantity steppers', 'src/screens/RecordScreen.tsx', /<NightTab[\s\S]*onIncrement=\{incrementBeerInSession\}[\s\S]*onRemove=\{removeBeerFromSession\}/],
  ['Log: photos with keeper and save', 'src/screens/RecordScreen.tsx', /chooseKeeperImage\(index\)[\s\S]*openPhotoSaveSheet\(image\)|openPhotoSaveSheet\(image\)[\s\S]*chooseKeeperImage\(index\)/],
  ['Log: cancel the night or crawl', 'src/screens/RecordScreen.tsx', /onPress=\{activeCrawl \? handleCancelCrawl : cancelSession\}/],
  ['Log: Add a photo tile above the drinks', 'src/screens/log/NightActionTiles.tsx', /accessibilityLabel="Add a photo of tonight"/],
  ['Log: Caption and Next bar tiles', 'src/screens/log/NightActionTiles.tsx', /'Write a caption'[\s\S]*accessibilityLabel="Move to next bar"/],
  ['Log: no-photo check before posting', 'src/screens/RecordScreen.tsx', /'Are you sure you want to post without a photo\?'/],
  ['Log: post the night in one tap', 'src/screens/RecordScreen.tsx', /label=\{activeCrawl \? 'Post crawl' : 'Post night'\}\s+onPress=\{activeCrawl \? handleEndPubCrawl : endSession\}/],
  ['Mates: people search and follow', 'src/screens/PeopleScreen.tsx', /follow/i],
  ['Mates: out now list', 'src/screens/PeopleScreen.tsx', /useLiveMateSessions\(\)/],
  ['Mates: suggestions', 'src/screens/PeopleScreen.tsx', /fetchMateSuggestions\(\)/],
  ['Mates: follow back', 'src/screens/PeopleScreen.tsx', /'Follow back'/],
  ['Mates: invite a mate', 'src/screens/PeopleScreen.tsx', /Share\.share\(/],
  ['Mates: browse everyone', 'src/screens/PeopleScreen.tsx', /title: 'More people'/],
  ['Me: edit profile and avatar', 'src/screens/ProfileScreen.tsx', /setIsEditing\(true\)[\s\S]*<AvatarCropModal/],
  ['Me: followers and following', 'src/screens/ProfileScreen.tsx', /openFollowModal\('followers'\)[\s\S]*openFollowModal\('following'\)/],
  ['Me: stats and trophies', 'src/screens/ProfileScreen.tsx', /<ProfileStatsPanel/],
  ['Me: weekly streak', 'src/screens/ProfileScreen.tsx', /<WeeklyStreakBadge/],
  ['Me: your week (recap)', 'src/screens/ProfileScreen.tsx', /navigation\.navigate\('WeeklyRecap'\)/],
  ['Admin: preview Wrapped before launch', 'src/screens/AdminToolsScreen.tsx', /navigation\.navigate\('Wrapped'\)/],
  ['Home: your Wrapped card', 'src/screens/FeedScreen.tsx', /navigation\.navigate\('Wrapped'\)/],
  ['Me: your Wrapped row', 'src/screens/ProfileScreen.tsx', /<WrappedProfileRow onOpen=\{\(\) => navigation\.navigate\('Wrapped'\)\}/],
  ['Notifications: Wrapped launch', 'src/screens/NotificationsScreen.tsx', /navigation\.navigate\('Wrapped', \{ notificationId \}\)/],
  ['Wrapped: share image', 'src/screens/WrappedScreen.tsx', /shareWrappedImage\(posterRef\)/],
  ['Me: this week receipt', 'src/components/me/ThisWeekReceipt.tsx', /fetchWeeklyRecap\(null\)/],
  ['Me: highlights open their details', 'src/components/ProfileStatsPanel.tsx', /setInsightModal\('best-session'\)[\s\S]*setInsightModal\('longest-streak'\)[\s\S]*setPubsModalVisible\(true\)/],
  ['Me: all-time totals open their details', 'src/components/ProfileStatsPanel.tsx', /setPintsModalVisible\(true\)[\s\S]*setUnitsModalVisible\(true\)/],
  ['Me: trophy cabinet', 'src/components/ProfileStatsPanel.tsx', /orderedTrophies\.map/],
  ['Me: recent nights', 'src/screens/ProfileScreen.tsx', /Recent nights/],
  ['Recap: one line per night', 'src/screens/WeeklyRecapScreen.tsx', /recap\.nights\.map/],
  ['Recap: week arrows', 'src/screens/WeeklyRecapScreen.tsx', /goToWeek\(-1\)[\s\S]*goToWeek\(1\)/],
  ['Me: settings', 'src/screens/ProfileScreen.tsx', /navigation\.navigate\('Settings'\)/],
  ['Settings: push notifications', 'src/screens/SettingsScreen.tsx', /enablePushNotifications\(\)[\s\S]*disablePushNotifications\(\)|disablePushNotifications\(\)[\s\S]*enablePushNotifications\(\)/],
  ['Settings: push reminder hint', 'src/screens/SettingsScreen.tsx', /This is the button/],
  ['Settings: weekend reminders and recap', 'src/screens/SettingsScreen.tsx', /engagement_pushes_enabled: next/],
  ['Settings: admin tools', 'src/screens/SettingsScreen.tsx', /navigation\.navigate\('AdminTools'\)/],
  ['Settings: log out', 'src/screens/SettingsScreen.tsx', /supabase\.auth\.signOut\(\)/],
  ['Notifications: grouped by day', 'src/screens/NotificationsScreen.tsx', /groupNotificationRows\(/],
  ['Notifications: inline actions', 'src/screens/NotificationsScreen.tsx', /Rate hangover[\s\S]*I'll be there|I'll be there[\s\S]*Rate hangover/],
  ['Push reminder prompt', 'src/navigation/RootNavigator.tsx', /<PushReminderPrompt/],
  ['Push links: post, challenge, hangover, chug, recap, record', 'src/navigation/RootNavigator.tsx', /pendingPostOpenRef[\s\S]*pendingChallengeOpenRef[\s\S]*pendingHangoverOpenRef[\s\S]*pendingChugVerificationOpenRef[\s\S]*pendingRecapOpenRef[\s\S]*pendingRecordOpenRef/],
  ['PWA install prompt and update banner', 'App.tsx', /<PwaInstallPrompt[\s\S]*<UpdateAvailableBanner|<UpdateAvailableBanner[\s\S]*<PwaInstallPrompt/],
];
features.forEach(([feature, file, pattern]) => {
  const source = file === 'App.tsx' ? read('App.tsx') : sources[file];
  assert.ok(source, `${file} is missing`);
  assert.match(source, pattern, `${feature} lost its home in ${file}`);
});

console.log(`feature reachability checks passed (${stackScreens.length} screens, ${features.length} features)`);
