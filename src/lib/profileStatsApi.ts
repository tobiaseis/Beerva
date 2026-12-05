import { supabase } from './supabase';
import { calculateStats, calculateTopPubVisits, emptyStats, getVolumeMl, ProfileSessionStatsRow, rankTopPubVisits, Stats, TopPubVisit } from './profileStats';
import { getCurrentTimezone } from './timezone';

type ProfileStatsRpcRow = {
  total_pints?: number | null;
  total_units?: number | null;
  unique_pubs?: number | null;
  avg_abv?: number | null;
  max_session_pints?: number | null;
  strongest_abv?: number | null;
  has_late_night_session?: boolean | null;
  max_sessions_in_one_day?: number | null;
  max_pubs_in_one_day?: number | null;
  max_sessions_at_same_pub?: number | null;
  longest_day_streak?: number | null;
  max_two_pint_week_streak?: number | null;
  unique_beers?: number | null;
  max_beers_in_one_day?: number | null;
  has_early_bird_session?: boolean | null;
  months_logged?: number | null;
  rtd_count?: number | null;
  unique_rtds?: number | null;
  max_rtds_in_one_day?: number | null;
  jagerbomb_count?: number | null;
  max_jagerbombs_in_one_day?: number | null;
  sambuca_count?: number | null;
  max_sambucas_in_one_day?: number | null;
  current_streak?: number | null;
};

export type PintTimelinePoint = {
  key: string;
  label: string;
  pints: number;
};

const numberOrZero = (value?: number | null) => Number(value || 0);

const statsFromRpcRow = (row?: ProfileStatsRpcRow | null): Stats => {
  if (!row) return emptyStats;

  return {
    totalPints: numberOrZero(row.total_pints),
    totalUnits: numberOrZero(row.total_units),
    uniquePubs: numberOrZero(row.unique_pubs),
    avgAbv: numberOrZero(row.avg_abv),
    maxSessionPints: numberOrZero(row.max_session_pints),
    strongestAbv: numberOrZero(row.strongest_abv),
    hasLateNightSession: Boolean(row.has_late_night_session),
    maxSessionsInOneDay: numberOrZero(row.max_sessions_in_one_day),
    maxPubsInOneDay: numberOrZero(row.max_pubs_in_one_day),
    maxSessionsAtSamePub: numberOrZero(row.max_sessions_at_same_pub),
    longestDayStreak: numberOrZero(row.longest_day_streak),
    maxTwoPintWeekStreak: numberOrZero(row.max_two_pint_week_streak),
    uniqueBeers: numberOrZero(row.unique_beers),
    maxBeersInOneDay: numberOrZero(row.max_beers_in_one_day),
    hasEarlyBirdSession: Boolean(row.has_early_bird_session),
    monthsLogged: numberOrZero(row.months_logged),
    rtdCount: numberOrZero(row.rtd_count),
    uniqueRtds: numberOrZero(row.unique_rtds),
    maxRtdsInOneDay: numberOrZero(row.max_rtds_in_one_day),
    jagerbombCount: numberOrZero(row.jagerbomb_count),
    maxJagerbombsInOneDay: numberOrZero(row.max_jagerbombs_in_one_day),
    sambucaCount: numberOrZero(row.sambuca_count),
    maxSambucasInOneDay: numberOrZero(row.max_sambucas_in_one_day),
    currentStreak: numberOrZero(row.current_streak),
  };
};

const fetchStatsFallback = async (userId: string): Promise<Stats> => {
  const { data, error } = await supabase
    .from('session_beers')
    .select(`
      session_id,
      beer_name,
      volume,
      quantity,
      abv,
      beverage_category,
      excluded_from_stats,
      consumed_at,
      sessions!inner(user_id, pub_id, pub_name, status, started_at, published_at, created_at)
    `)
    .eq('sessions.user_id', userId)
    .eq('sessions.status', 'published');

  if (!error) {
    const rows = ((data || []) as any[]).filter((beer) => !beer.excluded_from_stats).map((beer) => ({
      session_id: beer.session_id,
      pub_id: beer.sessions?.pub_id,
      pub_name: beer.sessions?.pub_name,
      beer_name: beer.beer_name,
      volume: beer.volume,
      quantity: beer.quantity,
      abv: beer.abv,
      beverage_category: beer.beverage_category,
      created_at: beer.consumed_at || beer.sessions?.started_at || beer.sessions?.created_at,
      session_started_at: beer.sessions?.started_at || beer.sessions?.created_at,
    }));

    return calculateStats(rows as ProfileSessionStatsRow[]);
  }

  console.warn('Session beer stats unavailable, using legacy sessions fallback:', error.message);

  const legacy = await supabase
    .from('sessions')
    .select('id, pub_id, pub_name, beer_name, volume, quantity, abv, started_at, created_at')
    .eq('user_id', userId)
    .eq('status', 'published');

  if (legacy.error) throw legacy.error;
  return calculateStats(((legacy.data || []) as any[]).map((session) => ({
    session_id: session.id,
    pub_id: session.pub_id,
    pub_name: session.pub_name,
    beer_name: session.beer_name,
    volume: session.volume,
    quantity: session.quantity,
    abv: session.abv,
    beverage_category: 'beer',
    created_at: session.created_at,
    session_started_at: session.started_at || session.created_at,
  })) as ProfileSessionStatsRow[]);
};

const fetchProfileTotalUnits = async (userId: string): Promise<number | null> => {
  const { data, error } = await supabase.rpc('get_profile_total_units', {
    target_user_id: userId,
  });

  if (error) {
    console.warn('Profile total units RPC unavailable:', error.message);
    return null;
  }

  const value = Array.isArray(data) ? data[0] : data;
  return numberOrZero(typeof value === 'number' ? value : Number(value));
};

export const fetchProfileStats = async (userId: string): Promise<Stats> => {
  const { data, error } = await supabase.rpc('get_profile_stats', {
    target_user_id: userId,
  });

  if (error) {
    console.warn('Profile stats RPC unavailable, using client fallback:', error.message);
    return fetchStatsFallback(userId);
  }

  const row = Array.isArray(data) ? data[0] : data;
  const stats = statsFromRpcRow(row as ProfileStatsRpcRow | null);
  const rowHasUnits = Boolean(row && typeof row === 'object' && Object.prototype.hasOwnProperty.call(row, 'total_units'));
  if (rowHasUnits) return stats;

  const totalUnits = await fetchProfileTotalUnits(userId);
  if (totalUnits !== null) {
    return { ...stats, totalUnits };
  }

  const fallbackStats = await fetchStatsFallback(userId);
  return { ...stats, totalUnits: fallbackStats.totalUnits };
};

const getMonthKey = (value?: string | null) => {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) return null;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
};

const getMonthLabel = (monthKey: string) => {
  const [year, month] = monthKey.split('-').map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString('en-US', {
    month: 'short',
    year: '2-digit',
  });
};

const rowToPints = (row: Pick<ProfileSessionStatsRow, 'volume' | 'quantity'>) => {
  const quantity = row.quantity || 1;
  return (getVolumeMl(row.volume) * quantity) / 568;
};

// The last 12 months that have drinks, oldest first, rounded to 0.1 pint.
const toPintTimeline = (pintsByMonth: Map<string, number>): PintTimelinePoint[] => (
  Array.from(pintsByMonth.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-12)
    .map(([key, pints]) => ({
      key,
      label: getMonthLabel(key),
      pints: Math.round(pints * 10) / 10,
    }))
);

const isMonthKey = (value: unknown): value is string => (
  typeof value === 'string' && /^\d{4}-\d{2}$/.test(value)
);

const isFiniteNumber = (value: unknown): value is number => (
  typeof value === 'number' && Number.isFinite(value)
);

const describeError = (error: unknown) => (
  (error as { message?: string } | null)?.message || String(error)
);

type PintTimelineRpcRow = { month_key: string; pints: number };

const isPintTimelineRpcRow = (row: any): row is PintTimelineRpcRow => (
  Boolean(row) && isMonthKey(row.month_key) && isFiniteNumber(row.pints)
);

// Pints per month, added up on the server (get_profile_pint_timeline), so the
// app no longer downloads every drink. If that function is missing (not
// migrated yet), fails, or answers in an unexpected shape, the drinks are
// added up here as before.
export const fetchPintTimeline = async (userId: string): Promise<PintTimelinePoint[]> => {
  try {
    const { data, error } = await supabase.rpc('get_profile_pint_timeline', {
      target_user_id: userId,
      client_timezone: getCurrentTimezone(),
    });
    if (error) throw error;
    if (!Array.isArray(data) || !data.every(isPintTimelineRpcRow)) {
      throw new Error('Unexpected pint timeline response');
    }
    return toPintTimeline(new Map(data.map((row) => [row.month_key, row.pints])));
  } catch (error) {
    console.warn('Pint timeline RPC unavailable, adding up drinks instead:', describeError(error));
    return fetchPintTimelineFromDrinks(userId);
  }
};

const fetchPintTimelineFromDrinks = async (userId: string): Promise<PintTimelinePoint[]> => {
  const { data, error } = await supabase
    .from('session_beers')
    .select(`
      volume,
      quantity,
      excluded_from_stats,
      consumed_at,
      sessions!inner(user_id, status, started_at, created_at)
    `)
    .eq('sessions.user_id', userId)
    .eq('sessions.status', 'published')
    .order('consumed_at', { ascending: true });

  let rows: ProfileSessionStatsRow[] = [];

  if (!error) {
    rows = ((data || []) as any[]).filter((beer) => !beer.excluded_from_stats).map((beer) => ({
      volume: beer.volume,
      quantity: beer.quantity,
      created_at: beer.consumed_at || beer.sessions?.started_at || beer.sessions?.created_at,
    }));
  } else {
    console.warn('Pint timeline unavailable, using legacy sessions fallback:', error.message);
    const legacy = await supabase
      .from('sessions')
      .select('volume, quantity, created_at')
      .eq('user_id', userId)
      .eq('status', 'published')
      .order('created_at', { ascending: true });

    if (legacy.error) throw legacy.error;
    rows = (legacy.data || []) as ProfileSessionStatsRow[];
  }

  const byMonth = rows.reduce((acc, row) => {
    const key = getMonthKey(row.created_at);
    if (!key) return acc;
    acc.set(key, (acc.get(key) || 0) + rowToPints(row));
    return acc;
  }, new Map<string, number>());

  return toPintTimeline(byMonth);
};

type PubVisitRpcRow = {
  pub_key: string;
  pub_id: string | null;
  pub_name: string | null;
  visit_count: number;
};

const isPubVisitRpcRow = (row: any): row is PubVisitRpcRow => (
  Boolean(row)
  && typeof row.pub_key === 'string'
  && row.pub_key.length > 0
  && (row.pub_id === null || typeof row.pub_id === 'string')
  && (row.pub_name === null || typeof row.pub_name === 'string')
  && Number.isInteger(row.visit_count)
  && row.visit_count >= 0
);

// Nights per pub, counted on the server (get_profile_pub_visits), ranked here
// the same way as before. Falls back to counting every drink here, as before,
// if that function is missing, fails, or answers in an unexpected shape.
export const fetchTopPubVisits = async (userId: string): Promise<TopPubVisit[]> => {
  try {
    const { data, error } = await supabase.rpc('get_profile_pub_visits', {
      target_user_id: userId,
    });
    if (error) throw error;
    if (!Array.isArray(data) || !data.every(isPubVisitRpcRow)) {
      throw new Error('Unexpected pub visits response');
    }
    return rankTopPubVisits(data.map((row) => ({
      id: row.pub_id || row.pub_key,
      name: row.pub_name?.trim() || 'Unknown pub',
      visitCount: row.visit_count,
    })));
  } catch (error) {
    console.warn('Pub visits RPC unavailable, counting drinks instead:', describeError(error));
    return fetchTopPubVisitsFromDrinks(userId);
  }
};

const fetchTopPubVisitsFromDrinks = async (userId: string): Promise<TopPubVisit[]> => {
  const { data, error } = await supabase
    .from('session_beers')
    .select(`
      session_id,
      excluded_from_stats,
      sessions!inner(user_id, pub_id, pub_name, status, created_at)
    `)
    .eq('sessions.user_id', userId)
    .eq('sessions.status', 'published');

  if (error) {
    console.warn('Top pub visits unavailable:', error.message);
    const legacy = await supabase
      .from('sessions')
      .select('id, pub_id, pub_name, created_at')
      .eq('user_id', userId)
      .eq('status', 'published')
      .order('created_at', { ascending: true });

    if (legacy.error) return [];
    return calculateTopPubVisits(((legacy.data || []) as any[]).map((session) => ({
      session_id: session.id,
      pub_id: session.pub_id,
      pub_name: session.pub_name,
      created_at: session.created_at,
    })) as ProfileSessionStatsRow[]);
  }

  return calculateTopPubVisits(((data || []) as any[]).filter((beer) => !beer.excluded_from_stats).map((beer) => ({
    session_id: beer.session_id,
    pub_id: beer.sessions?.pub_id,
    pub_name: beer.sessions?.pub_name,
    created_at: beer.sessions?.created_at,
  })) as ProfileSessionStatsRow[]);
};
