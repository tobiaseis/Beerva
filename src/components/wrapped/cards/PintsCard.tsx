import React from 'react';
import { Animated, StyleSheet, View } from 'react-native';

import { formatPints, formatTenth, getKegLine, getLitres } from '../../../lib/wrapped';
import { BottleCap } from '../BottleCap';
import { CardShell, WrappedCardProps } from '../CardShell';
import { Enter, useCountUp, useEntrance } from '../motion';
import { InkScope, useWrappedCard } from '../WrappedCardContext';
import { Body, Giant, Head, Lead } from '../WrappedText';
import { fitGiant, wrappedColors } from '../wrappedTheme';

// Card 3. The lower part of the card fills with lager and a foam head.
export const PintsCard = ({ wrapped }: WrappedCardProps) => {
  const { width, sizes } = useWrappedCard();
  const shown = useCountUp(wrapped.pints);
  const fill = useEntrance(300, 1400);
  const final = formatPints(wrapped.pints);
  const litres = `${formatTenth(getLitres(wrapped.pints))} litres`;
  return (
    <CardShell kind="pints">
      <Enter>
        <Lead>You drank</Lead>
      </Enter>
      <Enter motion="pop" delay={120}>
        <Giant style={{ fontSize: fitGiant(sizes, final) }} accessibilityLabel={`${final} pints`}>{formatPints(shown)}</Giant>
      </Enter>
      <Enter delay={220}>
        <Head>pints</Head>
      </Enter>
      <Animated.View style={[styles.liquid, { transform: [{ scaleY: fill }] }]}>
        <View style={[styles.foam, { top: -width * 0.03, height: width * 0.06 }]} />
      </Animated.View>
      <InkScope ink="ink">
        <View style={[styles.liquidCopy, { left: sizes.pad, right: sizes.pad, bottom: sizes.pad, gap: sizes.gap * 0.7 }]}>
          <View style={styles.capRow}>
            <Enter motion="pop" delay={1200}>
              <BottleCap label={formatTenth(getLitres(wrapped.pints))} sub="litres" size={width * 0.26} ground={wrappedColors.foam} ink={wrappedColors.ink} rotate={-10} />
            </Enter>
          </View>
          <Enter delay={1300}>
            <Head>{getKegLine(wrapped.pints)}</Head>
          </Enter>
          <Enter delay={1400}>
            <Body>Every drink counted as 568&nbsp;ml pints.</Body>
          </Enter>
        </View>
      </InkScope>
    </CardShell>
  );
};

const styles = StyleSheet.create({
  liquid: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '44%',
    backgroundColor: wrappedColors.lager,
    transformOrigin: 'bottom',
  },
  foam: {
    position: 'absolute',
    left: 0,
    right: 0,
    backgroundColor: wrappedColors.foam,
  },
  liquidCopy: {
    position: 'absolute',
  },
  capRow: {
    alignItems: 'flex-end',
  },
});
