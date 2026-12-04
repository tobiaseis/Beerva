import React from 'react';
import { StyleSheet, View } from 'react-native';

import { formatTenth, getHangoverLine, plural } from '../../../lib/wrapped';
import { BottleCap } from '../BottleCap';
import { CardShell, PushDown, WrappedCardProps } from '../CardShell';
import { Enter } from '../motion';
import { useWrappedCard } from '../WrappedCardContext';
import { Body, Giant, GiantWord, Lead } from '../WrappedText';
import { wrappedColors } from '../wrappedTheme';

// Card 15. The average morning-after rating with Beerva's word for it, and
// the worst morning.
export const HangoversCard = ({ wrapped }: WrappedCardProps) => {
  const { width, sizes } = useWrappedCard();
  const hangovers = wrapped.hangovers;
  if (!hangovers) return null;
  const line = getHangoverLine(hangovers);
  return (
    <CardShell kind="hangovers">
      <Enter>
        <Lead>Your average hangover</Lead>
      </Enter>
      <View style={[styles.row, { gap: sizes.gap * 1.3 }]}>
        <Enter motion="pop" delay={120}>
          <Giant accessibilityLabel={`${formatTenth(hangovers.average)} out of 10, ${line.word}`}>{formatTenth(hangovers.average)}</Giant>
        </Enter>
        <Enter motion="pop" delay={500}>
          <BottleCap label={line.word} size={width * 0.3} ground={wrappedColors.ink} ink={wrappedColors.rose} rotate={-8} />
        </Enter>
      </View>
      <Enter delay={300}>
        <Body>{`From ${plural(hangovers.mornings, 'morning')} you rated.`}</Body>
      </Enter>
      <PushDown>
        <Enter delay={700}>
          <Lead>Worst morning</Lead>
          <GiantWord>{line.worstDay}</GiantWord>
          <Body>{line.worstLine}</Body>
        </Enter>
      </PushDown>
    </CardShell>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
