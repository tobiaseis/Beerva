import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ChevronDown, ChevronUp, Plus } from 'lucide-react-native';

import type { QuickAddDrink } from '../../lib/logNight';
import { colors } from '../../theme/colors';
import { radius } from '../../theme/layout';
import { fontFamily, typography } from '../../theme/typography';

type QuickAddDrinksProps = {
  title: string;
  drinks: QuickAddDrink[];
  // Key of the drink being added, so only that tile shows a spinner.
  addingKey: string | null;
  disabled?: boolean;
  otherOpen: boolean;
  onAdd: (drink: QuickAddDrink) => void;
  onOther: () => void;
};

// One tap repeats one of your last drinks. "Other drink" opens the full form.
export const QuickAddDrinks = ({ title, drinks, addingKey, disabled = false, otherOpen, onAdd, onOther }: QuickAddDrinksProps) => (
  <View style={styles.container}>
    <Text style={styles.title}>{title}</Text>
    <View style={styles.grid}>
      {drinks.map((drink) => {
        const adding = addingKey === drink.key;
        return (
          <TouchableOpacity
            key={drink.key}
            style={[styles.tile, disabled && !adding ? styles.tileDisabled : null]}
            onPress={() => onAdd(drink)}
            disabled={disabled}
            activeOpacity={0.74}
            accessibilityRole="button"
            accessibilityLabel={`Add another ${drink.label}${drink.detail ? `, ${drink.detail}` : ''}`}
            accessibilityState={{ disabled, busy: adding }}
          >
            <View style={styles.tileText}>
              <Text style={styles.tileName} numberOfLines={2}>{drink.label}</Text>
              {drink.detail ? <Text style={styles.tileDetail}>{drink.detail}</Text> : null}
            </View>
            <View style={styles.plus}>
              {adding ? <ActivityIndicator color={colors.onPrimary} size="small" /> : <Plus color={colors.onPrimary} size={18} strokeWidth={2.6} />}
            </View>
          </TouchableOpacity>
        );
      })}
      <TouchableOpacity
        style={[styles.tile, styles.otherTile, otherOpen ? styles.otherTileOpen : null]}
        onPress={onOther}
        activeOpacity={0.74}
        accessibilityRole="button"
        accessibilityLabel={otherOpen ? 'Hide the drink form' : 'Add a different drink'}
        accessibilityState={{ expanded: otherOpen }}
      >
        <View style={styles.tileText}>
          <Text style={styles.tileName}>Other drink</Text>
          <Text style={styles.tileDetail}>Search or add a new one</Text>
        </View>
        {otherOpen ? <ChevronUp color={colors.textMuted} size={18} /> : <ChevronDown color={colors.textMuted} size={18} />}
      </TouchableOpacity>
    </View>
  </View>
);

const styles = StyleSheet.create({
  container: {
    gap: 10,
  },
  title: {
    ...typography.h2,
    fontSize: 24,
    lineHeight: 28,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  tile: {
    flexGrow: 1,
    flexBasis: '45%',
    minHeight: 72,
    borderRadius: radius.xl,
    backgroundColor: colors.card,
    paddingVertical: 12,
    paddingLeft: 14,
    paddingRight: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  tileDisabled: {
    opacity: 0.6,
  },
  tileText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  tileName: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
    fontSize: 15,
    lineHeight: 20,
  },
  tileDetail: {
    ...typography.caption,
    fontSize: 13,
    lineHeight: 17,
  },
  plus: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
  },
  otherTile: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.border,
  },
  otherTileOpen: {
    borderColor: colors.primaryBorder,
  },
});
