import React from 'react';
import { StyleSheet, View } from 'react-native';

import { formatPints, formatPubRoute, formatTenth, formatWrappedDay } from '../../../lib/wrapped';
import { BottleCap } from '../BottleCap';
import { CardShell, PushDown, WrappedCardProps } from '../CardShell';
import { Enter } from '../motion';
import { PhotoPrint } from '../PhotoPrint';
import { useWrappedCard } from '../WrappedCardContext';
import { Body, GiantWord, Head, Lead } from '../WrappedText';
import { wrappedColors } from '../wrappedTheme';

// Card 11. The night with the most units, with that night's photo.
export const BiggestNightCard = ({ wrapped }: WrappedCardProps) => {
  const { width } = useWrappedCard();
  const night = wrapped.biggestNight;
  if (!night) return null;
  const units = `${formatTenth(night.units)} units`;
  return (
    <CardShell kind="biggestNight">
      <Enter>
        <Lead>Your biggest night</Lead>
      </Enter>
      <Enter delay={120}>
        <GiantWord>{formatWrappedDay(night.day)}</GiantWord>
      </Enter>
      {night.photoUrl ? (
        <Enter motion="pop" delay={250} style={styles.photo}>
          <PhotoPrint source={{ uri: night.photoUrl }} width={width * 0.62} rotate={3} label={`Your photo from ${formatWrappedDay(night.day)}`} />
          <View style={[styles.cap, { right: -width * 0.08, top: -width * 0.06 }]}>
            <BottleCap label={formatTenth(night.units)} sub="units" size={width * 0.26} ground={wrappedColors.kriek} ink={wrappedColors.foam} rotate={10} />
          </View>
        </Enter>
      ) : (
        <Enter motion="pop" delay={250} style={styles.capOnly}>
          <BottleCap label={formatTenth(night.units)} sub="units" size={width * 0.36} ground={wrappedColors.kriek} ink={wrappedColors.foam} rotate={-8} />
        </Enter>
      )}
      <PushDown style={{ gap: width * 0.02 }}>
        <Enter delay={500}>
          <Head>{`${formatTenth(night.units)} units. ${formatPints(night.pints)} pints.`}</Head>
        </Enter>
        {night.pubs.length > 0 ? (
          <Enter delay={600}>
            <Body>{formatPubRoute(night.pubs)}</Body>
          </Enter>
        ) : null}
      </PushDown>
    </CardShell>
  );
};

const styles = StyleSheet.create({
  photo: {
    alignSelf: 'center',
  },
  cap: {
    position: 'absolute',
  },
  capOnly: {
    alignSelf: 'flex-start',
  },
});
