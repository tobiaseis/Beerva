// Phase 5 of the bar tab redesign: Compete. Checks the standings helpers, the
// grouped challenge list, the leaderboard tab sheet and the movement RPC's
// shape. The RPC's maths is checked separately on a real Postgres engine.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTypeScriptModule } = require('./loadTypeScriptModule');

const root = path.resolve(__dirname, '..');
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');
const challenges = loadTypeScriptModule('src/lib/challenges.ts');

// 1. Movement wording.
{
  const { formatRankMovement } = challenges;
  assert.deepEqual(formatRankMovement(2), { direction: 'up', label: '2 since Monday', accessibilityLabel: 'Up 2 places since Monday' });
  assert.deepEqual(formatRankMovement(-1), { direction: 'down', label: '1 since Monday', accessibilityLabel: 'Down 1 place since Monday' });
  assert.equal(formatRankMovement(0).label, 'Same as Monday');
  assert.equal(formatRankMovement(null), null, 'no Monday standing, no chip');
  assert.equal(formatRankMovement(undefined), null);
}

// 2. Standing rows from the RPC.
{
  const { mapChallengeStandingRow } = challenges;
  assert.deepEqual(
    mapChallengeStandingRow({ challenge_id: 'c1', current_rank: '4', week_start_rank: 1, rank_movement: '-3', nights_out: 2 }),
    { challengeId: 'c1', currentRank: 4, weekStartRank: 1, rankMovement: -3, nightsOut: 2 }
  );
  assert.deepEqual(
    mapChallengeStandingRow({ challenge_id: 'c2', current_rank: 2, week_start_rank: null, rank_movement: null, nights_out: null }),
    { challengeId: 'c2', currentRank: 2, weekStartRank: null, rankMovement: null, nightsOut: 0 }
  );
  assert.equal(mapChallengeStandingRow({ challenge_id: 'c3', rank_movement: 0 }).rankMovement, 0, 'zero movement is kept, not dropped');
}

// 3. Grouping: yours, open, coming up, finished.
{
  const { groupChallenges, mapChallengeSummaryRow } = challenges;
  const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString();
  const make = (slug, extra) => mapChallengeSummaryRow({ id: slug, slug, title: slug, starts_at: day(-5), ends_at: day(20), join_closes_at: day(20), ...extra });
  const groups = groupChallenges([
    make('finished-old', { starts_at: day(-60), ends_at: day(-30), join_closes_at: day(-30), joined_at: day(-59) }),
    make('open-later', { starts_at: day(-1) }),
    make('yours', { joined_at: day(-4) }),
    make('coming', { starts_at: day(10), ends_at: day(40), join_closes_at: day(-1) }),
    make('open-first', { starts_at: day(-3) }),
    make('finished-new', { starts_at: day(-20), ends_at: day(-2), join_closes_at: day(-2) }),
  ]);
  assert.deepEqual(groups.map((group) => [group.title, group.challenges.map((c) => c.slug)]), [
    ['Your challenges', ['yours']],
    ['Open to join', ['open-first', 'open-later']],
    ['Coming up', ['coming']],
    ['Finished', ['finished-new', 'finished-old']],
  ]);
  assert.deepEqual(groupChallenges([]), []);
  assert.deepEqual(groupChallenges([make('yours', { joined_at: day(-4) })]).map((group) => group.key), ['yours'], 'empty groups are left out');
}

// 4. The list and the detail.
{
  const list = read('src/screens/PubLegendsScreen.tsx');
  const card = read('src/components/compete/ChallengeCard.tsx');
  const detail = read('src/screens/ChallengeDetailScreen.tsx');
  const api = read('src/lib/challengesApi.ts');

  // Standings (and, since mate challenges, the mate list) load in the same Promise.all as the official list.
  assert.match(list, /Promise\.all\(\[\s*fetchOfficialChallenges\(\),\s*fetchChallengeStandings\(\),?/, 'standings load with the list');
  assert.match(list, /groupChallenges\(challenges\)/);
  assert.match(list, /<ChallengeCard[\s\S]*?standing=\{standings\.get\(item\.challenge\.id\) \|\| null\}/);
  assert.match(list, /onJoin=\{handleJoinChallenge\}/, 'joining still works from the list');
  assert.doesNotMatch(list, /` - \$\{/, 'no dash-joined meta strings');
  assert.match(card, /<MovementChip movement=\{standing\?\.rankMovement\} \/>/);
  assert.match(card, /formatNightsOut\(standing\.nightsOut\)/);
  assert.match(card, /group === 'finished'/);
  assert.match(card, /if \(canJoin\) onJoin\(challenge\);/);
  assert.match(api, /console\.warn\('Challenge standings unavailable:'/, 'a missing RPC degrades to no movement, not an error');

  assert.match(detail, /item\.rank === 1 \? <TapHandle/, 'first place gets the tap handle');
  assert.match(detail, /isYou \? styles\.sheetRowYou : null/, 'your row is highlighted');
  assert.match(detail, /item\.userId === currentUserId/);
  assert.match(detail, /typeof item\.nightsOut === 'number' \? item\.nightsOut/, 'nights out has its own column');
  assert.match(detail, /getChallengeMetricTitle\(challenge\.metricType\)/, 'the total column is named after the metric');
  assert.match(detail, /leaderboardScope === CHALLENGE_LEADERBOARD_SCOPE\.LOCAL \? <MovementChip/, 'movement is among mates, so only on the local board');
  assert.match(detail, /setLeaderboardScope\(scope\.key\)/, 'local and global toggle kept');
  assert.doesNotMatch(detail, /styles\.summaryRow/, 'no row of identical stat pills for your standing');
}

// 5. The migration.
{
  const sql = read('supabase/migrations/20261201120000_add_challenge_standings.sql');
  for (const fn of ['get_challenge_leaderboard_as_of(uuid, timestamp with time zone)', 'get_challenge_standings_at(timestamp with time zone)', 'get_challenge_standings()']) {
    assert.ok(sql.includes(`revoke execute on function public.${fn} from public, anon;`), `${fn} is not callable by anon`);
    assert.ok(sql.includes(`grant execute on function public.${fn} to authenticated;`), `${fn} is callable when signed in`);
  }
  assert.doesNotMatch(sql, /security definer/i, 'reads with the caller\'s rights, like get_challenge_leaderboard');
  assert.match(sql, /least\(target_challenge\.ends_at, as_of\)/, 'the cutoff never extends past the challenge end');
  assert.match(sql, /challenge_entries\.joined_at <= as_of/, 'later joiners are not on the Monday board');
  assert.match(sql, /beerva_drinking_week\(reference_time\)::timestamp \+ interval '6 hours'/, 'Monday 06:00 Copenhagen, like streaks and recaps');
  assert.match(sql, /order by coalesce\(beverage_progress\.progress_value, 0\) desc, joined_users\.joined_at asc, joined_users\.user_id asc/, 'same tie-breaks as the live leaderboard');
}

console.log('compete redesign checks passed');
