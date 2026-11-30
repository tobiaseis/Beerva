// Phase 6 of the bar tab redesign, part two: Mates. Checks the suggestion
// and section helpers, the invite text, the screen wiring and the
// suggestions RPC's shape. The RPC's logic is checked on Postgres by
// scripts/sql/mateSuggestions.check.mjs.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTypeScriptModule } = require('./loadTypeScriptModule');

const root = path.resolve(__dirname, '..');
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');
const mates = loadTypeScriptModule('src/lib/mates.ts');

// 1. Suggestions.
{
  const { mapMateSuggestionRow, describeSuggestion } = mates;
  assert.deepEqual(
    mapMateSuggestionRow({ user_id: 'u1', username: ' lena ', avatar_url: '', reason: 'mates_follow', mutual_count: '2', shared_pub: null }),
    { userId: 'u1', username: 'lena', avatarUrl: null, reason: 'mates_follow', mutualCount: 2, sharedPub: null }
  );
  assert.equal(mapMateSuggestionRow({ user_id: null }), null, 'rows without a user are dropped');
  assert.equal(describeSuggestion({ reason: 'mates_follow', mutualCount: 2, sharedPub: null }), 'Followed by 2 of your mates');
  assert.equal(describeSuggestion({ reason: 'mates_follow', mutualCount: 1, sharedPub: null }), 'Followed by a mate of yours');
  assert.equal(describeSuggestion({ reason: 'same_pubs', mutualCount: 0, sharedPub: 'Kroen' }), 'Also drinks at Kroen');
  assert.equal(describeSuggestion({ reason: 'same_pubs', mutualCount: 0, sharedPub: null }), 'Drinks at your pubs');
}

// 2. Invite text.
{
  const { buildInviteMessage, getSiteUrl } = mates;
  assert.equal(getSiteUrl(undefined), 'https://beerva.vercel.app');
  assert.equal(getSiteUrl(' https://example.app/ '), 'https://example.app');
  assert.equal(buildInviteMessage('https://beerva.vercel.app'), 'Come log your nights out with me on Beerva. https://beerva.vercel.app');
  assert.equal(buildInviteMessage('https://x.app', 'tobi'), "Come log your nights out with me on Beerva (I'm tobi). https://x.app");
}

// 3. Sections.
{
  const { buildMateSections } = mates;
  const p = (id, username) => ({ id, username, avatar_url: null });
  const sections = buildMateSections({
    profiles: [p('a', 'mads'), p('b', 'Anna'), p('c', 'karl'), p('d', 'zed'), p('a', 'mads'), p('e', 'sug')],
    followingIds: new Set(['a', 'b']),
    followerIds: new Set(['a', 'c']),
    hiddenIds: new Set(['e']),
  });
  assert.deepEqual(sections.following.map((x) => x.username), ['Anna', 'mads'], 'sorted by name, duplicates removed');
  assert.deepEqual(sections.followsYou.map((x) => x.username), ['karl'], 'followers you have not followed back');
  assert.deepEqual(sections.others.map((x) => x.username), ['zed'], 'everyone else, minus suggestions');
}

// 4. The screen.
{
  const screen = read('src/screens/PeopleScreen.tsx');
  assert.match(screen, /placeholder="Search users"/, 'search stays on top');
  assert.match(screen, /if \(debouncedQuery\) \{\s*return people\.map/, 'a search shows only results');
  assert.match(screen, /useLiveMateSessions\(\)/, 'Out now uses the live mates data');
  assert.match(screen, /title: 'Out now'/);
  assert.match(screen, /title: 'Suggested for you'/);
  assert.match(screen, /title: 'Follows you'/);
  assert.match(screen, /title: `Following \(\$\{sections\.following\.length\}\)`/);
  assert.match(screen, /title: 'More people'/, 'browsing everyone stays');
  assert.match(screen, /item\.followBack \? 'Follow back'/);
  assert.match(screen, /\.from\('follows'\)\s*\.insert\(\{\s*follower_id: currentUserId,\s*following_id: profileId,/, 'following still inserts a follow');
  assert.match(screen, /\.from\('follows'\)\s*\.delete\(\)/, 'unfollowing still deletes it');
  assert.match(screen, /await Share\.share\(\{ message \}\)/, 'invite opens the share sheet');
  assert.match(screen, /clipboard\.writeText\(message\)/, 'and falls back to copying the link');
  assert.match(screen, /navigation\.getParent\(\)\?\.navigate\('UserProfile', \{ userId \}\)/);
}

// 5. The migration.
{
  const sql = read('supabase/migrations/20261201140000_add_mate_suggestions.sql');
  assert.ok(sql.includes('revoke execute on function public.get_mate_suggestions(integer) from public, anon;'));
  assert.ok(sql.includes('grant execute on function public.get_mate_suggestions(integer) to authenticated;'));
  assert.doesNotMatch(sql, /security definer/i, 'runs with the caller\'s rights');
  assert.match(sql, /interval '180 days'/);
  assert.match(sql, /join viewer on follows\.following_id = viewer\.user_id/, 'people who follow you are excluded');
  assert.match(sql, /least\(coalesce\(result_limit, 10\), 50\)/, 'the limit is capped');
}

console.log('mates redesign checks passed');
