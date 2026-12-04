// Fixture data for the screenshot harness. Plain objects shaped like the
// Supabase REST/RPC responses the app reads. Nothing here is real user data.

const ME = '00000000-0000-4000-8000-000000000001';
const MADS = '00000000-0000-4000-8000-00000000000a';
const SOFIE = '00000000-0000-4000-8000-00000000000b';
const JONAS = '00000000-0000-4000-8000-00000000000c';
const KARL = '00000000-0000-4000-8000-00000000000d'; // follows tobi, not followed back
const LENA = '00000000-0000-4000-8000-00000000000e'; // suggested: followed by two of tobi's mates
const OSKAR = '00000000-0000-4000-8000-00000000000f'; // suggested: drinks at Kroen
const NINA = '00000000-0000-4000-8000-000000000010'; // on Beerva, no connection: More people

const minutesAgo = (minutes) => new Date(Date.now() - minutes * 60000).toISOString();

const profiles = {
  [ME]: { id: ME, username: 'tobi', avatar_url: null, updated_at: '2026-01-10T00:00:00Z', engagement_pushes_enabled: true, is_admin: false },
  [MADS]: { id: MADS, username: 'mads', avatar_url: null, updated_at: '2026-02-01T00:00:00Z' },
  [SOFIE]: { id: SOFIE, username: 'sofie', avatar_url: null, updated_at: '2026-03-01T00:00:00Z' },
  [JONAS]: { id: JONAS, username: 'jonas_with_a_long_name', avatar_url: null, updated_at: '2026-03-04T00:00:00Z' },
  [KARL]: { id: KARL, username: 'karl', avatar_url: null, updated_at: '2026-04-01T00:00:00Z' },
  [LENA]: { id: LENA, username: 'lena', avatar_url: null, updated_at: '2026-04-02T00:00:00Z' },
  [OSKAR]: { id: OSKAR, username: 'oskar', avatar_url: null, updated_at: '2026-04-03T00:00:00Z' },
  [NINA]: { id: NINA, username: 'nina', avatar_url: null, updated_at: '2026-04-04T00:00:00Z' },
};

const session = (id, userId, pubName, minutes, extra = {}) => ({
  id,
  pub_id: extra.pub_id ?? null,
  user_id: userId,
  pub_name: pubName,
  beer_name: 'Pilsner',
  volume: '50cl',
  quantity: 2,
  abv: 4.6,
  comment: extra.comment ?? null,
  image_url: null,
  status: 'published',
  started_at: minutesAgo(minutes + 150),
  ended_at: minutesAgo(minutes),
  published_at: minutesAgo(minutes),
  edited_at: null,
  hangover_score: null,
  created_at: minutesAgo(minutes + 150),
  hide_from_feed: false,
});

const feedSessions = [
  session('10000000-0000-4000-8000-000000000001', MADS, 'Kroen', 40, { comment: 'Julefrokost round one 🎄' }),
  session('10000000-0000-4000-8000-000000000002', ME, 'Bodega', 300, { pub_id: 'pub-bodega' }),
  session('10000000-0000-4000-8000-000000000003', SOFIE, 'Det Lille Apotek', 1500),
  session('10000000-0000-4000-8000-000000000004', JONAS, 'Charlie Scott\'s', 2900),
];

// A published pub crawl by sofie with three stops, so the crawl card renders.
const CRAWL_ID = '20000000-0000-4000-8000-000000000001';
const crawl = {
  id: CRAWL_ID, user_id: SOFIE, status: 'published', started_at: minutesAgo(900), ended_at: minutesAgo(620),
  published_at: minutesAgo(600), hangover_score: null, created_at: minutesAgo(900),
};
const crawlStops = ['Kroen', 'Bodega', 'Ølbaren'].map((pubName, index) => ({
  id: `20000000-0000-4000-8000-00000000010${index}`, pub_crawl_id: CRAWL_ID, crawl_stop_order: index + 1, pub_id: null,
  pub_name: pubName, image_url: null, comment: index === 1 ? 'Best bartender in town' : null,
  started_at: minutesAgo(900 - index * 90), ended_at: minutesAgo(820 - index * 90), published_at: minutesAgo(600), created_at: minutesAgo(900 - index * 90),
}));
const crawlBeers = crawlStops.map((stop, index) => ({
  id: `${stop.id}-b`, session_id: stop.id, beer_name: index === 2 ? 'Mikkeller IPA' : 'Pilsner', volume: index === 2 ? '33cl' : '50cl',
  quantity: index === 0 ? 2 : 1, abv: index === 2 ? 6.5 : 4.6, consumed_at: stop.started_at, created_at: stop.started_at, excluded_from_stats: false,
}));

const myRecentBeers = [
  { beer_name: 'Tuborg Classic', volume: '50cl', quantity: 2, abv: 4.6, consumed_at: minutesAgo(400), excluded_from_stats: false, beverage_submission_id: null },
  { beer_name: 'Carlsberg Pilsner', volume: '33cl', quantity: 1, abv: 4.6, consumed_at: minutesAgo(350), excluded_from_stats: false, beverage_submission_id: null },
  { beer_name: 'Gin Hass', volume: '4cl', quantity: 1, abv: 37.5, consumed_at: minutesAgo(320), excluded_from_stats: false, beverage_submission_id: null },
];

const liveMates = [
  { id: 'live-mads', user_id: MADS, session_id: '30000000-0000-4000-8000-000000000001', pub_crawl_id: null, username: 'mads', avatar_url: null, current_pub_name: 'Kroen', started_at: minutesAgo(70), last_activity_at: minutesAgo(5), true_pints: 2.1, is_pub_crawl: false },
  { id: 'live-jonas', user_id: JONAS, session_id: '30000000-0000-4000-8000-000000000002', pub_crawl_id: '30000000-0000-4000-8000-0000000000aa', username: 'jonas_with_a_long_name', avatar_url: null, current_pub_name: 'Charlie Scott\'s', started_at: minutesAgo(150), last_activity_at: minutesAgo(12), true_pints: 4.4, is_pub_crawl: true },
];

// A night in progress for the Log screen: started 84 minutes ago at Kroen,
// two drinks so far. Used when a flow opts in with an active session.
const LIVE_SESSION_ID = '40000000-0000-4000-8000-000000000001';
const activeSession = (startedAt) => ({
  id: LIVE_SESSION_ID, user_id: ME, pub_id: null, pub_name: 'Kroen', status: 'active', comment: null, image_url: null,
  started_at: startedAt, timezone: 'Europe/Copenhagen', pub_crawl_id: null, crawl_stop_order: null, is_crawl_stop: false, hide_from_feed: false,
});
const activeSessionBeers = [
  { id: `${LIVE_SESSION_ID}-1`, session_id: LIVE_SESSION_ID, beer_name: 'Tuborg Classic', volume: '50cl', quantity: 2, abv: 4.6, beverage_category: 'beer', beverage_submission_id: null, beverage_submission_status: null, note: null, consumed_at: minutesAgo(60), created_at: minutesAgo(60) },
  { id: `${LIVE_SESSION_ID}-2`, session_id: LIVE_SESSION_ID, beer_name: 'Gammel Dansk', volume: '2cl', quantity: 1, abv: 38, beverage_category: 'drink', beverage_submission_id: null, beverage_submission_status: null, note: null, consumed_at: minutesAgo(20), created_at: minutesAgo(20) },
];

const detailRow = (row) => ({
  session_id: row.id,
  author_username: profiles[row.user_id].username,
  author_avatar_url: null,
  cheers_count: row.user_id === ME ? 2 : 1,
  cheers: [{ user_id: SOFIE, username: 'sofie', avatar_url: null, created_at: minutesAgo(20) }],
  beers: [
    { id: `${row.id}-1`, session_id: row.id, beer_name: 'Pilsner', volume: '50cl', quantity: 2, abv: 4.6, note: null, consumed_at: row.started_at, created_at: row.started_at },
    { id: `${row.id}-2`, session_id: row.id, beer_name: 'Gammel Dansk', volume: '2cl', quantity: 1, abv: 38, note: null, consumed_at: row.started_at, created_at: row.started_at },
  ],
  comments: row.user_id === MADS
    ? [{ id: `${row.id}-c1`, session_id: row.id, user_id: SOFIE, body: 'Save me a seat!', created_at: minutesAgo(30), updated_at: null, username: 'sofie', avatar_url: null }]
    : [],
  photos: [],
  units: 4.9,
  author_current_streak: row.user_id === MADS ? 3 : 0,
});

// Comments on mads's night as the post page loads them: sofie's (the one the
// feed shows too) and tobi's own. sofie's has two cheers, none from tobi.
const madsNightComments = [
  { id: `${feedSessions[0].id}-c1`, session_id: feedSessions[0].id, user_id: SOFIE, body: 'Save me a seat!', created_at: minutesAgo(30), updated_at: null },
  { id: `${feedSessions[0].id}-c2`, session_id: feedSessions[0].id, user_id: ME, body: 'On my way 🍻', created_at: minutesAgo(25), updated_at: null },
];
const commentCheers = { [madsNightComments[0].id]: { count: 2, cheered: false } };

const challenge = {
  id: '99999999-0000-4000-8000-000000000001',
  slug: 'julefrokost-season-2026',
  title: 'Julefrokost Season 2026',
  description: 'Every julefrokost, Christmas party and New Year\'s Eve counts. Most units wins.',
  metric_type: 'alcohol_units',
  challenge_type: 'leaderboard',
  target_value: null,
  starts_at: '2026-11-27T05:00:00Z',
  ends_at: '2027-01-01T05:00:00Z',
  join_closes_at: '2027-01-01T05:00:00Z',
  joined_at: '2026-11-27T08:00:00Z',
  entrants_count: 3,
  current_user_rank: 2,
  current_user_progress: 33.8,
};
// Two more challenges so Compete shows its groups: one open to join and one
// that finished last month.
const openChallenge = {
  ...challenge, id: '99999999-0000-4000-8000-000000000002', slug: 'dry-january-dodgers', title: 'Dry January Dodgers',
  description: 'Most nights out in January. Sorry, liver.', starts_at: '2027-01-01T05:00:00Z', ends_at: '2027-02-01T05:00:00Z',
  join_closes_at: '2027-02-01T05:00:00Z', joined_at: null, entrants_count: 2, current_user_rank: null, current_user_progress: 0,
};
const finishedChallenge = {
  ...challenge, id: '99999999-0000-4000-8000-000000000003', slug: 'oktoberfest-2026', title: 'Oktoberfest 2026',
  description: 'Steins only.', starts_at: '2026-09-19T05:00:00Z', ends_at: '2026-10-05T05:00:00Z',
  join_closes_at: '2026-10-05T05:00:00Z', joined_at: '2026-09-19T08:00:00Z', entrants_count: 4, current_user_rank: 3, current_user_progress: 21.4,
};

const leaderboard = [
  { rank: 1, user_id: MADS, username: 'mads', avatar_url: null, progress_value: 41.3, completed: false, nights_out: 3 },
  { rank: 2, user_id: ME, username: 'tobi', avatar_url: null, progress_value: 33.8, completed: false, nights_out: 6 },
  { rank: 3, user_id: SOFIE, username: 'sofie', avatar_url: null, progress_value: 12.1, completed: false, nights_out: 1 },
];

const recap = {
  week_start: '2026-11-23', week_end: '2026-11-29', is_current_week: true,
  nights_out: 3, units: 18.4, drinks: 9, posts: 2, pubs: 3, top_pub: 'Kroen', seen_by: 12,
  cheers: 7, comments: 2, best_run: 2, weekly_streak: 5, mates_out: 3,
  nights: [
    { day: '2026-11-27', pubs: ['Kroen'], units: 6.2 },
    { day: '2026-11-28', pubs: ['Bodega', 'Kroen'], units: 8.9 },
    { day: '2026-11-29', pubs: ['Det Lille Apotek'], units: 3.3 },
  ],
  challenges: [{ slug: challenge.slug, title: challenge.title, metric_type: 'alcohol_units', challenge_type: 'leaderboard', rank: 2, progress_value: 33.8, entrants: 3 }],
  mates: [
    { user_id: MADS, username: 'mads', avatar_url: null, nights_out: 3 },
    { user_id: SOFIE, username: 'sofie', avatar_url: null, nights_out: 1 },
  ],
};

// Mate challenges: a live one tobi made (mads in, sofie invited), an
// invitation from sofie, one tobi won, one jonas made that tobi can watch,
// and a visible result for Home.
const MATE = {
  LIVE: '70000000-0000-4000-8000-000000000001',
  INVITE: '70000000-0000-4000-8000-000000000002',
  DONE: '70000000-0000-4000-8000-000000000003',
  WATCH: '70000000-0000-4000-8000-000000000004',
  FEED: '70000000-0000-4000-8000-000000000005',
  NEW: '70000000-0000-4000-8000-000000000009',
};
const hoursFromNow = (hours) => new Date(Date.now() + hours * 3600000).toISOString();
const mateSummary = (overrides) => ({
  id: null, title: null, stakes: null, length_kind: 'tonight', visibility: 'private',
  starts_at: minutesAgo(90), ends_at: hoursFromNow(3), settled_at: null, created_by: ME, creator_username: 'tobi',
  my_status: 'in', role: 'member', member_count: 2, my_rank: null, my_units: null,
  leader_user_id: null, leader_username: null, leader_units: null, rival_username: null, rival_units: null,
  ...overrides,
});
const mateChallenges = [
  mateSummary({ id: MATE.INVITE, title: 'This weekend', length_kind: 'weekend', stakes: 'Loser buys breakfast', created_by: SOFIE, creator_username: 'sofie', my_status: 'invited', member_count: 1, leader_user_id: SOFIE, leader_username: 'sofie', leader_units: 0 }),
  mateSummary({ id: MATE.LIVE, title: 'Tonight', stakes: 'Loser buys the next round', my_rank: 2, my_units: 3.4, leader_user_id: MADS, leader_username: 'mads', leader_units: 4.2, rival_username: 'mads', rival_units: 4.2 }),
  mateSummary({ id: MATE.DONE, title: 'This week', length_kind: 'week', stakes: 'Loser buys the first round', starts_at: minutesAgo(7 * 1440), ends_at: minutesAgo(600), settled_at: minutesAgo(590), my_rank: 1, my_units: 12.6, leader_user_id: ME, leader_username: 'tobi', leader_units: 12.6, rival_username: 'mads', rival_units: 9.1 }),
  mateSummary({ id: MATE.WATCH, title: 'Roskilde warm-up', length_kind: 'custom', visibility: 'mates', created_by: JONAS, creator_username: 'jonas_with_a_long_name', my_status: null, role: 'watcher', ends_at: hoursFromNow(30), leader_user_id: JONAS, leader_username: 'jonas_with_a_long_name', leader_units: 5.1 }),
];
const mateMember = (userId, status, rank, units) => ({ user_id: userId, username: profiles[userId].username, avatar_url: null, status, rank, units });
const mateDetail = (summary, members) => ({
  id: summary.id, title: summary.title, stakes: summary.stakes, length_kind: summary.length_kind, visibility: summary.visibility,
  starts_at: summary.starts_at, ends_at: summary.ends_at, cancelled_at: null, settled_at: summary.settled_at,
  created_by: summary.created_by, my_status: summary.my_status, members,
});
const mateFeed = [{
  id: MATE.FEED, title: 'Julefrokost warm-up', stakes: 'Loser buys the first round', length_kind: 'custom', ends_at: minutesAgo(200), players: 3,
  podium: [mateMember(SOFIE, 'in', 1, 8.4), mateMember(MADS, 'in', 2, 7.9), mateMember(JONAS, 'in', 3, 6.2)],
}];
const mateDetails = {
  [MATE.LIVE]: mateDetail(mateChallenges[1], [mateMember(MADS, 'in', 1, 4.2), mateMember(ME, 'in', 2, 3.4), mateMember(SOFIE, 'invited', null, null)]),
  [MATE.INVITE]: mateDetail(mateChallenges[0], [mateMember(SOFIE, 'in', 1, 0), mateMember(ME, 'invited', null, null)]),
  [MATE.DONE]: mateDetail(mateChallenges[2], [mateMember(ME, 'in', 1, 12.6), mateMember(MADS, 'in', 2, 9.1)]),
  [MATE.WATCH]: mateDetail(mateChallenges[3], [mateMember(JONAS, 'in', 1, 5.1), mateMember(KARL, 'in', 2, 3)]),
  [MATE.FEED]: mateDetail(mateSummary({ id: MATE.FEED, title: 'Julefrokost warm-up', length_kind: 'custom', visibility: 'mates', stakes: 'Loser buys the first round', starts_at: minutesAgo(3000), ends_at: minutesAgo(200), settled_at: minutesAgo(190), created_by: SOFIE, my_status: null, role: 'watcher' }), mateFeed[0].podium),
  [MATE.NEW]: mateDetail(mateSummary({ id: MATE.NEW, title: 'Tonight', starts_at: new Date().toISOString(), ends_at: hoursFromNow(8) }), [mateMember(ME, 'in', 1, 0), mateMember(MADS, 'invited', null, null)]),
};

const notifications = [
  { id: 'n0', user_id: ME, actor_id: SOFIE, type: 'mate_challenge_invite', reference_id: MATE.INVITE, read: false, created_at: minutesAgo(10), metadata: { challenge_id: MATE.INVITE, challenge_title: 'This weekend', stakes: 'Loser buys breakfast', rematch: false } },
  { id: 'n1', user_id: ME, actor_id: SOFIE, type: 'cheer', reference_id: feedSessions[1].id, read: false, created_at: minutesAgo(25), metadata: { target_type: 'session' } },
  { id: 'n2', user_id: ME, actor_id: ME, type: 'weekly_recap', reference_id: null, read: false, created_at: minutesAgo(60), metadata: { week_start: '2026-11-23', nights_out: 3, seen_by: 12, mates_out: 3 } },
  { id: 'n3', user_id: ME, actor_id: MADS, type: 'follow', reference_id: null, read: true, created_at: minutesAgo(3000), metadata: {} },
  { id: 'n4', user_id: ME, actor_id: JONAS, type: 'follow', reference_id: null, read: true, created_at: minutesAgo(15000), metadata: {} },
];

// tobi's Wrapped as get_wrapped returns it: every card has data, photos
// are left out so nothing reaches the network.
const wrappedRow = {
  year: 2026,
  cutoff: '2026-12-14T05:00:00+00:00',
  is_final: false,
  eligible: true,
  nights_out: 47,
  pints: { pints: 112.4, drinks: 160 },
  rank: { percent: 87 },
  top_beers: [
    { name: 'Tuborg Grøn', drinks: 58, pints: 41.2 },
    { name: 'Carlsberg Pilsner', drinks: 31, pints: 20.1 },
    { name: 'Mikkeller Peter Pale and Mary', drinks: 12, pints: 7.4 },
    { name: 'Guinness', drinks: 9, pints: 9 },
    { name: 'Heineken', drinks: 6, pints: 3.5 },
  ],
  strongest_beer: { name: 'Mikkeller Black', abv: 17.5, day: '2026-03-06', pub: 'Kroen' },
  split: { beer: 130, wine: 8, drink: 22 },
  shots: { jagerbombs: 9, sambucas: 4 },
  months: Array.from({ length: 12 }, (_, index) => ({ month: index + 1, pints: [6, 8, 9, 7, 10, 12, 18.4, 11, 9, 8, 9, 5][index], nights: [3, 4, 4, 3, 4, 5, 7, 4, 4, 3, 4, 2][index] })),
  first_beer: { median_minutes: 885, p25_minutes: 840, p75_minutes: 990 },
  biggest_night: { day: '2026-07-18', units: 17.2, pints: 4.8, pubs: ['Bodega', 'Kroen'], photo_url: null },
  streak: { weeks: 9, start: '2026-06-01', end: '2026-08-02' },
  top_pubs: { pubs: [
    { name: 'Kroen', nights: 19, pints: 44.1 },
    { name: 'Bodega', nights: 11, pints: 25.3 },
    { name: 'Næste Bar', nights: 6, pints: 12 },
    { name: 'Søgaards Bryghus', nights: 4, pints: 9.2 },
    { name: 'Irish House', nights: 3, pints: 6.1 },
  ], photo_url: null },
  pub_crowns: ['Bodega'],
  hangovers: { average: 5.2, mornings: 14, worst_score: 9, worst_morning: '2026-08-16' },
  most_cheered: { post_type: 'session', post_id: 'qa-cheered', cheers: 12, comments: 3, day: '2026-07-18', pub: 'Kroen', photo_url: null },
  personality: { type: 'loyalist', top_beer: 'Tuborg Grøn', top_beer_share: 0.52, distinct_beers: 14, distinct_pubs: 9, crawl_nights: 2, median_first_minutes: 885, weekend_share: 0.7, shot_share: 0.08, active_months: 12 },
  beerva: { people: 64, pints: 3120.6, top_beer: 'Tuborg Grøn', top_pub: 'Kroen' },
};

const rpc = {
  get_session_feed_details: (body) => feedSessions.filter((row) => (body?.session_ids || []).includes(row.id)).map(detailRow),
  get_weekly_streaks: (body) => (body?.user_ids || []).map((id) => ({ user_id: id, weekly_streak: { [ME]: 5, [MADS]: 14 }[id] || 0, active_this_week: id !== ME, nights_this_week: id === ME ? 0 : 1 })),
  get_session_night_runs: () => [{ session_id: feedSessions[0].id, nights_in_a_row: 3 }],
  get_my_post_view_counts: (body) => ((body?.session_ids || []).includes(feedSessions[1].id) ? [{ target_type: 'session', target_id: feedSessions[1].id, views_count: 4 }] : []),
  get_official_challenges: () => [finishedChallenge, openChallenge, challenge],
  get_pub_legends: () => [
    { pub_key: 'pub-kroen', pub_id: 'pub-kroen', pub_name: 'Kroen', city: 'Aalborg', address: 'Jomfru Ane Gade 7', session_count: 14, unique_drinker_count: 5, top_true_pints: 6.2, champion_user_id: MADS, champion_username: 'mads', champion_session_id: null, champion_at: null },
    { pub_key: 'pub-bodega', pub_id: 'pub-bodega', pub_name: 'Bodega', city: 'Aalborg', address: null, session_count: 9, unique_drinker_count: 4, top_true_pints: 4.1, champion_user_id: ME, champion_username: 'tobi', champion_session_id: null, champion_at: null },
    { pub_key: 'pub-apotek', pub_id: null, pub_name: 'Det Lille Apotek', city: 'Aalborg', address: null, session_count: 1, unique_drinker_count: 1, top_true_pints: 2.0, champion_user_id: SOFIE, champion_username: 'sofie', champion_session_id: null, champion_at: null },
  ],
  // Up one place among mates since Monday, six nights out.
  get_mate_suggestions: () => [
    { user_id: LENA, username: 'lena', avatar_url: null, reason: 'mates_follow', mutual_count: 2, shared_pub: null },
    { user_id: OSKAR, username: 'oskar', avatar_url: null, reason: 'same_pubs', mutual_count: 0, shared_pub: 'Kroen' },
  ],
  get_challenge_standings: () => [
    { challenge_id: challenge.id, current_rank: 2, week_start_rank: 3, rank_movement: 1, nights_out: 6 },
    { challenge_id: finishedChallenge.id, current_rank: 3, week_start_rank: 3, rank_movement: 0, nights_out: 4 },
  ],
  get_challenge_detail: () => ({ ...challenge, leaderboard, leaderboards: { local: { entrants_count: 3, current_user_rank: 2, leaderboard }, global: { entrants_count: 3, current_user_rank: 2, leaderboard } } }),
  get_weekly_recap: () => recap,
  get_live_mate_sessions: () => liveMates,
  get_profile_stats: () => [{ total_pints: 42.5, unique_pubs: 11, avg_abv: 5.1, max_session_pints: 6.2, current_streak: 0 }],
  get_mate_challenges: () => mateChallenges,
  get_mate_challenge: (body) => mateDetails[body?.target_challenge_id] || null,
  get_mate_challenge_feed: (body) => (Number(body?.page_offset || 0) === 0 ? mateFeed : []),
  get_mate_challenge_wins: () => 2,
  get_comment_cheers: (body) => (body?.comment_ids || [])
    .filter((id) => commentCheers[id])
    .map((id) => ({ comment_id: id, cheers_count: commentCheers[id].count, has_cheered: commentCheers[id].cheered })),
  create_mate_challenge: () => MATE.NEW,
  rematch_mate_challenge: () => MATE.NEW,
  respond_to_mate_challenge: (body) => body?.response || 'in',
  invite_to_mate_challenge: () => null,
  leave_mate_challenge: () => null,
  cancel_mate_challenge: () => null,
  get_wrapped: () => wrappedRow,
};

const tables = {
  profiles: (params) => {
    const id = (params.get('id') || '').replace(/^eq\./, '');
    if (id && profiles[id]) return [profiles[id]];
    const ids = (params.get('id') || '').match(/^in\.\((.*)\)$/);
    if (ids) return ids[1].split(',').map((value) => profiles[value.replace(/"/g, '')]).filter(Boolean);
    return Object.values(profiles);
  },
  // tobi follows mads, sofie and jonas; mads, sofie and karl follow tobi, so
  // mads and sofie are mutual mates. Both eq filters are honoured, so "does X
  // follow Y" lookups (one row or none) work like PostgREST.
  follows: (params) => {
    const rows = [
      ...[MADS, SOFIE, KARL].map((id) => ({ follower_id: id, following_id: ME })),
      ...[MADS, SOFIE, JONAS].map((id) => ({ follower_id: ME, following_id: id })),
    ];
    const eq = (key) => (params.get(key) || '').replace(/^eq\./, '');
    const follower = eq('follower_id');
    const following = eq('following_id');
    if (!follower && !following) return rows.filter((row) => row.follower_id === ME);
    return rows.filter((row) => (!follower || row.follower_id === follower) && (!following || row.following_id === following));
  },
  sessions: (params) => {
    if ((params.get('pub_crawl_id') || '').startsWith('in.')) return crawlStops;
    const id = (params.get('id') || '').replace(/^eq\./, '');
    if (id) return feedSessions.filter((row) => row.id === id);
    if (params.get('hide_from_feed') === 'eq.false') return Number(params.get('offset') || 0) === 0 ? feedSessions : [];
    if (params.get('status') === 'eq.active') return [];
    const userId = (params.get('user_id') || '').replace(/^eq\./, '');
    return userId ? feedSessions.filter((row) => row.user_id === userId) : [];
  },
  notifications: () => notifications,
  session_comments: (params) => madsNightComments.filter((row) => params.get('session_id') === `eq.${row.session_id}`),
  mate_challenge_members: () => [{ challenge_id: MATE.INVITE, user_id: ME, status: 'invited' }],
  pub_crawls: (params) => (params.get('status') === 'eq.published' && Number((params.get('offset') || '0')) === 0 ? [crawl] : []),
  session_beers: (params) => {
    const ids = params.get('session_id') || '';
    if (ids.includes(crawlStops[0].id)) return crawlBeers;
    // Your last posted night, for Log's one-tap drinks.
    if (ids.includes(feedSessions[1].id)) return myRecentBeers;
    return [];
  },
  pubs: (params) => ((params.get('id') || '').includes('pub-bodega') ? [{ id: 'pub-bodega', name: 'Bodega', city: 'Aalborg', address: null, latitude: 57.05, longitude: 9.92, place_category: 'pub', use_count: 3 }] : []),
};

module.exports = { ME, MADS, profiles, feedSessions, challenge, rpc, tables, activeSession, activeSessionBeers, LIVE_SESSION_ID, MATE, commentCheers, wrappedRow };
