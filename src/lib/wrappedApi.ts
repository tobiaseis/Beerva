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
