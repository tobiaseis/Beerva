import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';

import { wrappedColors } from '../wrapped/wrappedTheme';
import { isWrappedOpen } from '../../lib/wrapped';
import { fontFamily } from '../../theme/typography';

// "Your 2026 Wrapped" on your own profile, in Wrapped's own colours, while
// Wrapped is open. Only the date is checked; nothing is fetched here.
export const WrappedProfileRow = ({ onOpen, now = new Date() }: { onOpen: () => void; now?: Date }) => {
  if (!isWrappedOpen(now)) return null;
  return (
    <TouchableOpacity
      onPress={onOpen}
      activeOpacity={0.82}
      accessibilityRole="button"
      accessibilityLabel="Your 2026 Wrapped. Open it"
      style={styles.row}
    >
      <View style={styles.copy}>
        <Text style={styles.title}>Your 2026 Wrapped</Text>
        <Text style={styles.body}>Your year in pints. It updates every Monday.</Text>
      </View>
      <ChevronRight color={wrappedColors.ink} size={20} strokeWidth={2.5} />
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  row: {
    alignSelf: 'stretch',
    marginHorizontal: 16,
    marginTop: 4,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 16,
    backgroundColor: wrappedColors.lager,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  copy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  title: {
    color: wrappedColors.ink,
    fontFamily: fontFamily.displayBlack,
    fontWeight: '400',
    fontSize: 26,
    lineHeight: 28,
  },
  body: {
    color: wrappedColors.ink,
    fontFamily: fontFamily.bodyMedium,
    fontWeight: '500',
    fontSize: 14,
    lineHeight: 19,
  },
});
