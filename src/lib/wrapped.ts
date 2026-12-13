// Beerva Wrapped 2026: types, the mapper for get_wrapped, which cards show,
// the open window and weekly cutoff, and the words and numbers on each card.
// Pure and import-light, so all of it runs in Node tests.
import { getHangoverLabel } from './hangoverLabels';

export const WRAPPED_YEAR = 2026;
// Opens Sunday 13 December 2026 18:00 and closes Monday 1 February 2027 06:00
// Copenhagen (UTC+1 in winter); the year ends 1 January 2027 06:00.
const OPENS_AT = Date.parse('2026-12-13T17:00:00Z');
const CLOSES_AT = Date.parse('2027-02-01T05:00:00Z');
const YEAR_END = Date.parse('2027-01-01T05:00:00Z');
// Launch day counts up to that Sunday 06:00 rather than the Monday before.
const LAUNCH_DAY_START = Date.parse('2026-12-13T05:00:00Z');
const LAUNCH_DAY_END = Date.parse('2026-12-14T05:00:00Z');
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
// of the year; on launch day, Sunday 13 December, that morning 06:00.
// Matches wrapped_cutoff() in the database.
export const getWrappedCutoff = (now: Date) => {
  if (now.getTime() >= LAUNCH_DAY_START && now.getTime() < LAUNCH_DAY_END) {
    return new Date(LAUNCH_DAY_START).toISOString();
  }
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

// The line under the shots card. Under ten Jägerbombs is a Yogameister, ten to
// twenty is in training, and over twenty earns the title. Under ten sambucas
// adds a sambu-can't.
const SHOTS_TEASE_BELOW = 10;
const JAGERMEISTER_ABOVE = 20;
export const getShotsLine = (shots: NonNullable<Wrapped['shots']>) => {
  const fewSambuca = shots.sambucas < SHOTS_TEASE_BELOW;
  if (shots.jagerbombs < SHOTS_TEASE_BELOW) {
    if (fewSambuca) return "Under ten of each. Part Yogameister, part sambu-can't.";
    return `${shots.jagerbombs === 0 ? 'Not one Jägerbomb' : 'Under ten Jägerbombs'}. Less Jägermeister, more Yogameister.`;
  }
  const jager = shots.jagerbombs > JAGERMEISTER_ABOVE
    ? `Over ${JAGERMEISTER_ABOVE} Jägerbombs. A real JÄGERMEISTER, bombing away with more bombs than Baghdad.`
    : 'Jägermeister in training. Enough bombs for a few warning shots, not a full invasion.';
  return fewSambuca ? `${jager} Sambuca, though? Sambu-can't.` : jager;
};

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
      // The pub-crawler bars from wrapped_pick_personality: 60 pubs or 4 crawl nights.
      return personality.distinctPubs / 60 >= personality.crawlNights / 4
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
