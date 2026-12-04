import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';

import { wrappedColors } from './wrappedTheme';

type PhotoPrintProps = {
  source: React.ComponentProps<typeof Image>['source'];
  width: number;
  label: string;
  rotate?: number;
  onLoad?: () => void;
};

// A photo as a print stuck on the card: foam frame, deeper bottom edge, a
// small tilt and a soft shadow. 4:3 inside.
export const PhotoPrint = ({ source, width, label, rotate = -3, onLoad }: PhotoPrintProps) => {
  const border = width * 0.035;
  const imageWidth = width - border * 2;
  return (
    <View
      style={[
        styles.print,
        { width, padding: border, paddingBottom: width * 0.11, transform: [{ rotate: `${rotate}deg` }] },
      ]}
    >
      <Image
        source={source}
        style={{ width: imageWidth, height: imageWidth * 0.75 }}
        contentFit="cover"
        cachePolicy="disk"
        transition={0}
        accessibilityLabel={label}
        onLoad={onLoad}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  print: {
    backgroundColor: wrappedColors.foam,
    shadowColor: '#000000',
    shadowOpacity: 0.28,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
});
