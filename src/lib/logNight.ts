// Pure helpers for the Log screen: what to offer as one-tap drinks, which
// pubs to suggest, and the running totals on tonight's tab. No Supabase here,
// so the rules can be tested directly.
import { calculateAlcoholUnits, getServingVolumeMl } from './alcoholUnits';
import type { PubRecord } from './pubDirectory';
import {
  BEER_CATALOG,
  BeerCatalogItem,
  BeerDraft,
  getBeverageCatalogItem,
  getTotalBeerQuantity,
  SessionBeer,
} from './sessionBeers';

export type QuickAddDrink = {
  key: string;
  beerName: string;
  volume: string;
  label: string;
  detail: string;
};

type HistoryBeer = Pick<SessionBeer, 'beer_name' | 'volume' | 'consumed_at' | 'excluded_from_stats' | 'beverage_submission_id'>;

const PINT_ML = 568;
export const QUICK_ADD_LIMIT = 3;
export const RECENT_PUB_LIMIT = 4;

const byNewest = (a: HistoryBeer, b: HistoryBeer) => (
  new Date(b.consumed_at || 0).getTime() - new Date(a.consumed_at || 0).getTime()
);

const formatVolumeDetail = (volume: string) => (/^\d/.test(volume) ? volume : volume.charAt(0).toUpperCase() + volume.slice(1));

// Your last few different drinks, newest first: tonight's tab before older
// nights. Only drinks the catalogue knows qualify, so the ABV is right and
// nothing waiting for approval or flagged as suspicious gets repeated.
export const pickQuickAddDrinks = (
  tonight: HistoryBeer[],
  history: HistoryBeer[],
  catalog: BeerCatalogItem[] = BEER_CATALOG,
  limit = QUICK_ADD_LIMIT
): QuickAddDrink[] => {
  const picked: QuickAddDrink[] = [];
  const seen = new Set<string>();

  for (const beer of [...[...tonight].sort(byNewest), ...[...history].sort(byNewest)]) {
    if (picked.length >= limit) break;
    if (beer.excluded_from_stats === true || beer.beverage_submission_id) continue;
    const item = getBeverageCatalogItem(beer.beer_name || '', catalog);
    if (!item) continue;

    const volume = item.countedVolume || beer.volume?.trim() || item.defaultVolume || '33cl';
    const key = `${item.name.toLowerCase()}|${volume.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);

    picked.push({
      key,
      beerName: item.name,
      volume,
      label: item.name,
      detail: item.countedVolume ? '' : formatVolumeDetail(volume),
    });
  }

  return picked;
};

export const toQuickAddDraft = (drink: QuickAddDrink): BeerDraft => ({
  beerName: drink.beerName,
  volume: drink.volume,
  quantity: 1,
});

export type NightTotals = {
  drinks: number;
  units: number;
  truePints: number;
  averageAbv: number | null;
};

const round1 = (value: number) => Math.round(value * 10) / 10;

// The same counting as a published post's "More stats", so the live tab and
// the post agree. Suspicious drinks don't count.
export const summarizeNight = (beers: Array<Pick<SessionBeer, 'volume' | 'quantity' | 'abv' | 'excluded_from_stats'>>): NightTotals => {
  const counted = beers.filter((beer) => beer.excluded_from_stats !== true);
  let volumeTotal = 0;
  let abvVolume = 0;
  let abvWeighted = 0;

  counted.forEach((beer) => {
    const volumeMl = getServingVolumeMl(beer.volume) * (beer.quantity || 1);
    volumeTotal += volumeMl;
    if (typeof beer.abv === 'number') {
      abvVolume += volumeMl;
      abvWeighted += beer.abv * volumeMl;
    }
  });

  return {
    drinks: getTotalBeerQuantity(counted),
    units: calculateAlcoholUnits(counted),
    truePints: round1(volumeTotal / PINT_ML),
    averageAbv: abvVolume > 0 ? round1(abvWeighted / abvVolume) : null,
  };
};

export type RecentSessionRow = {
  pub_id: string | null;
  pub_name: string | null;
};

// Pubs from your last nights, newest first, one chip per pub. Rows without a
// saved pub (old free-text sessions) are skipped so a chip never creates a
// duplicate place.
export const pickRecentPubs = (
  sessions: RecentSessionRow[],
  pubsById: Map<string, PubRecord>,
  limit = RECENT_PUB_LIMIT
): PubRecord[] => {
  const picked: PubRecord[] = [];
  const seen = new Set<string>();
  for (const session of sessions) {
    if (picked.length >= limit) break;
    const pub = session.pub_id ? pubsById.get(session.pub_id) : undefined;
    if (!pub || seen.has(pub.id)) continue;
    seen.add(pub.id);
    picked.push(pub);
  }
  return picked;
};

export const formatStartedAt = (startedAt: string | null | undefined) => {
  if (!startedAt) return null;
  const date = new Date(startedAt);
  if (Number.isNaN(date.getTime())) return null;
  return `since ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
};
