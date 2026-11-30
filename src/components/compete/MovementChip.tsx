import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ArrowDown, ArrowUp, Minus } from 'lucide-react-native';

import { formatRankMovement } from '../../lib/challenges';
import { colors } from '../../theme/colors';
import { fontFamily, typography } from '../../theme/typography';

const ICONS = { up: ArrowUp, down: ArrowDown, same: Minus };
const TONES = { up: colors.success, down: colors.danger, same: colors.textMuted };

// "↑ 2 since Monday". Renders nothing when there is no Monday standing yet.
export const MovementChip = ({ movement }: { movement: number | null | undefined }) => {
  const formatted = formatRankMovement(movement);
  if (!formatted) return null;
  const Icon = ICONS[formatted.direction];
  const tone = TONES[formatted.direction];

  return (
    <View style={styles.chip} accessible accessibilityLabel={formatted.accessibilityLabel}>
      <Icon color={tone} size={14} strokeWidth={2.6} />
      <Text style={[styles.text, { color: tone }]}>{formatted.label}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  text: {
    ...typography.caption,
    fontFamily: fontFamily.bodySemiBold,
    fontSize: 13,
    lineHeight: 18,
  },
});
