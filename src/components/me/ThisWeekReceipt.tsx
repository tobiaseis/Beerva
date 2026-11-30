import React, { useCallback, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { ChevronRight } from 'lucide-react-native';

import { fetchWeeklyRecap, formatWeekRange, WeeklyRecap } from '../../lib/weeklyRecap';
import { colors } from '../../theme/colors';
import { fontFamily } from '../../theme/typography';
import { Receipt, ReceiptHeading, ReceiptRow, ReceiptRule } from '../Receipt';

type ThisWeekReceiptProps = {
  onOpen: () => void;
};

// "This week" on Me: nights, units and seen-by so far, as a small tab that
// opens the full recap. Hidden until it loads, and if it cannot load.
export const ThisWeekReceipt = ({ onOpen }: ThisWeekReceiptProps) => {
  const [recap, setRecap] = useState<WeeklyRecap | null>(null);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      fetchWeeklyRecap(null)
        .then((next) => {
          if (!cancelled) setRecap(next);
        })
        .catch((error) => console.warn('This week unavailable:', error));
      return () => {
        cancelled = true;
      };
    }, [])
  );

  if (!recap) return null;

  return (
    <TouchableOpacity
      onPress={onOpen}
      activeOpacity={0.82}
      accessibilityRole="button"
      accessibilityLabel={`This week: ${recap.nightsOut} nights out, ${recap.units.toFixed(1)} units, seen by ${recap.seenBy}. Open your week`}
      style={styles.wrap}
    >
      <Receipt>
        <ReceiptHeading title="This week" trailing={formatWeekRange(recap.weekStart, recap.weekEnd)} />
        <ReceiptRule />
        <ReceiptRow label="Nights out" value={recap.nightsOut} />
        <ReceiptRow label="Units" value={recap.units.toFixed(1)} />
        <ReceiptRow label="Seen by" value={recap.seenBy} />
        <View style={styles.footer}>
          <Text style={styles.footerText}>See the whole week</Text>
          <ChevronRight color={colors.paperInk} size={16} />
        </View>
      </Receipt>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  wrap: {
    alignSelf: 'stretch',
    marginHorizontal: 16,
    marginTop: 4,
  },
  footer: {
    marginTop: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 2,
  },
  footerText: {
    color: colors.paperInk,
    fontFamily: fontFamily.bodySemiBold,
    fontSize: 13,
    lineHeight: 18,
  },
});
