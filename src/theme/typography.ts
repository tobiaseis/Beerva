import type { TextStyle } from 'react-native';
import { colors } from './colors';

export const fontFamily = {
  brand: 'Righteous_400Regular',
  // Pub-sign condensed face for headings and big numbers. Each weight is its
  // own font file, so styles using it keep fontWeight at '400' (a heavier
  // weight would make browsers synthesise a fake bold).
  display: 'BigShouldersDisplay_800ExtraBold',
  // The heaviest weight, for Wrapped's giant numbers and words.
  displayBlack: 'BigShouldersDisplay_900Black',
  displayNumber: 'BigShouldersDisplay_700Bold',
  body: 'Inter_400Regular',
  bodyMedium: 'Inter_500Medium',
  bodySemiBold: 'Inter_600SemiBold',
  bodyBold: 'Inter_700Bold',
};

const tabularNums: TextStyle['fontVariant'] = ['tabular-nums'];

export const typography = {
  display: {
    fontSize: 40,
    lineHeight: 42,
    fontFamily: fontFamily.display,
    fontWeight: '400' as const,
    color: colors.text,
  },
  h1: {
    fontSize: 34,
    lineHeight: 38,
    fontFamily: fontFamily.display,
    fontWeight: '400' as const,
    color: colors.text,
  },
  h2: {
    fontSize: 28,
    lineHeight: 32,
    fontFamily: fontFamily.display,
    fontWeight: '400' as const,
    color: colors.text,
  },
  h3: {
    fontSize: 18,
    lineHeight: 24,
    fontFamily: fontFamily.bodySemiBold,
    fontWeight: '700' as const,
    color: colors.text,
  },
  number: {
    fontSize: 28,
    lineHeight: 30,
    fontFamily: fontFamily.displayNumber,
    fontWeight: '400' as const,
    fontVariant: ['tabular-nums'] as TextStyle['fontVariant'],
    color: colors.text,
  },
  body: {
    fontSize: 16,
    lineHeight: 23,
    fontFamily: fontFamily.body,
    fontWeight: '400' as const,
    color: colors.text,
  },
  bodyMuted: {
    fontSize: 16,
    lineHeight: 23,
    fontFamily: fontFamily.body,
    fontWeight: '400' as const,
    color: colors.textMuted,
  },
  caption: {
    fontSize: 14,
    lineHeight: 19,
    fontFamily: fontFamily.body,
    fontWeight: '400' as const,
    color: colors.textMuted,
  },
  tiny: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: fontFamily.bodySemiBold,
    fontWeight: '600' as const,
    color: colors.textMuted,
  },
};

export { tabularNums };
