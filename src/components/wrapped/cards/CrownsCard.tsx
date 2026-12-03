import React from 'react';
import { StyleSheet, View } from 'react-native';

import { formatCount } from '../../../lib/wrapped';
import { BottleCap } from '../BottleCap';
import { CardShell, PushDown, WrappedCardProps } from '../CardShell';
import { Enter, useCountUp } from '../motion';
import { useWrappedCard } from '../WrappedCardContext';
import { Body, Giant, GiantWord, Head, Lead } from '../WrappedText';
import { fitGiant, wrappedColors } from '../wrappedTheme';

const LISTED = 6;

// Card 14. Pubs where the user holds the Pub Legend crown right now.
export const CrownsCard = ({ wrapped }: WrappedCardProps) => {
  const { width, sizes } = useWrappedCard();
  const crowns = wrapped.pubCrowns;
  const shown = Math.round(useCountUp(crowns.length));
  const cap = (
    <View style={styles.capRow}>
      <Enter motion="pop" delay={700}>
        <BottleCap label="Pub Legend" size={width * 0.3} ground={wrappedColors.lager} ink={wrappedColors.ink} rotate={9} />
      </Enter>
    </View>
  );

  if (crowns.length === 1) {
    return (
      <CardShell kind="crowns">
        <Enter>
          <Lead>You hold the Pub Legend crown at</Lead>
        </Enter>
        <Enter motion="slide" delay={150}>
          <GiantWord>{crowns[0]}</GiantWord>
        </Enter>
        {cap}
        <PushDown>
          <Enter delay={900}>
            <Body>Check Pub Legends to see who is coming for it.</Body>
          </Enter>
        </PushDown>
      </CardShell>
    );
  }

  const listed = crowns.slice(0, LISTED);
  const more = crowns.length - listed.length;
  return (
    <CardShell kind="crowns">
      <Enter>
        <Lead>You hold the Pub Legend crown at</Lead>
      </Enter>
      <Enter motion="pop" delay={120}>
        <Giant style={{ fontSize: fitGiant(sizes, formatCount(crowns.length)) }} accessibilityLabel={`${crowns.length} pubs`}>{shown}</Giant>
      </Enter>
      <Enter delay={220}>
        <Head>pubs</Head>
      </Enter>
      {cap}
      <PushDown style={{ gap: sizes.gap * 0.4 }}>
        {listed.map((pub, index) => (
          <Enter key={pub} motion="slide" delay={400 + index * 80}>
            <Body numberOfLines={1}>{pub}</Body>
          </Enter>
        ))}
        {more > 0 ? (
          <Enter delay={400 + listed.length * 80}>
            <Body>{`And ${formatCount(more)} more.`}</Body>
          </Enter>
        ) : null}
      </PushDown>
    </CardShell>
  );
};

const styles = StyleSheet.create({
  capRow: {
    alignItems: 'flex-end',
  },
});
