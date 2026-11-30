import { getCurrentUserId } from './authSession';
import { supabase } from './supabase';

// Powers the live timer on the Log tab. The Record/Log screen calls
// notifyActiveSessionChanged() whenever its active session starts or ends, so
// the tab updates instantly instead of polling.

type Listener = () => void;
const listeners = new Set<Listener>();

export const subscribeActiveSessionChanged = (listener: Listener) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const notifyActiveSessionChanged = () => {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch (error) {
      console.warn('Active session listener failed', error);
    }
  });
};

const MAX_LIVE_MINUTES = 24 * 60;

const elapsedMinutes = (startedAt: string, now: number) => {
  const started = Date.parse(startedAt);
  if (!Number.isFinite(started)) return null;
  return Math.max(0, Math.floor((now - started) / 60000));
};

// "1:24" (hours:minutes), "24h+" for forgotten sessions, null for bad input.
export const formatLiveDuration = (startedAt: string, now = Date.now()) => {
  const minutes = elapsedMinutes(startedAt, now);
  if (minutes === null) return null;
  if (minutes >= MAX_LIVE_MINUTES) return '24h+';
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
};

export const describeLiveDuration = (startedAt: string, now = Date.now()) => {
  const minutes = elapsedMinutes(startedAt, now);
  if (minutes === null) return 'Live night';
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const parts: string[] = [];
  if (hours > 0) parts.push(`${hours} ${hours === 1 ? 'hour' : 'hours'}`);
  parts.push(`${rest} ${rest === 1 ? 'minute' : 'minutes'}`);
  return `Live night, ${parts.join(' ')}`;
};

// Start of the current night: the active session's start, or the whole pub
// crawl's start when the active session is a crawl stop. Null when not out.
export const fetchActiveSessionStart = async (): Promise<string | null> => {
  const userId = await getCurrentUserId();
  if (!userId) return null;

  const { data, error } = await supabase
    .from('sessions')
    .select('started_at, pub_crawl_id')
    .eq('user_id', userId)
    .eq('status', 'active')
    .order('started_at', { ascending: false })
    .limit(1);

  if (error) {
    console.warn('Active session lookup failed:', error.message);
    return null;
  }

  const session = ((data || []) as { started_at?: string | null; pub_crawl_id?: string | null }[])[0];
  if (!session?.started_at) return null;

  if (session.pub_crawl_id) {
    const { data: crawl } = await supabase
      .from('pub_crawls')
      .select('started_at')
      .eq('id', session.pub_crawl_id)
      .maybeSingle();
    const crawlStart = (crawl as { started_at?: string | null } | null)?.started_at;
    if (crawlStart) return crawlStart;
  }

  return session.started_at;
};
