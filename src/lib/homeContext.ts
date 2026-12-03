// Picks the one card Home shows above the feed. Pure, so the time rules can be
// tested without a device clock. Days follow the app's 06:00-06:00
// Europe/Copenhagen drinking day, the same one streaks and recaps use.

import { isWrappedOpen } from './wrapped';

export const WRAPPED_HOME_CARD_KEY = 'wrapped:2026';

export type HomeContextCard =
  | { kind: 'wrapped'; key: typeof WRAPPED_HOME_CARD_KEY }
  | { kind: 'recap'; key: string; weekStart: string }
  | { kind: 'streak'; key: string; weeks: number; weekday: number }
  | { kind: 'challenge'; key: 'challenge' };

export type HomeContextInput = {
  now: Date;
  weeklyStreak: { weeklyStreak: number; activeThisWeek: boolean };
  hasActiveChallenge: boolean;
  dismissedKeys: string[];
};

const TIME_ZONE = 'Europe/Copenhagen';
const DAY_ROLLOVER_HOURS = 6;
// The recap push goes out Sunday 18:00, which is 12:00 into the drinking day.
const RECAP_OPENS_AT_DRINKING_HOUR = 18 - DAY_ROLLOVER_HOURS;
const SUNDAY = 7;
const THURSDAY = 4;
const TUESDAY = 2;

type DrinkingDay = {
  year: number;
  month: number;
  day: number;
  hour: number;
  // 1 = Monday ... 7 = Sunday
  weekday: number;
};

const getDrinkingDay = (now: Date): DrinkingDay | null => {
  const shifted = new Date(now.getTime() - DAY_ROLLOVER_HOURS * 60 * 60 * 1000);
  if (Number.isNaN(shifted.getTime())) return null;

  let parts: Record<string, number>;
  try {
    parts = new Intl.DateTimeFormat('en-US', {
      timeZone: TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(shifted)
      .reduce<Record<string, number>>((acc, part) => {
        if (part.type !== 'literal') acc[part.type] = Number(part.value);
        return acc;
      }, {});
  } catch {
    parts = {
      year: shifted.getFullYear(),
      month: shifted.getMonth() + 1,
      day: shifted.getDate(),
      hour: shifted.getHours(),
    };
  }

  const { year, month, day, hour } = parts;
  if (![year, month, day, hour].every(Number.isFinite)) return null;
  const utcWeekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return { year, month, day, hour, weekday: utcWeekday === 0 ? SUNDAY : utcWeekday };
};

const toIsoDate = (date: Date) => date.toISOString().slice(0, 10);

// Monday of the drinking week, shifted by whole weeks.
const getWeekStart = (drinkingDay: DrinkingDay, weekOffset = 0) => toIsoDate(new Date(Date.UTC(
  drinkingDay.year,
  drinkingDay.month - 1,
  drinkingDay.day - (drinkingDay.weekday - 1) + weekOffset * 7
)));

// Sunday 18:00 to the end of Tuesday: the week that just finished.
const getRecapWeekStart = (drinkingDay: DrinkingDay) => {
  if (drinkingDay.weekday === SUNDAY && drinkingDay.hour >= RECAP_OPENS_AT_DRINKING_HOUR) {
    return getWeekStart(drinkingDay);
  }
  if (drinkingDay.weekday <= TUESDAY) {
    return getWeekStart(drinkingDay, -1);
  }
  return null;
};

export const pickHomeContextCard = ({
  now,
  weeklyStreak,
  hasActiveChallenge,
  dismissedKeys,
}: HomeContextInput): HomeContextCard | null => {
  const dismissed = new Set(dismissedKeys);
  const drinkingDay = getDrinkingDay(now);

  // Wrapped outranks everything while it is open, until it is hidden. Only
  // the date is checked: nothing is fetched for it at startup.
  if (isWrappedOpen(now) && !dismissed.has(WRAPPED_HOME_CARD_KEY)) {
    return { kind: 'wrapped', key: WRAPPED_HOME_CARD_KEY };
  }

  if (drinkingDay) {
    const recapWeekStart = getRecapWeekStart(drinkingDay);
    if (recapWeekStart) {
      const key = `recap:${recapWeekStart}`;
      if (!dismissed.has(key)) return { kind: 'recap', key, weekStart: recapWeekStart };
    }

    const streakAtRisk = weeklyStreak.weeklyStreak > 0
      && !weeklyStreak.activeThisWeek
      && drinkingDay.weekday >= THURSDAY;
    if (streakAtRisk) {
      const key = `streak:${getWeekStart(drinkingDay)}`;
      if (!dismissed.has(key)) {
        return { kind: 'streak', key, weeks: weeklyStreak.weeklyStreak, weekday: drinkingDay.weekday };
      }
    }
  }

  return hasActiveChallenge ? { kind: 'challenge', key: 'challenge' } : null;
};

export const getStreakNudgeCopy = (weeks: number, weekday: number) => ({
  title: `Keep your ${weeks}-week streak`,
  body: `You haven't been out this week yet. One night out ${weekday === SUNDAY ? 'today' : 'by Sunday'} keeps it going.`,
});

export const formatChallengeCardLine = (rank: number | null | undefined, progressText: string) => (
  rank ? `You're #${rank} with ${progressText}` : `${progressText} so far`
);
