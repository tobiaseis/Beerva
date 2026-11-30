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

const notifications = [
  { id: 'n1', user_id: ME, actor_id: SOFIE, type: 'cheer', reference_id: feedSessions[1].id, read: false, created_at: minutesAgo(25), metadata: { target_type: 'session' } },
  { id: 'n2', user_id: ME, actor_id: ME, type: 'weekly_recap', reference_id: null, read: false, created_at: minutesAgo(60), metadata: { week_start: '2026-11-23', nights_out: 3, seen_by: 12, mates_out: 3 } },
  { id: 'n3', user_id: ME, actor_id: MADS, type: 'follow', reference_id: null, read: true, created_at: minutesAgo(3000), metadata: {} },
  { id: 'n4', user_id: ME, actor_id: JONAS, type: 'follow', reference_id: null, read: true, created_at: minutesAgo(15000), metadata: {} },
];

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
};

const tables = {
  profiles: (params) => {
    const id = (params.get('id') || '').replace(/^eq\./, '');
    if (id && profiles[id]) return [profiles[id]];
    const ids = (params.get('id') || '').match(/^in\.\((.*)\)$/);
    if (ids) return ids[1].split(',').map((value) => profiles[value.replace(/"/g, '')]).filter(Boolean);
    return Object.values(profiles);
  },
  follows: (params) => (params.get('following_id') === `eq.${ME}`
    // mads and sofie follow back, so they count as mates.
    ? [MADS, SOFIE, KARL].map((id) => ({ follower_id: id, following_id: ME }))
    : [MADS, SOFIE, JONAS].map((id) => ({ follower_id: ME, following_id: id }))),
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

module.exports = { ME, profiles, feedSessions, challenge, rpc, tables, activeSession, activeSessionBeers, LIVE_SESSION_ID };
