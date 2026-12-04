import React from 'react';
import { StyleSheet, View } from 'react-native';

import { formatCount } from '../../../lib/wrapped';
import { BottleCap } from '../BottleCap';
import { CardShell, PushDown, WrappedCardProps } from '../CardShell';
import { Enter } from '../motion';
import { useWrappedCard } from '../WrappedCardContext';
import { Body, Giant, Lead } from '../WrappedText';
import { wrappedColors } from '../wrappedTheme';

// Card 8. Left out when both are zero.
export const ShotsCard = ({ wrapped }: WrappedCardProps) => {
  const { width, sizes } = useWrappedCard();
  const shots = wrapped.shots;
  if (!shots) return null;
  const total = shots.jagerbombs + shots.sambucas;
  return (
    <CardShell kind="shots">
      <Enter>
        <Lead>Shots of the year</Lead>
      </Enter>
      <View style={[styles.pair, { gap: sizes.gap * 2 }]}>
        <Enter motion="pop" delay={120} style={styles.half}>
          <Giant style={{ fontSize: sizes.giant * 0.75 }}>{formatCount(shots.jagerbombs)}</Giant>
          <Lead>{shots.jagerbombs === 1 ? 'Jägerbomb' : 'Jägerbombs'}</Lead>
        </Enter>
        <Enter motion="pop" delay={260} style={styles.half}>
          <Giant style={{ fontSize: sizes.giant * 0.75, color: wrappedColors.lager }}>{formatCount(shots.sambucas)}</Giant>
          <Lead>{shots.sambucas === 1 ? 'Sambuca' : 'Sambucas'}</Lead>
        </Enter>
      </View>
      <View style={styles.capRow}>
        <Enter motion="pop" delay={700}>
          <BottleCap label="Skål" size={width * 0.26} ground={wrappedColors.lager} ink={wrappedColors.ink} rotate={10} />
        </Enter>
      </View>
      <PushDown>
        <Enter delay={800}>
          <Body>{`${formatCount(total)} in all. Some nights needed a push.`}</Body>
        </Enter>
      </PushDown>
    </CardShell>
  );
};

const styles = StyleSheet.create({
  pair: {
    flexDirection: 'row',
  },
  half: {
    flex: 1,
  },
  capRow: {
    alignItems: 'flex-end',
  },
});
