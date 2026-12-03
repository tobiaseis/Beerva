import React from 'react';
import { StyleSheet, View } from 'react-native';

import { formatCount, formatPints, getRankLine, PERSONALITY_NAMES, Wrapped } from '../../../lib/wrapped';
import { CardShell, WrappedCardProps } from '../CardShell';
import { Enter } from '../motion';
import { PhotoPrint } from '../PhotoPrint';
import { useWrappedCard } from '../WrappedCardContext';
import { GiantWord, Lead, Small } from '../WrappedText';
import { PERSONALITY_IMAGE_LABELS, PERSONALITY_IMAGES } from '../wrappedImages';
import { wrappedColors } from '../wrappedTheme';

// Room the player keeps free at the bottom for the share button.
export const SHARE_ACTION_SPACE = 64;

type ShareCardContentProps = {
  wrapped: Wrapped;
  // Called when the personality picture has loaded, so a capture never
  // catches an empty frame.
  onImageLoad?: () => void;
};

// What the share image shows: personality, pints, nights out, top beer, top
// pub and the rank line when the rank card is shown. No people's photos.
export const ShareCardContent = ({ wrapped, onImageLoad }: ShareCardContentProps) => {
  const { width, sizes } = useWrappedCard();
  const name = PERSONALITY_NAMES[wrapped.personality.type];
  const nameSize = Math.min(sizes.u * 15, sizes.inner / (name.length * 0.45));
  const showRank = wrapped.rankPercent !== null && wrapped.rankPercent >= 50;
  const wide: { label: string; value: string | undefined; color: string }[] = [
    { label: 'Top beer', value: wrapped.topBeers[0]?.name, color: wrappedColors.foam },
    { label: 'Top pub', value: wrapped.topPubs[0]?.name, color: wrappedColors.foam },
    { label: 'Rank', value: showRank ? getRankLine(wrapped.rankPercent as number) : undefined, color: wrappedColors.rose },
  ];
  const shownFacts = wide.filter((fact): fact is { label: string; value: string; color: string } => Boolean(fact.value));
  const numberSize = sizes.u * 15;
  const valueSize = sizes.u * 8;
  const line = { borderTopWidth: 2, borderTopColor: 'rgba(244, 234, 219, 0.3)', paddingTop: sizes.u * 1.8 };

  return (
    <View style={{ gap: sizes.gap }}>
      <View style={[styles.top, { gap: sizes.gap }]}>
        <Lead style={styles.flex}>My 2026 on Beerva</Lead>
        <PhotoPrint
          source={PERSONALITY_IMAGES[wrapped.personality.type]}
          width={width * 0.3}
          rotate={8}
          label={PERSONALITY_IMAGE_LABELS[wrapped.personality.type]}
          onLoad={onImageLoad}
        />
      </View>
      <GiantWord style={{ fontSize: nameSize, lineHeight: nameSize * 0.95, color: wrappedColors.lager }}>{name}</GiantWord>
      <View style={[styles.pair, { gap: sizes.u * 4 }]}>
        <View style={[styles.flex, line]}>
          <Small>Pints</Small>
          <GiantWord style={{ fontSize: numberSize, lineHeight: numberSize, color: wrappedColors.lager, fontVariant: ['tabular-nums'] }}>
            {formatPints(wrapped.pints)}
          </GiantWord>
        </View>
        <View style={[styles.flex, line]}>
          <Small>Nights out</Small>
          <GiantWord style={{ fontSize: numberSize, lineHeight: numberSize, color: wrappedColors.hop, fontVariant: ['tabular-nums'] }}>
            {formatCount(wrapped.nightsOut)}
          </GiantWord>
        </View>
      </View>
      {shownFacts.map((fact) => (
        <View key={fact.label} style={line}>
          <Small>{fact.label}</Small>
          <GiantWord style={{ fontSize: valueSize, lineHeight: valueSize * 1.05, color: fact.color }} numberOfLines={2}>
            {fact.value}
          </GiantWord>
        </View>
      ))}
    </View>
  );
};

// Card 19. The player overlays the share button in the space left at the bottom.
export const ShareCard = ({ wrapped }: WrappedCardProps) => (
  <CardShell kind="share" style={{ paddingBottom: SHARE_ACTION_SPACE }}>
    <Enter>
      <ShareCardContent wrapped={wrapped} />
    </Enter>
  </CardShell>
);

const styles = StyleSheet.create({
  top: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
  pair: {
    flexDirection: 'row',
  },
});
