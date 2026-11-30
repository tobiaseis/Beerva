import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from '@react-navigation/native';

import { pickHomeContextCard } from './homeContext';
import { useWeeklyStreak } from './useWeeklyStreak';

const DISMISSED_KEY_PREFIX = 'beerva.home.dismissedCards';
const MAX_REMEMBERED = 12;

const readDismissed = async (storageKey: string) => {
  try {
    const raw = await AsyncStorage.getItem(storageKey);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === 'string') : [];
  } catch {
    return [];
  }
};

// Which card Home shows right now, and a way to hide it. Hidden cards are
// remembered per user on this device; each key is tied to one week, so a
// hidden recap or streak card comes back the next week.
export const useHomeContextCard = ({ userId, hasActiveChallenge }: {
  userId: string | null;
  hasActiveChallenge: boolean;
}) => {
  const weeklyStreak = useWeeklyStreak(userId);
  const [dismissedKeys, setDismissedKeys] = useState<string[]>([]);
  const [now, setNow] = useState(() => new Date());
  const storageKey = userId ? `${DISMISSED_KEY_PREFIX}.${userId}` : null;

  useEffect(() => {
    let cancelled = false;
    setDismissedKeys([]);
    if (!storageKey) return undefined;
    readDismissed(storageKey).then((keys) => {
      if (!cancelled) setDismissedKeys(keys);
    });
    return () => {
      cancelled = true;
    };
  }, [storageKey]);

  // The card depends on the clock (Sunday 18:00, Thursday), so re-check it
  // when Home comes back into view or the app returns to the foreground.
  useFocusEffect(
    useCallback(() => {
      setNow(new Date());
    }, [])
  );

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') setNow(new Date());
    });
    return () => subscription.remove();
  }, []);

  const card = useMemo(() => pickHomeContextCard({
    now,
    weeklyStreak,
    hasActiveChallenge,
    dismissedKeys,
  }), [dismissedKeys, hasActiveChallenge, now, weeklyStreak]);

  const dismiss = useCallback((key: string) => {
    setDismissedKeys((current) => {
      const next = [...current.filter((value) => value !== key), key].slice(-MAX_REMEMBERED);
      if (storageKey) {
        AsyncStorage.setItem(storageKey, JSON.stringify(next)).catch(() => {});
      }
      return next;
    });
  }, [storageKey]);

  return { card, dismiss };
};
