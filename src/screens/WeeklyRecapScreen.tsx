import React, { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import {
  ArrowLeft,
  Beer,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
} from 'lucide-react-native';
import { CachedImage } from '../components/CachedImage';
import { formatChallengeProgress, formatChallengeRank } from '../lib/challenges';
import { fetchWeeklyRecap, formatNightDay, formatWeekRange, isRecapEmpty, shiftWeek, WeeklyRecap } from '../lib/weeklyRecap';
import { PrintIn } from '../components/PrintIn';
import { Receipt, ReceiptHeading, ReceiptNote, ReceiptRow, ReceiptRule } from '../components/Receipt';
import { formatNightsInARow, formatWeeklyStreak } from '../lib/weeklyStreaks';
import { colors } from '../theme/colors';
import { radius } from '../theme/layout';
import { fontFamily, typography } from '../theme/typography';
import { usePwaParityInsets } from '../theme/usePwaParityInsets';

const plural = (count: number, singular: string, pluralForm = `${singular}s`) => (
  `${count} ${count === 1 ? singular : pluralForm}`
);

export const WeeklyRecapScreen = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { screenTopBarPaddingTop } = usePwaParityInsets();
  const routeWeek = typeof route?.params?.weekStart === 'string' ? route.params.weekStart : null;

  const [selectedWeek, setSelectedWeek] = useState<string | null>(routeWeek);
  const [recap, setRecap] = useState<WeeklyRecap | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      setLoading(true);
      setErrorMessage(null);
      fetchWeeklyRecap(selectedWeek)
        .then((next) => {
          if (!cancelled) setRecap(next);
        })
        .catch((error) => {
          console.error('Weekly recap error:', error);
          if (!cancelled) setErrorMessage('Couldn’t load your week.');
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
      return () => {
        cancelled = true;
      };
    }, [selectedWeek, reloadToken])
  );

  const goToWeek = useCallback((weeks: number) => {
    if (!recap?.weekStart) return;
    setSelectedWeek(shiftWeek(recap.weekStart, weeks));
  }, [recap?.weekStart]);

  const renderBody = () => {
    if (loading && !recap) {
      return <ActivityIndicator style={styles.loader} color={colors.primary} />;
    }

    if (errorMessage) {
      return (
        <View style={styles.centerState}>
          <Text style={styles.mutedText}>{errorMessage}</Text>
          <TouchableOpacity style={styles.primaryButton} onPress={() => setReloadToken((value) => value + 1)}>
            <RefreshCw color={colors.background} size={15} />
            <Text style={styles.primaryButtonText}>Retry</Text>
          </TouchableOpacity>
        </View>
      );
    }

    if (!recap) return null;

    if (isRecapEmpty(recap)) {
      return (
        <View style={styles.centerState}>
          <Beer color={colors.textMuted} size={30} />
          <Text style={styles.emptyTitle}>Quiet week</Text>
          <Text style={styles.mutedText}>Nobody you follow logged a night out this week.</Text>
          {recap.isCurrentWeek ? (
            <TouchableOpacity style={styles.primaryButton} onPress={() => navigation.navigate('MainTabs', { screen: 'Record' })}>
              <Beer color={colors.background} size={15} />
              <Text style={styles.primaryButtonText}>Log a night</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      );
    }

    return (
      <>
        <PrintIn printKey={recap.weekStart}>
        <Receipt>
          <ReceiptHeading
            title={recap.isCurrentWeek ? 'This week so far' : 'Your week'}
            trailing={formatWeekRange(recap.weekStart, recap.weekEnd)}
          />
          {recap.nights.length > 0 ? (
            <>
              <View style={styles.nightHeader}>
                <Text style={styles.nightHeaderText}>Night</Text>
                <Text style={styles.nightHeaderText}>Units</Text>
              </View>
              {recap.nights.map((night) => (
                <View
                  key={night.day}
                  style={styles.nightLine}
                  accessible
                  accessibilityLabel={`${formatNightDay(night.day)}, ${night.pubs.join(', ') || 'somewhere'}, ${night.units.toFixed(1)} units`}
                >
                  <View style={styles.nightText}>
                    <Text style={styles.nightDay}>{formatNightDay(night.day)}</Text>
                    <Text style={styles.nightPubs}>{night.pubs.join(', ') || 'Somewhere'}</Text>
                  </View>
                  <Text style={styles.nightUnits}>{night.units.toFixed(1)}</Text>
                </View>
              ))}
            </>
          ) : recap.nightsOut === 0 ? (
            <ReceiptNote text="No nights out for you this week." />
          ) : null}
          <ReceiptRule />
          <ReceiptRow label="Nights out" value={recap.nightsOut} />
          <ReceiptRow label="Drinks" value={recap.drinks} />
          <ReceiptRow label="Units" value={recap.units.toFixed(1)} />
          <ReceiptRule />
          <ReceiptRow label="Posts" value={recap.posts} />
          <ReceiptRow label="Seen by" value={recap.seenBy} />
          <ReceiptRow label="Cheers" value={recap.cheers} />
          <ReceiptRow label="Comments" value={recap.comments} />
          <ReceiptRow label="Pubs" value={recap.pubs} />
          {recap.topPub ? <ReceiptRow label="Top pub" value={recap.topPub} variant="text" /> : null}
          <ReceiptRule />
          <ReceiptRow
            label="Weekly streak"
            value={recap.weeklyStreak > 0 ? formatWeeklyStreak(recap.weeklyStreak) : 'Not yet'}
            variant="text"
          />
          {recap.bestRun >= 2 ? (
            <ReceiptRow label="Best run" value={formatNightsInARow(recap.bestRun)} variant="text" />
          ) : null}
          {recap.challenges.map((challenge) => (
            <TouchableOpacity
              key={challenge.slug}
              style={styles.challengeLine}
              onPress={() => navigation.navigate('ChallengeDetail', { challengeSlug: challenge.slug })}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel={`${challenge.title}, ${formatChallengeRank(challenge.rank)} of ${challenge.entrants}. Open the challenge`}
            >
              <ReceiptRow
                label={challenge.title}
                value={`${formatChallengeRank(challenge.rank)} of ${challenge.entrants}`}
                hint={formatChallengeProgress(challenge.progressValue, null, 'leaderboard', challenge.metricType)}
                variant="text"
              />
            </TouchableOpacity>
          ))}
        </Receipt>
        </PrintIn>

        {recap.mates.length > 0 ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Who was out</Text>
            {recap.mates.map((mate) => (
              <TouchableOpacity
                key={mate.userId}
                style={styles.mateRow}
                onPress={() => navigation.navigate('UserProfile', { userId: mate.userId })}
                activeOpacity={0.75}
              >
                <CachedImage
                  uri={mate.avatarUrl}
                  fallbackUri={`https://i.pravatar.cc/150?u=${mate.userId}`}
                  style={styles.mateAvatar}
                  recyclingKey={`recap-mate-${mate.userId}-${mate.avatarUrl || 'fallback'}`}
                  accessibilityLabel={`${mate.username || 'Someone'}'s avatar`}
                />
                <Text style={styles.listTitle} numberOfLines={1}>{mate.username || 'Someone'}</Text>
                <Text style={styles.listMeta}>{plural(mate.nightsOut, 'night')} out</Text>
              </TouchableOpacity>
            ))}
            {recap.matesOut > recap.mates.length ? (
              <Text style={styles.cardMeta}>+{recap.matesOut - recap.mates.length} more</Text>
            ) : null}
          </View>
        ) : null}
      </>
    );
  };

  return (
    <View style={styles.container}>
      <View style={[styles.topBar, { paddingTop: screenTopBarPaddingTop }]}>
        <TouchableOpacity
          style={styles.iconButton}
          onPress={() => navigation.goBack()}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <ArrowLeft color={colors.text} size={21} />
        </TouchableOpacity>
        <Text style={styles.screenTitle}>Your week</Text>
        <View style={styles.iconButtonPlaceholder} />
      </View>

      <View style={styles.weekPicker}>
        <TouchableOpacity
          style={styles.iconButton}
          onPress={() => goToWeek(-1)}
          disabled={!recap}
          accessibilityRole="button"
          accessibilityLabel="Previous week"
        >
          <ChevronLeft color={colors.text} size={20} />
        </TouchableOpacity>
        <Text style={styles.weekLabel}>
          {recap ? formatWeekRange(recap.weekStart, recap.weekEnd) : ' '}
        </Text>
        <TouchableOpacity
          style={[styles.iconButton, !recap || recap.isCurrentWeek ? styles.iconButtonDisabled : null]}
          onPress={() => goToWeek(1)}
          disabled={!recap || recap.isCurrentWeek}
          accessibilityRole="button"
          accessibilityLabel="Next week"
        >
          <ChevronRight color={colors.text} size={20} />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {renderBody()}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  challengeLine: {
    minHeight: 44,
    justifyContent: 'center',
  },
  nightHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  nightHeaderText: {
    color: colors.paperMuted,
    fontFamily: fontFamily.bodySemiBold,
    fontSize: 12,
    lineHeight: 16,
  },
  nightLine: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingVertical: 2,
  },
  nightText: {
    flex: 1,
    minWidth: 0,
  },
  nightDay: {
    color: colors.paperInk,
    fontFamily: fontFamily.bodySemiBold,
    fontSize: 15,
    lineHeight: 20,
  },
  nightPubs: {
    color: colors.paperMuted,
    fontFamily: fontFamily.body,
    fontSize: 13,
    lineHeight: 18,
  },
  nightUnits: {
    color: colors.paperInk,
    fontFamily: fontFamily.displayNumber,
    fontSize: 20,
    lineHeight: 22,
    fontVariant: ['tabular-nums'],
  },
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  topBar: {
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSoft,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  screenTitle: {
    ...typography.h3,
    fontSize: 18,
  },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  iconButtonDisabled: {
    opacity: 0.35,
  },
  iconButtonPlaceholder: {
    width: 44,
    height: 44,
  },
  weekPicker: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  weekLabel: {
    ...typography.body,
    color: colors.text,
    fontWeight: '800',
  },
  content: {
    paddingHorizontal: 16,
    paddingBottom: 32,
    gap: 12,
  },
  loader: {
    marginTop: 48,
  },
  centerState: {
    alignItems: 'center',
    gap: 12,
    paddingVertical: 48,
  },
  emptyTitle: {
    ...typography.h3,
  },
  mutedText: {
    ...typography.bodyMuted,
    textAlign: 'center',
  },
  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    minHeight: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },
  primaryButtonText: {
    color: colors.background,
    fontWeight: '800',
    fontSize: 14,
  },
  card: {
    padding: 14,
    gap: 8,
    borderRadius: radius.xl,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  cardTitle: {
    ...typography.body,
    color: colors.text,
    fontWeight: '800',
  },
  cardMeta: {
    ...typography.caption,
  },
  listTitle: {
    ...typography.body,
    color: colors.text,
    flexShrink: 1,
  },
  listMeta: {
    ...typography.caption,
  },
  mateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 4,
  },
  mateAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
  },
});
