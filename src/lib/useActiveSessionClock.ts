import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import {
  describeLiveDuration,
  fetchActiveSessionStart,
  formatLiveDuration,
  subscribeActiveSessionChanged,
} from './activeSessionClock';

const TICK_MS = 30000;

// Live state for the Log tab: refreshes when the Log screen starts or ends a
// night and when the app returns to the foreground, and ticks locally.
export const useActiveSessionClock = () => {
  const [startedAt, setStartedAt] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const refresh = useCallback(() => {
    fetchActiveSessionStart()
      .then((value) => {
        setStartedAt(value);
        setNow(Date.now());
      })
      .catch(() => setStartedAt(null));
  }, []);

  useEffect(() => {
    refresh();
    const unsubscribe = subscribeActiveSessionChanged(refresh);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => {
      unsubscribe();
      subscription.remove();
    };
  }, [refresh]);

  useEffect(() => {
    if (!startedAt) return undefined;
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [startedAt]);

  const label = startedAt ? formatLiveDuration(startedAt, now) : null;
  return {
    live: Boolean(label),
    label,
    accessibilityLabel: label && startedAt ? describeLiveDuration(startedAt, now) : 'Log a night',
  };
};
