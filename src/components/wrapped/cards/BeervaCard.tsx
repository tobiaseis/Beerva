import React from 'react';
import { StyleSheet, View } from 'react-native';

import { formatCount, formatPints, plural } from '../../../lib/wrapped';
import { CardShell, PushDown, WrappedCardProps } from '../CardShell';
import { Enter, useCountUp } from '../motion';
import { useWrappedCard } from '../WrappedCardContext';
import { Giant, Head, Lead, Small } from '../WrappedText';
import { fitGiant } from '../wrappedTheme';

// Card 18. Everyone together: totals only, never another person's numbers.
export const BeervaCard = ({ wrapped }: WrappedCardProps) => {
  const { sizes } = useWrappedCard();
  const { beerva } = wrapped;
  const final = formatPints(beerva.pints);
  const shown = useCountUp(beerva.pints);
  const facts = [
    { label: 'Most-drunk beer', value: beerva.topBeer },
    { label: 'Busiest pub', value: beerva.topPub },
  ].filter((fact): fact is { label: string; value: string } => Boolean(fact.value));
  return (
    <CardShell kind="beerva">
      <Enter>
        <Lead>All of Beerva drank</Lead>
      </Enter>
      <Enter motion="pop" delay={120}>
        <Giant style={{ fontSize: fitGiant(sizes, final) }} accessibilityLabel={`${final} pints`}>
          {shown >= beerva.pints ? final : formatCount(shown)}
        </Giant>
      </Enter>
      <Enter delay={220}>
        <Head>{`pints in 2026, between ${plural(beerva.people, 'person', 'people')}`}</Head>
      </Enter>
      <PushDown style={{ gap: sizes.gap }}>
        {facts.map((fact, index) => (
          <Enter key={fact.label} delay={600 + index * 120}>
            <View style={styles.fact}>
              <Small>{fact.label}</Small>
              <Head>{fact.value}</Head>
            </View>
          </Enter>
        ))}
      </PushDown>
    </CardShell>
  );
};

const styles = StyleSheet.create({
  fact: {
    gap: 2,
  },
});
