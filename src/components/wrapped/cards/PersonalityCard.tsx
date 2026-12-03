import React from 'react';
import { StyleSheet } from 'react-native';

import { getPersonalityProof, PERSONALITY_NAMES } from '../../../lib/wrapped';
import { CardShell, PushDown, WrappedCardProps } from '../CardShell';
import { Enter } from '../motion';
import { PhotoPrint } from '../PhotoPrint';
import { useWrappedCard } from '../WrappedCardContext';
import { Body, GiantWord, Lead } from '../WrappedText';
import { PERSONALITY_IMAGE_LABELS, PERSONALITY_IMAGES } from '../wrappedImages';

// Card 17. The personality, its picture and one line of proof.
export const PersonalityCard = ({ wrapped }: WrappedCardProps) => {
  const { width } = useWrappedCard();
  const { type } = wrapped.personality;
  return (
    <CardShell kind="personality">
      <Enter>
        <Lead>Your drinker personality</Lead>
      </Enter>
      <Enter motion="pop" delay={150} style={styles.print}>
        <PhotoPrint source={PERSONALITY_IMAGES[type]} width={width * 0.74} rotate={3} label={PERSONALITY_IMAGE_LABELS[type]} />
      </Enter>
      <PushDown>
        <Enter delay={500}>
          <GiantWord accessibilityRole="header">{PERSONALITY_NAMES[type]}</GiantWord>
        </Enter>
        <Enter delay={650}>
          <Body>{getPersonalityProof(wrapped.personality)}</Body>
        </Enter>
      </PushDown>
    </CardShell>
  );
};

const styles = StyleSheet.create({
  print: {
    alignSelf: 'center',
  },
});
