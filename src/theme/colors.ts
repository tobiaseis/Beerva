// Beerva "bar tab" palette: a warm, dark pub interior with a single brass
// accent and a cream receipt paper reserved for "your numbers". Every neutral
// is warm-tinted, nothing is pure black or white, and the contrast pairs are
// checked in scripts/appThemeTokens.test.js.
export const barTabPalette = {
  room: '#15110E',
  table: '#211B17',
  tableSunk: '#1A1512',
  tableRaised: '#2B241F',
  edge: 'rgba(245, 236, 224, 0.12)',
  hairline: 'rgba(245, 236, 224, 0.08)',
  text: '#F5ECE0',
  textMuted: '#B3A595',
  textSubtle: '#9A8C7C',
  brass: '#F0A93A',
  brassDeep: '#C9821C',
  brassInk: '#1B130B',
  paper: '#F1E7D6',
  paperInk: '#2A2119',
  paperMuted: '#6F604F',
  hops: '#8FBF5A',
  danger: '#E8614F',
};

export const appThemeColors = {
  card: barTabPalette.table,
  inset: barTabPalette.tableSunk,
  floating: barTabPalette.tableRaised,
  border: barTabPalette.edge,
  divider: barTabPalette.hairline,
};

export const colors = {
  background: barTabPalette.room,
  surface: appThemeColors.inset,
  surfaceRaised: appThemeColors.floating,
  card: appThemeColors.card,
  cardMuted: appThemeColors.inset,
  primary: barTabPalette.brass,
  primaryDark: barTabPalette.brassDeep,
  primarySoft: 'rgba(240, 169, 58, 0.14)',
  primaryBorder: 'rgba(240, 169, 58, 0.34)',
  onPrimary: barTabPalette.brassInk,
  text: barTabPalette.text,
  textMuted: barTabPalette.textMuted,
  textSubtle: barTabPalette.textSubtle,
  border: appThemeColors.border,
  borderSoft: appThemeColors.divider,
  success: barTabPalette.hops,
  successSoft: 'rgba(143, 191, 90, 0.14)',
  danger: barTabPalette.danger,
  dangerSoft: 'rgba(232, 97, 79, 0.13)',
  glass: appThemeColors.card,
  overlay: 'rgba(10, 7, 5, 0.78)',
  paper: barTabPalette.paper,
  paperInk: barTabPalette.paperInk,
  paperMuted: barTabPalette.paperMuted,
};
