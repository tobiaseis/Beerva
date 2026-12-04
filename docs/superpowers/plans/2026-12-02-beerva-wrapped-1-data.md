# Beerva Wrapped 2026, Plan 1: Data Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One RPC, `get_wrapped(2026)`, that returns a person's whole year as card data, plus the app-side code that maps it, decides which cards show, and keeps one copy per week on the device.

**Architecture:** A migration adds a drink-kind helper with the same name lists as `get_profile_stats`, the open window and weekly cutoff, the personality pick, two set-returning helpers that read a window of sessions and drinks, a per-cutoff cache table for the Beerva-wide numbers, an internal `build_wrapped(viewer, year, as_of)`, and the client RPC `get_wrapped(year)`. In the app, `src/lib/wrapped.ts` holds types, the mapper, the card list, the cutoff and all card copy. It is pure, so Node tests cover it. `src/lib/wrappedApi.ts` fetches once per Monday and keeps the result in AsyncStorage.

**Tech Stack:** Supabase Postgres (plpgsql, security definer RPCs), PGlite for SQL checks, TypeScript, AsyncStorage, Node assertion tests.

**Spec:** `docs/superpowers/specs/2026-12-02-beerva-wrapped-design.md`

**Plan order:** Plan 1 of 3. Plan 2 (`2026-12-02-beerva-wrapped-2-player.md`) builds the story player on `src/lib/wrapped.ts`. Plan 3 (`2026-12-02-beerva-wrapped-3-launch.md`) adds sharing, the entry points and the launch push.

---

## Decisions Baked Into This Plan

| Decision | Default | Where to change |
| --- | --- | --- |
| Drink kinds | `beerva_drink_kind(name, category)`: jagerbomb, sambuca, rtd, wine, drink, else beer. `get_profile_stats` is not rewritten. A test fails if its lists and the helper's drift apart. | Task 3 |
| Who gets a Wrapped | 3 or more nights before the cutoff. Others get the header fields only (`eligible: false`). | `build_wrapped`, Task 4 |
| Weekly cutoff | Most recent Monday 06:00 Copenhagen, capped at 1 January 2027 06:00. Server and app compute it the same way. | `wrapped_cutoff` (Task 3), `getWrappedCutoff` (Task 6) |
| Open window | 14 Dec 2026 06:00 to 1 Feb 2027 06:00 Copenhagen. Admins can call it any time. | `wrapped_is_open` (Task 3), `isWrappedOpen` (Task 6) |
| Personality thresholds | Loyalist 0.50, Explorer 20, Pub Crawler 15 pubs or 3 crawl nights, Night Owl 960 min (22:00), Weekend Warrior 0.80, Party Starter 0.10 | `wrapped_pick_personality`, Task 3 |
| Pub crowns | `get_pub_legends(25)`, all-time | `crowns` CTE, Task 4 |
| Device cache | One entry per user, `beerva.wrapped.2026.<userId>`, replaced when the cutoff changes | `wrappedApi.ts`, Task 7 |

## File Structure

| File | Responsibility |
| --- | --- |
| `supabase/migrations/20261202120000_add_wrapped.sql` (create) | Drink kinds, window, cutoff, personality pick, session and drink helpers, cache table, `build_wrapped`, `get_wrapped` |
| `scripts/sql/wrapped.check.mjs` (create) | Runs the migration on PGlite against a fixture year and checks every card's numbers |
| `src/lib/hangoverLabels.ts` (create) | The ten hangover words, shared with the rating screen |
| `src/screens/HangoverRatingScreen.tsx` (modify) | Uses the shared labels instead of its own copy |
| `src/lib/wrapped.ts` (create) | Types, mapper, card list, window and cutoff, numbers, dates, card copy, personality lines |
| `src/lib/wrappedApi.ts` (create) | `get_wrapped` with a 15 s timeout and the weekly device cache |
| `scripts/wrapped.test.js` (create) | Node tests for all of the above, plus the name-list check |
| `package.json` (modify) | `test:wrapped` script |

---

### Task 1: Install dependencies

**Files:** none

- [ ] **Step 1: Install packages**

Run: `npm ci`
Expected: finishes without errors. `node_modules/typescript` exists.

- [ ] **Step 2: Install PGlite for the SQL checks (not saved to package.json)**

Run: `npm i --no-save @electric-sql/pglite`
Expected: `added 1 package`.

- [ ] **Step 3: Confirm the existing SQL check still runs**

Run: `node scripts/sql/weeklyRecapNights.check.mjs`
Expected: ends with `ALL WEEKLY RECAP CHECKS PASSED`.

---

### Task 2: Write the SQL check

The check builds a small Beerva on PGlite: one person (`ME`) with four nights in 2026, eleven others for the rank, a person with two nights, a person low in the ranking, and an admin. It then checks every card's numbers. Write it first; it fails until the migration exists.

**Files:**
- Create: `scripts/sql/wrapped.check.mjs`

- [ ] **Step 1: Write the check**

```js
// Beerva Wrapped on a real Postgres engine (PGlite): drink kinds, the open
// window and weekly cutoff, the personality pick, the Beerva-wide cache, and
// one full Wrapped built from fixture nights.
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

// Open window and weekly cutoff.
const cph = (local) => `timestamp '${local}' at time zone 'Europe/Copenhagen'`;
const iso = (value) => new Date(value).toISOString();
for (const [local, expected] of [
  ['2026-12-14 05:59:59', false],
  ['2026-12-14 06:00', true],
  ['2027-02-01 05:59', true],
  ['2027-02-01 06:00', false],
]) {
  assert.equal(await one(`select public.wrapped_is_open(${cph(local)})`), expected, `open at ${local}`);
}
for (const [local, expected] of [
  ['2026-12-14 12:00', '2026-12-14T05:00:00.000Z'],
  ['2026-12-14 05:00', '2026-12-07T05:00:00.000Z'],
  ['2026-12-20 23:00', '2026-12-14T05:00:00.000Z'],
  ['2027-01-04 12:00', '2027-01-01T05:00:00.000Z'],
  ['2026-03-30 12:00', '2026-03-30T04:00:00.000Z'],
  ['2026-03-30 05:30', '2026-03-23T05:00:00.000Z'],
]) {
  assert.equal(iso(await one(`select public.wrapped_cutoff(2026, ${cph(local)})`)), expected, `cutoff at ${local}`);
}
console.log('ok   open 14 Dec 06:00 to 1 Feb 06:00; cutoff is the last Monday 06:00, capped at New Year, across summer time');

// Personality pick: strength = measure / threshold, ties by list order.
const pick = (m) => one(
  `select public.wrapped_pick_personality($1, $2, $3, $4, $5, $6, $7)`,
  [m.share ?? 0, m.beers ?? 0, m.pubs ?? 0, m.crawls ?? 0, m.median ?? 0, m.weekend ?? 0, m.shots ?? 0]
);
assert.equal(await pick({}), 'regular');
assert.equal(await pick({ share: 0.49, beers: 19, pubs: 14, crawls: 2, median: 959, weekend: 0.79, shots: 0.099 }), 'regular', 'nothing reaches 1.0');
assert.equal(await pick({ share: 0.5, beers: 20 }), 'loyalist', 'a tie goes to the earlier type');
assert.equal(await pick({ share: 0.5, beers: 21 }), 'explorer', 'the stronger type wins');
assert.equal(await pick({ crawls: 3 }), 'pub_crawler', 'three nights with 3+ pubs');
assert.equal(await pick({ pubs: 15 }), 'pub_crawler', '15 different pubs');
assert.equal(await pick({ median: 1000 }), 'night_owl');
assert.equal(await pick({ weekend: 0.9 }), 'weekend_warrior');
assert.equal(await pick({ shots: 0.2, weekend: 1 }), 'party_starter', '2.0 beats 1.25');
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

console.log('\nALL WRAPPED CHECKS PASSED');
```

The numbers in the fixture, so a failure is easy to read:

| Night | Sessions | Counted drinks |
| --- | --- | --- |
| Fri 6 Mar | Kroen 21:00, Bodega 00:30 (same night) | 4 Tuborg Grøn (one spelled `tuborg grøn `), 2 Jägerbombs. 5 more Tuborg are excluded. |
| Sat 18 Jul | Pub crawl: Bodega 20:00, Kroen 22:30 | 6 × 33 cl Carlsberg, 1 Mikkeller Black at 17.5 %, 1 Gordon's G&T (an RTD at 25 %), 2 Sambuca |
| Fri 24 Jul | Næste Bar (name only) | 2 red wine. Hangover 9. |
| Fri 2 Oct | Kroen, legacy row | 2 Tuborg Grøn from the session row. Hangover 4. |

- [ ] **Step 2: Run it and see it fail**

Run: `node scripts/sql/wrapped.check.mjs`
Expected: FAIL with `ENOENT: no such file or directory` for `supabase/migrations/20261202120000_add_wrapped.sql`.

---

### Task 3: Migration part 1: drink kinds, window, cutoff, personality

**Files:**
- Create: `supabase/migrations/20261202120000_add_wrapped.sql`

- [ ] **Step 1: Create the migration with the first part**

```sql
-- Beerva Wrapped 2026: the caller's year as story cards.
--
-- get_wrapped(2026) is the only function clients can call. It checks the open
-- window and hands the work to build_wrapped(viewer, year, as_of), which tests
-- and the personality check can call for anyone at any date. Beerva-wide
-- numbers are cached once per weekly cutoff in wrapped_global_stats.

-- Drink names, normalised the same way get_profile_stats does it:
-- "Jägerbomb" -> "jagerbomb", "Gordon's Gin & Tonic" -> "gordon s gin tonic".
create or replace function public.beerva_drink_stat_key(beer_name text)
returns text
language sql
immutable
set search_path = public
as $$
  select nullif(
    btrim(
      regexp_replace(
        replace(
          replace(
            replace(
              replace(
                replace(
                  replace(
                    replace(lower(btrim(beer_name)), U&'\00E6', 'ae'),
                    U&'\00F8', 'o'
                  ),
                  U&'\00E5', 'a'
                ),
                U&'\00E4', 'a'
              ),
              U&'\00F6', 'o'
            ),
            U&'\00EF', 'i'
          ),
          U&'\00E9', 'e'
        ),
        '[^a-z0-9]+',
        ' ',
        'g'
      )
    ),
    ''
  );
$$;

-- One kind per drink: beer, wine, drink, rtd, jagerbomb or sambuca. The name
-- lists match get_profile_stats (20260618160000_add_drink_invalidation.sql);
-- scripts/wrapped.test.js fails if they drift apart.
create or replace function public.beerva_drink_kind(beer_name text, beverage_category text)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when normalized.stat_key in (
      'jagerbomb',
      'jager bomb',
      'jaegerbomb',
      'jaeger bomb'
    ) then 'jagerbomb'
    when normalized.stat_key in (
      'sambuca shot',
      'sambuca',
      'sambuca shots',
      'black sambuca',
      'sambucca',
      'sambucca shot'
    ) then 'sambuca'
    when normalized.stat_key in (
      'breezer lime',
      'breezer mango',
      'breezer orange',
      'breezer pineapple',
      'breezer watermelon',
      'breezer passion fruit',
      'breezer strawberry',
      'breezer blueberry',
      'smirnoff ice original',
      'smirnoff ice raspberry',
      'smirnoff ice tropical',
      'smirnoff ice green apple',
      'shaker original',
      'shaker orange',
      'shaker passion',
      'shaker sport',
      'shaker sport plus',
      'shaker sport pink',
      'cult mokai',
      'mokai hyldeblomst',
      'mokai pop pink',
      'mokai pink apple',
      'mokai peach',
      'mokai blueberry',
      'somersby apple cider',
      'somersby blackberry',
      'somersby elderflower lime',
      'somersby sparkling rose',
      'somersby mango lime',
      'tempt cider no 7',
      'tempt cider no 9',
      'rekorderlig strawberry lime',
      'rekorderlig wild berries',
      'garage hard lemon',
      'garage hard lemonade',
      'gordon s gin tonic',
      'gordon s pink gin tonic',
      'captain morgan cola',
      'jack daniel s cola',
      'bacardi mojito rtd',
      'absolut vodka soda raspberry'
    ) then 'rtd'
    when beverage_category = 'wine' or normalized.stat_key in (
      'white wine',
      'red wine'
    ) then 'wine'
    when beverage_category = 'drink' or normalized.stat_key in (
      'gin hass',
      'gin tonic',
      'gin and tonic',
      'g t',
      'cosmopolitan',
      'cosmo',
      'mojito',
      'margarita',
      'daiquiri',
      'old fashioned',
      'whiskey sour',
      'whisky sour',
      'espresso martini',
      'negroni',
      'pina colada',
      'long island iced tea',
      'long island ice tea',
      'sex on the beach',
      'moscow mule',
      'caipirinha',
      'caipirina',
      'aperol spritz',
      'spritz',
      'dry martini',
      'martini',
      'gin martini',
      'manhattan',
      'cuba libre',
      'rum and coke',
      'rum coke',
      'tequila sunrise',
      'vodkaredbull',
      'vodka red bull',
      'vodka redbull',
      'vodka orange juice',
      'vodka orange',
      'coffee bailey',
      'coffee baileys',
      'coffee bailey s'
    ) then 'drink'
    else 'beer'
  end
  from (select public.beerva_drink_stat_key(beer_name) as stat_key) normalized;
$$;

comment on function public.beerva_drink_kind(text, text) is
  'beer, wine, drink, rtd, jagerbomb or sambuca for one logged drink. A missing category counts as beer unless the name is a known wine, cocktail, RTD or shot.';

-- Open from Monday 14 December 2026 06:00 until Monday 1 February 2027 06:00.
create or replace function public.wrapped_is_open(as_of timestamp with time zone)
returns boolean
language sql
stable
set search_path = public
as $$
  select as_of >= (timestamp '2026-12-14 06:00' at time zone 'Europe/Copenhagen')
    and as_of < (timestamp '2027-02-01 06:00' at time zone 'Europe/Copenhagen');
$$;

-- The most recent Monday 06:00 Copenhagen, never past the end of the year.
create or replace function public.wrapped_cutoff(target_year integer, as_of timestamp with time zone)
returns timestamp with time zone
language sql
stable
set search_path = public
as $$
  select least(
    (public.beerva_drinking_week(as_of)::timestamp + interval '6 hours') at time zone 'Europe/Copenhagen',
    (make_date(target_year + 1, 1, 1)::timestamp + interval '6 hours') at time zone 'Europe/Copenhagen'
  );
$$;

-- The personality thresholds live here and nowhere else. Strength is the
-- measure divided by its threshold; the strongest type at 1.0 or more wins,
-- ties go to the order below, and nobody reaching 1.0 is The Regular.
-- Check the mix with scripts/sql/wrappedPersonalityMix.sql before launch.
create or replace function public.wrapped_pick_personality(
  top_beer_share numeric,
  distinct_beers integer,
  distinct_pubs integer,
  crawl_nights integer,
  median_first_minutes numeric,
  weekend_share numeric,
  shot_share numeric
)
returns text
language sql
immutable
set search_path = public
as $$
  select coalesce((
    select candidate.kind
    from (values
      (1, 'loyalist', coalesce(top_beer_share, 0) / 0.50),
      (2, 'explorer', coalesce(distinct_beers, 0) / 20.0),
      (3, 'pub_crawler', greatest(coalesce(distinct_pubs, 0) / 15.0, coalesce(crawl_nights, 0) / 3.0)),
      (4, 'night_owl', coalesce(median_first_minutes, 0) / 960.0),
      (5, 'weekend_warrior', coalesce(weekend_share, 0) / 0.80),
      (6, 'party_starter', coalesce(shot_share, 0) / 0.10)
    ) as candidate(list_order, kind, strength)
    where candidate.strength >= 1.0
    order by candidate.strength desc, candidate.list_order
    limit 1
  ), 'regular');
$$;
```

- [ ] **Step 2: Run the check**

Run: `node scripts/sql/wrapped.check.mjs`
Expected: these four lines pass, then it fails at the fixture year with `error: function public.build_wrapped(unknown, integer, timestamp with time zone) does not exist`:

```
ok   wrapped migration applies cleanly (and re-applies)
ok   drink kinds: shots, RTDs, wine and cocktails by name; a missing category is beer
ok   open 14 Dec 06:00 to 1 Feb 06:00; cutoff is the last Monday 06:00, capped at New Year, across summer time
ok   personality: strongest type at 1.0 or more, ties by list order, else The Regular
```

- [ ] **Step 3: Commit**

```bash
git add scripts/sql/wrapped.check.mjs supabase/migrations/20261202120000_add_wrapped.sql
git commit -m "feat(wrapped): drink kinds, open window, weekly cutoff and personality pick"
```

---

### Task 4: Migration part 2: the year, the cache and `get_wrapped`

**Files:**
- Modify: `supabase/migrations/20261202120000_add_wrapped.sql` (append to the end)

- [ ] **Step 1: Append the second part to the migration**

Add this to the end of the file, after `wrapped_pick_personality` and one blank line:

```sql
-- Published sessions that started in the window, with the night (06:00-06:00
-- drinking day) and pub each belongs to. Everyone, or one person.
create or replace function public.wrapped_sessions(
  window_start timestamp with time zone,
  window_end timestamp with time zone,
  only_user_id uuid default null
)
returns table (
  user_id uuid,
  session_id uuid,
  pub_crawl_id uuid,
  night date,
  started timestamp with time zone,
  pub_key text,
  pub_label text,
  image_url text,
  hangover_score smallint,
  hide_from_feed boolean
)
language sql
stable
set search_path = public
as $$
  select
    s.user_id,
    s.id,
    s.pub_crawl_id,
    public.beerva_drinking_day(coalesce(s.started_at, s.created_at)),
    coalesce(s.started_at, s.created_at),
    coalesce(s.pub_id::text, nullif(lower(btrim(s.pub_name)), '')),
    coalesce(p.name, nullif(btrim(s.pub_name), '')),
    nullif(btrim(s.image_url), ''),
    s.hangover_score::smallint,
    coalesce(s.hide_from_feed, false)
  from public.sessions s
  left join public.pubs p on p.id = s.pub_id
  where s.status = 'published'
    and coalesce(s.started_at, s.created_at) >= window_start
    and coalesce(s.started_at, s.created_at) < window_end
    and (only_user_id is null or s.user_id = only_user_id);
$$;

-- Every counted drink in those sessions. Drinks flagged excluded_from_stats
-- never count. A legacy session with no session_beers rows counts as one
-- drink from the session row, as in the weekly recap.
create or replace function public.wrapped_drinks(
  window_start timestamp with time zone,
  window_end timestamp with time zone,
  only_user_id uuid default null
)
returns table (
  user_id uuid,
  session_id uuid,
  night date,
  drunk_at timestamp with time zone,
  pub_key text,
  pub_label text,
  beer_name text,
  kind text,
  abv numeric,
  quantity numeric,
  pints numeric,
  units numeric
)
language sql
stable
set search_path = public
as $$
  select
    ws.user_id,
    ws.session_id,
    ws.night,
    coalesce(sb.consumed_at, ws.started),
    ws.pub_key,
    ws.pub_label,
    nullif(btrim(sb.beer_name), ''),
    public.beerva_drink_kind(sb.beer_name, sb.beverage_category),
    sb.abv::numeric,
    greatest(coalesce(sb.quantity, 1), 0)::numeric,
    public.beerva_challenge_progress_value('true_pints', sb.volume, sb.quantity::numeric, sb.abv::numeric)::numeric,
    public.beerva_challenge_progress_value('alcohol_units', sb.volume, sb.quantity::numeric, sb.abv::numeric)::numeric
  from public.wrapped_sessions(window_start, window_end, only_user_id) ws
  join public.session_beers sb on sb.session_id = ws.session_id
  where coalesce(sb.excluded_from_stats, false) = false
  union all
  select
    ws.user_id,
    ws.session_id,
    ws.night,
    ws.started,
    ws.pub_key,
    ws.pub_label,
    nullif(btrim(s.beer_name), ''),
    public.beerva_drink_kind(s.beer_name, null),
    s.abv::numeric,
    greatest(coalesce(s.quantity, 1), 0)::numeric,
    public.beerva_challenge_progress_value('true_pints', s.volume, s.quantity::numeric, s.abv::numeric)::numeric,
    public.beerva_challenge_progress_value('alcohol_units', s.volume, s.quantity::numeric, s.abv::numeric)::numeric
  from public.wrapped_sessions(window_start, window_end, only_user_id) ws
  join public.sessions s on s.id = ws.session_id
  where not exists (
    select 1 from public.session_beers sb where sb.session_id = ws.session_id
  );
$$;

-- The All of Beerva numbers and everyone's pints for the rank, once per
-- weekly cutoff. Only the security definer functions below read it.
create table if not exists public.wrapped_global_stats (
  year integer not null,
  cutoff timestamp with time zone not null,
  people integer not null,
  pints numeric not null,
  top_beer text,
  top_pub text,
  sorted_pints numeric[] not null,
  created_at timestamp with time zone not null default now(),
  primary key (year, cutoff)
);

alter table public.wrapped_global_stats enable row level security;
revoke all on table public.wrapped_global_stats from public, anon, authenticated;

comment on table public.wrapped_global_stats is
  'Beerva Wrapped: Beerva-wide totals and the sorted pints list for the rank, one row per year and weekly cutoff. Not readable by clients.';

create or replace function public.wrapped_global(target_year integer, cutoff_at timestamp with time zone)
returns public.wrapped_global_stats
language plpgsql
security definer
set search_path = public
as $$
declare
  year_start timestamp with time zone := (make_date(target_year, 1, 1)::timestamp + interval '6 hours') at time zone 'Europe/Copenhagen';
  stats public.wrapped_global_stats;
begin
  select g.* into stats
  from public.wrapped_global_stats g
  where g.year = target_year and g.cutoff = cutoff_at;
  if found then
    return stats;
  end if;

  insert into public.wrapped_global_stats (year, cutoff, people, pints, top_beer, top_pub, sorted_pints)
  with all_sessions as (
    select * from public.wrapped_sessions(year_start, cutoff_at)
  ),
  all_drinks as (
    select * from public.wrapped_drinks(year_start, cutoff_at)
  ),
  person_pints as (
    select people.user_id, round(coalesce(sum(d.pints), 0), 1) as pints
    from (select distinct s.user_id from all_sessions s) people
    left join all_drinks d on d.user_id = people.user_id
    group by people.user_id
  ),
  most_drunk_beer as (
    select mode() within group (order by d.beer_name) as name
    from all_drinks d
    where d.kind = 'beer' and d.beer_name is not null
    group by regexp_replace(lower(d.beer_name), '[[:space:]]+', ' ', 'g')
    order by sum(d.quantity) desc, sum(d.pints) desc, 1
    limit 1
  ),
  busiest_pub as (
    select (array_agg(s.pub_label order by s.started desc))[1] as name
    from all_sessions s
    where s.pub_key is not null
    group by s.pub_key
    order by count(distinct (s.user_id, s.night)) desc, 1
    limit 1
  )
  select
    target_year,
    cutoff_at,
    (select count(*) from person_pints)::integer,
    coalesce((select sum(pp.pints) from person_pints pp), 0),
    (select b.name from most_drunk_beer b),
    (select p.name from busiest_pub p),
    coalesce((select array_agg(pp.pints order by pp.pints) from person_pints pp), '{}'::numeric[])
  on conflict (year, cutoff) do nothing;

  select g.* into stats
  from public.wrapped_global_stats g
  where g.year = target_year and g.cutoff = cutoff_at;
  return stats;
end;
$$;

-- One person's Wrapped as of a moment. Card keys hold null when the card is
-- left out; people with fewer than 3 nights get only the header fields.
create or replace function public.build_wrapped(viewer uuid, target_year integer, as_of timestamp with time zone)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  year_start timestamp with time zone := (make_date(target_year, 1, 1)::timestamp + interval '6 hours') at time zone 'Europe/Copenhagen';
  year_end timestamp with time zone := (make_date(target_year + 1, 1, 1)::timestamp + interval '6 hours') at time zone 'Europe/Copenhagen';
  cutoff_at timestamp with time zone := public.wrapped_cutoff(target_year, as_of);
  nights_out integer;
  my_pints numeric;
  rank_percent integer;
  global_stats public.wrapped_global_stats;
  result jsonb;
begin
  select count(distinct ws.night)::integer into nights_out
  from public.wrapped_sessions(year_start, cutoff_at, viewer) ws;

  if nights_out < 3 then
    return jsonb_build_object(
      'year', target_year,
      'cutoff', cutoff_at,
      'is_final', cutoff_at >= year_end,
      'eligible', false,
      'nights_out', nights_out
    );
  end if;

  global_stats := public.wrapped_global(target_year, cutoff_at);

  select round(coalesce(sum(d.pints), 0), 1) into my_pints
  from public.wrapped_drinks(year_start, cutoff_at, viewer) d;

  if global_stats.people >= 10 then
    select floor(100.0 * count(*) filter (where everyone.pints < my_pints) / global_stats.people)::integer
    into rank_percent
    from unnest(global_stats.sorted_pints) as everyone(pints);
  end if;

  with my_sessions as (
    select * from public.wrapped_sessions(year_start, cutoff_at, viewer)
  ),
  my_drinks as (
    select * from public.wrapped_drinks(year_start, cutoff_at, viewer)
  ),
  totals as (
    select
      coalesce(sum(d.quantity), 0) as drinks,
      coalesce(sum(d.pints), 0) as pints,
      coalesce(sum(d.quantity) filter (where d.kind = 'beer'), 0) as beer,
      coalesce(sum(d.quantity) filter (where d.kind = 'wine'), 0) as wine,
      coalesce(sum(d.quantity) filter (where d.kind not in ('beer', 'wine')), 0) as drink,
      coalesce(sum(d.quantity) filter (where d.kind = 'jagerbomb'), 0) as jagerbombs,
      coalesce(sum(d.quantity) filter (where d.kind = 'sambuca'), 0) as sambucas,
      coalesce(sum(d.quantity) filter (where d.kind = 'beer' and d.beer_name is not null), 0) as named_beer
    from my_drinks d
  ),
  nights as (
    select ms.night, min(ms.started) as first_started
    from my_sessions ms
    group by ms.night
  ),
  night_totals as (
    select n.night, coalesce(sum(d.units), 0) as units, coalesce(sum(d.pints), 0) as pints
    from nights n
    left join my_drinks d on d.night = n.night
    group by n.night
  ),
  biggest as (
    select nt.*
    from night_totals nt
    order by nt.units desc, nt.night desc
    limit 1
  ),
  biggest_pubs as (
    select array_agg(bp.name order by bp.first_at) as pubs
    from (
      select (array_agg(ms.pub_label order by ms.started))[1] as name, min(ms.started) as first_at
      from my_sessions ms
      join biggest b on b.night = ms.night
      where ms.pub_key is not null and ms.pub_label is not null
      group by ms.pub_key
    ) bp
  ),
  biggest_photo as (
    -- The night's first post photo, else its first kept session photo.
    select photo.url
    from (
      select ms.image_url as url, ms.started as taken_at, 0 as source
      from my_sessions ms
      join biggest b on b.night = ms.night
      where ms.image_url is not null
      union all
      select sp.image_url, sp.created_at, 1
      from public.session_photos sp
      join my_sessions ms on ms.session_id = sp.session_id
      join biggest b on b.night = ms.night
      where sp.expires_at is null
    ) photo
    order by photo.source, photo.taken_at
    limit 1
  ),
  beers as (
    select
      regexp_replace(lower(d.beer_name), '[[:space:]]+', ' ', 'g') as beer_key,
      mode() within group (order by d.beer_name) as name,
      sum(d.quantity) as drinks,
      sum(d.pints) as pints
    from my_drinks d
    where d.kind = 'beer' and d.beer_name is not null
    group by 1
  ),
  ranked_beers as (
    select b.*, row_number() over (order by b.drinks desc, b.pints desc, b.name) as place
    from beers b
  ),
  strongest as (
    select d.beer_name, d.abv, d.night, d.pub_label
    from my_drinks d
    where d.kind = 'beer' and coalesce(d.abv, 0) > 0
    order by d.abv desc, d.drunk_at
    limit 1
  ),
  months as (
    select
      m.month_number,
      coalesce((select sum(d.pints) from my_drinks d where extract(month from d.night) = m.month_number), 0) as pints,
      (select count(*) from nights n where extract(month from n.night) = m.month_number)::integer as nights
    from generate_series(1, 12) as m(month_number)
  ),
  first_beer as (
    -- Minutes after 06:00 on the drinking day, so 01:00 counts as late.
    select
      percentile_cont(0.5) within group (order by ft.minutes) as median_minutes,
      percentile_cont(0.25) within group (order by ft.minutes) as p25_minutes,
      percentile_cont(0.75) within group (order by ft.minutes) as p75_minutes
    from (
      select extract(epoch from (timezone('Europe/Copenhagen', n.first_started) - (n.night::timestamp + interval '6 hours'))) / 60.0 as minutes
      from nights n
    ) ft
  ),
  week_islands as (
    select w.week, w.week - (row_number() over (order by w.week))::integer * 7 as island
    from (select distinct date_trunc('week', n.night::timestamp)::date as week from nights n) w
  ),
  best_streak as (
    select count(*)::integer as weeks, min(wi.week) as first_week, max(wi.week) as last_week
    from week_islands wi
    group by wi.island
    order by count(*) desc, max(wi.week) desc
    limit 1
  ),
  pubs as (
    select
      ms.pub_key,
      (array_agg(ms.pub_label order by ms.started desc))[1] as name,
      count(distinct ms.night)::integer as nights,
      coalesce((select sum(d.pints) from my_drinks d where d.pub_key = ms.pub_key), 0) as pints
    from my_sessions ms
    where ms.pub_key is not null
    group by ms.pub_key
  ),
  ranked_pubs as (
    select p.*, row_number() over (order by p.nights desc, p.pints desc, p.name) as place
    from pubs p
  ),
  top_pub_photo as (
    -- The most recent post photo at the #1 pub, else a kept session photo.
    select photo.url
    from (
      select ms.image_url as url, ms.started as taken_at, 0 as source
      from my_sessions ms
      join ranked_pubs rp on rp.pub_key = ms.pub_key and rp.place = 1
      where ms.image_url is not null
      union all
      select sp.image_url, sp.created_at, 1
      from public.session_photos sp
      join my_sessions ms on ms.session_id = sp.session_id
      join ranked_pubs rp on rp.pub_key = ms.pub_key and rp.place = 1
      where sp.expires_at is null
    ) photo
    order by photo.source, photo.taken_at desc
    limit 1
  ),
  crowns as (
    select array_agg(pl.pub_name order by pl.pub_name) as names
    from public.get_pub_legends(25) pl
    where pl.champion_user_id = viewer
  ),
  night_scores as (
    -- One score per night: the highest of its sessions and pub crawls.
    select scored.night, max(scored.score) as score
    from (
      select ms.night, ms.hangover_score as score
      from my_sessions ms
      union all
      select min(ms.night), pc.hangover_score
      from public.pub_crawls pc
      join my_sessions ms on ms.pub_crawl_id = pc.id
      where pc.status = 'published'
      group by pc.id, pc.hangover_score
    ) scored
    where scored.score between 1 and 10
    group by scored.night
  ),
  worst as (
    select ns.night, ns.score
    from night_scores ns
    order by ns.score desc, ns.night desc
    limit 1
  ),
  posts as (
    select
      'session'::text as post_type,
      ms.session_id as post_id,
      ms.night,
      ms.started,
      ms.pub_label as pub,
      ms.image_url as photo_url,
      (select count(*) from public.session_cheers c where c.session_id = ms.session_id)::integer as cheers,
      (select count(*) from public.session_comments c where c.session_id = ms.session_id)::integer as comments
    from my_sessions ms
    where ms.pub_crawl_id is null
      and not ms.hide_from_feed
    union all
    select
      'pub_crawl'::text,
      pc.id,
      min(ms.night),
      min(ms.started),
      (array_agg(ms.pub_label order by ms.started))[1],
      (array_agg(ms.image_url order by ms.started) filter (where ms.image_url is not null))[1],
      (select count(*) from public.pub_crawl_cheers c where c.pub_crawl_id = pc.id)::integer,
      (select count(*) from public.pub_crawl_comments c where c.pub_crawl_id = pc.id)::integer
    from public.pub_crawls pc
    join my_sessions ms on ms.pub_crawl_id = pc.id
    where pc.status = 'published'
    group by pc.id
  ),
  most_cheered as (
    select p.*
    from posts p
    where p.cheers > 0
    order by p.cheers desc, p.comments desc, p.started desc
    limit 1
  ),
  measures as (
    select
      coalesce((select rb.drinks from ranked_beers rb where rb.place = 1) / nullif(t.named_beer, 0), 0) as top_beer_share,
      (select count(*) from beers)::integer as distinct_beers,
      (select count(*) from pubs)::integer as distinct_pubs,
      (
        select count(*)
        from (
          select ms.night
          from my_sessions ms
          where ms.pub_key is not null
          group by ms.night
          having count(distinct ms.pub_key) >= 3
        ) crawl_nights
      )::integer as crawl_nights,
      (select fb.median_minutes from first_beer fb)::numeric as median_first_minutes,
      coalesce((
        select count(*) filter (where extract(isodow from n.night) in (5, 6))::numeric / nullif(count(*), 0)
        from nights n
      ), 0) as weekend_share,
      coalesce((t.jagerbombs + t.sambucas) / nullif(t.drinks, 0), 0) as shot_share,
      (select count(*) from months m where m.nights > 0)::integer as active_months
    from totals t
  )
  select jsonb_build_object(
    'year', target_year,
    'cutoff', cutoff_at,
    'is_final', cutoff_at >= year_end,
    'eligible', true,
    'nights_out', nights_out,
    'pints', jsonb_build_object('pints', round(t.pints, 1), 'drinks', t.drinks),
    'rank', case when rank_percent >= 50 then jsonb_build_object('percent', rank_percent) end,
    'top_beers', (
      select jsonb_agg(jsonb_build_object('name', rb.name, 'drinks', rb.drinks, 'pints', round(rb.pints, 1)) order by rb.place)
      from ranked_beers rb
      where rb.place <= 5
    ),
    'strongest_beer', (
      select jsonb_build_object('name', coalesce(s.beer_name, 'Unnamed beer'), 'abv', round(s.abv, 1), 'day', s.night, 'pub', s.pub_label)
      from strongest s
    ),
    'split', jsonb_build_object('beer', t.beer, 'wine', t.wine, 'drink', t.drink),
    'shots', case
      when t.jagerbombs + t.sambucas > 0 then jsonb_build_object('jagerbombs', t.jagerbombs, 'sambucas', t.sambucas)
    end,
    'months', (
      select jsonb_agg(jsonb_build_object('month', m.month_number, 'pints', round(m.pints, 1), 'nights', m.nights) order by m.month_number)
      from months m
    ),
    'first_beer', (
      select jsonb_build_object(
        'median_minutes', round(fb.median_minutes::numeric, 1),
        'p25_minutes', round(fb.p25_minutes::numeric, 1),
        'p75_minutes', round(fb.p75_minutes::numeric, 1)
      )
      from first_beer fb
    ),
    'biggest_night', (
      select jsonb_build_object(
        'day', b.night,
        'units', round(b.units, 1),
        'pints', round(b.pints, 1),
        'pubs', coalesce((select to_jsonb(bp.pubs) from biggest_pubs bp where bp.pubs is not null), '[]'::jsonb),
        'photo_url', (select bph.url from biggest_photo bph)
      )
      from biggest b
    ),
    'streak', (
      select jsonb_build_object('weeks', bs.weeks, 'start', bs.first_week, 'end', bs.last_week + 6)
      from best_streak bs
      where bs.weeks >= 2
    ),
    'top_pubs', (
      select jsonb_build_object(
        'pubs', jsonb_agg(jsonb_build_object('name', rp.name, 'nights', rp.nights, 'pints', round(rp.pints, 1)) order by rp.place),
        'photo_url', (select tpp.url from top_pub_photo tpp)
      )
      from ranked_pubs rp
      where rp.place <= 5
      having count(*) > 0
    ),
    'pub_crowns', (select to_jsonb(c.names) from crowns c where c.names is not null),
    'hangovers', (
      select jsonb_build_object(
        'average', round(avg(ns.score), 1),
        'mornings', count(*),
        'worst_score', (select w.score from worst w),
        'worst_morning', (select w.night + 1 from worst w)
      )
      from night_scores ns
      having count(*) > 0
    ),
    'most_cheered', (
      select jsonb_build_object(
        'post_type', mc.post_type,
        'post_id', mc.post_id,
        'cheers', mc.cheers,
        'comments', mc.comments,
        'day', mc.night,
        'pub', mc.pub,
        'photo_url', mc.photo_url
      )
      from most_cheered mc
    ),
    'personality', (
      select jsonb_build_object(
        'type', public.wrapped_pick_personality(
          m.top_beer_share,
          m.distinct_beers,
          m.distinct_pubs,
          m.crawl_nights,
          m.median_first_minutes,
          m.weekend_share,
          m.shot_share
        ),
        'top_beer', (select rb.name from ranked_beers rb where rb.place = 1),
        'top_beer_share', round(m.top_beer_share, 3),
        'distinct_beers', m.distinct_beers,
        'distinct_pubs', m.distinct_pubs,
        'crawl_nights', m.crawl_nights,
        'median_first_minutes', round(m.median_first_minutes, 1),
        'weekend_share', round(m.weekend_share, 3),
        'shot_share', round(m.shot_share, 3),
        'active_months', m.active_months
      )
      from measures m
    ),
    'beerva', jsonb_build_object(
      'people', global_stats.people,
      'pints', round(global_stats.pints, 1),
      'top_beer', global_stats.top_beer,
      'top_pub', global_stats.top_pub
    )
  )
  into result
  from totals t;

  return result;
end;
$$;

create or replace function public.get_wrapped(target_year integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  viewer uuid := (select auth.uid());
begin
  if viewer is null then
    return null;
  end if;

  if target_year is distinct from 2026 then
    raise exception 'Beerva Wrapped is only available for 2026' using errcode = '22023';
  end if;

  if not public.wrapped_is_open(now())
    and not exists (select 1 from public.profiles p where p.id = viewer and p.is_admin) then
    return null;
  end if;

  return public.build_wrapped(viewer, target_year, now());
end;
$$;

-- Only get_wrapped is for clients. The rest read everyone's sessions.
revoke execute on function public.wrapped_sessions(timestamp with time zone, timestamp with time zone, uuid) from public, anon, authenticated;
revoke execute on function public.wrapped_drinks(timestamp with time zone, timestamp with time zone, uuid) from public, anon, authenticated;
revoke execute on function public.wrapped_global(integer, timestamp with time zone) from public, anon, authenticated;
revoke execute on function public.build_wrapped(uuid, integer, timestamp with time zone) from public, anon, authenticated;
revoke execute on function public.get_wrapped(integer) from public, anon;
grant execute on function public.get_wrapped(integer) to authenticated;

comment on function public.get_wrapped(integer) is
  'Beerva Wrapped for the signed-in user: 2026 only, open 14 Dec 2026 06:00 to 1 Feb 2027 06:00 Copenhagen (admins any time). Counts nights before the most recent Monday 06:00.';

notify pgrst, 'reload schema';
```

How the pieces fit:
- `wrapped_sessions` and `wrapped_drinks` read one window for everyone (the cache) or one person (`build_wrapped`). They are `security invoker` and revoked from clients, so they only run inside the two security definer functions, which bypass row level security as the table owner.
- `wrapped_global` fills `wrapped_global_stats` the first time a cutoff is seen and reads it after that. `on conflict do nothing` makes two first calls in the same second safe.
- `build_wrapped` returns early with header fields for fewer than 3 nights, so ineligible people never fill the cache.

- [ ] **Step 2: Run the check**

Run: `node scripts/sql/wrapped.check.mjs`
Expected: ends with `ALL WRAPPED CHECKS PASSED`.

- [ ] **Step 3: Commit**

```bash
git add supabase/migrations/20261202120000_add_wrapped.sql
git commit -m "feat(wrapped): build the year, cache Beerva-wide numbers per cutoff, add get_wrapped"
```

---

### Task 5: Write the Node test

One test file covers the name lists, the hangover words, `wrapped.ts` and `wrappedApi.ts`. Write it now; Tasks 6 to 8 make it pass one section at a time.

**Files:**
- Create: `scripts/wrapped.test.js`
- Modify: `package.json` (scripts)

- [ ] **Step 1: Add the npm script**

In `package.json`, add this line to `"scripts"`, right after `"test:photo-crop": "node scripts/photoCrop.test.js",`:

```json
    "test:wrapped": "node scripts/wrapped.test.js",
```

- [ ] **Step 2: Write the test**

```js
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
    getSplitHeadline, getPeakMonth, getHangoverLine, getPersonalityProof, PERSONALITY_NAMES, MONTH_NAMES,
    getUpdateLine, formatPubRoute,
  } = wrappedLib;

  // Window and weekly cutoff (Copenhagen: UTC+1 in winter, UTC+2 in summer).
  assert.equal(isWrappedOpen(new Date('2026-12-14T04:59:59Z')), false);
  assert.equal(isWrappedOpen(new Date('2026-12-14T05:00:00Z')), true);
  assert.equal(isWrappedOpen(new Date('2027-02-01T04:59:59Z')), true);
  assert.equal(isWrappedOpen(new Date('2027-02-01T05:00:00Z')), false);
  const cutoffs = [
    ['2026-12-14T11:00:00Z', '2026-12-14T05:00:00.000Z'], // Monday noon
    ['2026-12-14T04:00:00Z', '2026-12-07T05:00:00.000Z'], // Monday 05:00, still Sunday night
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
  console.log('ok   window and cutoff: Monday 06:00 Copenhagen, summer time, capped at New Year');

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
  assert.equal(getUpdateLine(wrapped), 'Counted up to Mon 14 Dec. It updates every Monday.');
  assert.equal(getUpdateLine({ isFinal: true, cutoff: '2027-01-01T05:00:00+00:00' }), 'The whole of 2026, start to finish.');
  assert.equal(formatPubRoute(['Bodega']), 'At Bodega.');
  assert.equal(formatPubRoute(['Bodega', 'Kroen']), 'Bodega, then Kroen.');
  assert.equal(formatPubRoute(['Bodega', 'Kroen', 'Næste Bar']), 'Bodega, Kroen, then Næste Bar.');
  assert.equal(formatPubRoute([]), '');
  console.log('ok   card copy: split headline, peak month ties, hangover words, update line, pub route');

  // Personality proof lines.
  const proof = (type, extra = {}) => getPersonalityProof({ ...wrapped.personality, type, ...extra });
  assert.equal(PERSONALITY_NAMES.party_starter, 'The Party Starter');
  assert.equal(proof('loyalist', { topBeerShare: 0.52 }), 'Tuborg Grøn was 52% of your beers. You know what you like.');
  assert.equal(proof('explorer', { distinctBeers: 27 }), 'You tried 27 different beers.');
  assert.equal(proof('pub_crawler', { distinctPubs: 23, crawlNights: 1 }), '23 different pubs this year.');
  assert.equal(proof('pub_crawler', { distinctPubs: 6, crawlNights: 4 }), '4 nights with 3 or more pubs.');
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
  console.log('ok   loading: one fetch per Monday, saved per user, stale copy on failure, error and closed states');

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
```

- [ ] **Step 3: Run it and see it fail**

Run: `npm run test:wrapped`
Expected: the first line passes (`ok   drink kind lists match get_profile_stats; only get_wrapped is granted`), then FAIL with `ENOENT` for `src/lib/hangoverLabels.ts`.

---

### Task 6: Shared hangover words

**Files:**
- Create: `src/lib/hangoverLabels.ts`
- Modify: `src/screens/HangoverRatingScreen.tsx:23-35` (remove `scoreLabels`) and `:231` (use the shared labels)

- [ ] **Step 1: Create the shared labels**

```ts
// Beerva's word for each hangover score, 1 (best) to 10 (worst). Shared by the
// hangover rating screen and Wrapped so the two never disagree.
export const HANGOVER_LABELS: Record<number, string> = {
  1: 'Fresh',
  2: 'Fine',
  3: 'Thirsty',
  4: 'Creaky',
  5: 'Foggy',
  6: 'Fragile',
  7: 'Haunted',
  8: 'Ruined',
  9: 'Pray',
  10: 'Legend',
};

// The word for a score or an average: rounded to the nearest whole score.
export const getHangoverLabel = (score: number) => (
  HANGOVER_LABELS[Math.min(10, Math.max(1, Math.round(score)))]
);
```

- [ ] **Step 2: Use them on the rating screen**

In `src/screens/HangoverRatingScreen.tsx`, add the import after `import { hapticError, hapticLight, hapticSuccess } from '../lib/haptics';`:

```ts
import { HANGOVER_LABELS } from '../lib/hangoverLabels';
```

Delete the local copy:

```ts
const scoreLabels: Record<number, string> = {
  1: 'Fresh',
  2: 'Fine',
  3: 'Thirsty',
  4: 'Creaky',
  5: 'Foggy',
  6: 'Fragile',
  7: 'Haunted',
  8: 'Ruined',
  9: 'Pray',
  10: 'Legend',
};
```

And change the one place that used it:

```tsx
                          <Text style={styles.scoreLabel} numberOfLines={1}>{HANGOVER_LABELS[score]}</Text>
```

- [ ] **Step 3: Run the tests**

Run: `npm run test:wrapped`
Expected: two `ok` lines, then FAIL with `ENOENT` for `src/lib/wrapped.ts`.

Run: `npm run test:hangover`
Expected: passes, as before.

- [ ] **Step 4: Commit**

```bash
git add src/lib/hangoverLabels.ts src/screens/HangoverRatingScreen.tsx scripts/wrapped.test.js package.json
git commit -m "refactor(hangover): share the hangover words so Wrapped can use them"
```

---

### Task 7: `src/lib/wrapped.ts`

Types, mapper, card list, window and cutoff, and every number and line the cards show. It imports nothing but the hangover words, so tests load it directly.

**Files:**
- Create: `src/lib/wrapped.ts`

- [ ] **Step 1: Write the module**

```ts
// Beerva Wrapped 2026: types, the mapper for get_wrapped, which cards show,
// the open window and weekly cutoff, and the words and numbers on each card.
// Pure and import-light, so all of it runs in Node tests.
import { getHangoverLabel } from './hangoverLabels';

export const WRAPPED_YEAR = 2026;
// Monday 14 December 2026 06:00 and Monday 1 February 2027 06:00 Copenhagen
// (UTC+1 in winter), and the end of the year, 1 January 2027 06:00.
const OPENS_AT = Date.parse('2026-12-14T05:00:00Z');
const CLOSES_AT = Date.parse('2027-02-01T05:00:00Z');
const YEAR_END = Date.parse('2027-01-01T05:00:00Z');
const TIME_ZONE = 'Europe/Copenhagen';
const DAY_ROLLOVER_HOURS = 6;
const HOUR_MS = 60 * 60 * 1000;

export type WrappedPersonalityType =
  | 'loyalist'
  | 'explorer'
  | 'pub_crawler'
  | 'night_owl'
  | 'weekend_warrior'
  | 'party_starter'
  | 'regular';

export type WrappedBeer = { name: string; drinks: number; pints: number };
export type WrappedPub = { name: string; nights: number; pints: number };
export type WrappedMonth = { month: number; pints: number; nights: number };

export type WrappedPersonality = {
  type: WrappedPersonalityType;
  topBeer: string | null;
  topBeerShare: number;
  distinctBeers: number;
  distinctPubs: number;
  crawlNights: number;
  medianFirstMinutes: number;
  weekendShare: number;
  shotShare: number;
  activeMonths: number;
};

export type Wrapped = {
  year: number;
  cutoff: string;
  isFinal: boolean;
  eligible: boolean;
  nightsOut: number;
  pints: number;
  drinks: number;
  rankPercent: number | null;
  topBeers: WrappedBeer[];
  strongestBeer: { name: string; abv: number; day: string; pub: string | null } | null;
  split: { beer: number; wine: number; drink: number };
  shots: { jagerbombs: number; sambucas: number } | null;
  months: WrappedMonth[];
  firstBeer: { medianMinutes: number; p25Minutes: number; p75Minutes: number } | null;
  biggestNight: { day: string; units: number; pints: number; pubs: string[]; photoUrl: string | null } | null;
  streak: { weeks: number; start: string; end: string } | null;
  topPubs: WrappedPub[];
  topPubPhotoUrl: string | null;
  pubCrowns: string[];
  hangovers: { average: number; mornings: number; worstScore: number; worstMorning: string } | null;
  mostCheered: {
    postType: 'session' | 'pub_crawl';
    postId: string;
    cheers: number;
    comments: number;
    day: string;
    pub: string | null;
    photoUrl: string | null;
  } | null;
  personality: WrappedPersonality;
  beerva: { people: number; pints: number; topBeer: string | null; topPub: string | null };
};

export type WrappedCardKind =
  | 'intro'
  | 'nights'
  | 'pints'
  | 'rank'
  | 'topBeers'
  | 'strongest'
  | 'split'
  | 'shots'
  | 'peakMonth'
  | 'firstBeer'
  | 'biggestNight'
  | 'streak'
  | 'topPubs'
  | 'crowns'
  | 'hangovers'
  | 'cheered'
  | 'personality'
  | 'beerva'
  | 'share';

const PERSONALITY_TYPES: WrappedPersonalityType[] = [
  'loyalist',
  'explorer',
  'pub_crawler',
  'night_owl',
  'weekend_warrior',
  'party_starter',
  'regular',
];

// ---------------------------------------------------------------- mapping

const toNumber = (value: unknown) => {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};
const toCount = (value: unknown) => Math.max(0, Math.round(toNumber(value)));
const toTenth = (value: unknown) => Math.round(toNumber(value) * 10) / 10;
const toText = (value: unknown) => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};
const asArray = (value: unknown): any[] => (Array.isArray(value) ? value : []);
const asObject = (value: unknown): Record<string, any> | null => (
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : null
);

const mapMonths = (value: unknown): WrappedMonth[] => {
  const byMonth = new Map<number, any>();
  asArray(value).forEach((month) => byMonth.set(toCount(month?.month), month));
  return Array.from({ length: 12 }, (_, index) => {
    const month = byMonth.get(index + 1);
    return { month: index + 1, pints: toTenth(month?.pints), nights: toCount(month?.nights) };
  });
};

export const mapWrapped = (row: any): Wrapped => {
  const pints = asObject(row?.pints);
  const rank = asObject(row?.rank);
  const strongest = asObject(row?.strongest_beer);
  const split = asObject(row?.split);
  const shots = asObject(row?.shots);
  const firstBeer = asObject(row?.first_beer);
  const biggest = asObject(row?.biggest_night);
  const streak = asObject(row?.streak);
  const topPubs = asObject(row?.top_pubs);
  const hangovers = asObject(row?.hangovers);
  const cheered = asObject(row?.most_cheered);
  const personality = asObject(row?.personality);
  const beerva = asObject(row?.beerva);
  const personalityType = PERSONALITY_TYPES.includes(personality?.type) ? personality?.type : 'regular';

  return {
    year: toCount(row?.year) || WRAPPED_YEAR,
    cutoff: toText(row?.cutoff) || '',
    isFinal: row?.is_final === true,
    eligible: row?.eligible === true,
    nightsOut: toCount(row?.nights_out),
    pints: toTenth(pints?.pints),
    drinks: toCount(pints?.drinks),
    rankPercent: rank ? toCount(rank.percent) : null,
    topBeers: asArray(row?.top_beers)
      .filter((beer) => toText(beer?.name))
      .map((beer) => ({ name: toText(beer.name) as string, drinks: toCount(beer.drinks), pints: toTenth(beer.pints) })),
    strongestBeer: strongest && toNumber(strongest.abv) > 0
      ? {
        name: toText(strongest.name) || 'Unnamed beer',
        abv: toTenth(strongest.abv),
        day: toText(strongest.day) || '',
        pub: toText(strongest.pub),
      }
      : null,
    split: { beer: toCount(split?.beer), wine: toCount(split?.wine), drink: toCount(split?.drink) },
    shots: shots ? { jagerbombs: toCount(shots.jagerbombs), sambucas: toCount(shots.sambucas) } : null,
    months: mapMonths(row?.months),
    firstBeer: firstBeer
      ? {
        medianMinutes: toNumber(firstBeer.median_minutes),
        p25Minutes: toNumber(firstBeer.p25_minutes),
        p75Minutes: toNumber(firstBeer.p75_minutes),
      }
      : null,
    biggestNight: biggest && toText(biggest.day)
      ? {
        day: toText(biggest.day) as string,
        units: toTenth(biggest.units),
        pints: toTenth(biggest.pints),
        pubs: asArray(biggest.pubs).map(toText).filter((pub): pub is string => Boolean(pub)),
        photoUrl: toText(biggest.photo_url),
      }
      : null,
    streak: streak
      ? { weeks: toCount(streak.weeks), start: toText(streak.start) || '', end: toText(streak.end) || '' }
      : null,
    topPubs: asArray(topPubs?.pubs)
      .filter((pub) => toText(pub?.name))
      .map((pub) => ({ name: toText(pub.name) as string, nights: toCount(pub.nights), pints: toTenth(pub.pints) })),
    topPubPhotoUrl: toText(topPubs?.photo_url),
    pubCrowns: asArray(row?.pub_crowns).map(toText).filter((name): name is string => Boolean(name)),
    hangovers: hangovers && toCount(hangovers.mornings) > 0
      ? {
        average: toTenth(hangovers.average),
        mornings: toCount(hangovers.mornings),
        worstScore: toCount(hangovers.worst_score),
        worstMorning: toText(hangovers.worst_morning) || '',
      }
      : null,
    mostCheered: cheered && toText(cheered.post_id)
      ? {
        postType: cheered.post_type === 'pub_crawl' ? 'pub_crawl' : 'session',
        postId: toText(cheered.post_id) as string,
        cheers: toCount(cheered.cheers),
        comments: toCount(cheered.comments),
        day: toText(cheered.day) || '',
        pub: toText(cheered.pub),
        photoUrl: toText(cheered.photo_url),
      }
      : null,
    personality: {
      type: personalityType,
      topBeer: toText(personality?.top_beer),
      topBeerShare: toNumber(personality?.top_beer_share),
      distinctBeers: toCount(personality?.distinct_beers),
      distinctPubs: toCount(personality?.distinct_pubs),
      crawlNights: toCount(personality?.crawl_nights),
      medianFirstMinutes: toNumber(personality?.median_first_minutes),
      weekendShare: toNumber(personality?.weekend_share),
      shotShare: toNumber(personality?.shot_share),
      activeMonths: toCount(personality?.active_months),
    },
    beerva: {
      people: toCount(beerva?.people),
      pints: toTenth(beerva?.pints),
      topBeer: toText(beerva?.top_beer),
      topPub: toText(beerva?.top_pub),
    },
  };
};

// ---------------------------------------------------------------- cards

// The cards in order. A card with nothing to show is left out.
export const getWrappedCards = (wrapped: Wrapped): WrappedCardKind[] => {
  const cards: WrappedCardKind[] = ['intro', 'nights', 'pints'];
  if (wrapped.rankPercent !== null && wrapped.rankPercent >= 50) cards.push('rank');
  if (wrapped.topBeers.length > 0) cards.push('topBeers');
  if (wrapped.strongestBeer) cards.push('strongest');
  cards.push('split');
  if (wrapped.shots && wrapped.shots.jagerbombs + wrapped.shots.sambucas > 0) cards.push('shots');
  cards.push('peakMonth');
  if (wrapped.firstBeer) cards.push('firstBeer');
  if (wrapped.biggestNight) cards.push('biggestNight');
  if (wrapped.streak && wrapped.streak.weeks >= 2) cards.push('streak');
  if (wrapped.topPubs.length > 0) cards.push('topPubs');
  if (wrapped.pubCrowns.length > 0) cards.push('crowns');
  if (wrapped.hangovers) cards.push('hangovers');
  if (wrapped.mostCheered && wrapped.mostCheered.cheers > 0) cards.push('cheered');
  cards.push('personality', 'beerva', 'share');
  return cards;
};

// ---------------------------------------------------------------- window and cutoff

export const isWrappedOpen = (now: Date) => {
  const time = now.getTime();
  return time >= OPENS_AT && time < CLOSES_AT;
};

type LocalParts = { year: number; month: number; day: number; hour: number };

const getCopenhagenParts = (date: Date): LocalParts => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  })
    .formatToParts(date)
    .reduce<Record<string, number>>((acc, part) => {
      if (part.type !== 'literal') acc[part.type] = Number(part.value);
      return acc;
    }, {});
  return { year: parts.year, month: parts.month, day: parts.day, hour: parts.hour };
};

// 06:00 on a Copenhagen calendar day, as a UTC instant. Copenhagen is UTC+1
// or UTC+2, and 06:00 is never inside a summer-time jump.
const copenhagenSixAm = (year: number, month: number, day: number) => {
  const local = Date.UTC(year, month - 1, day, DAY_ROLLOVER_HOURS);
  for (const offsetHours of [1, 2]) {
    const candidate = new Date(local - offsetHours * HOUR_MS);
    const parts = getCopenhagenParts(candidate);
    if (parts.day === new Date(local).getUTCDate() && parts.hour === DAY_ROLLOVER_HOURS) return candidate;
  }
  return new Date(local - HOUR_MS);
};

// The most recent Monday 06:00 Copenhagen at or before now, capped at the end
// of the year. Matches wrapped_cutoff() in the database.
export const getWrappedCutoff = (now: Date) => {
  const drinkingDay = getCopenhagenParts(new Date(now.getTime() - DAY_ROLLOVER_HOURS * HOUR_MS));
  const weekday = new Date(Date.UTC(drinkingDay.year, drinkingDay.month - 1, drinkingDay.day)).getUTCDay();
  const daysSinceMonday = (weekday + 6) % 7;
  const monday = new Date(Date.UTC(drinkingDay.year, drinkingDay.month - 1, drinkingDay.day - daysSinceMonday));
  const cutoff = copenhagenSixAm(monday.getUTCFullYear(), monday.getUTCMonth() + 1, monday.getUTCDate());
  return new Date(Math.min(cutoff.getTime(), YEAR_END)).toISOString();
};

export const isSameCutoff = (a: string, b: string) => {
  const left = Date.parse(a);
  const right = Date.parse(b);
  return Number.isFinite(left) && left === right;
};

// ---------------------------------------------------------------- numbers

export const formatCount = (value: number) => (
  String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
);

export const formatTenth = (value: number) => {
  const rounded = Math.round(value * 10) / 10;
  const [whole, tenth] = rounded.toFixed(1).split('.');
  return `${formatCount(Number(whole))}.${tenth}`;
};

// Whole pints from 10 up, one decimal below that: "112", "4.8".
export const formatPints = (pints: number) => (pints >= 10 ? formatCount(pints) : formatTenth(pints));

export const plural = (count: number, one: string, many = `${one}s`) => `${formatCount(count)} ${count === 1 ? one : many}`;

export const getLitres = (pints: number) => Math.round(pints * 0.568 * 10) / 10;

// "That's 1.3 kegs." for a keg or more (50 litres), else a share of one.
export const getKegLine = (pints: number) => {
  const kegs = (pints * 0.568) / 50;
  if (kegs >= 0.95) {
    const rounded = Math.round(kegs * 10) / 10;
    return rounded === 1 ? "That's a whole keg." : `That's ${rounded} kegs.`;
  }
  return `That's ${Math.max(1, Math.round(kegs * 100))}% of a keg.`;
};

export const getRankLine = (percent: number) => `More pints than ${percent}% of Beerva`;

// ---------------------------------------------------------------- dates and times

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// "Sat 18 Jul". Parsed by hand so device time zones never shift the day.
export const formatWrappedDay = (isoDay: string) => {
  const [year, month, day] = isoDay.split('-').map(Number);
  if (!year || !month || !day) return isoDay;
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  return `${weekday} ${day} ${MONTHS_SHORT[month - 1]}`;
};

// "13 Jul – 26 Jul", or "6–19 Jul" inside one month.
export const formatWrappedRange = (start: string, end: string) => {
  const [, startMonth, startDay] = start.split('-').map(Number);
  const [, endMonth, endDay] = end.split('-').map(Number);
  if (!startDay || !endDay) return '';
  if (startMonth === endMonth) return `${startDay}–${endDay} ${MONTHS_SHORT[endMonth - 1]}`;
  return `${startDay} ${MONTHS_SHORT[startMonth - 1]} – ${endDay} ${MONTHS_SHORT[endMonth - 1]}`;
};

const pad = (value: number) => String(value).padStart(2, '0');

// Minutes after 06:00 on the drinking day to a clock time: 945 -> "21:45".
export const formatClock = (minutesAfterSix: number) => {
  const total = (((DAY_ROLLOVER_HOURS * 60 + Math.round(minutesAfterSix)) % 1440) + 1440) % 1440;
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
};

export const roundToFive = (minutes: number) => Math.round(minutes / 5) * 5;
export const roundToHour = (minutes: number) => Math.round(minutes / 60) * 60;

export const getFirstBeerTimes = (firstBeer: NonNullable<Wrapped['firstBeer']>) => ({
  usual: formatClock(roundToFive(firstBeer.medianMinutes)),
  from: formatClock(roundToHour(firstBeer.p25Minutes)),
  to: formatClock(roundToHour(firstBeer.p75Minutes)),
});

export const getFirstBeerLine = (firstBeer: NonNullable<Wrapped['firstBeer']>) => {
  const { from, to } = getFirstBeerTimes(firstBeer);
  return from === to ? `Half your nights started around ${from}.` : `Half your nights started between ${from} and ${to}.`;
};

// ---------------------------------------------------------------- card copy

// Under the nights card: how far this week's numbers reach.
export const getUpdateLine = (wrapped: Pick<Wrapped, 'isFinal' | 'cutoff'>) => (
  wrapped.isFinal
    ? 'The whole of 2026, start to finish.'
    : `Counted up to ${formatWrappedDay(wrapped.cutoff.slice(0, 10))}. It updates every Monday.`
);

// "At Bodega.", "Bodega, then Kroen.", "Bodega, Kroen, then Næste Bar."
export const formatPubRoute = (pubs: string[]) => {
  if (pubs.length === 0) return '';
  if (pubs.length === 1) return `At ${pubs[0]}.`;
  return `${pubs.slice(0, -1).join(', ')}, then ${pubs[pubs.length - 1]}.`;
};

export const getSplitHeadline = (split: Wrapped['split']) => {
  const total = split.beer + split.wine + split.drink;
  const options = [
    { kind: 'beer' as const, count: split.beer, words: 'of your drinks were beer' },
    { kind: 'drink' as const, count: split.drink, words: 'of your drinks were cocktails and shots' },
    { kind: 'wine' as const, count: split.wine, words: 'of your drinks were wine' },
  ];
  const largest = options.reduce((best, option) => (option.count > best.count ? option : best), options[0]);
  return {
    kind: largest.kind,
    percent: total > 0 ? Math.round((largest.count / total) * 100) : 0,
    words: largest.words,
    total,
  };
};

// The month with the most pints; ties go to more nights, then the earlier month.
export const getPeakMonth = (months: WrappedMonth[]) => months.reduce((best, month) => {
  if (month.pints > best.pints) return month;
  if (month.pints === best.pints && month.nights > best.nights) return month;
  return best;
}, months[0] || { month: 1, pints: 0, nights: 0 });

export const getHangoverLine = (hangovers: NonNullable<Wrapped['hangovers']>) => ({
  word: getHangoverLabel(hangovers.average),
  worstDay: formatWrappedDay(hangovers.worstMorning),
  worstLine: `You gave it a ${hangovers.worstScore}, which Beerva calls ${getHangoverLabel(hangovers.worstScore)}.`,
});

export const PERSONALITY_NAMES: Record<WrappedPersonalityType, string> = {
  loyalist: 'The Loyalist',
  explorer: 'The Explorer',
  pub_crawler: 'The Pub Crawler',
  night_owl: 'The Night Owl',
  weekend_warrior: 'The Weekend Warrior',
  party_starter: 'The Party Starter',
  regular: 'The Regular',
};

const percentOf = (share: number) => Math.round(share * 100);

// One line of proof under the personality, from the same numbers that picked it.
export const getPersonalityProof = (personality: WrappedPersonality) => {
  switch (personality.type) {
    case 'loyalist':
      return `${personality.topBeer || 'One beer'} was ${percentOf(personality.topBeerShare)}% of your beers. You know what you like.`;
    case 'explorer':
      return `You tried ${formatCount(personality.distinctBeers)} different beers.`;
    case 'pub_crawler':
      return personality.distinctPubs / 15 >= personality.crawlNights / 3
        ? `${formatCount(personality.distinctPubs)} different pubs this year.`
        : `${formatCount(personality.crawlNights)} nights with 3 or more pubs.`;
    case 'night_owl':
      return `Your first beer usually lands at ${formatClock(roundToFive(personality.medianFirstMinutes))}.`;
    case 'weekend_warrior':
      return `${percentOf(personality.weekendShare)}% of your nights were Fridays and Saturdays.`;
    case 'party_starter':
      return `Jägerbombs and sambucas were ${percentOf(personality.shotShare)}% of your drinks.`;
    default:
      return personality.activeMonths === 1
        ? 'Out in 1 month. Steady.'
        : `Out in ${formatCount(personality.activeMonths)} different months. Steady.`;
  }
};
```

Notes for the reader:
- `getWrappedCutoff` finds Monday of the current drinking week (the day starts at 06:00), then turns Monday 06:00 Copenhagen into UTC by trying both possible offsets. That matches `wrapped_cutoff()` in the database, including the weeks when the clocks change.
- `isSameCutoff` compares instants, because the server sends `2026-12-14T05:00:00+00:00` and the app makes `2026-12-14T05:00:00.000Z`.
- Copy follows the spec's rules: short headlines, no exclamation marks, no em dashes.

- [ ] **Step 2: Run the test**

Run: `npm run test:wrapped`
Expected: nine `ok` lines, then FAIL with `ENOENT` for `src/lib/wrappedApi.ts`.

- [ ] **Step 3: Commit**

```bash
git add src/lib/wrapped.ts
git commit -m "feat(wrapped): types, mapper, card list, weekly cutoff and card copy"
```

---

### Task 8: `src/lib/wrappedApi.ts`

**Files:**
- Create: `src/lib/wrappedApi.ts`

- [ ] **Step 1: Write the loader**

```ts
import AsyncStorage from '@react-native-async-storage/async-storage';

import { supabase } from './supabase';
import { withTimeout } from './timeouts';
import { getWrappedCutoff, isSameCutoff, mapWrapped, Wrapped, WRAPPED_YEAR } from './wrapped';

const WRAPPED_TIMEOUT_MS = 15000;
const cacheKey = (userId: string) => `beerva.wrapped.${WRAPPED_YEAR}.${userId}`;

export type WrappedLoad =
  | { status: 'ready'; wrapped: Wrapped }
  | { status: 'closed' }
  | { status: 'error'; error: unknown };

type CachedWrapped = { cutoff: string; row: unknown };

const readCache = async (userId: string): Promise<CachedWrapped | null> => {
  try {
    const raw = await AsyncStorage.getItem(cacheKey(userId));
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed.cutoff === 'string' && parsed.row ? parsed : null;
  } catch {
    return null;
  }
};

const writeCache = async (userId: string, row: any) => {
  try {
    await AsyncStorage.setItem(cacheKey(userId), JSON.stringify({ cutoff: row?.cutoff, row }));
  } catch {
    // A full or blocked storage only costs a refetch next time.
  }
};

export const fetchWrappedRow = async (): Promise<any | null> => {
  const { data, error } = await withTimeout(
    supabase.rpc('get_wrapped', { target_year: WRAPPED_YEAR }),
    WRAPPED_TIMEOUT_MS,
    'Your Wrapped is taking too long to load.'
  );
  if (error) throw error;
  return data ?? null;
};

// One fetch per person per weekly cutoff. A saved copy for this week's cutoff
// is shown as is. An older copy is only shown when the refresh fails.
export const loadWrapped = async (userId: string, now: Date = new Date()): Promise<WrappedLoad> => {
  const cached = await readCache(userId);
  if (cached && isSameCutoff(cached.cutoff, getWrappedCutoff(now))) {
    return { status: 'ready', wrapped: mapWrapped(cached.row) };
  }

  try {
    const row = await fetchWrappedRow();
    if (!row) return { status: 'closed' };
    await writeCache(userId, row);
    return { status: 'ready', wrapped: mapWrapped(row) };
  } catch (error) {
    if (cached) return { status: 'ready', wrapped: mapWrapped(cached.row) };
    return { status: 'error', error };
  }
};
```

The rules from the spec, in one place:
- A saved copy for this week's cutoff is used as is. Nothing is fetched, so opening Wrapped twice in a week costs one request.
- An older saved copy is shown only if the refresh fails.
- `null` from the server means the window is closed (or the year is wrong). The screen shows the closed state.
- Nothing here runs at app start. Plan 2 calls `loadWrapped` only when the Wrapped screen opens.

- [ ] **Step 2: Run the test**

Run: `npm run test:wrapped`
Expected: ends with `wrapped tests passed`.

- [ ] **Step 3: Type-check**

Run: `npx tsc --noEmit -p .`
Expected: no errors.

- [ ] **Step 4: Commit**

```bash
git add src/lib/wrappedApi.ts
git commit -m "feat(wrapped): load get_wrapped once per week and keep it on the device"
```

---

### Task 9: Apply the migration and try it

**Files:** none

- [ ] **Step 1: Apply the migration**

Run: `npx supabase db push`
Expected: `Applying migration 20261202120000_add_wrapped.sql...` and no errors.

- [ ] **Step 2: Build one real Wrapped in the SQL editor**

In the Supabase SQL editor, replace the uuid with your own profile id:

```sql
select jsonb_pretty(public.build_wrapped('00000000-0000-0000-0000-000000000000', 2026, now()));
```

Expected: a JSON object with `"eligible": true` (if you have 3 or more nights this year) and the card keys. Check that `pints.pints` is close to the year's pints on your profile. Each call after the first in the same week reads `wrapped_global_stats` instead of rebuilding it.

- [ ] **Step 3: Push**

```bash
git push -u origin HEAD
```
