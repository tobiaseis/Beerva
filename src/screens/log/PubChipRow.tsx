import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { formatPubLabel, PubRecord } from '../../lib/pubDirectory';
import { colors } from '../../theme/colors';
import { radius } from '../../theme/layout';
import { fontFamily, typography } from '../../theme/typography';

type PubChipRowProps = {
  title: string;
  pubs: PubRecord[];
  selectedPubId?: string | null;
  onSelect: (pub: PubRecord) => void;
};

// A labelled row of pub shortcuts (nearby, or where you went recently).
export const PubChipRow = ({ title, pubs, selectedPubId, onSelect }: PubChipRowProps) => {
  if (pubs.length === 0) return null;

  return (
    <View style={styles.container}>
      <Text style={styles.title}>{title}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} keyboardShouldPersistTaps="always">
        {pubs.map((pub) => {
          const selected = pub.id === selectedPubId;
          return (
            <TouchableOpacity
              key={pub.id}
              style={[styles.chip, selected ? styles.chipSelected : null]}
              onPress={() => onSelect(pub)}
              activeOpacity={0.76}
              accessibilityRole="button"
              accessibilityLabel={`Drink at ${formatPubLabel(pub)}`}
              accessibilityState={{ selected }}
            >
              <Text style={[styles.chipText, selected ? styles.chipTextSelected : null]} numberOfLines={1}>
                {formatPubLabel(pub)}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    gap: 8,
  },
  title: {
    ...typography.caption,
    fontFamily: fontFamily.bodySemiBold,
    color: colors.textMuted,
  },
  chips: {
    gap: 8,
    paddingRight: 4,
  },
  chip: {
    minHeight: 40,
    maxWidth: 220,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    justifyContent: 'center',
  },
  chipSelected: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primaryBorder,
  },
  chipText: {
    ...typography.caption,
    fontFamily: fontFamily.bodyMedium,
    color: colors.text,
  },
  chipTextSelected: {
    color: colors.primary,
  },
});
