import React from 'react';

import { formatCount, getUpdateLine } from '../../../lib/wrapped';
import { CardShell, PushDown, WrappedCardProps } from '../CardShell';
import { Enter, useCountUp } from '../motion';
import { useWrappedCard } from '../WrappedCardContext';
import { Body, Giant, Head, Lead } from '../WrappedText';
import { fitGiant } from '../wrappedTheme';

// Card 2.
export const NightsCard = ({ wrapped }: WrappedCardProps) => {
  const { sizes } = useWrappedCard();
  const shown = useCountUp(wrapped.nightsOut);
  const final = formatCount(wrapped.nightsOut);
  return (
    <CardShell kind="nights">
      <Enter>
        <Lead>You went out</Lead>
      </Enter>
      <Enter motion="pop" delay={120}>
        <Giant style={{ fontSize: fitGiant(sizes, final) }} accessibilityLabel={`${final} nights`}>{formatCount(shown)}</Giant>
      </Enter>
      <Enter delay={220}>
        <Head>{wrapped.nightsOut === 1 ? 'night in 2026' : 'nights in 2026'}</Head>
      </Enter>
      <PushDown>
        <Enter delay={500}>
          <Body>{getUpdateLine(wrapped)}</Body>
        </Enter>
      </PushDown>
    </CardShell>
  );
};
