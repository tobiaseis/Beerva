const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const ts = require('typescript');

const { loadTypeScriptModule } = require('./loadTypeScriptModule');

const root = path.resolve(__dirname, '..');
const read = (relativePath) => {
  const fullPath = path.join(root, relativePath);
  return fs.existsSync(fullPath) ? fs.readFileSync(fullPath, 'utf8') : '';
};

const loadWithMocks = (relativePath, mocks) => {
  const filename = path.join(root, relativePath);
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { esModuleInterop: true, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    fileName: filename,
  });
  const compiled = new Module(filename, module);
  compiled.filename = filename;
  compiled.paths = Module._nodeModulePaths(path.dirname(filename));
  compiled.require = (request) => (
    Object.prototype.hasOwnProperty.call(mocks, request) ? mocks[request] : Module.prototype.require.call(compiled, request)
  );
  compiled._compile(outputText, filename);
  return compiled.exports;
};

// The row get_wrapped returned for the SQL check's fixture year
// (scripts/sql/wrapped.check.mjs), so the mapper is tested on the real shape.
const fixtureRow = {
  year: 2026,
  cutoff: '2026-12-14T05:00:00+00:00',
  is_final: false,
  eligible: true,
  nights_out: 4,
  pints: { pints: 10.7, drinks: 20 },
  rank: { percent: 85 },
  top_beers: [
    { name: 'Tuborg Grøn', pints: 5.3, drinks: 6 },
    { name: 'Carlsberg Pilsner', pints: 3.5, drinks: 6 },
    { name: 'Mikkeller Black', pints: 0.6, drinks: 1 },
  ],
  strongest_beer: { abv: 17.5, day: '2026-07-18', pub: 'Bodega', name: 'Mikkeller Black' },
  split: { beer: 13, wine: 2, drink: 5 },
  shots: { sambucas: 2, jagerbombs: 2 },
  months: [
    { month: 1, pints: 0, nights: 0 }, { month: 2, pints: 0, nights: 0 }, { month: 3, pints: 3.7, nights: 1 },
    { month: 4, pints: 0, nights: 0 }, { month: 5, pints: 0, nights: 0 }, { month: 6, pints: 0, nights: 0 },
    { month: 7, pints: 5.3, nights: 2 }, { month: 8, pints: 0, nights: 0 }, { month: 9, pints: 0, nights: 0 },
    { month: 10, pints: 1.8, nights: 1 }, { month: 11, pints: 0, nights: 0 }, { month: 12, pints: 0, nights: 0 },
  ],
  first_beer: { p25_minutes: 885, p75_minutes: 997.5, median_minutes: 945 },
  biggest_night: { day: '2026-07-18', pubs: ['Bodega', 'Kroen'], pints: 4.8, units: 17.2, photo_url: 'https://img.test/c2.jpg' },
  streak: { end: '2026-07-26', start: '2026-07-13', weeks: 2 },
  top_pubs: {
    pubs: [{ name: 'Kroen', pints: 4.7, nights: 3 }, { name: 'Bodega', pints: 5.5, nights: 2 }, { name: 'Næste Bar', pints: 0.5, nights: 1 }],
    photo_url: 'https://img.test/c2.jpg',
  },
  pub_crowns: ['Kroen', 'Næste Bar'],
  hangovers: { average: 6.7, mornings: 3, worst_score: 9, worst_morning: '2026-07-25' },
  most_cheered: { day: '2026-03-06', pub: 'Kroen', cheers: 3, post_id: 'post-1', comments: 2, photo_url: null, post_type: 'session' },
  personality: {
    type: 'party_starter', top_beer: 'Tuborg Grøn', shot_share: 0.2, crawl_nights: 0, active_months: 3,
    distinct_pubs: 3, weekend_share: 1, distinct_beers: 3, top_beer_share: 0.462, median_first_minutes: 945,
  },
  beerva: { pints: 80.2, people: 14, top_pub: 'Bodega', top_beer: 'Carlsberg Pilsner' },
};

const main = async () => {
  // The drink kind helper keeps get_profile_stats' name lists.
  const wrappedSql = read('supabase/migrations/20261202120000_add_wrapped.sql');
  const profileSql = read('supabase/migrations/20260618160000_add_drink_invalidation.sql');
  assert.ok(wrappedSql, 'wrapped migration should exist');
  const quoted = (list) => [...list.matchAll(/'([^']*)'/g)].map((match) => match[1]).sort();
  const helperLists = Object.fromEntries(
    [...wrappedSql.matchAll(/when (?:beverage_category = '\w+' or )?normalized\.stat_key in \(([^)]*)\) then '(\w+)'/g)]
      .map(([, list, kind]) => [kind, quoted(list)])
  );
  const profileLists = Object.fromEntries(
    [...profileSql.matchAll(/beverage_stat_key in \(([^)]*)\) as (is_\w+)/g)].map(([, list, flag]) => [flag, quoted(list)])
  );
  const pairs = { jagerbomb: 'is_jagerbomb', sambuca: 'is_sambuca', rtd: 'is_rtd', wine: 'is_wine', drink: 'is_special_mixed' };
  for (const [kind, flag] of Object.entries(pairs)) {
    assert.ok(profileLists[flag]?.length > 0, `get_profile_stats should still have ${flag}`);
    assert.deepEqual(helperLists[kind], profileLists[flag], `beerva_drink_kind '${kind}' names should match get_profile_stats ${flag}`);
  }
  assert.match(wrappedSql, /revoke execute on function public\.build_wrapped\(uuid, integer, timestamp with time zone\) from public, anon, authenticated/);
  assert.match(wrappedSql, /grant execute on function public\.get_wrapped\(integer\) to authenticated/);
  console.log('ok   drink kind lists match get_profile_stats; only get_wrapped is granted');

  // Hangover words come from one place.
  const { HANGOVER_LABELS, getHangoverLabel } = loadTypeScriptModule('src/lib/hangoverLabels.ts');
  assert.equal(Object.keys(HANGOVER_LABELS).length, 10);
  assert.equal(getHangoverLabel(5.2), 'Foggy');
  assert.equal(getHangoverLabel(6.7), 'Haunted');
  assert.equal(getHangoverLabel(9), 'Pray');
  assert.equal(getHangoverLabel(10), 'Legend');
  assert.equal(getHangoverLabel(0.4), 'Fresh');
  const ratingScreen = read('src/screens/HangoverRatingScreen.tsx');
  if (ratingScreen) {
    assert.match(ratingScreen, /from '\.\.\/lib\/hangoverLabels'/, 'the rating screen uses the shared labels');
    assert.doesNotMatch(ratingScreen, /const scoreLabels/, 'no second copy of the labels');
  }
  console.log('ok   hangover words: shared with the rating screen, rounded from averages');

  const wrappedLib = loadTypeScriptModule('src/lib/wrapped.ts');
  const {
    mapWrapped, getWrappedCards, isWrappedOpen, getWrappedCutoff, isSameCutoff,
    formatCount, formatTenth, formatPints, getLitres, getKegLine, getRankLine, plural,
    formatWrappedDay, formatWrappedRange, formatClock, getFirstBeerTimes, getFirstBeerLine,
    getSplitHeadline, getPeakMonth, getHangoverLine, getShotsLine, getPersonalityProof, PERSONALITY_NAMES, MONTH_NAMES,
    getUpdateLine, formatPubRoute,
  } = wrappedLib;

  // Window and weekly cutoff (Copenhagen: UTC+1 in winter, UTC+2 in summer).
  assert.equal(isWrappedOpen(new Date('2026-12-13T16:59:59Z')), false, 'opens Sunday 13 December 18:00');
  assert.equal(isWrappedOpen(new Date('2026-12-13T17:00:00Z')), true);
  assert.equal(isWrappedOpen(new Date('2026-12-14T05:00:00Z')), true);
  assert.equal(isWrappedOpen(new Date('2027-02-01T04:59:59Z')), true);
  assert.equal(isWrappedOpen(new Date('2027-02-01T05:00:00Z')), false);
  const cutoffs = [
    ['2026-12-14T11:00:00Z', '2026-12-14T05:00:00.000Z'], // Monday noon
    ['2026-12-13T04:59:59Z', '2026-12-07T05:00:00.000Z'], // launch day 05:59, still Saturday night
    ['2026-12-13T05:00:00Z', '2026-12-13T05:00:00.000Z'], // launch day: up to Sunday 06:00
    ['2026-12-13T17:00:00Z', '2026-12-13T05:00:00.000Z'], // launch, Sunday 18:00
    ['2026-12-14T04:59:59Z', '2026-12-13T05:00:00.000Z'], // Monday 05:59, still Sunday night
    ['2026-12-14T05:00:00Z', '2026-12-14T05:00:00.000Z'], // back to Mondays
    ['2026-12-07T04:00:00Z', '2026-11-30T05:00:00.000Z'], // Monday 05:00, still Sunday night
    ['2026-12-20T22:00:00Z', '2026-12-14T05:00:00.000Z'], // Sunday 23:00
    ['2026-12-29T12:00:00Z', '2026-12-28T05:00:00.000Z'],
    ['2027-01-04T11:00:00Z', '2027-01-01T05:00:00.000Z'], // capped at the end of the year
    ['2027-01-20T11:00:00Z', '2027-01-01T05:00:00.000Z'],
    ['2026-03-30T10:00:00Z', '2026-03-30T04:00:00.000Z'], // first Monday of summer time
    ['2026-03-30T03:30:00Z', '2026-03-23T05:00:00.000Z'], // 05:30 summer time, still Sunday night
    ['2026-10-26T10:00:00Z', '2026-10-26T05:00:00.000Z'], // first Monday of winter time
  ];
  for (const [now, expected] of cutoffs) {
    assert.equal(getWrappedCutoff(new Date(now)), expected, `cutoff at ${now}`);
  }
  assert.equal(isSameCutoff('2026-12-14T05:00:00+00:00', '2026-12-14T05:00:00.000Z'), true);
  assert.equal(isSameCutoff('2026-12-14T05:00:00+00:00', '2026-12-07T05:00:00.000Z'), false);
  assert.equal(isSameCutoff('', ''), false);
  console.log('ok   window and cutoff: opens Sun 13 Dec 18:00, launch day to Sun 06:00, then Monday 06:00, summer time, capped at New Year');

  // Mapper.
  const wrapped = mapWrapped(fixtureRow);
  assert.equal(wrapped.eligible, true);
  assert.equal(wrapped.nightsOut, 4);
  assert.equal(wrapped.pints, 10.7);
  assert.equal(wrapped.drinks, 20);
  assert.equal(wrapped.rankPercent, 85);
  assert.deepEqual(wrapped.topBeers[0], { name: 'Tuborg Grøn', drinks: 6, pints: 5.3 });
  assert.deepEqual(wrapped.strongestBeer, { name: 'Mikkeller Black', abv: 17.5, day: '2026-07-18', pub: 'Bodega' });
  assert.deepEqual(wrapped.firstBeer, { medianMinutes: 945, p25Minutes: 885, p75Minutes: 997.5 });
  assert.deepEqual(wrapped.biggestNight.pubs, ['Bodega', 'Kroen']);
  assert.equal(wrapped.topPubPhotoUrl, 'https://img.test/c2.jpg');
  assert.deepEqual(wrapped.topPubs.map((pub) => pub.name), ['Kroen', 'Bodega', 'Næste Bar']);
  assert.deepEqual(wrapped.hangovers, { average: 6.7, mornings: 3, worstScore: 9, worstMorning: '2026-07-25' });
  assert.deepEqual(wrapped.mostCheered, { postType: 'session', postId: 'post-1', cheers: 3, comments: 2, day: '2026-03-06', pub: 'Kroen', photoUrl: null });
  assert.equal(wrapped.personality.type, 'party_starter');
  assert.deepEqual(wrapped.beerva, { people: 14, pints: 80.2, topBeer: 'Carlsberg Pilsner', topPub: 'Bodega' });
  assert.equal(wrapped.months.length, 12);

  const ineligible = mapWrapped({ year: 2026, cutoff: '2026-12-14T05:00:00+00:00', is_final: false, eligible: false, nights_out: 2 });
  assert.equal(ineligible.eligible, false);
  assert.equal(ineligible.nightsOut, 2);
  assert.deepEqual(ineligible.topBeers, []);
  assert.equal(ineligible.months.length, 12, 'twelve months even when the server sent none');
  assert.equal(ineligible.personality.type, 'regular');
  assert.equal(mapWrapped({ personality: { type: 'wizard' } }).personality.type, 'regular', 'unknown types fall back');
  console.log('ok   mapper: every card key, null cards, and missing fields');

  // Cards.
  assert.deepEqual(getWrappedCards(wrapped), [
    'intro', 'nights', 'pints', 'rank', 'topBeers', 'strongest', 'split', 'shots', 'peakMonth', 'firstBeer',
    'biggestNight', 'streak', 'topPubs', 'crowns', 'hangovers', 'cheered', 'personality', 'beerva', 'share',
  ]);
  const sparse = mapWrapped({
    ...fixtureRow,
    rank: null,
    top_beers: [],
    strongest_beer: null,
    shots: null,
    streak: { weeks: 1, start: '2026-07-13', end: '2026-07-19' },
    top_pubs: null,
    pub_crowns: null,
    hangovers: null,
    most_cheered: null,
  });
  assert.deepEqual(getWrappedCards(sparse), [
    'intro', 'nights', 'pints', 'split', 'peakMonth', 'firstBeer', 'biggestNight', 'personality', 'beerva', 'share',
  ], 'cards with nothing to show are left out and the rest close up');
  assert.deepEqual(getWrappedCards(mapWrapped({ ...fixtureRow, rank: { percent: 49 } })).includes('rank'), false, 'rank only in the top half');
  console.log('ok   cards: order and leave-out rules');

  // Numbers.
  assert.equal(formatCount(5120), '5,120');
  assert.equal(formatCount(112.4), '112');
  assert.equal(formatTenth(63.62), '63.6');
  assert.equal(formatTenth(1234.56), '1,234.6');
  assert.equal(formatPints(112.4), '112');
  assert.equal(formatPints(4.8), '4.8');
  assert.equal(plural(1, 'night'), '1 night');
  assert.equal(plural(47, 'night'), '47 nights');
  assert.equal(getLitres(112), 63.6);
  assert.equal(getKegLine(112), "That's 1.3 kegs.");
  assert.equal(getKegLine(88), "That's a whole keg.");
  assert.equal(getKegLine(10.7), "That's 12% of a keg.");
  assert.equal(getKegLine(0.1), "That's 1% of a keg.");
  assert.equal(getRankLine(87), 'More pints than 87% of Beerva');
  console.log('ok   numbers: thousands, tenths, pints, litres, kegs, rank line');

  // Dates and times.
  assert.equal(formatWrappedDay('2026-07-18'), 'Sat 18 Jul');
  assert.equal(formatWrappedDay('2026-08-16'), 'Sun 16 Aug');
  assert.equal(formatWrappedRange('2026-07-13', '2026-07-26'), '13–26 Jul');
  assert.equal(formatWrappedRange('2026-06-29', '2026-07-12'), '29 Jun – 12 Jul');
  assert.equal(formatClock(945), '21:45');
  assert.equal(formatClock(1140), '01:00', '19 hours after 06:00 is 01:00');
  assert.equal(formatClock(0), '06:00');
  assert.deepEqual(getFirstBeerTimes(wrapped.firstBeer), { usual: '21:45', from: '21:00', to: '23:00' });
  assert.equal(getFirstBeerLine(wrapped.firstBeer), 'Half your nights started between 21:00 and 23:00.');
  assert.equal(getFirstBeerLine({ medianMinutes: 900, p25Minutes: 890, p75Minutes: 910 }), 'Half your nights started around 21:00.');
  assert.deepEqual(getFirstBeerTimes({ medianMinutes: 942, p25Minutes: 0, p75Minutes: 0 }).usual, '21:40', 'median rounds to 5 minutes');
  console.log('ok   dates and times: days, ranges, clock after 06:00, first-beer rounding');

  // Card copy.
  assert.deepEqual(getSplitHeadline(wrapped.split), { kind: 'beer', percent: 65, words: 'of your drinks were beer', total: 20 });
  assert.deepEqual(getSplitHeadline({ beer: 2, wine: 1, drink: 5 }).kind, 'drink');
  assert.deepEqual(getSplitHeadline({ beer: 3, wine: 3, drink: 0 }).kind, 'beer', 'ties go to beer');
  assert.deepEqual(getPeakMonth(wrapped.months), { month: 7, pints: 5.3, nights: 2 });
  assert.equal(MONTH_NAMES[6], 'July');
  const tied = wrapped.months.map((month) => ({ ...month }));
  tied[2] = { month: 3, pints: 5.3, nights: 3 };
  assert.equal(getPeakMonth(tied).month, 3, 'a tie goes to more nights');
  tied[2].nights = 2;
  assert.equal(getPeakMonth(tied).month, 3, 'then to the earlier month');
  assert.deepEqual(getHangoverLine(wrapped.hangovers), { word: 'Haunted', worstDay: 'Sat 25 Jul', worstLine: 'You gave it a 9, which Beerva calls Pray.' });
  const meister = 'Over 20 Jägerbombs. A real JÄGERMEISTER, bombing away with more bombs than Baghdad.';
  const trainee = 'Jägermeister in training. Enough bombs for a few warning shots, not a full invasion.';
  const sambucant = " Sambuca, though? Sambu-can't.";
  assert.equal(getShotsLine({ jagerbombs: 9, sambucas: 12 }), 'Under ten Jägerbombs. Less Jägermeister, more Yogameister.');
  assert.equal(getShotsLine({ jagerbombs: 0, sambucas: 12 }), 'Not one Jägerbomb. Less Jägermeister, more Yogameister.');
  assert.equal(getShotsLine({ jagerbombs: 9, sambucas: 4 }), "Under ten of each. Part Yogameister, part sambu-can't.");
  assert.equal(getShotsLine({ jagerbombs: 1, sambucas: 0 }), "Under ten of each. Part Yogameister, part sambu-can't.");
  assert.equal(getShotsLine({ jagerbombs: 10, sambucas: 12 }), trainee, '10 is in training');
  assert.equal(getShotsLine({ jagerbombs: 20, sambucas: 12 }), trainee, '20 is not over 20');
  assert.equal(getShotsLine({ jagerbombs: 15, sambucas: 3 }), trainee + sambucant);
  assert.equal(getShotsLine({ jagerbombs: 15, sambucas: 0 }), trainee + sambucant);
  assert.equal(getShotsLine({ jagerbombs: 21, sambucas: 12 }), meister);
  assert.equal(getShotsLine({ jagerbombs: 31, sambucas: 2 }), meister + sambucant);
  assert.equal(getUpdateLine(wrapped), 'Counted up to Mon 14 Dec. It updates every Monday.');
  assert.equal(getUpdateLine({ isFinal: true, cutoff: '2027-01-01T05:00:00+00:00' }), 'The whole of 2026, start to finish.');
  assert.equal(formatPubRoute(['Bodega']), 'At Bodega.');
  assert.equal(formatPubRoute(['Bodega', 'Kroen']), 'Bodega, then Kroen.');
  assert.equal(formatPubRoute(['Bodega', 'Kroen', 'Næste Bar']), 'Bodega, Kroen, then Næste Bar.');
  assert.equal(formatPubRoute([]), '');
  console.log('ok   card copy: split headline, peak month ties, hangover words, shots, update line, pub route');

  // Personality proof lines.
  const proof = (type, extra = {}) => getPersonalityProof({ ...wrapped.personality, type, ...extra });
  assert.equal(PERSONALITY_NAMES.party_starter, 'The Party Starter');
  assert.equal(proof('loyalist', { topBeerShare: 0.52 }), 'Tuborg Grøn was 52% of your beers. You know what you like.');
  assert.equal(proof('explorer', { distinctBeers: 27 }), 'You tried 27 different beers.');
  assert.equal(proof('pub_crawler', { distinctPubs: 23, crawlNights: 1 }), '23 different pubs this year.');
  assert.equal(proof('pub_crawler', { distinctPubs: 6, crawlNights: 4 }), '4 nights with 3 or more pubs.');
  assert.equal(proof('pub_crawler', { distinctPubs: 89, crawlNights: 13 }), '13 nights with 3 or more pubs.', 'crawl nights lead');
  assert.equal(proof('pub_crawler', { distinctPubs: 64, crawlNights: 2 }), '64 different pubs this year.');
  assert.equal(proof('night_owl', { medianFirstMinutes: 1000 }), 'Your first beer usually lands at 22:40.');
  assert.equal(proof('weekend_warrior', { weekendShare: 0.857 }), '86% of your nights were Fridays and Saturdays.');
  assert.equal(proof('party_starter'), 'Jägerbombs and sambucas were 20% of your drinks.');
  assert.equal(proof('regular', { activeMonths: 9 }), 'Out in 9 different months. Steady.');
  assert.equal(proof('regular', { activeMonths: 1 }), 'Out in 1 month. Steady.');
  for (const type of Object.keys(PERSONALITY_NAMES)) {
    const line = proof(type);
    assert.doesNotMatch(line, /!|—/, `${type}: no exclamation marks or em dashes`);
  }
  console.log('ok   personality proof lines');

  // Loading: one fetch per weekly cutoff, kept on the device.
  const storage = new Map();
  const rpcCalls = [];
  let rpcResponse = { data: fixtureRow, error: null };
  const api = loadWithMocks('src/lib/wrappedApi.ts', {
    '@react-native-async-storage/async-storage': {
      __esModule: true,
      default: {
        getItem: async (key) => (storage.has(key) ? storage.get(key) : null),
        setItem: async (key, value) => { storage.set(key, value); },
      },
    },
    './supabase': { supabase: { rpc: async (name, args) => { rpcCalls.push({ name, args }); return rpcResponse; } } },
  });
  rpcResponse = { data: { ...fixtureRow, cutoff: '2026-12-13T05:00:00+00:00', nights_out: 3 }, error: null };
  const launchNight = await api.loadWrapped('launch', new Date('2026-12-13T17:05:00Z'));
  assert.equal(launchNight.wrapped.nightsOut, 3);
  await api.loadWrapped('launch', new Date('2026-12-13T22:30:00Z'));
  assert.equal(rpcCalls.length, 1, 'launch night: one fetch');
  rpcResponse = { data: { ...fixtureRow, cutoff: '2026-12-14T05:00:00+00:00', nights_out: 4 }, error: null };
  const launchMonday = await api.loadWrapped('launch', new Date('2026-12-14T09:00:00Z'));
  assert.equal(rpcCalls.length, 2, 'Monday after launch: one new fetch');
  assert.equal(launchMonday.wrapped.nightsOut, 4);
  rpcCalls.length = 0;
  rpcResponse = { data: fixtureRow, error: null };

  const monday = new Date('2026-12-14T19:00:00Z');
  const first = await api.loadWrapped('me', monday);
  assert.equal(first.status, 'ready');
  assert.equal(first.wrapped.pints, 10.7);
  assert.deepEqual(rpcCalls, [{ name: 'get_wrapped', args: { target_year: 2026 } }]);
  assert.ok(storage.has('beerva.wrapped.2026.me'), 'saved per user');
  const again = await api.loadWrapped('me', new Date('2026-12-18T21:00:00Z'));
  assert.equal(again.status, 'ready');
  assert.equal(rpcCalls.length, 1, 'same week: no new fetch');

  rpcResponse = { data: { ...fixtureRow, cutoff: '2026-12-21T05:00:00+00:00', nights_out: 5 }, error: null };
  const nextWeek = await api.loadWrapped('me', new Date('2026-12-21T09:00:00Z'));
  assert.equal(rpcCalls.length, 2, 'a new Monday: one new fetch');
  assert.equal(nextWeek.wrapped.nightsOut, 5);

  rpcResponse = { data: null, error: new Error('offline') };
  const offline = await api.loadWrapped('me', new Date('2026-12-28T09:00:00Z'));
  assert.equal(offline.status, 'ready', 'a failed refresh keeps the saved copy');
  assert.equal(offline.wrapped.nightsOut, 5);
  const stranger = await api.loadWrapped('someone-else', new Date('2026-12-28T09:00:00Z'));
  assert.equal(stranger.status, 'error', 'nothing saved and the load failed');
  assert.match(String(stranger.error.message), /offline/);

  rpcResponse = { data: null, error: null };
  assert.deepEqual(await api.loadWrapped('closed-user', new Date('2026-12-28T09:00:00Z')), { status: 'closed' }, 'outside the window the server sends nothing');
  console.log('ok   loading: one fetch on launch night and per Monday, saved per user, stale copy on failure, error and closed states');

  const pkg = JSON.parse(read('package.json') || '{}');
  if (pkg.scripts) {
    assert.equal(pkg.scripts['test:wrapped'], 'node scripts/wrapped.test.js');
  }
  console.log('\nwrapped tests passed');
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
