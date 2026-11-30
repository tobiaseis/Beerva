import { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';

import { getCurrentUserId } from './authSession';
import { EMPTY_LOG_HISTORY, fetchLogHistory, LogHistory } from './logHistoryApi';

// Reloads when Log gains focus, so a night you just posted shows up as a
// recent pub and its drinks as one-tap options next time.
export const useLogHistory = (): LogHistory => {
  const [history, setHistory] = useState<LogHistory>(EMPTY_LOG_HISTORY);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      (async () => {
        try {
          const userId = await getCurrentUserId();
          if (!userId) return;
          const next = await fetchLogHistory(userId);
          if (!cancelled) setHistory(next);
        } catch (error) {
          console.warn('Log history unavailable:', error);
        }
      })();
      return () => {
        cancelled = true;
      };
    }, [])
  );

  return history;
};
