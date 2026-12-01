import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { ArrowLeft, Eye } from 'lucide-react-native';

import { CachedImage } from '../components/CachedImage';
import { EmptyState } from '../components/EmptyState';
import { PrintIn } from '../components/PrintIn';
import { TapHandle } from '../components/compete/TapHandle';
import { getCurrentUserId } from '../lib/authSession';
import { confirmDestructive, showAlert } from '../lib/dialogs';
import { hapticSuccess } from '../lib/haptics';
import {
  cancelMateChallenge,
  fetchMateChallenge,
  leaveMateChallenge,
  rematchMateChallenge,
  respondToMateChallenge,
} from '../lib/mateChallengesApi';
import {
  describeChallengeWindow,
  describeGap,
  formatUnits,
  getMateChallengePhase,
  getMemberStanding,
  getViewerRole,
  MateChallengeDetail,
  MateChallengeMember,
  MateChallengePhase,
} from '../lib/mateChallenges';
import { formatPlace } from '../../supabase/functions/_shared/mateChallengeCopy';
import { colors } from '../theme/colors';
import { radius, spacing } from '../theme/layout';
import { usePwaParityInsets } from '../theme/usePwaParityInsets';
import { fontFamily, typography } from '../theme/typography';

const LIVE_REFRESH_MS = 60000;

type ActionVariant = 'primary' | 'quiet' | 'danger';

// One mate challenge: the standings as a tab sheet while it runs, the final
// receipt with the Winner stamp once it is over, and the actions that fit who
// you are. Watchers only watch.
export const MateChallengeScreen = ({ navigation, route }: any) => {
  const challengeId: string | undefined = route?.params?.challengeId;
  const { screenTopBarPaddingTop } = usePwaParityInsets();
  const [challenge, setChallenge] = useState<MateChallengeDetail | null>(null);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const requestIdRef = useRef(0);
  const phaseRef = useRef<MateChallengePhase | null>(null);

  const load = useCallback(async () => {
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    try {
      if (!challengeId) throw new Error('This challenge is private.');
      const [userId, detail] = await Promise.all([getCurrentUserId(), fetchMateChallenge(challengeId)]);
      if (requestId !== requestIdRef.current) return;
      const loadedAt = new Date();
      setCurrentUserId(userId);
      setChallenge(detail);
      setNow(loadedAt);
      setErrorMessage(null);
      phaseRef.current = getMateChallengePhase(detail, loadedAt);
    } catch (error) {
      if (requestId !== requestIdRef.current) return;
      setErrorMessage(error instanceof Error ? error.message : 'Could not load the challenge.');
    } finally {
      if (requestId === requestIdRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [challengeId]);

  // Standings move as people add drinks, so refresh while it runs.
  useFocusEffect(
    useCallback(() => {
      load();
      const timer = setInterval(() => {
        if (phaseRef.current === 'live' || phaseRef.current === 'upcoming') load();
      }, LIVE_REFRESH_MS);
      return () => clearInterval(timer);
    }, [load])
  );

  const goBack = useCallback(() => {
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.navigate('MainTabs', { screen: 'Legends' });
  }, [navigation]);

  const runAction = useCallback(async (key: string, action: () => Promise<void>) => {
    setBusyAction(key);
    try {
      await action();
      hapticSuccess();
      return true;
    } catch (error) {
      showAlert('That did not work', error instanceof Error ? error.message : 'Please try again.');
      return false;
    } finally {
      setBusyAction(null);
    }
  }, []);

  if (loading) {
    return (
      <View style={styles.loader}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  const topBar = (
    <View style={[styles.topBar, { paddingTop: screenTopBarPaddingTop }]}>
      <Pressable
        style={({ pressed }) => [styles.backButton, pressed ? styles.pressed : null]}
        onPress={goBack}
        accessibilityRole="button"
        accessibilityLabel="Go back"
      >
        <ArrowLeft color={colors.text} size={21} />
      </Pressable>
      <Text style={styles.screenTitle} numberOfLines={1}>Mate challenge</Text>
      <View style={styles.backButton} />
    </View>
  );

  if (!challenge) {
    const isPrivate = /private/i.test(errorMessage || '');
    return (
      <View style={styles.container}>
        {topBar}
        <EmptyState
          title={isPrivate ? 'This challenge is private' : 'Could not load the challenge'}
          text={isPrivate ? 'Only the people in it can see it.' : errorMessage || 'Please try again.'}
          actions={isPrivate
            ? [{ label: 'Back', onPress: goBack, primary: true }]
            : [{ label: 'Try again', onPress: () => { setLoading(true); load(); }, primary: true }]}
        />
      </View>
    );
  }

  const phase = getMateChallengePhase(challenge, now);
  const role = getViewerRole(challenge, currentUserId);
  const running = phase === 'live' || phase === 'upcoming';
  const standing = getMemberStanding(challenge.members, currentUserId);
  const players = challenge.members.filter((member) => member.status === 'in');
  const invited = challenge.members.filter((member) => member.status === 'invited');
  const creatorName = challenge.members.find((member) => member.userId === challenge.createdBy)?.username || 'the creator';

  const respond = async (response: 'in' | 'declined') => {
    if (await runAction(response, () => respondToMateChallenge(challenge.id, response))) load();
  };
  const leave = () => confirmDestructive(
    'Leave this challenge?',
    'You drop out of the standings. Only the person who made it can invite you back.',
    'Leave',
    async () => { if (await runAction('leave', () => leaveMateChallenge(challenge.id))) load(); }
  );
  const callOff = () => confirmDestructive(
    'Call off this challenge?',
    'Everyone who is in gets told. This cannot be undone.',
    'Call it off',
    async () => { if (await runAction('cancel', () => cancelMateChallenge(challenge.id))) load(); }
  );
  const rematch = async () => {
    let nextId = '';
    if (await runAction('rematch', async () => { nextId = await rematchMateChallenge(challenge.id); })) {
      navigation.replace('MateChallenge', { challengeId: nextId });
    }
  };

  const actionButton = (key: string, label: string, onPress: () => void, variant: ActionVariant, accessibilityLabel = label) => (
    <Pressable
      key={key}
      style={({ pressed }) => [
        styles.action,
        variant === 'primary' ? styles.actionPrimary : variant === 'danger' ? styles.actionDanger : styles.actionQuiet,
        pressed ? styles.pressed : null,
      ]}
      onPress={onPress}
      disabled={busyAction !== null}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: busyAction !== null }}
    >
      {busyAction === key ? (
        <ActivityIndicator size="small" color={variant === 'primary' ? colors.onPrimary : colors.text} />
      ) : (
        <Text style={[styles.actionText, variant === 'primary' ? styles.actionTextPrimary : null]}>{label}</Text>
      )}
    </Pressable>
  );

  const actions = (() => {
    if (running && role === 'invitee') {
      return [
        actionButton('in', 'Game on', () => respond('in'), 'primary'),
        actionButton('declined', 'Not tonight', () => respond('declined'), 'quiet'),
      ];
    }
    if (running && role === 'creator') {
      return [
        actionButton('invite', 'Invite more', () => navigation.navigate('NewMateChallenge', { challengeId: challenge.id }), 'primary'),
        actionButton('cancel', 'Call it off', callOff, 'danger', 'Cancel challenge'),
      ];
    }
    if (running && role === 'member') return [actionButton('leave', 'Leave', leave, 'quiet')];
    if (phase === 'finished' && (role === 'creator' || role === 'member')) return [actionButton('rematch', 'Rematch', rematch, 'primary')];
    return [];
  })();

  const renderSheetRow = (member: MateChallengeMember) => {
    const name = member.username || 'A mate';
    const isYou = member.userId === currentUserId;
    const isInvited = member.status === 'invited';
    const first = !isInvited && member.rank === 1;
    return (
      <View
        key={member.userId}
        style={[styles.sheetRow, isYou ? styles.sheetRowYou : null]}
        accessible
        accessibilityLabel={isInvited
          ? `${name}, invited`
          : `${formatPlace(member.rank ?? 0)}, ${name}${isYou ? ', you' : ''}, ${formatUnits(member.units)}`}
      >
        <View style={styles.rankColumn}>
          {first ? <TapHandle size={14} /> : null}
          <Text style={[styles.rankText, first ? styles.rankTextFirst : null]}>{isInvited ? '' : member.rank}</Text>
        </View>
        <View style={styles.nameColumn}>
          <CachedImage
            uri={member.avatarUrl}
            fallbackUri={`https://i.pravatar.cc/150?u=${member.userId}`}
            style={[styles.avatar, isInvited ? styles.avatarInvited : null]}
            recyclingKey={`mate-challenge-${member.userId}-${member.avatarUrl || 'fallback'}`}
            accessibilityLabel={`${name} avatar`}
          />
          <Text style={[styles.name, isInvited ? styles.nameInvited : null]} numberOfLines={1}>{name}</Text>
          {isYou ? <Text style={styles.youTag}>You</Text> : null}
        </View>
        <Text style={[styles.unitsColumn, isInvited ? styles.invitedText : styles.unitsText]}>
          {isInvited ? 'Invited' : (member.units ?? 0).toFixed(1)}
        </Text>
      </View>
    );
  };

  const renderReceiptRow = (member: MateChallengeMember, index: number, list: MateChallengeMember[]) => {
    const name = member.username || 'A mate';
    const winner = member.rank === 1;
    const isYou = member.userId === currentUserId;
    const lastWinner = winner && list[index + 1]?.rank !== 1;
    return (
      <React.Fragment key={member.userId}>
        <View
          style={styles.receiptRow}
          accessible
          accessibilityLabel={`${formatPlace(member.rank ?? index + 1)}, ${name}${isYou ? ', you' : ''}, ${formatUnits(member.units)}${winner ? ', winner' : ''}`}
        >
          <Text style={styles.receiptRank}>{formatPlace(member.rank ?? index + 1)}</Text>
          <Text style={[styles.receiptName, isYou ? styles.receiptNameYou : null]} numberOfLines={1}>{name}</Text>
          {winner ? (
            <View style={styles.winnerStamp}>
              <Text style={styles.winnerStampText}>Winner</Text>
            </View>
          ) : null}
          <Text style={styles.receiptUnits}>{(member.units ?? 0).toFixed(1)}</Text>
        </View>
        {lastWinner && challenge.stakes ? <Text style={styles.receiptStakes}>{challenge.stakes}</Text> : null}
      </React.Fragment>
    );
  };

  return (
    <View style={styles.container}>
      {topBar}
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={(
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => { setRefreshing(true); load(); }}
            tintColor={colors.primary}
          />
        )}
      >
        <View style={styles.hero}>
          <Text style={styles.title} accessibilityRole="header">{challenge.title}</Text>
          <Text style={styles.window}>{describeChallengeWindow(challenge, now)}</Text>
          {challenge.stakes ? (
            <View style={styles.stakes}>
              <Text style={styles.stakesLabel}>Stakes</Text>
              <Text style={styles.stakesText}>{challenge.stakes}</Text>
            </View>
          ) : null}
        </View>

        {standing && standing.myRank && (phase === 'live' || phase === 'finished') ? (
          <View style={styles.standing}>
            <Text style={styles.standingPlace}>{formatPlace(standing.myRank)}</Text>
            <View style={styles.standingText}>
              <Text style={styles.standingUnits}>{formatUnits(standing.myUnits)}</Text>
              <Text style={styles.standingGap}>{describeGap(standing)}</Text>
            </View>
          </View>
        ) : null}

        {actions.length > 0 ? <View style={styles.actions}>{actions}</View> : null}

        {role === 'watcher' && phase !== 'cancelled' ? (
          <View style={styles.watchNote}>
            <Eye color={colors.textMuted} size={18} />
            <Text style={styles.watchText}>You're watching. Only {creatorName} can invite people.</Text>
          </View>
        ) : null}

        {phase === 'finished' ? (
          <PrintIn printKey={challenge.id}>
            <View style={styles.receipt}>
              <Text style={styles.receiptTitle}>Final standings</Text>
              {players.map(renderReceiptRow)}
            </View>
          </PrintIn>
        ) : (
          <View style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <Text style={[styles.sheetHeaderText, styles.rankColumn]}>#</Text>
              <Text style={[styles.sheetHeaderText, styles.nameColumn]}>Mate</Text>
              <Text style={[styles.sheetHeaderText, styles.unitsColumn]}>Units</Text>
            </View>
            {players.map(renderSheetRow)}
            {invited.map(renderSheetRow)}
          </View>
        )}
      </ScrollView>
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
  pressed: {
    opacity: 0.86,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingBottom: 8,
  },
  backButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 22,
  },
  screenTitle: {
    ...typography.h3,
    flex: 1,
    textAlign: 'center',
  },
  content: {
    paddingHorizontal: 16,
    paddingBottom: 48,
    gap: spacing.lg,
  },
  hero: {
    gap: 6,
  },
  title: {
    ...typography.h1,
  },
  window: {
    ...typography.bodyMuted,
  },
  stakes: {
    marginTop: 6,
    alignSelf: 'flex-start',
    borderRadius: radius.md,
    backgroundColor: colors.paper,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 2,
  },
  stakesLabel: {
    ...typography.tiny,
    color: colors.paperMuted,
  },
  stakesText: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
    color: colors.paperInk,
  },
  standing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
    borderRadius: radius.xl,
    backgroundColor: colors.card,
    padding: 16,
  },
  standingPlace: {
    fontFamily: fontFamily.displayNumber,
    fontWeight: '400',
    fontSize: 48,
    lineHeight: 50,
    color: colors.primary,
    fontVariant: ['tabular-nums'],
    minWidth: 76,
  },
  standingText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  standingUnits: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
  },
  standingGap: {
    ...typography.caption,
    color: colors.text,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  action: {
    minHeight: 44,
    paddingHorizontal: 20,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionPrimary: {
    backgroundColor: colors.primary,
  },
  actionQuiet: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  actionDanger: {
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: colors.danger,
  },
  actionText: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
    color: colors.text,
  },
  actionTextPrimary: {
    color: colors.onPrimary,
  },
  watchNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    padding: 12,
  },
  watchText: {
    ...typography.caption,
    flex: 1,
  },
  sheet: {
    borderRadius: radius.xl,
    backgroundColor: colors.card,
    paddingVertical: 6,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSoft,
  },
  sheetHeaderText: {
    ...typography.caption,
    fontSize: 13,
  },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    paddingHorizontal: 14,
  },
  sheetRowYou: {
    backgroundColor: colors.primarySoft,
  },
  rankColumn: {
    width: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  rankText: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
    fontVariant: ['tabular-nums'],
  },
  rankTextFirst: {
    color: colors.primary,
  },
  nameColumn: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  avatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
  },
  avatarInvited: {
    opacity: 0.5,
  },
  name: {
    ...typography.body,
    flexShrink: 1,
  },
  nameInvited: {
    color: colors.textMuted,
  },
  youTag: {
    ...typography.tiny,
    color: colors.primary,
  },
  unitsColumn: {
    width: 64,
    textAlign: 'right',
  },
  unitsText: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
    fontVariant: ['tabular-nums'],
  },
  invitedText: {
    ...typography.caption,
  },
  receipt: {
    borderRadius: radius.md,
    backgroundColor: colors.paper,
    paddingHorizontal: 18,
    paddingVertical: 16,
    gap: 10,
  },
  receiptTitle: {
    ...typography.h3,
    color: colors.paperInk,
  },
  receiptRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 36,
  },
  receiptRank: {
    ...typography.body,
    fontFamily: fontFamily.bodyBold,
    color: colors.paperInk,
    width: 44,
  },
  receiptName: {
    ...typography.body,
    color: colors.paperInk,
    flexShrink: 1,
  },
  receiptNameYou: {
    fontFamily: fontFamily.bodyBold,
  },
  receiptUnits: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
    color: colors.paperInk,
    marginLeft: 'auto',
    fontVariant: ['tabular-nums'],
  },
  winnerStamp: {
    borderWidth: 2,
    borderColor: colors.primaryDark,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 1,
    transform: [{ rotate: '-4deg' }],
  },
  winnerStampText: {
    ...typography.tiny,
    fontFamily: fontFamily.bodyBold,
    color: colors.paperInk,
  },
  receiptStakes: {
    ...typography.caption,
    color: colors.paperMuted,
    paddingLeft: 54,
  },
});
