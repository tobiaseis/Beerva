import React from 'react';

import { formatTenth, formatWrappedDay } from '../../../lib/wrapped';
import { CardShell, PushDown, WrappedCardProps } from '../CardShell';
import { Enter, useCountUp } from '../motion';
import { useWrappedCard } from '../WrappedCardContext';
import { Body, Giant, GiantWord, Lead } from '../WrappedText';
import { fitGiant } from '../wrappedTheme';

// Card 6. The highest ABV among beers (not shots, RTDs, wine or cocktails).
export const StrongestCard = ({ wrapped }: WrappedCardProps) => {
  const { sizes } = useWrappedCard();
  const beer = wrapped.strongestBeer;
  const shown = useCountUp(beer?.abv ?? 0);
  if (!beer) return null;
  const final = `${formatTenth(beer.abv)}%`;
  return (
    <CardShell kind="strongest">
      <Enter>
        <Lead>Your strongest beer</Lead>
      </Enter>
      <Enter motion="pop" delay={120}>
        <Giant style={{ fontSize: fitGiant(sizes, final) }} accessibilityLabel={`${final} ABV`}>{`${formatTenth(shown)}%`}</Giant>
      </Enter>
      <Enter delay={260}>
        <GiantWord>{beer.name}</GiantWord>
      </Enter>
      <PushDown>
        <Enter delay={500}>
          <Body>{beer.pub ? `${formatWrappedDay(beer.day)} at ${beer.pub}.` : `${formatWrappedDay(beer.day)}.`}</Body>
        </Enter>
      </PushDown>
    </CardShell>
  );
};
