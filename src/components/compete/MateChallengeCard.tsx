import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';

import { describeMateChallengeCard, MateChallengeSummary } from '../../lib/mateChallenges';
import { colors } from '../../theme/colors';
import { radius } from '../../theme/layout';
import { fontFamily, typography } from '../../theme/typography';

type MateChallengeCardProps = {
  challenge: MateChallengeSummary;
  now: Date;
  responding?: boolean;
  onOpen: (challenge: MateChallengeSummary) => void;
  onRespond: (challenge: MateChallengeSummary, response: 'in' | 'declined') => void;
};

// One mate challenge on Compete: your place, the gap and the time left, or
// an invitation you can answer right here.
export const MateChallengeCard = ({ challenge, now, responding = false, onOpen, onRespond }: MateChallengeCardProps) => {
  const line = describeMateChallengeCard(challenge, now);
  const invited = challenge.role === 'member' && challenge.myStatus === 'invited';

  return (
    <Pressable
      onPress={() => onOpen(challenge)}
      style={({ pressed }) => [styles.card, invited ? styles.cardInvite : null, pressed ? styles.pressed : null]}
      accessibilityRole="button"
      accessibilityLabel={`${challenge.title}. ${line}`}
    >
      <View style={styles.titleRow}>
        <Text style={styles.title} numberOfLines={1}>{challenge.title}</Text>
        <ChevronRight color={colors.textMuted} size={20} />
      </View>
      <Text style={styles.line}>{line}</Text>
      {challenge.stakes ? <Text style={styles.stakes} numberOfLines={2}>{challenge.stakes}</Text> : null}
      {invited ? (
        <View style={styles.actions}>
          <Pressable
            style={({ pressed }) => [styles.gameOn, pressed ? styles.pressed : null]}
            onPress={(event) => {
              event.stopPropagation();
              onRespond(challenge, 'in');
            }}
            disabled={responding}
            accessibilityRole="button"
            accessibilityLabel={`Game on: join ${challenge.title}`}
            accessibilityState={{ disabled: responding }}
          >
            {responding ? <ActivityIndicator color={colors.onPrimary} size="small" /> : <Text style={styles.gameOnText}>Game on</Text>}
          </Pressable>
          <Pressable
            style={({ pressed }) => [styles.notTonight, pressed ? styles.pressed : null]}
            onPress={(event) => {
              event.stopPropagation();
              onRespond(challenge, 'declined');
            }}
            disabled={responding}
            accessibilityRole="button"
            accessibilityLabel={`Not tonight: decline ${challenge.title}`}
            accessibilityState={{ disabled: responding }}
          >
            <Text style={styles.notTonightText}>Not tonight</Text>
          </Pressable>
        </View>
      ) : null}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.xl,
    backgroundColor: colors.card,
    padding: 16,
    gap: 8,
  },
  cardInvite: {
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  pressed: {
    opacity: 0.86,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  title: {
    ...typography.h2,
    fontSize: 24,
    lineHeight: 27,
    flex: 1,
    minWidth: 0,
  },
  line: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
    lineHeight: 21,
  },
  stakes: {
    ...typography.caption,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  gameOn: {
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gameOnText: {
    ...typography.body,
    fontFamily: fontFamily.bodyBold,
    color: colors.onPrimary,
  },
  notTonight: {
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notTonightText: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
  },
});
