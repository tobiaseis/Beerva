import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';

import {
  ChallengeGroupKey,
  ChallengeStanding,
  ChallengeSummary,
  formatChallengeEnds,
  formatChallengeProgress,
  formatChallengeRank,
  formatNightsOut,
  isLeaderboardChallenge,
} from '../../lib/challenges';
import { colors } from '../../theme/colors';
import { radius } from '../../theme/layout';
import { fontFamily, typography } from '../../theme/typography';
import { MovementChip } from './MovementChip';

type ChallengeCardProps = {
  group: ChallengeGroupKey;
  challenge: ChallengeSummary;
  standing?: ChallengeStanding | null;
  joining?: boolean;
  onOpen: (challenge: ChallengeSummary) => void;
  onJoin: (challenge: ChallengeSummary) => void;
};

const formatStarts = (startsAt: string) => {
  const start = new Date(startsAt);
  if (Number.isNaN(start.getTime())) return null;
  return `Starts ${start.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Europe/Copenhagen' })}`;
};

// One challenge on the Compete tab. Yours show your standing among mates;
// open ones show who's in and a Join button; finished ones how it ended.
export const ChallengeCard = ({ group, challenge, standing, joining = false, onOpen, onJoin }: ChallengeCardProps) => {
  const progress = formatChallengeProgress(challenge.currentUserProgress, challenge.targetValue, challenge.challengeType, challenge.metricType);
  const ends = formatChallengeEnds(challenge.endsAt);
  const entrants = `${challenge.entrantsCount} ${challenge.entrantsCount === 1 ? 'mate' : 'mates'} in`;

  if (group === 'yours') {
    const nights = standing ? formatNightsOut(standing.nightsOut) : null;
    return (
      <Pressable
        onPress={() => onOpen(challenge)}
        style={({ pressed }) => [styles.card, pressed ? styles.pressed : null]}
        accessibilityRole="button"
        accessibilityLabel={`${challenge.title}. You are ${formatChallengeRank(challenge.currentUserRank)} of ${challenge.entrantsCount}, ${progress}`}
      >
        <View style={styles.titleRow}>
          <Text style={styles.title} numberOfLines={2}>{challenge.title}</Text>
          <ChevronRight color={colors.textMuted} size={20} />
        </View>
        <View style={styles.standing}>
          <View style={styles.rankBlock}>
            <Text style={styles.rank}>{formatChallengeRank(challenge.currentUserRank)}</Text>
            <Text style={styles.rankOf}>of {challenge.entrantsCount} {challenge.entrantsCount === 1 ? 'mate' : 'mates'}</Text>
          </View>
          <View style={styles.standingText}>
            <Text style={styles.total}>{progress}</Text>
            {isLeaderboardChallenge(challenge) && nights ? <Text style={styles.detail}>{nights}</Text> : null}
            <MovementChip movement={standing?.rankMovement} />
          </View>
        </View>
        {ends ? <Text style={styles.footnote}>{ends}</Text> : null}
      </Pressable>
    );
  }

  if (group === 'finished') {
    return (
      <Pressable
        onPress={() => onOpen(challenge)}
        style={({ pressed }) => [styles.card, styles.cardQuiet, pressed ? styles.pressed : null]}
        accessibilityRole="button"
        accessibilityLabel={`${challenge.title}, finished`}
      >
        <View style={styles.titleRow}>
          <Text style={[styles.title, styles.titleQuiet]} numberOfLines={2}>{challenge.title}</Text>
          <ChevronRight color={colors.textMuted} size={20} />
        </View>
        <Text style={styles.detail}>
          {challenge.joined
            ? `You finished ${formatChallengeRank(challenge.currentUserRank)} of ${challenge.entrantsCount}, with ${progress}.`
            : `${entrants}.`}
        </Text>
        {ends ? <Text style={styles.footnote}>{ends}</Text> : null}
      </Pressable>
    );
  }

  const canJoin = group === 'open';
  const starts = group === 'upcoming' ? formatStarts(challenge.startsAt) : null;
  return (
    <Pressable
      onPress={() => onOpen(challenge)}
      style={({ pressed }) => [styles.card, pressed ? styles.pressed : null]}
      accessibilityRole="button"
      accessibilityLabel={`${challenge.title}, ${challenge.entrantsCount} entrants`}
    >
      <Text style={styles.title} numberOfLines={2}>{challenge.title}</Text>
      {challenge.description ? <Text style={styles.description} numberOfLines={2}>{challenge.description}</Text> : null}
      <View style={styles.footerRow}>
        <View style={styles.footerText}>
          <Text style={styles.detail}>{entrants}</Text>
          {starts || ends ? <Text style={styles.footnote}>{starts || ends}</Text> : null}
        </View>
        <Pressable
          style={({ pressed }) => [canJoin ? styles.joinButton : styles.viewButton, pressed ? styles.pressed : null]}
          onPress={(event) => {
            event.stopPropagation();
            if (canJoin) onJoin(challenge);
            else onOpen(challenge);
          }}
          disabled={joining}
          accessibilityRole="button"
          accessibilityLabel={`${canJoin ? 'Join' : 'View'} ${challenge.title}`}
        >
          {joining ? (
            <ActivityIndicator color={colors.onPrimary} size="small" />
          ) : (
            <Text style={canJoin ? styles.joinText : styles.viewText}>{canJoin ? 'Join' : 'View'}</Text>
          )}
        </Pressable>
      </View>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.xl,
    backgroundColor: colors.card,
    padding: 16,
    gap: 10,
  },
  cardQuiet: {
    backgroundColor: colors.surface,
  },
  pressed: {
    opacity: 0.86,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  title: {
    ...typography.h2,
    fontSize: 24,
    lineHeight: 27,
    flex: 1,
    minWidth: 0,
  },
  titleQuiet: {
    color: colors.textMuted,
  },
  description: {
    ...typography.caption,
  },
  standing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
  },
  rankBlock: {
    minWidth: 76,
  },
  rank: {
    fontFamily: fontFamily.displayNumber,
    fontWeight: '400',
    fontSize: 48,
    lineHeight: 50,
    color: colors.primary,
    fontVariant: ['tabular-nums'],
  },
  rankOf: {
    ...typography.caption,
    fontSize: 13,
    lineHeight: 17,
  },
  standingText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  total: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
    lineHeight: 21,
  },
  detail: {
    ...typography.caption,
    color: colors.text,
  },
  footnote: {
    ...typography.caption,
    fontSize: 13,
    lineHeight: 17,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  footerText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  joinButton: {
    minWidth: 84,
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  joinText: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
    color: colors.onPrimary,
  },
  viewButton: {
    minWidth: 84,
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewText: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
  },
});
