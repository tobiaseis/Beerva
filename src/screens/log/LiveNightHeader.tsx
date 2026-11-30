import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { describeLiveDuration, formatLiveDuration } from '../../lib/activeSessionClock';
import { formatStartedAt } from '../../lib/logNight';
import { colors } from '../../theme/colors';
import { fontFamily, typography } from '../../theme/typography';

type LiveNightHeaderProps = {
  pubName: string;
  startedAt: string | null;
  // "Pub crawl, stop 2" on a crawl; null on a normal night.
  stopLabel?: string | null;
  // A one-off line, such as "Your mates know you're out."
  note?: string | null;
  // Pub actions beside the name (turn into a crawl).
  aside?: React.ReactNode;
  // Actions under the timer (change pub on a crawl).
  children?: React.ReactNode;
};

const TICK_MS = 30 * 1000;

// The top of a live night: where you are, in the display face, and a big
// timer that ticks while the screen is open.
export const LiveNightHeader = ({ pubName, startedAt, stopLabel, note, aside, children }: LiveNightHeaderProps) => {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    setNow(Date.now());
    const interval = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(interval);
  }, [startedAt]);

  const timer = startedAt ? formatLiveDuration(startedAt, now) : null;
  const since = formatStartedAt(startedAt);

  return (
    <View style={styles.container}>
      <View style={styles.topRow}>
        <View style={styles.titleBlock}>
          <View style={styles.liveRow}>
            <View style={styles.liveDot} />
            <Text style={styles.liveLabel}>{stopLabel || 'Out tonight'}</Text>
          </View>
          <Text style={styles.pubName} numberOfLines={2}>{pubName}</Text>
        </View>
        {aside}
      </View>

      <View
        style={styles.timerRow}
        accessible
        accessibilityRole="timer"
        accessibilityLabel={startedAt ? describeLiveDuration(startedAt, now) : 'Live night'}
      >
        <Text style={styles.timer}>{timer || '0:00'}</Text>
        <View style={styles.timerCaption}>
          <Text style={styles.timerUnit}>hours out</Text>
          {since ? <Text style={styles.timerSince}>{since}</Text> : null}
        </View>
      </View>

      {note ? <Text style={styles.note}>{note}</Text> : null}
      {children}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    gap: 10,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  titleBlock: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  liveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.danger,
  },
  liveLabel: {
    ...typography.caption,
    fontFamily: fontFamily.bodySemiBold,
    color: colors.textMuted,
  },
  pubName: {
    ...typography.h1,
  },
  timerRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 12,
  },
  timer: {
    fontFamily: fontFamily.displayNumber,
    fontWeight: '400',
    fontSize: 64,
    lineHeight: 64,
    color: colors.primary,
    fontVariant: ['tabular-nums'],
  },
  timerCaption: {
    paddingBottom: 8,
  },
  timerUnit: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
    lineHeight: 20,
  },
  timerSince: {
    ...typography.caption,
    fontSize: 13,
    lineHeight: 18,
  },
  note: {
    ...typography.caption,
    color: colors.success,
  },
});
