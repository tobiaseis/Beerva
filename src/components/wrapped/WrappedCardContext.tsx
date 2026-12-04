import React, { createContext, useContext, useMemo } from 'react';

import { CardSizes, getCardSizes, WrappedInk } from './wrappedTheme';

type WrappedCardContextValue = {
  width: number;
  sizes: CardSizes;
  ink: WrappedInk;
  reduceMotion: boolean;
};

const WrappedCardContext = createContext<WrappedCardContextValue>({
  width: 360,
  sizes: getCardSizes(360),
  ink: 'foam',
  reduceMotion: false,
});

// The card's width (all sizes follow it) and whether motion is reduced.
export const WrappedCardProvider = ({ width, reduceMotion, children }: {
  width: number;
  reduceMotion: boolean;
  children: React.ReactNode;
}) => {
  const value = useMemo(() => ({ width, sizes: getCardSizes(width), ink: 'foam' as WrappedInk, reduceMotion }), [reduceMotion, width]);
  return <WrappedCardContext.Provider value={value}>{children}</WrappedCardContext.Provider>;
};

// Text inside takes this ink: the card's own, or a patch of another ground
// (the lager fill on the pints card).
export const InkScope = ({ ink, children }: { ink: WrappedInk; children: React.ReactNode }) => {
  const parent = useContext(WrappedCardContext);
  const value = useMemo(() => ({ ...parent, ink }), [ink, parent]);
  return <WrappedCardContext.Provider value={value}>{children}</WrappedCardContext.Provider>;
};

export const useWrappedCard = () => useContext(WrappedCardContext);
