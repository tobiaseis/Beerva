import React from 'react';
import { StyleSheet, View } from 'react-native';

import { plural } from '../../../lib/wrapped';
import { CardShell, PushDown, WrappedCardProps } from '../CardShell';
import { Enter } from '../motion';
import { useWrappedCard } from '../WrappedCardContext';
import { Body, Giant, GiantWord, Head, Lead } from '../WrappedText';

// Card 5. Beers by name, ranked by drinks logged.
export const TopBeersCard = ({ wrapped }: WrappedCardProps) => {
  const { sizes } = useWrappedCard();
  const [first, ...rest] = wrapped.topBeers;
  return (
    <CardShell kind="topBeers">
      <Enter>
        <Lead>{wrapped.topBeers.length === 1 ? 'Your top beer' : `Your top ${wrapped.topBeers.length} beers`}</Lead>
      </Enter>
      <Enter motion="slide" delay={150} style={[styles.first, { gap: sizes.gap }]}>
        <Giant style={{ fontSize: sizes.giant * 0.6, lineHeight: sizes.giant * 0.55 }}>1</Giant>
        <View style={styles.firstCopy}>
          <GiantWord style={{ fontSize: sizes.giantWord * 0.82 }}>{first.name}</GiantWord>
          <Body>{plural(first.drinks, 'drink')}</Body>
        </View>
      </Enter>
      <View style={{ gap: sizes.gap * 0.6 }}>
        {rest.map((beer, index) => (
          <Enter key={beer.name} motion="slide" delay={450 + index * 80} style={[styles.row, { gap: sizes.gap }]}>
            <Head style={[styles.rank, { width: sizes.head * 0.9 }]}>{index + 2}</Head>
            <Body style={styles.name} numberOfLines={1}>{beer.name}</Body>
            <Head>{beer.drinks}</Head>
          </Enter>
        ))}
      </View>
      <PushDown>
        <Enter delay={900}>
          <Head>{`2026 was your ${first.name} era.`}</Head>
        </Enter>
      </PushDown>
    </CardShell>
  );
};

const styles = StyleSheet.create({
  first: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  firstCopy: {
    flex: 1,
    minWidth: 0,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  rank: {
    textAlign: 'left',
  },
  name: {
    flex: 1,
    minWidth: 0,
  },
});
