import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Platform, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { ArrowLeft, Check, Trophy, Users, X } from 'lucide-react-native';

import { CachedImage } from '../components/CachedImage';
import {
  CHALLENGE_LEADERBOARD_SCOPE,
  CHALLENGE_STATUS,
  CHALLENGE_TYPE,
  ChallengeDetail,
  ChallengeLeaderboardEntry,
  ChallengeLeaderboardScope,
  ChallengeStanding,
  formatChallengeProgress,
  formatChallengeRank,
  formatNightsOut,
  getChallengeMetricTitle,
  getChallengePreJoinCopy,
  getLeaderboardEntryMeta,
} from '../lib/challenges';
import { fetchChallengeDetail, fetchChallengeStandings, joinChallenge } from '../lib/challengesApi';
import { getCurrentUserId } from '../lib/authSession';
import { MovementChip } from '../components/compete/MovementChip';
import { TapHandle } from '../components/compete/TapHandle';
import { colors } from '../theme/colors';
import { radius, shadows, spacing } from '../theme/layout';
import { usePwaParityInsets } from '../theme/usePwaParityInsets';
import { fontFamily, typography } from '../theme/typography';

type ChallengeDetailRouteParams = {
  challengeSlug?: string;
};

const CHALLENGE_AUTO_REFRESH_INTERVAL_MS = 20000;
const CHALLENGE_LEADERBOARD_SCOPES: { key: ChallengeLeaderboardScope; label: string }[] = [
  { key: CHALLENGE_LEADERBOARD_SCOPE.LOCAL, label: 'Local' },
  { key: CHALLENGE_LEADERBOARD_SCOPE.GLOBAL, label: 'Global' },
];

type LoadChallengeOptions = {
  silent?: boolean;
  skipIfInFlight?: boolean;
};

export const ChallengeDetailScreen = ({ navigation, route }: any) => {
  const { screenTopBarPaddingTop } = usePwaParityInsets();
  const { challengeSlug } = (route?.params || {}) as ChallengeDetailRouteParams;
  const [challenge, setChallenge] = useState<ChallengeDetail | null>(null);
  const [leaderboardScope, setLeaderboardScope] = useState<ChallengeLeaderboardScope>(CHALLENGE_LEADERBOARD_SCOPE.LOCAL);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [joining, setJoining] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [standings, setStandings] = useState<Map<string, ChallengeStanding>>(() => new Map());
  const requestIdRef = useRef(0);
  const hasLoadedOnce = useRef(false);
  const challengeRef = useRef<ChallengeDetail | null>(null);
  const requestInFlightRef = useRef(false);

  const activeLeaderboard = challenge?.leaderboards[leaderboardScope] || null;
  const standing = challenge ? standings.get(challenge.id) || null : null;
  const isLeaderboard = challenge?.challengeType === CHALLENGE_TYPE.LEADERBOARD;

  useEffect(() => {
    let cancelled = false;
    getCurrentUserId().then((userId) => {
      if (!cancelled) setCurrentUserId(userId);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Movement since Monday and your nights out. Optional detail: an empty map
  // when unavailable, and not part of the 20-second leaderboard poll.
  const loadStandings = useCallback(async () => {
    setStandings(await fetchChallengeStandings());
  }, []);

  useEffect(() => {
    setLeaderboardScope(CHALLENGE_LEADERBOARD_SCOPE.LOCAL);
  }, [challengeSlug]);

  const loadChallenge = useCallback(async (options: LoadChallengeOptions = {}) => {
    if (options.skipIfInFlight && requestInFlightRef.current) {
      return;
    }

    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;

    if (!challengeSlug) {
      challengeRef.current = null;
      setChallenge(null);
      setErrorMessage('This challenge is missing its route.');
      setLoading(false);
      setRefreshing(false);
      return;
    }

    requestInFlightRef.current = true;

    try {
      if (!hasLoadedOnce.current && !options.silent) {
        setLoading(true);
      }
      if (!options.silent) {
        setErrorMessage(null);
      }
      const detail = await fetchChallengeDetail(challengeSlug);
      if (requestId !== requestIdRef.current) return;
      challengeRef.current = detail;
      setChallenge(detail);
      setErrorMessage(null);
    } catch (error) {
      console.error('Challenge detail fetch error:', error);
      if (requestId === requestIdRef.current && !options.silent) {
        setErrorMessage(error instanceof Error ? error.message : 'Could not load challenge.');
      }
    } finally {
      if (requestId === requestIdRef.current) {
        requestInFlightRef.current = false;
        hasLoadedOnce.current = true;
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [challengeSlug]);

  useFocusEffect(
    useCallback(() => {
      loadChallenge();
      loadStandings();

      const refreshInterval = setInterval(() => {
        const currentChallenge = challengeRef.current;
        if (
          currentChallenge?.challengeType === CHALLENGE_TYPE.LEADERBOARD
          && currentChallenge.status === CHALLENGE_STATUS.ACTIVE
        ) {
          loadChallenge({ silent: true, skipIfInFlight: true });
        }
      }, CHALLENGE_AUTO_REFRESH_INTERVAL_MS);

      return () => {
        requestIdRef.current += 1;
        requestInFlightRef.current = false;
        clearInterval(refreshInterval);
      };
    }, [loadChallenge, loadStandings])
  );

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    loadChallenge();
    loadStandings();
  }, [loadChallenge, loadStandings]);

  const handleJoin = useCallback(async () => {
    if (!challenge || joining || challenge.joined || !challenge.joinOpen) return;

    try {
      setJoining(true);
      setErrorMessage(null);
      await joinChallenge(challenge.id);
      await loadChallenge();
    } catch (error) {
      console.error('Join challenge error:', error);
      setErrorMessage(error instanceof Error ? error.message : 'Could not join challenge.');
    } finally {
      setJoining(false);
    }
  }, [challenge, joining, loadChallenge]);

  // One line of the tab sheet: rank, mate, nights out, total. First place gets
  // the brass tap handle; your own line is highlighted.
  const renderLeader = useCallback(({ item }: { item: ChallengeLeaderboardEntry }) => {
    const name = item.username || 'Beer Lover';
    const isYou = Boolean(currentUserId) && item.userId === currentUserId;
    const meta = getLeaderboardEntryMeta(item, challenge || { challengeType: 'target' });
    const progress = formatChallengeProgress(item.progressValue, challenge?.targetValue, challenge?.challengeType, challenge?.metricType);
    const total = challenge?.challengeType === CHALLENGE_TYPE.LEADERBOARD ? item.progressValue.toFixed(1) : progress;

    return (
      <View
        style={[styles.sheetRow, isYou ? styles.sheetRowYou : null]}
        accessible
        accessibilityLabel={`${formatChallengeRank(item.rank)}, ${name}${isYou ? ', you' : ''}, ${meta}, ${progress}`}
      >
        <View style={styles.rankCell}>
          {item.rank === 1 ? <TapHandle size={14} /> : null}
          <Text style={[styles.rankText, item.rank === 1 ? styles.rankTextFirst : null]}>{item.rank}</Text>
        </View>
        <View style={styles.nameCell}>
          <CachedImage
            uri={item.avatarUrl}
            fallbackUri={`https://i.pravatar.cc/150?u=${item.userId}`}
            style={styles.avatar}
            recyclingKey={`challenge-${item.userId}-${item.avatarUrl || 'fallback'}`}
            accessibilityLabel={`${name} avatar`}
          />
          <Text style={[styles.leaderName, isYou ? styles.leaderNameYou : null]} numberOfLines={1}>{name}</Text>
          {isYou ? <Text style={styles.youTag}>You</Text> : null}
        </View>
        <Text style={styles.nightsCell}>
          {typeof item.nightsOut === 'number' ? item.nightsOut : '-'}
        </Text>
        <Text style={[styles.totalCell, challenge?.challengeType === CHALLENGE_TYPE.LEADERBOARD ? null : styles.totalCellWide]} numberOfLines={1}>
          {total}
        </Text>
      </View>
    );
  }, [challenge, currentUserId]);

  const renderSheetFooter = useCallback(() => (
    activeLeaderboard?.entries.length ? <View style={styles.sheetFooter} /> : null
  ), [activeLeaderboard]);

  const renderHeader = useCallback(() => (
    <View style={styles.headerBlock}>
      <View style={[styles.topBar, { paddingTop: screenTopBarPaddingTop }]}>
        <Pressable
          style={({ pressed }) => [styles.backButton, pressed ? styles.pressed : null]}
          onPress={() => navigation.goBack()}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <ArrowLeft color={colors.text} size={21} />
        </Pressable>
        <Text style={styles.screenTitle} numberOfLines={1}>Challenges</Text>
        <View style={styles.backButtonPlaceholder} />
      </View>

      {challenge ? (
        <>
          <View style={styles.hero}>
            <View style={styles.heroIcon}>
              <Trophy color={colors.background} size={22} />
            </View>
            <View style={styles.heroCopy}>
              <Text style={styles.title}>{challenge.title}</Text>
              <Text style={styles.description}>{challenge.description}</Text>
            </View>
          </View>

          {challenge.joined ? (
            <View style={styles.standingBlock}>
              <View style={styles.standingRankBlock}>
                <Text style={styles.standingRank}>{formatChallengeRank(activeLeaderboard?.currentUserRank)}</Text>
                <Text style={styles.standingOf}>
                  of {activeLeaderboard?.entrantsCount ?? 0} {leaderboardScope === CHALLENGE_LEADERBOARD_SCOPE.LOCAL ? 'mates' : 'in total'}
                </Text>
              </View>
              <View style={styles.standingText}>
                <Text style={styles.standingLabel}>{challenge.challengeType === 'leaderboard' ? 'Your total' : 'Your progress'}</Text>
                <Text style={styles.standingTotal}>
                  {formatChallengeProgress(challenge.currentUserProgress, challenge.targetValue, challenge.challengeType, challenge.metricType)}
                </Text>
                {standing ? <Text style={styles.standingNights}>{formatNightsOut(standing.nightsOut)}</Text> : null}
                {leaderboardScope === CHALLENGE_LEADERBOARD_SCOPE.LOCAL ? <MovementChip movement={standing?.rankMovement} /> : null}
              </View>
            </View>
          ) : challenge.joinOpen ? (
            <View style={styles.preJoinSummary}>
              <View style={styles.summaryPill}>
                <Text style={styles.summaryLabel}>Entered</Text>
                <Text style={styles.summaryValue}>{activeLeaderboard?.entrantsCount ?? 0}</Text>
              </View>
              <Text style={styles.preJoinText}>
                {getChallengePreJoinCopy(challenge)}
              </Text>
            </View>
          ) : (
            <View style={styles.summaryPill}>
              <Text style={styles.summaryLabel}>Entered</Text>
              <Text style={styles.summaryValue}>{activeLeaderboard?.entrantsCount ?? 0}</Text>
            </View>
          )}

          {challenge.joined ? (
            <View style={styles.joinedBadge}>
              <Check color={colors.primary} size={15} />
              <Text style={styles.joinedText}>Joined</Text>
            </View>
          ) : challenge.joinOpen ? (
            <Pressable
              style={({ pressed }) => [styles.joinButtonCompact, pressed ? styles.pressed : null]}
              onPress={handleJoin}
              disabled={joining}
              accessibilityRole="button"
              accessibilityLabel="Join challenge"
            >
              <Text style={styles.joinButtonText}>{joining ? 'Joining...' : 'Join'}</Text>
            </Pressable>
          ) : (
            <View style={styles.closedBadge}>
              <X color={colors.textMuted} size={15} />
              <Text style={styles.closedText}>Closed</Text>
            </View>
          )}

          <View style={styles.leaderboardScopeControl}>
            {CHALLENGE_LEADERBOARD_SCOPES.map((scope) => {
              const selected = leaderboardScope === scope.key;
              return (
                <Pressable
                  key={scope.key}
                  style={[styles.leaderboardScopeButton, selected ? styles.leaderboardScopeButtonActive : null]}
                  onPress={() => setLeaderboardScope(scope.key)}
                  accessibilityRole="button"
                  accessibilityLabel={`Show ${scope.label.toLowerCase()} leaderboard`}
                  accessibilityState={{ selected }}
                >
                  <Text style={[styles.leaderboardScopeText, selected ? styles.leaderboardScopeTextActive : null]}>
                    {scope.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.leaderboardHeading}>
            <Users color={colors.primary} size={18} />
            <Text style={styles.leaderboardTitle}>Leaderboard</Text>
          </View>
          {activeLeaderboard?.entries.length ? (
            <View style={styles.sheetHeader}>
              <Text style={[styles.sheetHeaderText, styles.rankCellHeader]}>#</Text>
              <Text style={[styles.sheetHeaderText, styles.nameCellHeader]}>Mate</Text>
              <Text style={[styles.sheetHeaderText, styles.nightsColumn]}>Nights</Text>
              <Text style={[styles.sheetHeaderText, styles.totalColumn, isLeaderboard ? null : styles.totalColumnWide]}>
                {isLeaderboard ? getChallengeMetricTitle(challenge.metricType) : 'Progress'}
              </Text>
            </View>
          ) : null}
        </>
      ) : null}

      {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}
    </View>
  ), [activeLeaderboard, challenge, errorMessage, handleJoin, isLeaderboard, joining, leaderboardScope, navigation, standing]);

  const emptyTitle = errorMessage
    ? 'Could not load leaderboard'
    : leaderboardScope === CHALLENGE_LEADERBOARD_SCOPE.LOCAL
      ? 'No local entrants yet'
      : 'No entrants yet';
  const emptyText = errorMessage
    || (
      leaderboardScope === CHALLENGE_LEADERBOARD_SCOPE.LOCAL
        ? 'Mutual followers who join this challenge will appear here.'
        : 'Joined users will appear here.'
    );

  if (loading && !refreshing) {
    return (
      <View style={styles.loader}>
        <ActivityIndicator color={colors.primary} size="large" />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <FlatList
        data={activeLeaderboard?.entries || []}
        keyExtractor={(item) => item.userId}
        renderItem={renderLeader}
        initialNumToRender={10}
        maxToRenderPerBatch={10}
        windowSize={5}
        removeClippedSubviews={Platform.OS !== 'web'}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={[styles.content, !activeLeaderboard?.entries.length ? styles.emptyContent : null]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
        ListHeaderComponent={renderHeader}
        ListFooterComponent={renderSheetFooter}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Text style={styles.emptyTitle}>{emptyTitle}</Text>
            <Text style={styles.emptyText}>{emptyText}</Text>
          </View>
        }
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  loader: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
  content: {
    paddingTop: 0,
    paddingHorizontal: 16,
    paddingBottom: 110,
    backgroundColor: colors.background,
  },
  emptyContent: {
    flexGrow: 1,
  },
  headerBlock: {
    gap: spacing.md,
    marginBottom: 4,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  backButtonPlaceholder: {
    width: 44,
    height: 44,
  },
  screenTitle: {
    ...typography.h3,
    color: colors.text,
    flex: 1,
    textAlign: 'center',
  },
  hero: {
    flexDirection: 'row',
    gap: 12,
  },
  heroIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  heroCopy: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  title: {
    ...typography.h1,
    color: colors.text,
  },
  description: {
    ...typography.bodyMuted,
  },
  summaryPill: {
    flex: 1,
    minHeight: 58,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    padding: 10,
  },
  preJoinSummary: {
    gap: 8,
  },
  preJoinText: {
    ...typography.caption,
    color: colors.textMuted,
  },
  summaryLabel: {
    ...typography.tiny,
    color: colors.textMuted,
  },
  summaryValue: {
    ...typography.h3,
    color: colors.primary,
    marginTop: 3,
    fontVariant: ['tabular-nums'],
  },
  joinButtonCompact: {
    alignSelf: 'flex-start',
    minHeight: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  joinButtonText: {
    ...typography.caption,
    color: colors.background,
    fontWeight: '800',
  },
  joinedBadge: {
    alignSelf: 'flex-start',
    minHeight: 30,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  joinedText: {
    ...typography.tiny,
    color: colors.primary,
    fontWeight: '800',
  },
  closedBadge: {
    alignSelf: 'flex-start',
    minHeight: 30,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  closedText: {
    ...typography.tiny,
    color: colors.textMuted,
    fontWeight: '800',
  },
  leaderboardScopeControl: {
    minHeight: 50,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    padding: 3,
    flexDirection: 'row',
  },
  leaderboardScopeButton: {
    flex: 1,
    minHeight: 44,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  leaderboardScopeButtonActive: {
    backgroundColor: colors.primarySoft,
  },
  leaderboardScopeText: {
    ...typography.caption,
    color: colors.textMuted,
    fontWeight: '800',
  },
  leaderboardScopeTextActive: {
    color: colors.primary,
  },
  standingBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
    padding: 16,
    borderRadius: radius.xl,
    backgroundColor: colors.card,
  },
  standingRankBlock: {
    minWidth: 80,
  },
  standingRank: {
    fontFamily: fontFamily.displayNumber,
    fontWeight: '400',
    fontSize: 52,
    lineHeight: 54,
    color: colors.primary,
    fontVariant: ['tabular-nums'],
  },
  standingOf: {
    ...typography.caption,
    fontSize: 13,
  },
  standingText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  standingLabel: {
    ...typography.caption,
    fontSize: 13,
  },
  standingTotal: {
    ...typography.h2,
    fontSize: 24,
    lineHeight: 28,
  },
  standingNights: {
    ...typography.caption,
    color: colors.text,
  },
  leaderboardHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  leaderboardTitle: {
    ...typography.h2,
    fontSize: 22,
    lineHeight: 26,
  },
  errorText: {
    ...typography.caption,
    color: colors.danger,
  },
  // The leaderboard is one table: a header row, the lines, a rounded foot.
  sheetHeader: {
    marginTop: 4,
    minHeight: 40,
    paddingHorizontal: 12,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    backgroundColor: colors.card,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSoft,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  sheetHeaderText: {
    ...typography.caption,
    fontFamily: fontFamily.bodySemiBold,
    fontSize: 13,
    color: colors.textMuted,
  },
  sheetRow: {
    minHeight: 56,
    paddingHorizontal: 12,
    backgroundColor: colors.card,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSoft,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  sheetRowYou: {
    backgroundColor: colors.primarySoft,
  },
  sheetFooter: {
    height: 14,
    borderBottomLeftRadius: radius.xl,
    borderBottomRightRadius: radius.xl,
    backgroundColor: colors.card,
    marginBottom: 16,
  },
  rankCell: {
    width: 34,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  rankCellHeader: {
    width: 34,
    textAlign: 'center',
  },
  // Header cells share the data columns' widths but keep the header type.
  nightsColumn: {
    width: 52,
    textAlign: 'right',
  },
  totalColumn: {
    width: 64,
    textAlign: 'right',
  },
  totalColumnWide: {
    width: 96,
  },
  nameCell: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  nameCellHeader: {
    flex: 1,
  },
  nightsCell: {
    width: 52,
    textAlign: 'right',
    ...typography.body,
    fontVariant: ['tabular-nums'],
  },
  totalCell: {
    width: 64,
    textAlign: 'right',
    fontFamily: fontFamily.displayNumber,
    fontWeight: '400',
    fontSize: 20,
    lineHeight: 24,
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  totalCellWide: {
    width: 96,
    fontSize: 16,
  },
  youTag: {
    ...typography.caption,
    fontFamily: fontFamily.bodySemiBold,
    fontSize: 12,
    lineHeight: 16,
    color: colors.primary,
  },
  rankText: {
    fontFamily: fontFamily.displayNumber,
    fontWeight: '400',
    fontSize: 20,
    lineHeight: 22,
    color: colors.textMuted,
    fontVariant: ['tabular-nums'],
  },
  rankTextFirst: {
    color: colors.primary,
  },
  avatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.surface,
  },
  leaderName: {
    ...typography.body,
    flexShrink: 1,
  },
  leaderNameYou: {
    fontFamily: fontFamily.bodySemiBold,
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 36,
    paddingHorizontal: 28,
    gap: 8,
  },
  emptyTitle: {
    ...typography.h3,
    textAlign: 'center',
  },
  emptyText: {
    ...typography.bodyMuted,
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.78,
    transform: [{ scale: 0.995 }],
  },
});
