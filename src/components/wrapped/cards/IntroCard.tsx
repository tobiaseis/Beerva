import React from 'react';
import { StyleSheet, View } from 'react-native';

import { BottleCap } from '../BottleCap';
import { CardShell, PushDown, WrappedCardProps } from '../CardShell';
import { Enter } from '../motion';
import { PhotoPrint } from '../PhotoPrint';
import { useWrappedCard } from '../WrappedCardContext';
import { Giant, Head, Lead } from '../WrappedText';
import { WRAPPED_INTRO_IMAGE } from '../wrappedImages';
import { wrappedColors } from '../wrappedTheme';

// Card 1. Also shown on its own, with loading set, while the year loads.
export const IntroCard = ({ loading = false }: Partial<WrappedCardProps> & { loading?: boolean }) => {
  const { width } = useWrappedCard();
  return (
    <CardShell kind="intro">
      <Enter motion="pop" style={styles.art}>
        <PhotoPrint source={WRAPPED_INTRO_IMAGE} width={width * 0.7} rotate={-4} label="A fresh pint on a wooden bar" />
        <View style={[styles.cap, { right: width * 0.04, bottom: -width * 0.07 }]}>
          <BottleCap label="Wrapped" size={width * 0.27} ground={wrappedColors.kriek} ink={wrappedColors.foam} rotate={12} />
        </View>
      </Enter>
      <Enter delay={150}>
        <Giant style={{ fontSize: width * 0.4, lineHeight: width * 0.38, marginTop: width * 0.06 }}>2026</Giant>
      </Enter>
      <Enter delay={250}>
        <Head>Your year on Beerva</Head>
      </Enter>
      <PushDown>
        <Enter delay={400}>
          <Lead>{loading ? 'Pouring your year' : 'Tap to start'}</Lead>
        </Enter>
      </PushDown>
    </CardShell>
  );
};

const styles = StyleSheet.create({
  art: {
    alignSelf: 'flex-start',
  },
  cap: {
    position: 'absolute',
  },
});
