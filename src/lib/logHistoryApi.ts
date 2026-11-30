import type { PubRecord } from './pubDirectory';
import type { SessionBeer } from './sessionBeers';
import { supabase } from './supabase';
import { withTimeout } from './timeouts';
import type { RecentSessionRow } from './logNight';

export type LogHistory = {
  sessions: RecentSessionRow[];
  beers: SessionBeer[];
  pubsById: Map<string, PubRecord>;
};

const HISTORY_SESSION_LIMIT = 12;
const LOG_HISTORY_TIMEOUT_MS = 12000;

export const EMPTY_LOG_HISTORY: LogHistory = { sessions: [], beers: [], pubsById: new Map() };

// Your recent published nights: where you went and what you drank. Feeds the
// recent-pub chips and the one-tap drinks. Failing is harmless: Log simply
// shows the search and the full drink form.
export const fetchLogHistory = async (userId: string): Promise<LogHistory> => {
  const sessionsResult = await withTimeout(
    supabase
      .from('sessions')
      .select('id, pub_id, pub_name, started_at')
      .eq('user_id', userId)
      .eq('status', 'published')
      .order('started_at', { ascending: false })
      .limit(HISTORY_SESSION_LIMIT),
    LOG_HISTORY_TIMEOUT_MS,
    'Recent nights are taking too long.'
  );
  if (sessionsResult.error) throw sessionsResult.error;

  const sessions = (sessionsResult.data || []) as Array<RecentSessionRow & { id: string }>;
  if (sessions.length === 0) return EMPTY_LOG_HISTORY;

  const sessionIds = sessions.map((session) => session.id);
  const pubIds = Array.from(new Set(sessions.map((session) => session.pub_id).filter(Boolean))) as string[];

  const [beersResult, pubsResult] = await withTimeout(
    Promise.all([
      supabase
        .from('session_beers')
        .select('beer_name, volume, quantity, abv, consumed_at, excluded_from_stats, beverage_submission_id')
        .in('session_id', sessionIds)
        .order('consumed_at', { ascending: false }),
      pubIds.length > 0
        ? supabase
            .from('pubs')
            .select('id, name, city, address, latitude, longitude, place_category, use_count')
            .in('id', pubIds)
        : Promise.resolve({ data: [] as PubRecord[], error: null }),
    ]),
    LOG_HISTORY_TIMEOUT_MS,
    'Recent drinks are taking too long.'
  );
  if (beersResult.error) throw beersResult.error;
  if (pubsResult.error) throw pubsResult.error;

  const pubsById = new Map(((pubsResult.data || []) as PubRecord[]).map((pub) => [pub.id, pub]));
  return { sessions, beers: (beersResult.data || []) as SessionBeer[], pubsById };
};
