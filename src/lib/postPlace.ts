// How a post names where it happened. Posts lead with the place, so a crawl
// needs a short title ("Kroen to Ølbaren") and a quiet "via" line for the
// stops in between, instead of one long arrow-joined route.

const cleanNames = (names: Array<string | null | undefined>) => names
  .map((name) => (typeof name === 'string' ? name.trim() : ''))
  .filter((name) => name.length > 0);

export const getCrawlPlaceTitle = (stopNames: Array<string | null | undefined>) => {
  const names = cleanNames(stopNames);
  if (names.length === 0) return 'Pub crawl';
  if (names.length === 1) return names[0];
  return `${names[0]} to ${names[names.length - 1]}`;
};

const MAX_VIA_NAMES = 3;

export const getCrawlVia = (stopNames: Array<string | null | undefined>) => {
  const middle = cleanNames(stopNames).slice(1, -1);
  if (middle.length === 0) return null;
  if (middle.length === 1) return `via ${middle[0]}`;
  if (middle.length <= MAX_VIA_NAMES) {
    return `via ${middle.slice(0, -1).join(', ')} and ${middle[middle.length - 1]}`;
  }
  const shown = middle.slice(0, MAX_VIA_NAMES - 1);
  return `via ${shown.join(', ')} and ${middle.length - shown.length} more`;
};

const formatNumber = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(1));

const plural = (count: number, one: string, many: string) => `${formatNumber(count)} ${count === 1 ? one : many}`;

export const formatCrawlTally = ({ barCount, drinkCount, truePints }: {
  barCount: number;
  drinkCount: number;
  truePints: number;
}) => [
  plural(barCount, 'bar', 'bars'),
  plural(drinkCount, 'drink', 'drinks'),
  plural(Math.round(truePints * 10) / 10, 'true pint', 'true pints'),
].join(', ');

// Own posts without a photo show an "Add a photo" nudge, but only while the
// night is fresh, so old posts don't nag forever.
export const PHOTO_NUDGE_WINDOW_HOURS = 48;

export const isWithinPhotoNudgeWindow = (createdAt: string | null | undefined, now: Date) => {
  const time = createdAt ? new Date(createdAt).getTime() : NaN;
  if (!Number.isFinite(time)) return false;
  return now.getTime() - time < PHOTO_NUDGE_WINDOW_HOURS * 60 * 60 * 1000;
};
