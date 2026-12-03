import React from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';

import type { Wrapped, WrappedCardKind } from '../../lib/wrapped';
import { InkScope, useWrappedCard } from './WrappedCardContext';
import { CARD_GROUNDS, wrappedColors } from './wrappedTheme';

export type WrappedCardProps = { wrapped: Wrapped };

// One full card: its ground colour, padding and text colour. The extra top
// padding leaves room for the player's progress bars and buttons; the share
// poster has no controls and passes 0.
export const CardShell = ({ kind, children, style, topInset = 44 }: {
  kind: WrappedCardKind;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  topInset?: number;
}) => {
  const { sizes } = useWrappedCard();
  const { ground, ink } = CARD_GROUNDS[kind];
  return (
    <InkScope ink={ink}>
      <View
        style={[
          styles.card,
          {
            backgroundColor: wrappedColors[ground],
            paddingHorizontal: sizes.pad,
            paddingTop: sizes.pad + topInset,
            paddingBottom: sizes.pad,
            gap: sizes.gap,
          },
          style,
        ]}
      >
        {children}
      </View>
    </InkScope>
  );
};

// Pushes what follows to the bottom of the card.
export const PushDown = ({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) => (
  <View style={[styles.pushDown, style]}>{children}</View>
);

const styles = StyleSheet.create({
  card: {
    flex: 1,
    overflow: 'hidden',
  },
  pushDown: {
    marginTop: 'auto',
  },
});
