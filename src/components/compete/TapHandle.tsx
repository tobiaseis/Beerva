import React from 'react';
import { StyleSheet, View } from 'react-native';

import { colors } from '../../theme/colors';

// A beer tap handle drawn in brass: marks first place on leaderboards.
export const TapHandle = ({ size = 18 }: { size?: number }) => {
  const handleWidth = Math.round(size * 0.5);
  const handleHeight = Math.round(size * 0.72);
  return (
    <View
      style={[styles.wrap, { width: size, height: size }]}
      accessible
      accessibilityRole="image"
      accessibilityLabel="First place"
    >
      <View style={[styles.handle, { width: handleWidth, height: handleHeight, borderRadius: handleWidth / 2 }]} />
      <View style={[styles.stem, { height: size - handleHeight }]} />
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
  },
  handle: {
    backgroundColor: colors.primary,
  },
  stem: {
    width: 3,
    backgroundColor: colors.primaryDark,
    borderBottomLeftRadius: 1,
    borderBottomRightRadius: 1,
  },
});
