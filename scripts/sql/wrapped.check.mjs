// Beerva Wrapped on a real Postgres engine (PGlite): drink kinds, the open
// window and weekly cutoff, the personality pick, the Beerva-wide cache, one
// full Wrapped built from fixture nights, and the launch push and cron jobs.
// Run: npm i --no-save @electric-sql/pglite && node scripts/sql/wrapped.check.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

let PGlite;
try {
  ({ PGlite } = await import('@electric-sql/pglite'));
} catch {
  console.error('PGlite is not installed. Run: npm i --no-save @electric-sql/pglite');
  process.exit(1);
}

const repo = process.argv[2] || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const migrationsDir = path.join(repo, 'supabase/migrations');
const files = fs.readdirSync(migrationsDir).filter((name) => name.endsWith('.sql')).sort();
const extractFunction = (name) => {
  const marker = `create or replace function public.${name}(`;
  for (let index = files.length - 1; index >= 0; index -= 1) {
    const source = fs.readFileSync(path.join(migrationsDir, files[index]), 'utf8');
    const start = source.toLowerCase().lastIndexOf(marker);
    if (start === -1) continue;
    const tail = source.slice(start);
    return tail.slice(0, tail.search(/\n\$\$;[ \t]*(\n|$)/) + 4);
  }
  throw new Error(`function ${name} not found`);
};

const db = new PGlite();
await db.exec(`
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  grant usage on schema auth to anon, authenticated;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant execute on function auth.uid() to anon, authenticated;
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
  create table public.profiles (id uuid primary key references auth.users(id), username text, avatar_url text, is_admin boolean not null default false);
  create table public.pubs (id uuid primary key default gen_random_uuid(), name text not null, city text, address text, place_category text);
  create table public.pub_crawls (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id), status text, started_at timestamptz, published_at timestamptz, hangover_score smallint);
  create table public.sessions (
    id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id), status text,
    started_at timestamptz, created_at timestamptz default now(), published_at timestamptz,
    pub_id uuid references public.pubs(id), pub_name text, hide_from_feed boolean not null default false,
    pub_crawl_id uuid references public.pub_crawls(id), image_url text, hangover_score smallint,
    beer_name text, volume text, quantity numeric, abv numeric
  );
  create table public.session_beers (
    id uuid primary key default gen_random_uuid(), session_id uuid references public.sessions(id), beer_name text, beverage_category text,
    volume text, quantity numeric, abv numeric, consumed_at timestamptz, excluded_from_stats boolean default false
  );
  create table public.session_photos (id uuid primary key default gen_random_uuid(), session_id uuid references public.sessions(id), image_url text not null, expires_at timestamptz, created_at timestamptz default now());
  create table public.session_cheers (session_id uuid, user_id uuid);
  create table public.pub_crawl_cheers (pub_crawl_id uuid, user_id uuid);
  create table public.session_comments (id uuid primary key default gen_random_uuid(), session_id uuid, user_id uuid);
  create table public.pub_crawl_comments (id uuid primary key default gen_random_uuid(), pub_crawl_id uuid, user_id uuid);
`);
for (const name of ['beerva_serving_volume_ml', 'beerva_challenge_progress_value', 'beerva_drinking_day', 'beerva_drinking_week', 'get_pub_legends']) {
  await db.exec(extractFunction(name));
}
const wrappedSql = fs.readFileSync(path.join(migrationsDir, '20261202120000_add_wrapped.sql'), 'utf8');
await db.exec(wrappedSql);
await db.exec(wrappedSql);
// Bars retuned on the real mix before launch.
await db.exec(fs.readFileSync(path.join(migrationsDir, '20261210120000_tune_wrapped_personality.sql'), 'utf8'));
console.log('ok   wrapped migration applies cleanly (and re-applies)');

const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const one = async (sql, params = []) => Object.values((await q(sql, params))[0])[0];

// Drink kinds.
const kinds = [
  ['Jägerbomb', null, 'jagerbomb'],
  ['Sambuca', 'drink', 'sambuca'],
  ["Gordon's Gin & Tonic", 'beer', 'rtd'],
  ['Somersby Apple Cider', null, 'rtd'],
  ['House red', 'wine', 'wine'],
  ['Red wine', null, 'wine'],
  ['Mojito', null, 'drink'],
  ['Vodka shot', 'drink', 'drink'],
  ['Tuborg Grøn', null, 'beer'],
  ['Tuborg Grøn', 'beer', 'beer'],
  [null, null, 'beer'],
];
for (const [name, category, expected] of kinds) {
  assert.equal(await one(`select public.beerva_drink_kind($1, $2)`, [name, category]), expected, `${name} / ${category}`);
}
assert.equal(await one(`select public.beerva_drink_stat_key($1)`, ["  Gordon's Gin & Tonic "]), 'gordon s gin tonic');
assert.equal(await one(`select public.beerva_drink_stat_key($1)`, ['Æblecider Ø Å']), 'aeblecider o a');
console.log('ok   drink kinds: shots, RTDs, wine and cocktails by name; a missing category is beer');

// Open window and weekly cutoff: checked below, once the launch-tonight
// migration has moved the opening to Sunday 13 December 18:00.
const cph = (local) => `timestamp '${local}' at time zone 'Europe/Copenhagen'`;
const iso = (value) => new Date(value).toISOString();

// Personality pick: strength = measure / threshold, ties by list order.
const pick = (m) => one(
  `select public.wrapped_pick_personality($1, $2, $3, $4, $5, $6, $7)`,
  [m.share ?? 0, m.beers ?? 0, m.pubs ?? 0, m.crawls ?? 0, m.median ?? 0, m.weekend ?? 0, m.shots ?? 0]
);
assert.equal(await pick({}), 'regular');
assert.equal(await pick({ share: 0.49, beers: 24, pubs: 59, crawls: 3, median: 779, weekend: 0.69, shots: 0.049 }), 'regular', 'nothing reaches 1.0');
assert.equal(await pick({ share: 0.5, beers: 25 }), 'loyalist', 'a tie goes to the earlier type');
assert.equal(await pick({ share: 0.5, beers: 26 }), 'explorer', 'the stronger type wins');
assert.equal(await pick({ crawls: 4 }), 'pub_crawler', 'four nights with 3+ pubs');
assert.equal(await pick({ pubs: 60 }), 'pub_crawler', '60 different pubs');
assert.equal(await pick({ share: 0.3, beers: 18, pubs: 41, crawls: 1, median: 700, weekend: 0.5 }), 'regular', 'many pubs, one at a time, is not a crawl');
assert.equal(await pick({ median: 800 }), 'night_owl', 'first beer after 19:00');
assert.equal(await pick({ weekend: 0.75 }), 'weekend_warrior');
assert.equal(await pick({ shots: 0.1, weekend: 1 }), 'party_starter', '2.0 beats 1.43');
console.log('ok   personality: strongest type at 1.0 or more, ties by list order, else The Regular');

// Fixture year. Me: four nights out in 2026, plus nights outside the window.
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ME = id(1);
const FEW = id(2);
const ADMIN = id(3);
const LOW = id(4);
const others = Array.from({ length: 11 }, (_, index) => id(10 + index));
for (const [index, uid] of [ME, FEW, ADMIN, LOW, ...others].entries()) {
  await q(`insert into auth.users values ($1)`, [uid]);
  await q(`insert into public.profiles (id, username, is_admin) values ($1, $2, $3)`, [uid, `user${index}`, uid === ADMIN]);
}
const [{ id: KROEN }] = await q(`insert into public.pubs (name, place_category) values ('Kroen', 'pub') returning id`);
const [{ id: BODEGA }] = await q(`insert into public.pubs (name, place_category) values ('Bodega', 'pub') returning id`);

const session = async (uid, local, place, beers = [], extra = {}) => {
  const [{ id: sid }] = await q(
    `insert into public.sessions (user_id, status, started_at, published_at, pub_id, pub_name, hide_from_feed, pub_crawl_id, image_url, hangover_score, beer_name, volume, quantity, abv)
     values ($1, $2, ${cph(local)}, ${cph(local)}, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) returning id`,
    [uid, extra.status ?? 'published', place.id ?? null, place.name ?? null, extra.hidden ?? false, extra.crawl ?? null,
      extra.image ?? null, extra.hangover ?? null, extra.beer_name ?? null, extra.volume ?? null, extra.quantity ?? null, extra.abv ?? null]
  );
  for (const beer of beers) {
    await q(
      `insert into public.session_beers (session_id, beer_name, beverage_category, volume, quantity, abv, consumed_at, excluded_from_stats)
       values ($1, $2, $3, $4, $5, $6, ${cph(local)}, $7)`,
      [sid, beer.name, beer.category ?? null, beer.volume, beer.quantity, beer.abv, beer.excluded ?? false]
    );
  }
  return sid;
};
const atKroen = { id: KROEN, name: 'Kroen' };
const atBodega = { id: BODEGA, name: 'Bodega' };
const tuborg = (quantity, extra = {}) => ({ name: 'Tuborg Grøn', category: 'beer', volume: '50cl', quantity, abv: 4.6, ...extra });

// Fri 6 Mar: Kroen, then Bodega after midnight (still Friday's night).
const sA = await session(ME, '2026-03-06 21:00', atKroen, [
  tuborg(3),
  tuborg(5, { excluded: true }),
  { name: 'Jägerbomb', category: 'drink', volume: '4cl', quantity: 2, abv: 15 },
]);
await session(ME, '2026-03-07 00:30', atBodega, [{ name: 'tuborg grøn ', category: null, volume: '50cl', quantity: 1, abv: 4.6 }], { image: 'https://img.test/b.jpg' });
// Sat 18 Jul: a pub crawl, Bodega then Kroen. The biggest night.
const [{ id: CRAWL }] = await q(`insert into public.pub_crawls (user_id, status, started_at, published_at, hangover_score) values ($1, 'published', ${cph('2026-07-18 20:00')}, ${cph('2026-07-19 01:00')}, 7) returning id`, [ME]);
const sC = await session(ME, '2026-07-18 20:00', atBodega, [
  { name: 'Carlsberg Pilsner', category: 'beer', volume: '33cl', quantity: 6, abv: 4.6 },
  { name: 'Mikkeller Black', category: 'beer', volume: '33cl', quantity: 1, abv: 17.5 },
  { name: "Gordon's Gin & Tonic", category: null, volume: '33cl', quantity: 1, abv: 25 },
], { hidden: true, crawl: CRAWL });
await session(ME, '2026-07-18 22:30', atKroen, [{ name: 'Sambuca', category: 'drink', volume: '4cl', quantity: 2, abv: 38 }], { hidden: true, crawl: CRAWL, image: 'https://img.test/c2.jpg' });
await q(`insert into public.session_photos (session_id, image_url, expires_at, created_at) values ($1, 'https://img.test/c-kept.jpg', null, ${cph('2026-07-18 20:10')}), ($1, 'https://img.test/c-expiring.jpg', now() + interval '1 day', ${cph('2026-07-18 20:05')})`, [sC]);
// Fri 24 Jul: wine at a pub that is only a name. Hangover 9.
await session(ME, '2026-07-24 22:30', { name: 'Næste Bar' }, [{ name: 'Red wine', category: 'wine', volume: '15cl', quantity: 2, abv: 13 }], { hangover: 9 });
// Fri 2 Oct: a legacy session with no session_beers rows. Hangover 4.
await session(ME, '2026-10-02 23:00', atKroen, [], { beer_name: 'Tuborg Grøn', volume: '50cl', quantity: 2, abv: 4.6, hangover: 4 });
// Not counted: 2025's New Year's Eve night, after the cutoff, and a live session.
await session(ME, '2026-01-01 03:00', atKroen, [tuborg(1)]);
await session(ME, '2026-12-15 20:00', atKroen, [tuborg(9)]);
await session(ME, '2026-05-01 20:00', atKroen, [tuborg(9)], { status: 'active' });

// Cheers: the Kroen post and the crawl both have 3; the post has more comments.
for (const uid of others.slice(0, 3)) {
  await q(`insert into public.session_cheers values ($1, $2)`, [sA, uid]);
  await q(`insert into public.pub_crawl_cheers values ($1, $2)`, [CRAWL, uid]);
}
await q(`insert into public.session_comments (session_id, user_id) values ($1, $2), ($1, $3)`, [sA, others[0], others[1]]);
await q(`insert into public.pub_crawl_comments (pub_crawl_id, user_id) values ($1, $2)`, [CRAWL, others[0]]);

// Eleven others with 1..11 pints of Carlsberg each. Two of them drink at
// Bodega, and the 10-pint night takes its crown.
for (const [index, uid] of others.entries()) {
  const pints = index + 1;
  const place = pints >= 9 && pints <= 10 ? atBodega : { name: `Other Pub ${pints}` };
  await session(uid, `2026-05-${String(pints + 1).padStart(2, '0')} 20:00`, place, [{ name: 'Carlsberg Pilsner', category: 'beer', volume: 'pint', quantity: pints, abv: 4.6 }]);
}
// Two nights only: not enough for a Wrapped.
await session(FEW, '2026-02-06 21:00', atKroen, [tuborg(1)]);
await session(FEW, '2026-02-13 21:00', atKroen, [tuborg(1)]);
// Three small April nights at Bodega: a Wrapped, but in the bottom half.
for (const day of ['2026-04-03', '2026-04-10', '2026-04-17']) {
  await session(LOW, `${day} 20:00`, atBodega, [{ name: 'Carlsberg Pilsner', category: 'beer', volume: '33cl', quantity: 1, abv: 4.6 }]);
}

const AS_OF = cph('2026-12-14 12:00');
const build = async (uid, asOf = AS_OF) => one(`select public.build_wrapped($1, 2026, ${asOf})`, [uid]);
const wrapped = await build(ME);

assert.equal(wrapped.year, 2026);
assert.equal(iso(wrapped.cutoff), '2026-12-14T05:00:00.000Z');
assert.equal(wrapped.is_final, false);
assert.equal(wrapped.eligible, true);
assert.equal(wrapped.nights_out, 4, 'the after-midnight Bodega stop belongs to Friday; 2025, after-cutoff and live sessions are out');
assert.deepEqual(wrapped.pints, { pints: 10.7, drinks: 20 }, 'excluded drinks are out, the legacy session counts');
assert.deepEqual(wrapped.rank, { percent: 85 }, '12 of 14 people drank fewer pints');
assert.deepEqual(wrapped.top_beers, [
  { name: 'Tuborg Grøn', drinks: 6, pints: 5.3 },
  { name: 'Carlsberg Pilsner', drinks: 6, pints: 3.5 },
  { name: 'Mikkeller Black', drinks: 1, pints: 0.6 },
], 'spellings merge, the legacy session counts, and a tie on drinks goes to more pints');
assert.deepEqual(wrapped.strongest_beer, { name: 'Mikkeller Black', abv: 17.5, day: '2026-07-18', pub: 'Bodega' }, 'shots, RTDs and wine never count as the strongest beer');
assert.deepEqual(wrapped.split, { beer: 13, wine: 2, drink: 5 });
assert.deepEqual(wrapped.shots, { jagerbombs: 2, sambucas: 2 });
assert.deepEqual(wrapped.months.map((m) => [m.month, m.pints, m.nights]).filter(([, , nights]) => nights > 0), [[3, 3.7, 1], [7, 5.3, 2], [10, 1.8, 1]]);
assert.equal(wrapped.months.length, 12);
assert.deepEqual(wrapped.first_beer, { median_minutes: 945, p25_minutes: 885, p75_minutes: 997.5 }, 'minutes after 06:00: 21:00, 20:00, 22:30, 23:00');
assert.deepEqual(wrapped.biggest_night, { day: '2026-07-18', units: 17.2, pints: 4.8, pubs: ['Bodega', 'Kroen'], photo_url: 'https://img.test/c2.jpg' }, 'post photos come before kept session photos');
assert.deepEqual(wrapped.streak, { weeks: 2, start: '2026-07-13', end: '2026-07-26' });
assert.deepEqual(wrapped.top_pubs, {
  pubs: [
    { name: 'Kroen', nights: 3, pints: 4.7 },
    { name: 'Bodega', nights: 2, pints: 5.5 },
    { name: 'Næste Bar', nights: 1, pints: 0.5 },
  ],
  photo_url: 'https://img.test/c2.jpg',
});
assert.deepEqual(wrapped.pub_crowns, ['Kroen', 'Næste Bar'], 'Bodega belongs to the 10-pint night');
assert.deepEqual(wrapped.hangovers, { average: 6.7, mornings: 3, worst_score: 9, worst_morning: '2026-07-25' }, 'the crawl rating covers its night; the worst morning is the day after');
assert.equal(wrapped.most_cheered.post_id, sA, 'a tie on cheers goes to more comments');
assert.deepEqual({ ...wrapped.most_cheered, post_id: undefined }, { post_type: 'session', post_id: undefined, cheers: 3, comments: 2, day: '2026-03-06', pub: 'Kroen', photo_url: null });
assert.deepEqual(wrapped.personality, {
  type: 'party_starter',
  top_beer: 'Tuborg Grøn',
  top_beer_share: 0.462,
  distinct_beers: 3,
  distinct_pubs: 3,
  crawl_nights: 0,
  median_first_minutes: 945,
  weekend_share: 1,
  shot_share: 0.2,
  active_months: 3,
}, 'shots at 0.2 (strength 2.0) beat weekends at 1.0 (1.25)');
assert.deepEqual(wrapped.beerva, { people: 14, pints: 80.2, top_beer: 'Carlsberg Pilsner', top_pub: 'Bodega' }, 'Bodega has the most person-nights (7 against Kroen\'s 5)');
console.log('ok   full Wrapped: nights, pints, rank, beers, strongest, split, shots, months, first beer, biggest night, streak, pubs, crowns, hangovers, most cheered, personality, Beerva');

const few = await build(FEW);
assert.deepEqual({ ...few, cutoff: iso(few.cutoff) }, { year: 2026, cutoff: '2026-12-14T05:00:00.000Z', is_final: false, eligible: false, nights_out: 2 });
console.log('ok   two nights: not eligible, header fields only');

// The Beerva-wide numbers are cached once per cutoff.
assert.equal(await one(`select count(*)::integer from public.wrapped_global_stats`), 1);
await session(others[0], '2026-12-01 20:00', { name: 'Late Pub' }, [{ name: 'Carlsberg Pilsner', category: 'beer', volume: 'pint', quantity: 20, abv: 4.6 }]);
assert.equal((await build(ME)).beerva.pints, 80.2, 'same cutoff, same cached numbers');
const nextWeek = await build(ME, cph('2026-12-21 12:00'));
assert.equal(nextWeek.beerva.pints, 108.2, 'a new cutoff builds a new row');
assert.equal(nextWeek.nights_out, 5, 'the 15 December night counts from the next Monday');
assert.equal(await one(`select count(*)::integer from public.wrapped_global_stats`), 2);
const final = await build(ME, cph('2027-01-04 12:00'));
assert.equal(final.is_final, true);
assert.equal(iso(final.cutoff), '2027-01-01T05:00:00.000Z');
console.log('ok   cache: one row per cutoff; the 4 January build is final');

// The rank card needs the top half and at least 10 people on Beerva.
const low = await build(LOW);
assert.equal(low.eligible, true);
assert.equal(low.rank, null, '1 of 14 drank fewer pints: bottom half, no rank card');
const lowInApril = await build(LOW, cph('2026-04-20 12:00'));
assert.equal(lowInApril.beerva.people, 3, 'three people out before 20 April');
assert.equal(lowInApril.rank, null, 'fewer than 10 people: no rank card, even at the top');
assert.equal((await build(ME, cph('2026-05-04 12:00'))).eligible, false, 'one night before May');
const may = await q(`select people from public.wrapped_global_stats where cutoff = ${cph('2026-05-04 06:00')}`);
assert.deepEqual(may, [], 'ineligible builds never touch the cache');
console.log('ok   rank: top half of at least 10 people only');

// get_wrapped: own Wrapped only, 2026 only, window or admin.
const asUser = async (uid, sql) => {
  await q(`select set_config('request.jwt.claim.sub', $1, false)`, [uid]);
  await db.exec('set role authenticated');
  try {
    return await one(sql);
  } finally {
    await db.exec('reset role');
  }
};
const adminView = await asUser(ADMIN, `select public.get_wrapped(2026)`);
assert.equal(adminView.eligible, false, 'admins always get their own Wrapped');
const open = await one(`select public.wrapped_is_open(now())`);
const myView = await asUser(ME, `select public.get_wrapped(2026)`);
if (open) {
  assert.equal(myView.eligible, true);
} else {
  assert.equal(myView, null, 'outside the window, no Wrapped for non-admins');
}
await assert.rejects(() => asUser(ME, `select public.get_wrapped(2025)`), /only available for 2026/);
assert.equal(await asUser('', `select public.get_wrapped(2026)`), null, 'no signed-in user, no Wrapped');
await assert.rejects(() => asUser(ME, `select public.build_wrapped('${ADMIN}', 2026, now())`), /permission denied/);
await assert.rejects(() => asUser(ME, `select count(*) from public.wrapped_global_stats`), /permission denied/);
await assert.rejects(() => asUser(ME, `select count(*) from public.wrapped_sessions(now() - interval '1 year', now())`), /permission denied/);
await db.exec('set role anon');
await assert.rejects(() => db.query(`select public.get_wrapped(2026)`), /permission denied/);
await db.exec('reset role');
console.log('ok   get_wrapped: own year only, 2026 only, window or admin; internals and the cache are locked down');

// Launch push: one 'wrapped' notification per eligible person with
// engagement pushes on and a device to send to, never twice.
await db.exec(`
  alter table public.profiles add column engagement_pushes_enabled boolean not null default true;
  create table public.notifications (
    id uuid primary key default gen_random_uuid(), user_id uuid not null, actor_id uuid, type text not null,
    reference_id uuid, metadata jsonb, read boolean not null default false, created_at timestamptz not null default now(),
    constraint notifications_type_check check (type in ('cheer', 'weekly_recap', 'mate_challenge_result'))
  );
  create table public.push_subscriptions (user_id uuid not null);
  create table public.native_push_tokens (user_id uuid not null);
  create table public.follows (follower_id uuid not null, following_id uuid not null);
  create table public.session_views (session_id uuid not null, viewer_id uuid not null);
  create table public.pub_crawl_views (pub_crawl_id uuid not null, viewer_id uuid not null);
  create table public.engagement_push_log (
    user_id uuid not null, kind text not null check (kind in ('friday_nudge', 'weekly_recap')), week_start date not null,
    notification_id uuid references public.notifications(id) on delete set null, created_at timestamptz not null default now(),
    primary key (user_id, kind, week_start)
  );
  create schema cron;
  create table cron.job (jobid serial primary key, jobname text unique, schedule text, command text);
  create function cron.schedule(job_name text, job_schedule text, job_command text) returns bigint language sql as
    $$ insert into cron.job (jobname, schedule, command) values (job_name, job_schedule, job_command) returning jobid::bigint $$;
  create function cron.unschedule(job_name text) returns boolean language sql as
    $$ with gone as (delete from cron.job where jobname = job_name returning 1) select exists (select 1 from gone) $$;
`);
await db.exec(extractFunction('queue_weekly_recaps'));
await q(`select cron.schedule('beerva-weekly-recap', '*/15 16-18 * * 0', 'select public.queue_weekly_recaps();')`);
const launchSql = fs.readFileSync(path.join(migrationsDir, '20261202130000_add_wrapped_launch.sql'), 'utf8');
await db.exec(launchSql);
await db.exec(launchSql);
// Launch moved a night early, to Sunday 13 December 18:00.
const tonightSql = fs.readFileSync(path.join(migrationsDir, '20261213120000_launch_wrapped_tonight.sql'), 'utf8');
await db.exec(tonightSql);
await db.exec(tonightSql);
console.log('ok   launch and launch-tonight migrations apply cleanly (and re-apply)');

for (const [local, expected] of [
  ['2026-12-13 17:59:59', false],
  ['2026-12-13 18:00', true],
  ['2026-12-14 06:00', true],
  ['2027-02-01 05:59', true],
  ['2027-02-01 06:00', false],
]) {
  assert.equal(await one(`select public.wrapped_is_open(${cph(local)})`), expected, `open at ${local}`);
}
for (const [local, expected] of [
  ['2026-12-13 05:59', '2026-12-07T05:00:00.000Z'],
  ['2026-12-13 06:00', '2026-12-13T05:00:00.000Z'],
  ['2026-12-13 18:00', '2026-12-13T05:00:00.000Z'],
  ['2026-12-14 05:59', '2026-12-13T05:00:00.000Z'],
  ['2026-12-14 06:00', '2026-12-14T05:00:00.000Z'],
  ['2026-12-14 12:00', '2026-12-14T05:00:00.000Z'],
  ['2026-12-07 05:00', '2026-11-30T05:00:00.000Z'],
  ['2026-12-20 23:00', '2026-12-14T05:00:00.000Z'],
  ['2027-01-04 12:00', '2027-01-01T05:00:00.000Z'],
  ['2026-03-30 12:00', '2026-03-30T04:00:00.000Z'],
  ['2026-03-30 05:30', '2026-03-23T05:00:00.000Z'],
]) {
  assert.equal(iso(await one(`select public.wrapped_cutoff(2026, ${cph(local)})`)), expected, `cutoff at ${local}`);
}
const launchNight = await one(`select public.build_wrapped($1, 2026, ${cph('2026-12-13 18:00')})`, [ME]);
assert.equal(iso(launchNight.cutoff), '2026-12-13T05:00:00.000Z', 'launch night counts up to Sunday 06:00');
console.log('ok   open 13 Dec 18:00 to 1 Feb 06:00; cutoff Sunday 06:00 on launch day, then the last Monday 06:00, capped at New Year, across summer time');

await q(`insert into public.notifications (user_id, type) values ($1, 'wrapped'), ($1, 'mate_challenge_result')`, [ME]);
await assert.rejects(() => q(`insert into public.notifications (user_id, type) values ($1, 'wrapped_typo')`, [ME]), /notifications_type_check/);
await q(`delete from public.notifications`);
await q(`insert into public.push_subscriptions values ($1), ($2), ($3)`, [ME, FEW, LOW]);
await q(`insert into public.native_push_tokens values ($1)`, [ADMIN]);
await q(`update public.profiles set engagement_pushes_enabled = false where id = $1`, [LOW]);

const inWindow = await one(`
  select timezone('Europe/Copenhagen', now())::date = date '2026-12-13'
     and timezone('Europe/Copenhagen', now())::time >= time '18:00'
     and timezone('Europe/Copenhagen', now())::time < time '19:30'
`);
if (!inWindow) {
  assert.equal(await one(`select public.queue_wrapped_launch()`), 0, 'outside Sunday 13 December 18:00-19:30 nothing is sent');
}
assert.equal(await one(`select public.queue_wrapped_launch(true)`), 1, 'only ME: FEW and ADMIN have under 3 nights, LOW turned pushes off');
const sent = await q(`select user_id, actor_id, type, reference_id, metadata from public.notifications`);
assert.deepEqual(sent, [{ user_id: ME, actor_id: ME, type: 'wrapped', reference_id: null, metadata: { year: 2026 } }]);
const recapWeek = await one(`select public.beerva_drinking_week(now())::text`);
const logged = await q(`select kind, week_start::text as week_start, notification_id is not null as linked from public.engagement_push_log order by kind desc`);
assert.deepEqual(logged, [
  { kind: 'wrapped', week_start: '2026-12-13', linked: true },
  { kind: 'weekly_recap', week_start: recapWeek, linked: false },
], 'Wrapped also stands in for this week\'s recap push');
assert.equal(await one(`select public.queue_wrapped_launch(true)`), 0, 'never twice');
await q(`update public.profiles set engagement_pushes_enabled = true where id = $1`, [LOW]);
assert.equal(await one(`select public.queue_wrapped_launch(true, $1)`, [FEW]), 0, 'only_user_id: FEW is not eligible');
assert.equal(await one(`select public.queue_wrapped_launch(true, $1)`, [LOW]), 1, 'only_user_id: LOW now gets it');
console.log('ok   launch push: eligible people with pushes on, once each');

// The recap that evening: everyone who was out this week, except those who got Wrapped.
await q(`insert into public.sessions (user_id, status, started_at, pub_name) values ($1, 'published', now(), 'Recap Bar'), ($2, 'published', now(), 'Recap Bar'), ($3, 'published', now(), 'Recap Bar')`, [ME, FEW, ADMIN]);
assert.equal(await one(`select public.queue_weekly_recaps(true)`), 2, 'recaps for FEW and ADMIN');
const recaps = await q(`select user_id from public.notifications where type = 'weekly_recap' order by user_id`);
assert.deepEqual(recaps, [{ user_id: FEW }, { user_id: ADMIN }], 'ME got Wrapped instead; LOW was not out this week');
await q(`delete from public.sessions where pub_name = 'Recap Bar'`);
console.log('ok   recap push: skipped for whoever got the Wrapped push');

const job = await q(`select schedule, command from cron.job where jobname = 'beerva-wrapped-launch'`);
assert.equal(job.length, 1, 'one cron job, even after re-applying');
assert.equal(job[0].schedule, '*/15 16-18 13 12 *');
assert.match(job[0].command, /select public\.queue_wrapped_launch\(\);\s*select public\.queue_weekly_recaps\(\);/, 'Wrapped first, then the recaps');
assert.match(job[0].command, /cron\.unschedule\('beerva-wrapped-launch'\)[\s\S]*2026-12-13 19:30/, 'the job removes itself after the launch window');
const recapJob = await q(`select schedule, command from cron.job where jobname = 'beerva-weekly-recap'`);
assert.equal(recapJob.length, 1, 'one recap job, even after re-applying');
assert.equal(recapJob[0].schedule, '*/15 16-18 * * 0');
assert.match(recapJob[0].command, /select public\.queue_weekly_recaps\(\)\s*where timezone\('Europe\/Copenhagen', now\(\)\)::date <> date '2026-12-13'/, 'the recap job sits out launch day');
await q(recapJob[0].command);
await assert.rejects(() => asUser(ME, `select public.queue_wrapped_launch(true)`), /permission denied/);
console.log('ok   launch cron: 13 Dec 16-18 UTC every 15 minutes, then gone; recap job sits out that day; clients cannot queue');

const mix = await q(fs.readFileSync(path.join(repo, 'scripts/sql/wrappedPersonalityMix.sql'), 'utf8'));
assert.ok(mix.length > 0, 'the mix query lists the eligible people by type');
const knownTypes = ['loyalist', 'explorer', 'pub_crawler', 'night_owl', 'weekend_warrior', 'party_starter', 'regular'];
assert.ok(mix.every((row) => knownTypes.includes(row.personality)), 'only known types');
assert.ok(Math.abs(mix.reduce((sum, row) => sum + Number(row.percent), 0) - 100) < 0.5, 'percentages add up to 100');
console.log(`ok   personality mix query: ${mix.map((row) => `${row.personality} ${row.percent}%`).join(', ')}`);

console.log('\nALL WRAPPED CHECKS PASSED');
