import React from 'react';
import { Animated, StyleSheet, View } from 'react-native';

import { formatCount, getSplitHeadline } from '../../../lib/wrapped';
import { CardShell, PushDown, WrappedCardProps } from '../CardShell';
import { Enter, useEntrance } from '../motion';
import { useWrappedCard } from '../WrappedCardContext';
import { Giant, Head, Lead } from '../WrappedText';
import { wrappedColors } from '../wrappedTheme';

const SEGMENTS = [
  { key: 'beer', label: 'Beer', color: wrappedColors.lager },
  { key: 'drink', label: 'Drinks', color: wrappedColors.kriek },
  { key: 'wine', label: 'Wine', color: wrappedColors.rose },
] as const;

const Segment = ({ flex, color, delay }: { flex: number; color: string; delay: number }) => {
  const grow = useEntrance(delay);
  return <Animated.View style={[styles.segment, { flex, backgroundColor: color, transform: [{ scaleX: grow }] }]} />;
};

// Card 7. Beer, wine and drinks as one bar.
export const SplitCard = ({ wrapped }: WrappedCardProps) => {
  const { sizes } = useWrappedCard();
  const headline = getSplitHeadline(wrapped.split);
  return (
    <CardShell kind="split">
      <Enter motion="pop">
        <Giant>{`${headline.percent}%`}</Giant>
      </Enter>
      <Enter delay={150}>
        <Head>{headline.words}</Head>
      </Enter>
      <View
        style={[styles.bar, { height: sizes.u * 12, borderRadius: sizes.u * 2, marginTop: sizes.gap }]}
        accessibilityRole="image"
        accessibilityLabel={`Beer ${wrapped.split.beer}, drinks ${wrapped.split.drink}, wine ${wrapped.split.wine}`}
      >
        {SEGMENTS.filter((segment) => wrapped.split[segment.key] > 0).map((segment, index) => (
          <Segment key={segment.key} flex={wrapped.split[segment.key]} color={segment.color} delay={300 + index * 110} />
        ))}
      </View>
      <View style={{ gap: sizes.gap * 0.5 }}>
        {SEGMENTS.map((segment, index) => (
          <Enter key={segment.key} delay={500 + index * 80} style={[styles.legendRow, { gap: sizes.gap }]}>
            <View style={[styles.swatch, { width: sizes.u * 4, height: sizes.u * 4, backgroundColor: segment.color }]} />
            <Lead style={styles.legendLabel}>{segment.label}</Lead>
            <Head>{formatCount(wrapped.split[segment.key])}</Head>
          </Enter>
        ))}
      </View>
      <PushDown>
        <Enter delay={800}>
          <Lead>{`${formatCount(headline.total)} drinks logged in 2026.`}</Lead>
        </Enter>
      </PushDown>
    </CardShell>
  );
};

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    overflow: 'hidden',
    backgroundColor: 'rgba(27, 19, 11, 0.08)',
  },
  segment: {
    height: '100%',
    transformOrigin: 'left',
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  swatch: {
    borderRadius: 3,
  },
  legendLabel: {
    flex: 1,
  },
});
