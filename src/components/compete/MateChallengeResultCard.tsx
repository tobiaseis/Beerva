import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Swords } from 'lucide-react-native';

import { describeResultHeadline, MateChallengeResult } from '../../lib/mateChallenges';
import { formatPlace } from '../../../supabase/functions/_shared/mateChallengeCopy';
import { colors } from '../../theme/colors';
import { radius, spacing } from '../../theme/layout';
import { fontFamily, typography } from '../../theme/typography';

type MateChallengeResultCardProps = {
  result: MateChallengeResult;
  onOpen: (challengeId: string) => void;
};

// A visible challenge's result on Home: who won, the top three on a receipt,
// and what was at stake. Tapping opens the challenge.
export const MateChallengeResultCard = ({ result, onOpen }: MateChallengeResultCardProps) => {
  const headline = describeResultHeadline(result);
  return (
    <Pressable
      onPress={() => onOpen(result.id)}
      style={({ pressed }) => [styles.card, pressed ? styles.pressed : null]}
      accessibilityRole="button"
      accessibilityLabel={`${headline}. Open the challenge`}
    >
      <View style={styles.kickerRow}>
        <Swords color={colors.primary} size={16} />
        <Text style={styles.kicker}>Mate challenge</Text>
      </View>
      <Text style={styles.headline}>{headline}</Text>
      <View style={styles.receipt}>
        {result.podium.map((entry) => (
          <View key={entry.userId} style={styles.row}>
            <Text style={styles.place}>{formatPlace(entry.rank ?? 0)}</Text>
            <Text style={styles.name} numberOfLines={1}>{entry.username || 'A mate'}</Text>
            <Text style={styles.units}>{(entry.units ?? 0).toFixed(1)}</Text>
          </View>
        ))}
        {result.stakes ? <Text style={styles.stakes}>{result.stakes}</Text> : null}
      </View>
      <Text style={styles.footnote}>{result.players} {result.players === 1 ? 'mate' : 'mates'} took part</Text>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    gap: spacing.sm,
  },
  pressed: {
    opacity: 0.86,
  },
  kickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  kicker: {
    ...typography.caption,
    color: colors.text,
  },
  headline: {
    ...typography.h2,
    fontSize: 24,
    lineHeight: 27,
  },
  receipt: {
    borderRadius: radius.md,
    backgroundColor: colors.paper,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 6,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  place: {
    ...typography.body,
    fontFamily: fontFamily.bodyBold,
    color: colors.paperInk,
    width: 40,
  },
  name: {
    ...typography.body,
    color: colors.paperInk,
    flex: 1,
  },
  units: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
    color: colors.paperInk,
    fontVariant: ['tabular-nums'],
  },
  stakes: {
    ...typography.caption,
    color: colors.paperMuted,
  },
  footnote: {
    ...typography.caption,
    fontSize: 13,
  },
});
