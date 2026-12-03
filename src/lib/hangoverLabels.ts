// Beerva's word for each hangover score, 1 (best) to 10 (worst). Shared by the
// hangover rating screen and Wrapped so the two never disagree.
export const HANGOVER_LABELS: Record<number, string> = {
  1: 'Fresh',
  2: 'Fine',
  3: 'Thirsty',
  4: 'Creaky',
  5: 'Foggy',
  6: 'Fragile',
  7: 'Haunted',
  8: 'Ruined',
  9: 'Pray',
  10: 'Legend',
};

// The word for a score or an average: rounded to the nearest whole score.
export const getHangoverLabel = (score: number) => (
  HANGOVER_LABELS[Math.min(10, Math.max(1, Math.round(score)))]
);
