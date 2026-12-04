import type { WrappedCardKind } from '../../lib/wrapped';

// Wrapped's own palette: one loud beer-world colour per card. Kept apart from
// the app theme on purpose; Wrapped is meant to look like an event.
export const wrappedColors = {
  stout: '#1E1712',
  ink: '#1B130B',
  foam: '#F4EADB',
  lager: '#F2A93B',
  hop: '#9DCB55',
  // Darkened from #C63D2E so foam body text passes 4.5:1.
  kriek: '#B8362A',
  jager: '#183F31',
  rose: '#F3A6B8',
} as const;

export type WrappedColor = keyof typeof wrappedColors;
export type WrappedInk = 'ink' | 'foam';

// Ground and text colour per card. Neighbouring cards never share a ground,
// even when cards in between are left out.
export const CARD_GROUNDS: Record<WrappedCardKind, { ground: WrappedColor; ink: WrappedInk }> = {
  intro: { ground: 'lager', ink: 'ink' },
  nights: { ground: 'hop', ink: 'ink' },
  pints: { ground: 'stout', ink: 'foam' },
  rank: { ground: 'rose', ink: 'ink' },
  topBeers: { ground: 'hop', ink: 'ink' },
  strongest: { ground: 'kriek', ink: 'foam' },
  split: { ground: 'foam', ink: 'ink' },
  shots: { ground: 'jager', ink: 'foam' },
  peakMonth: { ground: 'kriek', ink: 'foam' },
  firstBeer: { ground: 'jager', ink: 'foam' },
  biggestNight: { ground: 'stout', ink: 'foam' },
  streak: { ground: 'jager', ink: 'foam' },
  topPubs: { ground: 'hop', ink: 'ink' },
  crowns: { ground: 'kriek', ink: 'foam' },
  hangovers: { ground: 'rose', ink: 'ink' },
  cheered: { ground: 'foam', ink: 'ink' },
  personality: { ground: 'lager', ink: 'ink' },
  beerva: { ground: 'jager', ink: 'foam' },
  share: { ground: 'stout', ink: 'foam' },
};

// Every size on a card is a share of its width, like the mockup's container
// units, with floors so body text never drops below 13 px.
export const getCardSizes = (width: number) => {
  const u = width / 100;
  const pad = 7 * u;
  return {
    u,
    pad,
    inner: width - pad * 2,
    gap: 3 * u,
    giant: 40 * u,
    giantWord: 17 * u,
    head: Math.max(22, 10.5 * u),
    lead: Math.max(15, 5 * u),
    body: Math.max(14, 4.2 * u),
    small: Math.max(13, 3.6 * u),
  };
};

export type CardSizes = ReturnType<typeof getCardSizes>;

// The largest 9:16 card that fits the space, at most 520 wide.
export const getWrappedCardSize = (width: number, height: number) => {
  const cardWidth = Math.floor(Math.min(520, width, (height * 9) / 16));
  return { width: cardWidth, height: Math.floor((cardWidth * 16) / 9) };
};

// A giant number that still fits on one line: Big Shoulders digits are about
// half an em wide.
export const fitGiant = (sizes: CardSizes, text: string) => (
  Math.min(sizes.giant, sizes.inner / (Math.max(1, text.length) * 0.52))
);

const channel = (hex: string, index: number) => {
  const value = parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16) / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
};

const luminance = (hex: string) => 0.2126 * channel(hex, 0) + 0.7152 * channel(hex, 1) + 0.0722 * channel(hex, 2);

// WCAG contrast ratio between two #RRGGBB colours.
export const contrastRatio = (a: string, b: string) => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};
