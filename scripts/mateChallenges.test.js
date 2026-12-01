// Mate challenges in the app: the shared push copy, the pure helpers (wording,
// the 06:00 day, grouping, trophy), the push link parser, and source checks
// that keep the feature wired up.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');

// Load TypeScript modules, and the TypeScript they import, from source.
require.extensions['.ts'] = (module, filename) => {
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { esModuleInterop: true, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    fileName: filename,
  });
  module._compile(outputText, filename);
};

const copy = require(path.join(root, 'supabase/functions/_shared/mateChallengeCopy.ts'));
const lib = require(path.join(root, 'src/lib/mateChallenges.ts'));
const launch = require(path.join(root, 'src/lib/mateChallengeLaunchParams.ts'));

// 1. Places and names.
assert.deepEqual(
  [1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(copy.formatPlace),
  ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st', '111th']
);
assert.equal(copy.joinNames([]), '');
assert.equal(copy.joinNames(['mads']), 'mads');
assert.equal(copy.joinNames(['mads', 'sofie']), 'mads and sofie');
assert.equal(copy.joinNames(['a', 'b', 'c']), 'a, b and c');

// 2. Push and in-app copy.
const meta = { challenge_title: 'Tonight', stakes: 'Loser buys the next round' };
const words = (type, actor, metadata) => copy.buildMateChallengeCopy(type, actor, metadata);
assert.deepEqual(words('mate_challenge_invite', 'mads', meta), { title: 'You have been challenged', body: 'mads challenged you: Tonight. Loser buys the next round.' });
assert.deepEqual(words('mate_challenge_invite', 'tobi', { ...meta, rematch: true }), { title: 'Rematch!', body: 'tobi wants revenge: Tonight. Loser buys the next round.' });
assert.deepEqual(words('mate_challenge_response', 'mads', { challenge_title: 'Tonight', response: 'in' }), { title: 'Game on', body: 'mads is in: Tonight.' });
assert.deepEqual(words('mate_challenge_response', 'mads', { challenge_title: 'Tonight', response: 'declined' }), { title: 'Not tonight', body: "mads can't make it: Tonight." });
assert.deepEqual(words('mate_challenge_cancelled', 'mads', { challenge_title: 'Tonight' }), { title: 'Challenge called off', body: 'mads called off Tonight.' });
assert.deepEqual(words('mate_challenge_result', 'tobi', { ...meta, outcome: 'nobody' }), { title: 'Nobody took you up on it', body: 'Nobody took you up on Tonight. Rematch?' });
assert.deepEqual(words('mate_challenge_result', 'tobi', { ...meta, outcome: 'result', won: true, place: 1, winner_names: [] }), { title: 'You won!', body: 'You won Tonight. Loser buys the next round.' });
assert.deepEqual(words('mate_challenge_result', 'tobi', { ...meta, outcome: 'result', won: true, place: 1, winner_names: ['mads'] }), { title: 'Joint winners', body: 'You and mads tied for first in Tonight. Loser buys the next round.' });
assert.deepEqual(words('mate_challenge_result', 'mads', { ...meta, outcome: 'result', won: false, place: 2, winner_names: ['mads'] }), { title: 'Challenge over', body: 'You finished 2nd. mads won Tonight. Loser buys the next round.' });
assert.deepEqual(words('mate_challenge_invite', '', {}), { title: 'You have been challenged', body: 'A mate challenged you: your challenge.' });

// 3. Gaps in drinks: a pint of 4.6% pilsner is about 1.7 units.
assert.ok(Math.abs(lib.UNITS_PER_PINT - 1.718) < 0.001);
assert.equal(lib.formatGapInDrinks(0.3), 'a sip');
assert.equal(lib.formatGapInDrinks(0.8), 'about half a pint');
assert.equal(lib.formatGapInDrinks(-0.8), 'about half a pint');
assert.equal(lib.formatGapInDrinks(1.7), 'about a pint');
assert.equal(lib.formatGapInDrinks(2.6), 'about 2 pints');
assert.equal(lib.formatGapInDrinks(6.9), 'about 4 pints');
assert.equal(lib.formatUnits(3.44), '3.4 units');

// 4. Standings in words.
const standing = (myRank, myUnits, rivalUsername, rivalUnits) => ({ myRank, myUnits, rivalUsername, rivalUnits });
assert.equal(lib.describeStanding(standing(2, 3.4, 'mads', 4.2)), '2nd, about half a pint behind mads');
assert.equal(lib.describeStanding(standing(1, 4.2, 'tobi', 3.4)), '1st, about half a pint ahead of tobi');
assert.equal(lib.describeStanding(standing(1, 3, 'mads', 3)), '1st, level with mads');
assert.equal(lib.describeStanding(standing(1, 0, null, null)), '1st, waiting for your mates');
assert.equal(lib.describeStanding(standing(null, null, null, null)), null);
assert.equal(lib.describeGap(standing(2, 3.4, 'mads', 4.2)), 'about half a pint behind mads');
const member = (userId, username, status, rank, units) => ({ userId, username, avatarUrl: null, status, rank, units });
const people = [member('m', 'mads', 'in', 1, 4.2), member('t', 'tobi', 'in', 2, 3.4), member('s', 'sofie', 'in', 3, 1.1), member('x', 'nina', 'invited', null, null)];
assert.deepEqual(lib.getMemberStanding(people, 't'), standing(2, 3.4, 'mads', 4.2));
assert.deepEqual(lib.getMemberStanding(people, 'm'), standing(1, 4.2, 'tobi', 3.4));
assert.deepEqual(lib.getMemberStanding(people, 's'), standing(3, 1.1, 'tobi', 3.4));
assert.equal(lib.getMemberStanding(people, 'x'), null, 'invited people have no standing');
assert.equal(lib.getMemberStanding(people, null), null);

// 5. Days run 06:00 to 06:00 in Copenhagen, whatever the phone's time zone.
const TUE_EVENING = new Date('2026-12-01T19:00:00Z'); // Tuesday 20:00
const WED_NIGHT = new Date('2026-12-02T01:00:00Z'); // Wednesday 02:00
assert.equal(lib.getDrinkingDayKey(TUE_EVENING), '2026-12-01');
assert.equal(lib.getDrinkingDayKey(WED_NIGHT), '2026-12-01');
assert.equal(lib.getDrinkingDayKey(new Date('2027-06-30T03:30:00Z')), '2027-06-29', 'summer time: 05:30 is still the night before');
assert.equal(lib.addDays('2026-12-31', 1), '2027-01-01');
assert.equal(lib.daysBetween('2026-12-01', '2026-12-04'), 3);
assert.equal(lib.formatDayKey('2026-12-10'), 'Thu 10 Dec');
const preview = (kind, at, start, end) => lib.describeWindowPreview(lib.previewMateChallengeWindow(kind, start, end, at), at);
assert.equal(preview('tonight', TUE_EVENING), 'Ends 06:00 tomorrow');
assert.equal(preview('tonight', WED_NIGHT), 'Ends 06:00 this morning');
assert.equal(preview('weekend', TUE_EVENING), 'Starts Friday 06:00, ends Monday 06:00');
assert.equal(preview('weekend', new Date('2026-12-05T20:00:00Z')), 'Ends Monday 06:00');
assert.equal(preview('week', TUE_EVENING), 'Ends Monday 06:00');
assert.equal(preview('week', new Date('2026-12-07T02:00:00Z')), 'Ends 06:00 this morning');
assert.equal(preview('custom', TUE_EVENING, '2026-12-01', '2026-12-03'), 'Ends Friday 06:00');
assert.equal(preview('custom', TUE_EVENING, '2026-12-10', '2026-12-12'), 'Starts Thu 10 Dec 06:00, ends Sun 13 Dec 06:00');

// 6. Phases, cards, the page and the Log line.
const summary = (overrides) => ({
  id: 'c1', title: 'Tonight', stakes: null, lengthKind: 'tonight', visibility: 'private',
  startsAt: '2026-12-01T18:00:00Z', endsAt: '2026-12-02T05:00:00Z', settledAt: null, createdBy: 't', creatorUsername: 'tobi',
  myStatus: 'in', role: 'member', memberCount: 2, myRank: 2, myUnits: 3.4,
  leaderUserId: 'm', leaderUsername: 'mads', leaderUnits: 4.2, rivalUsername: 'mads', rivalUnits: 4.2,
  ...overrides,
});
const AFTER = new Date('2026-12-02T09:00:00Z');
assert.equal(lib.getMateChallengePhase(summary(), TUE_EVENING), 'live');
assert.equal(lib.getMateChallengePhase(summary({ startsAt: '2026-12-04T05:00:00Z', endsAt: '2026-12-07T05:00:00Z' }), TUE_EVENING), 'upcoming');
assert.equal(lib.getMateChallengePhase(summary(), AFTER), 'finished');
assert.equal(lib.getMateChallengePhase({ ...summary(), cancelledAt: '2026-12-01T19:30:00Z' }, TUE_EVENING), 'cancelled');
assert.equal(lib.describeMateChallengeCard(summary(), TUE_EVENING), '2nd, about half a pint behind mads, 10h left');
assert.equal(lib.describeMateChallengeCard(summary({ myStatus: 'invited', createdBy: 's', creatorUsername: 'sofie' }), TUE_EVENING), 'sofie challenged you, 10h left');
assert.equal(lib.describeMateChallengeCard(summary({ startsAt: '2026-12-04T05:00:00Z', endsAt: '2026-12-07T05:00:00Z' }), TUE_EVENING), 'Starts Friday 06:00');
assert.equal(lib.describeMateChallengeCard(summary({ myRank: 1, myUnits: 12.6, rivalUnits: 9.1 }), AFTER), 'You won');
assert.equal(lib.describeMateChallengeCard(summary({ myRank: 1, myUnits: 9.1, rivalUnits: 9.1 }), AFTER), 'You tied for first with mads');
assert.equal(lib.describeMateChallengeCard(summary(), AFTER), 'You finished 2nd. mads won');
assert.equal(lib.describeMateChallengeCard(summary({ role: 'watcher', myStatus: null, myRank: null, leaderUsername: 'jonas', leaderUnits: 5.1 }), TUE_EVENING), 'jonas leads with 5.1 units, 10h left');
assert.equal(lib.describeMateChallengeCard(summary({ role: 'watcher', myStatus: null, myRank: null, leaderUnits: 0 }), TUE_EVENING), 'Nobody has a drink in yet, 10h left');
assert.equal(lib.formatTimeLeft('2026-12-01T19:45:00Z', TUE_EVENING), '45m left');
assert.equal(lib.formatTimeLeft('2026-12-05T19:00:00Z', TUE_EVENING), '4 days left');
assert.equal(lib.formatTimeLeft('2026-12-01T18:00:00Z', TUE_EVENING), 'ended');
assert.equal(lib.describeChallengeWindow({ startsAt: '2026-12-01T18:00:00Z', endsAt: '2026-12-02T05:00:00Z' }, TUE_EVENING), 'Ends 06:00 tomorrow, 10h left');
assert.equal(lib.describeChallengeWindow({ startsAt: '2026-12-04T05:00:00Z', endsAt: '2026-12-07T05:00:00Z' }, TUE_EVENING), 'Starts Friday 06:00');
assert.equal(lib.describeChallengeWindow({ startsAt: '2026-12-01T18:00:00Z', endsAt: '2026-12-02T05:00:00Z', cancelledAt: '2026-12-01T19:00:00Z' }, TUE_EVENING), 'Called off');
assert.equal(lib.getViewerRole({ myStatus: 'in', createdBy: 't' }, 't'), 'creator');
assert.equal(lib.getViewerRole({ myStatus: 'in', createdBy: 't' }, 'm'), 'member');
assert.equal(lib.getViewerRole({ myStatus: 'invited', createdBy: 't' }, 'm'), 'invitee');
assert.equal(lib.getViewerRole({ myStatus: 'left', createdBy: 't' }, 'm'), 'watcher');
const list = [
  summary({ id: 'done', startsAt: '2026-11-30T18:00:00Z', endsAt: '2026-12-01T05:00:00Z' }),
  summary({ id: 'watch', role: 'watcher', myStatus: null }),
  summary({ id: 'later', startsAt: '2026-12-04T05:00:00Z', endsAt: '2026-12-07T05:00:00Z' }),
  summary({ id: 'live' }),
  summary({ id: 'invite', myStatus: 'invited' }),
];
const groups = lib.groupMateChallenges(list, TUE_EVENING);
assert.deepEqual(groups.mine.map((challenge) => challenge.id), ['invite', 'live', 'later', 'done']);
assert.deepEqual(groups.watching.map((challenge) => challenge.id), ['watch']);
assert.equal(lib.pickLiveMateChallenge(list, TUE_EVENING).id, 'live');
assert.equal(lib.describeLiveLine(lib.pickLiveMateChallenge(list, TUE_EVENING)), 'Tonight: 2nd, about half a pint behind mads');
assert.equal(lib.pickLiveMateChallenge([list[0], list[1]], TUE_EVENING), null, 'not finished ones, not ones you only watch');

// 7. Rows from the database, results and the trophy.
const mapped = lib.mapMateChallengeSummaryRow({ id: 'c1', title: ' Tonight ', stakes: '', length_kind: 'tonight', visibility: 'mates', starts_at: 'a', ends_at: 'b', created_by: 'u', my_status: 'in', role: 'member', member_count: '3', my_rank: 2, my_units: '3.4', rival_units: null });
assert.deepEqual([mapped.title, mapped.stakes, mapped.visibility, mapped.memberCount, mapped.myUnits, mapped.rivalUnits, mapped.role], ['Tonight', null, 'mates', 3, 3.4, null, 'member']);
assert.equal(lib.mapMateChallengeSummaryRow({ title: 'no id' }), null);
const detail = lib.mapMateChallengeDetail({ id: 'c1', title: 'Tonight', length_kind: 'week', visibility: 'private', starts_at: 'a', ends_at: 'b', created_by: 'u', my_status: null, members: [{ user_id: 'm', username: 'mads', status: 'in', rank: 1, units: 4.2 }, { username: 'no id' }] });
assert.deepEqual([detail.myStatus, detail.lengthKind, detail.members.length, detail.members[0].units, detail.cancelledAt], [null, 'week', 1, 4.2, null]);
assert.equal(lib.mapMateChallengeDetail(null), null);
const result = lib.mapMateChallengeFeedRow({ id: 'r1', title: 'Julefrokost warm-up', ends_at: 'x', players: 3, podium: [{ user_id: 's', username: 'sofie', rank: 1, units: 8.4 }, { user_id: 'm', username: 'mads', rank: 2, units: 7.9 }] });
assert.equal(lib.describeResultHeadline(result), 'sofie won Julefrokost warm-up');
assert.equal(lib.describeResultHeadline({ ...result, podium: result.podium.map((entry) => ({ ...entry, rank: 1 })) }), 'sofie and mads tied in Julefrokost warm-up');
assert.deepEqual(lib.buildMateChallengeTrophy(2), { id: 'mate-challenge-wins', title: 'Mate challenges won', description: 'Won 2 mate challenges.', kind: 'challenge', earned: true });
assert.equal(lib.buildMateChallengeTrophy(1).description, 'Won 1 mate challenge.');
assert.deepEqual([lib.buildMateChallengeTrophy(0).earned, lib.buildMateChallengeTrophy(0).description], [false, 'Win a challenge against your mates.']);
assert.equal(lib.getDefaultTitle('weekend'), 'This weekend');

// 8. Push links.
const ID = '70000000-0000-4000-8000-000000000001';
assert.deepEqual(launch.getMateChallengeLaunchParamsFromSearch(`?mate_challenge=${ID}&notificationId=n1`), { challengeId: ID, notificationId: 'n1' });
assert.equal(launch.getMateChallengeLaunchParamsFromSearch('?mate_challenge=not-an-id'), null);
assert.equal(launch.getMateChallengeLaunchParamsFromSearch('?recap=2026-11-23'), null);

// 9. Wiring: routes, push links and pushes, notification types, and no
// screen writing to the tables directly.
const navigator = read('src/navigation/RootNavigator.tsx');
assert.match(navigator, /MateChallenge: 'compete\/mate\/:challengeId'/);
assert.match(navigator, /NewMateChallenge: 'challenge-a-mate'/);
assert.match(navigator, /pendingMateChallengeOpenRef/);
assert.match(read('src/lib/nativeNotificationRouting.ts'), /kind: 'mateChallenge'/);
const sendPush = read('supabase/functions/send-push/index.ts');
assert.match(sendPush, /import \{ buildMateChallengeCopy, MateChallengeMetadata \} from '\.\.\/_shared\/mateChallengeCopy\.ts';/);
assert.match(sendPush, /\?mate_challenge=\$\{encodeURIComponent\(record\.reference_id\)\}/);
const migration = read('supabase/migrations/20261201150000_add_mate_challenges.sql');
for (const type of ['mate_challenge_invite', 'mate_challenge_response', 'mate_challenge_cancelled', 'mate_challenge_result', 'weekly_recap', 'friday_nudge']) {
  assert.match(migration, new RegExp(`'${type}'`), `notifications allow ${type}`);
}
const walk = (dir) => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
  const relative = `${dir}/${entry.name}`;
  if (entry.isDirectory()) return entry.name === 'graphify-out' ? [] : walk(relative);
  return /\.(ts|tsx)$/.test(entry.name) ? [relative] : [];
});
for (const file of walk('src')) {
  assert.doesNotMatch(
    read(file),
    /from\('mate_challenge(s|_members)'\)\s*\.(insert|update|upsert|delete)\(/,
    `${file} changes mate challenges only through the database functions`
  );
}

console.log('mate challenge tests passed');
