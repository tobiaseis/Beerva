import React from 'react';
import { Animated, StyleSheet, View } from 'react-native';

import { formatPints, getPeakMonth, MONTH_NAMES, plural, WrappedMonth } from '../../../lib/wrapped';
import { CardShell, PushDown, WrappedCardProps } from '../CardShell';
import { Enter, useEntrance } from '../motion';
import { useWrappedCard } from '../WrappedCardContext';
import { Giant, Head, Lead, Small } from '../WrappedText';
import { wrappedColors } from '../wrappedTheme';

const Bar = ({ month, max, peak, index, height }: { month: WrappedMonth; max: number; peak: boolean; index: number; height: number }) => {
  const grow = useEntrance(300 + index * 60);
  const share = max > 0 ? month.pints / max : 0;
  return (
    <View style={styles.column}>
      <View style={[styles.track, { height }]}>
        <Animated.View
          style={[
            styles.bar,
            {
              height: Math.max(2, share * height),
              backgroundColor: peak ? wrappedColors.lager : 'rgba(244, 234, 219, 0.45)',
              transform: [{ scaleY: grow }],
            },
          ]}
        />
      </View>
      <Small style={styles.initial}>{MONTH_NAMES[month.month - 1][0]}</Small>
    </View>
  );
};

// Card 9. Pints per month as 12 bars, the peak month big.
export const PeakMonthCard = ({ wrapped }: WrappedCardProps) => {
  const { width, sizes } = useWrappedCard();
  const peak = getPeakMonth(wrapped.months);
  const max = Math.max(...wrapped.months.map((month) => month.pints));
  const name = MONTH_NAMES[peak.month - 1];
  return (
    <CardShell kind="peakMonth">
      <Enter>
        <Lead>Your peak month</Lead>
      </Enter>
      <Enter motion="pop" delay={120}>
        <Giant style={{ fontSize: Math.min(sizes.giant, sizes.inner / (name.length * 0.5)), paddingBottom: sizes.u * 2 }}>{name}</Giant>
      </Enter>
      <Enter delay={220}>
        <Head>{`${formatPints(peak.pints)} pints over ${plural(peak.nights, 'night')}`}</Head>
      </Enter>
      <PushDown>
        <View
          style={[styles.chart, { gap: sizes.u * 1.2 }]}
          accessibilityRole="image"
          accessibilityLabel={`Pints per month: ${wrapped.months.map((month) => `${MONTH_NAMES[month.month - 1]} ${formatPints(month.pints)}`).join(', ')}`}
        >
          {wrapped.months.map((month, index) => (
            <Bar key={month.month} month={month} max={max} peak={month.month === peak.month} index={index} height={width * 0.42} />
          ))}
        </View>
      </PushDown>
    </CardShell>
  );
};

const styles = StyleSheet.create({
  chart: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  column: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
  },
  track: {
    width: '100%',
    justifyContent: 'flex-end',
  },
  bar: {
    width: '100%',
    borderTopLeftRadius: 3,
    borderTopRightRadius: 3,
    transformOrigin: 'bottom',
  },
  initial: {
    textAlign: 'center',
  },
});
