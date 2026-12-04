import React from 'react';
import { StyleSheet, View } from 'react-native';

import { getRankLine } from '../../../lib/wrapped';
import { BottleCap } from '../BottleCap';
import { CardShell, PushDown, WrappedCardProps } from '../CardShell';
import { Enter, useCountUp } from '../motion';
import { useWrappedCard } from '../WrappedCardContext';
import { Body, Giant, Head, Lead } from '../WrappedText';
import { wrappedColors } from '../wrappedTheme';

// Card 4. Only in the deck for the top half of at least 10 people.
export const RankCard = ({ wrapped }: WrappedCardProps) => {
  const { width } = useWrappedCard();
  const percent = wrapped.rankPercent ?? 0;
  const shown = Math.round(useCountUp(percent));
  return (
    <CardShell kind="rank">
      <Enter>
        <Lead>You drank more pints than</Lead>
      </Enter>
      <Enter motion="pop" delay={120}>
        <Giant accessibilityLabel={getRankLine(percent)}>{`${shown}%`}</Giant>
      </Enter>
      <Enter delay={220}>
        <Head>of Beerva</Head>
      </Enter>
      <View style={styles.capRow}>
        <Enter motion="pop" delay={900}>
          <BottleCap label={`Top ${Math.max(1, 100 - percent)}%`} size={width * 0.3} ground={wrappedColors.ink} ink={wrappedColors.rose} rotate={-8} />
        </Enter>
      </View>
      <PushDown>
        <Enter delay={1000}>
          <Body>Out of everyone who logged a night in 2026.</Body>
        </Enter>
      </PushDown>
    </CardShell>
  );
};

const styles = StyleSheet.create({
  capRow: {
    alignItems: 'flex-end',
  },
});
