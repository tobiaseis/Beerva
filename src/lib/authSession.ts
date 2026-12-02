import type { Session, User } from '@supabase/supabase-js';

import { supabase } from './supabase';
import { SUPABASE_AUTH_STORAGE_KEY } from './supabaseConfig';

/**
 * Reads the signed-in user from the locally cached session (no network round-trip).
 * Prefer this over `supabase.auth.getUser()` whenever you only need the user id —
 * `getUser()` revalidates the JWT against the auth server on every call.
 */
export const getCurrentUser = async (): Promise<User | null> => {
  const { data: { session } } = await supabase.auth.getSession();
  return session?.user ?? null;
};

export const getCurrentUserId = async (): Promise<string | null> => {
  const { data: { session } } = await supabase.auth.getSession();
  return session?.user?.id ?? null;
};

type SessionStorage = Pick<Storage, 'getItem'>;

const webStorage = (): SessionStorage | null => {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
};

/**
 * The session supabase-js saved on this device, read straight from storage
 * (web only, where storage is synchronous). It may have expired; supabase-js
 * refreshes it in the background. Lets startup show the signed-in app at once
 * instead of waiting for that refresh to cross the network.
 */
export const readStoredSession = (storage: SessionStorage | null = webStorage()): Session | null => {
  if (!storage) return null;
  try {
    const raw = storage.getItem(SUPABASE_AUTH_STORAGE_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw);
    const usable = Boolean(
      session
      && typeof session.access_token === 'string'
      && typeof session.refresh_token === 'string'
      && typeof session.expires_at === 'number'
      && typeof session.user?.id === 'string'
    );
    return usable ? session as Session : null;
  } catch {
    return null;
  }
};
