import React from 'react';

import { formatWrappedRange } from '../../../lib/wrapped';
import { CardShell, PushDown, WrappedCardProps } from '../CardShell';
import { Enter, useCountUp } from '../motion';
import { Body, Giant, Head, Lead } from '../WrappedText';

// Card 12. Left out when the best run is one week.
export const StreakCard = ({ wrapped }: WrappedCardProps) => {
  const weeks = wrapped.streak?.weeks ?? 0;
  const shown = Math.round(useCountUp(weeks));
  if (!wrapped.streak) return null;
  return (
    <CardShell kind="streak">
      <Enter>
        <Lead>Your longest streak</Lead>
      </Enter>
      <Enter motion="pop" delay={120}>
        <Giant accessibilityLabel={`${weeks} weeks`}>{shown}</Giant>
      </Enter>
      <Enter delay={220}>
        <Head>weeks in a row with a night out</Head>
      </Enter>
      <PushDown>
        <Enter delay={500}>
          <Body>{`From ${formatWrappedRange(wrapped.streak.start, wrapped.streak.end)}.`}</Body>
        </Enter>
      </PushDown>
    </CardShell>
  );
};
