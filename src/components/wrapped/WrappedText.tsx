import React from 'react';
import { StyleProp, Text, TextProps, TextStyle } from 'react-native';

import { fontFamily } from '../../theme/typography';
import { useWrappedCard } from './WrappedCardContext';
import { CardSizes, wrappedColors } from './wrappedTheme';

type Variant = 'giant' | 'giantWord' | 'head' | 'lead' | 'body' | 'small';

// Display faces keep fontWeight '400': each weight is its own font file.
const variantStyle = (variant: Variant, sizes: CardSizes): TextStyle => {
  switch (variant) {
    case 'giant':
      return { fontFamily: fontFamily.displayBlack, fontWeight: '400', fontSize: sizes.giant, lineHeight: sizes.giant * 0.9, fontVariant: ['tabular-nums'] };
    case 'giantWord':
      return { fontFamily: fontFamily.displayBlack, fontWeight: '400', fontSize: sizes.giantWord, lineHeight: sizes.giantWord * 0.98 };
    case 'head':
      return { fontFamily: fontFamily.display, fontWeight: '400', fontSize: sizes.head, lineHeight: sizes.head * 1.04 };
    case 'lead':
      return { fontFamily: fontFamily.bodySemiBold, fontWeight: '600', fontSize: sizes.lead, lineHeight: sizes.lead * 1.3 };
    case 'small':
      return { fontFamily: fontFamily.bodyMedium, fontWeight: '500', fontSize: sizes.small, lineHeight: sizes.small * 1.4 };
    default:
      return { fontFamily: fontFamily.body, fontWeight: '400', fontSize: sizes.body, lineHeight: sizes.body * 1.45 };
  }
};

type WrappedTextProps = TextProps & { style?: StyleProp<TextStyle>; children: React.ReactNode };

const makeText = (variant: Variant) => {
  const WrappedText = ({ style, children, ...rest }: WrappedTextProps) => {
    const { sizes, ink } = useWrappedCard();
    return (
      <Text {...rest} style={[variantStyle(variant, sizes), { color: wrappedColors[ink] }, style]}>
        {children}
      </Text>
    );
  };
  WrappedText.displayName = `Wrapped.${variant}`;
  return WrappedText;
};

export const Giant = makeText('giant');
export const GiantWord = makeText('giantWord');
export const Head = makeText('head');
export const Lead = makeText('lead');
export const Body = makeText('body');
export const Small = makeText('small');
