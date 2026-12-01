import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { Check, Minus, Plus, X } from 'lucide-react-native';

import { CachedImage } from '../components/CachedImage';
import { EmptyState } from '../components/EmptyState';
import { getCurrentUserId } from '../lib/authSession';
import { showAlert } from '../lib/dialogs';
import { hapticLight } from '../lib/haptics';
import { createMateChallenge, fetchMateChallenge, inviteToMateChallenge } from '../lib/mateChallengesApi';
import {
  addDays,
  daysBetween,
  describeWindowPreview,
  formatDayKey,
  getDefaultTitle,
  getDrinkingDayKey,
  MATE_CHALLENGE_CUSTOM_MAX_DAYS,
  MATE_CHALLENGE_CUSTOM_START_WITHIN_DAYS,
  MATE_CHALLENGE_LENGTHS,
  MATE_CHALLENGE_MAX_PEOPLE,
  MATE_CHALLENGE_STAKES_MAX,
  MATE_CHALLENGE_TITLE_MAX,
  MateChallengeLengthKind,
  previewMateChallengeWindow,
  STAKES_SUGGESTIONS,
} from '../lib/mateChallenges';
import { fetchMutualMateOptions, MutualMateOption } from '../lib/sessionBuddies';
import { colors } from '../theme/colors';
import { radius, spacing } from '../theme/layout';
import { usePwaParityInsets } from '../theme/usePwaParityInsets';
import { fontFamily, typography } from '../theme/typography';

// Challenge your mates in as few taps as possible: who, how long, send. From
// a mate's profile they and Tonight are already picked. With a challengeId
// it invites more people to that challenge instead.
export const NewMateChallengeScreen = ({ navigation, route }: any) => {
  const presetMateId: string | undefined = route?.params?.mateId;
  const inviteToId: string | undefined = route?.params?.challengeId;
  const inviteMode = Boolean(inviteToId);
  const { screenTopBarPaddingTop } = usePwaParityInsets();
  const today = useMemo(() => getDrinkingDayKey(new Date()), []);
  const lastStart = addDays(today, MATE_CHALLENGE_CUSTOM_START_WITHIN_DAYS);
  const [mates, setMates] = useState<MutualMateOption[]>([]);
  const [seatsLeft, setSeatsLeft] = useState(MATE_CHALLENGE_MAX_PEOPLE - 1);
  const [selected, setSelected] = useState<Set<string>>(() => new Set(presetMateId ? [presetMateId] : []));
  const [lengthKind, setLengthKind] = useState<MateChallengeLengthKind>('tonight');
  const [startDay, setStartDay] = useState(today);
  const [endDay, setEndDay] = useState(() => addDays(today, 2));
  const [title, setTitle] = useState('');
  const [stakes, setStakes] = useState('');
  const [visible, setVisible] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const userId = await getCurrentUserId();
        if (!userId) throw new Error('Sign in to challenge your mates.');
        const [options, existing] = await Promise.all([
          fetchMutualMateOptions(userId),
          inviteToId ? fetchMateChallenge(inviteToId) : Promise.resolve(null),
        ]);
        if (cancelled) return;
        const taken = new Set(
          (existing?.members || [])
            .filter((member) => member.status === 'in' || member.status === 'invited')
            .map((member) => member.userId)
        );
        const available = options
          .filter((option) => !taken.has(option.id))
          .sort((a, b) => (a.username || '').localeCompare(b.username || ''));
        setMates(available);
        // Only keep a preset mate who can actually be challenged.
        setSelected((previous) => new Set([...previous].filter((id) => available.some((mate) => mate.id === id))));
        if (existing) setSeatsLeft(Math.max(0, MATE_CHALLENGE_MAX_PEOPLE - taken.size));
      } catch (error) {
        if (!cancelled) setErrorMessage(error instanceof Error ? error.message : 'Could not load your mates.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [inviteToId]);

  const toggleMate = (mateId: string) => {
    hapticLight();
    setErrorMessage(null);
    if (selected.has(mateId)) {
      const next = new Set(selected);
      next.delete(mateId);
      setSelected(next);
      return;
    }
    if (selected.size >= seatsLeft) {
      showAlert('Challenges hold up to 10 people', 'Leave someone out to add this mate.');
      return;
    }
    setSelected(new Set(selected).add(mateId));
  };

  const moveStart = (days: number) => {
    const next = addDays(startDay, days);
    if (daysBetween(today, next) < 0 || daysBetween(next, lastStart) < 0) return;
    setStartDay(next);
    if (daysBetween(next, endDay) < 0) setEndDay(next);
    else if (daysBetween(next, endDay) + 1 > MATE_CHALLENGE_CUSTOM_MAX_DAYS) setEndDay(addDays(next, MATE_CHALLENGE_CUSTOM_MAX_DAYS - 1));
  };

  const moveEnd = (days: number) => {
    const next = addDays(endDay, days);
    if (daysBetween(startDay, next) < 0 || daysBetween(startDay, next) + 1 > MATE_CHALLENGE_CUSTOM_MAX_DAYS) return;
    setEndDay(next);
  };

  const submit = async () => {
    if (selected.size === 0) {
      setErrorMessage('Pick at least one mate to challenge.');
      return;
    }
    setSending(true);
    setErrorMessage(null);
    try {
      if (inviteToId) {
        await inviteToMateChallenge(inviteToId, [...selected]);
        navigation.goBack();
        return;
      }
      const challengeId = await createMateChallenge({
        inviteeIds: [...selected],
        lengthKind,
        startDay: lengthKind === 'custom' ? startDay : null,
        endDay: lengthKind === 'custom' ? endDay : null,
        title,
        stakes,
        visibility: visible ? 'mates' : 'private',
      });
      navigation.replace('MateChallenge', { challengeId });
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not send the challenge.');
    } finally {
      setSending(false);
    }
  };

  const previewText = describeWindowPreview(previewMateChallengeWindow(lengthKind, startDay, endDay, new Date()), new Date());
  const canSend = selected.size > 0 && !sending;

  const renderDayStepper = (label: string, dayKey: string, onMove: (days: number) => void, canBack: boolean, canForward: boolean) => (
    <View style={styles.stepper}>
      <Text style={styles.stepperLabel}>{label}</Text>
      <Pressable
        style={[styles.stepButton, !canBack ? styles.stepButtonDisabled : null]}
        onPress={() => onMove(-1)}
        disabled={!canBack}
        accessibilityRole="button"
        accessibilityLabel={`${label} a day earlier`}
        accessibilityState={{ disabled: !canBack }}
      >
        <Minus color={colors.text} size={18} />
      </Pressable>
      <Text style={styles.stepperValue}>{dayKey === today ? 'Today' : formatDayKey(dayKey)}</Text>
      <Pressable
        style={[styles.stepButton, !canForward ? styles.stepButtonDisabled : null]}
        onPress={() => onMove(1)}
        disabled={!canForward}
        accessibilityRole="button"
        accessibilityLabel={`${label} a day later`}
        accessibilityState={{ disabled: !canForward }}
      >
        <Plus color={colors.text} size={18} />
      </Pressable>
    </View>
  );

  return (
    <View style={styles.container}>
      <View style={[styles.topBar, { paddingTop: screenTopBarPaddingTop }]}>
        <Pressable style={styles.closeButton} onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Close">
          <X color={colors.text} size={22} />
        </Pressable>
        <Text style={styles.screenTitle}>{inviteMode ? 'Invite more mates' : 'Challenge a mate'}</Text>
        <View style={styles.closeButton} />
      </View>

      {loading ? (
        <View style={styles.loader}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : mates.length === 0 ? (
        <EmptyState
          title={errorMessage ? 'Could not load your mates' : inviteMode ? 'Everyone is already invited' : 'No mutual mates yet'}
          text={errorMessage
            || (inviteMode
              ? 'All your mutual mates are in this challenge or invited.'
              : 'You can challenge people who follow you back. Find your mates first.')}
          actions={inviteMode || errorMessage
            ? [{ label: 'Back', onPress: () => navigation.goBack(), primary: true }]
            : [{ label: 'Find mates', onPress: () => navigation.navigate('MainTabs', { screen: 'People' }), primary: true }]}
        />
      ) : (
        <>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <Text style={styles.sectionTitle} accessibilityRole="header">Who</Text>
            <View style={styles.mateList}>
              {mates.map((mate) => {
                const checked = selected.has(mate.id);
                const name = mate.username || 'Beer Lover';
                return (
                  <Pressable
                    key={mate.id}
                    style={({ pressed }) => [styles.mateRow, checked ? styles.mateRowChecked : null, pressed ? styles.pressed : null]}
                    onPress={() => toggleMate(mate.id)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked }}
                    accessibilityLabel={name}
                  >
                    <CachedImage
                      uri={mate.avatarUrl}
                      fallbackUri={`https://i.pravatar.cc/150?u=${mate.id}`}
                      style={styles.avatar}
                      recyclingKey={`challenge-mate-${mate.id}-${mate.avatarUrl || 'fallback'}`}
                      accessibilityLabel={`${name}'s avatar`}
                    />
                    <Text style={styles.mateName} numberOfLines={1}>{name}</Text>
                    <View style={[styles.checkCircle, checked ? styles.checkCircleOn : null]}>
                      {checked ? <Check color={colors.onPrimary} size={16} /> : null}
                    </View>
                  </Pressable>
                );
              })}
            </View>

            {!inviteMode ? (
              <>
                <Text style={styles.sectionTitle} accessibilityRole="header">How long</Text>
                <View style={styles.chips}>
                  {MATE_CHALLENGE_LENGTHS.map((option) => {
                    const chosen = option.kind === lengthKind;
                    return (
                      <Pressable
                        key={option.kind}
                        style={[styles.chip, chosen ? styles.chipSelected : null]}
                        onPress={() => { hapticLight(); setLengthKind(option.kind); }}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: chosen }}
                        accessibilityLabel={option.label}
                      >
                        <Text style={[styles.chipText, chosen ? styles.chipTextSelected : null]}>{option.label}</Text>
                      </Pressable>
                    );
                  })}
                </View>
                {lengthKind === 'custom' ? (
                  <View style={styles.steppers}>
                    {renderDayStepper('Starts', startDay, moveStart, daysBetween(today, startDay) > 0, daysBetween(startDay, lastStart) > 0)}
                    {renderDayStepper('Ends', endDay, moveEnd, daysBetween(startDay, endDay) > 0, daysBetween(startDay, endDay) + 1 < MATE_CHALLENGE_CUSTOM_MAX_DAYS)}
                  </View>
                ) : null}

                <Text style={styles.sectionTitle} accessibilityRole="header">Extras</Text>
                <Text style={styles.fieldLabel}>Name</Text>
                <TextInput
                  value={title}
                  onChangeText={setTitle}
                  maxLength={MATE_CHALLENGE_TITLE_MAX}
                  placeholder={getDefaultTitle(lengthKind)}
                  placeholderTextColor={colors.textMuted}
                  style={styles.input}
                  accessibilityLabel="Challenge name"
                />
                <Text style={styles.fieldLabel}>What's at stake</Text>
                <View style={styles.chips}>
                  {STAKES_SUGGESTIONS.map((suggestion) => {
                    const chosen = stakes === suggestion;
                    return (
                      <Pressable
                        key={suggestion}
                        style={[styles.chip, chosen ? styles.chipSelected : null]}
                        onPress={() => { hapticLight(); setStakes(chosen ? '' : suggestion); }}
                        accessibilityRole="button"
                        accessibilityState={{ selected: chosen }}
                        accessibilityLabel={`Stakes: ${suggestion}`}
                      >
                        <Text style={[styles.chipText, chosen ? styles.chipTextSelected : null]}>{suggestion}</Text>
                      </Pressable>
                    );
                  })}
                </View>
                <TextInput
                  value={stakes}
                  onChangeText={setStakes}
                  maxLength={MATE_CHALLENGE_STAKES_MAX}
                  placeholder="Or write your own"
                  placeholderTextColor={colors.textMuted}
                  style={styles.input}
                  accessibilityLabel="Stakes"
                />
                <View style={styles.switchRow}>
                  <View style={styles.switchText}>
                    <Text style={styles.switchTitle}>Let my mates watch</Text>
                    <Text style={styles.switchHint}>Your mates can watch the standings. Only you can invite.</Text>
                  </View>
                  <Switch
                    value={visible}
                    onValueChange={setVisible}
                    trackColor={{ false: colors.surfaceRaised, true: colors.primaryDark }}
                    thumbColor={visible ? colors.primary : colors.textMuted}
                    accessibilityLabel="Let my mates watch"
                  />
                </View>
              </>
            ) : null}
          </ScrollView>

          <View style={styles.footer}>
            {errorMessage ? <Text style={styles.error} accessibilityRole="alert">{errorMessage}</Text> : null}
            {!inviteMode ? <Text style={styles.preview}>{previewText}</Text> : null}
            <Pressable
              style={({ pressed }) => [styles.sendButton, !canSend ? styles.sendButtonDisabled : null, pressed ? styles.pressed : null]}
              onPress={submit}
              disabled={!canSend}
              accessibilityRole="button"
              accessibilityLabel={inviteMode ? 'Send invites' : 'Send challenge'}
              accessibilityState={{ disabled: !canSend }}
            >
              {sending ? (
                <ActivityIndicator color={colors.onPrimary} size="small" />
              ) : (
                <Text style={[styles.sendText, !canSend ? styles.sendTextDisabled : null]}>{inviteMode ? 'Send invites' : 'Send challenge'}</Text>
              )}
            </Pressable>
          </View>
        </>
      )}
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
  closeButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  screenTitle: {
    ...typography.h3,
    flex: 1,
    textAlign: 'center',
  },
  content: {
    paddingHorizontal: 16,
    paddingBottom: 24,
    gap: spacing.sm,
  },
  sectionTitle: {
    ...typography.h2,
    fontSize: 22,
    lineHeight: 26,
    marginTop: 10,
  },
  mateList: {
    gap: 8,
  },
  mateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingHorizontal: 12,
    borderRadius: radius.lg,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  mateRowChecked: {
    borderColor: colors.primaryBorder,
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
  },
  mateName: {
    ...typography.body,
    flex: 1,
  },
  checkCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkCircleOn: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipSelected: {
    borderColor: colors.primaryBorder,
    backgroundColor: colors.primarySoft,
  },
  chipText: {
    ...typography.body,
    fontSize: 15,
  },
  chipTextSelected: {
    fontFamily: fontFamily.bodySemiBold,
  },
  steppers: {
    gap: 8,
    marginTop: 4,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  stepperLabel: {
    ...typography.caption,
    width: 52,
  },
  stepButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepButtonDisabled: {
    opacity: 0.35,
  },
  stepperValue: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
    minWidth: 110,
    textAlign: 'center',
  },
  fieldLabel: {
    ...typography.caption,
    marginTop: 6,
  },
  input: {
    minHeight: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    backgroundColor: colors.surface,
    color: colors.text,
    fontSize: 16,
    paddingHorizontal: 14,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 10,
    paddingVertical: 8,
  },
  switchText: {
    flex: 1,
    gap: 2,
  },
  switchTitle: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
  },
  switchHint: {
    ...typography.caption,
  },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 24,
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: colors.borderSoft,
    backgroundColor: colors.background,
  },
  error: {
    ...typography.caption,
    color: colors.danger,
  },
  preview: {
    ...typography.caption,
    color: colors.text,
    textAlign: 'center',
  },
  sendButton: {
    minHeight: 50,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendButtonDisabled: {
    backgroundColor: colors.surfaceRaised,
  },
  sendText: {
    ...typography.body,
    fontFamily: fontFamily.bodyBold,
    color: colors.onPrimary,
  },
  sendTextDisabled: {
    color: colors.textMuted,
  },
});
