import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import { ArrowLeft, CheckCircle2, XCircle } from 'lucide-react-native';

import { ChugProofVideo, type ChugProofVideoHandle } from '../components/ChugProofVideo';
import { ChugTimingEditor } from '../components/ChugTimingEditor';
import { createChugProofSignedUrl } from '../lib/chugProofStorage';
import { formatChugDuration, formatChugStatusLabel } from '../lib/chugAttempts';
import {
  calculateManualChugDuration,
  getChugMarkerError,
  getInitialChugMarkers,
  moveChugMarker,
  type ChugMarkerName,
  type ChugMarkers,
} from '../lib/chugManualTiming';
import { supabase } from '../lib/supabase';
import { colors } from '../theme/colors';
import { radius, spacing } from '../theme/layout';
import { usePwaParityInsets } from '../theme/usePwaParityInsets';
import { typography } from '../theme/typography';

type ReviewAttempt = {
  id: string;
  user_id: string;
  verifier_user_id: string;
  status: string;
  duration_ms: number | null;
  timing_source?: 'ai' | 'manual' | 'pending_manual' | string | null;
  expires_at?: string | null;
  confidence_score?: number | null;
  detected_start_ms?: number | null;
  detected_end_ms?: number | null;
  video_path?: string | null;
  verifier_note?: string | null;
  sessions?: { pub_name?: string | null } | null;
  session_beers?: { beer_name?: string | null; volume?: string | null } | null;
};

type OwnerProfile = {
  username?: string | null;
  avatar_url?: string | null;
};

type ReviewMode = 'review' | 'fix_time' | 'confirm_reject';

const NO_MARKERS: ChugMarkers = { startMs: null, endMs: null };

export const ChugVerificationScreen = () => {
  const { screenTopBarPaddingTop } = usePwaParityInsets();
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const attemptId = route?.params?.attemptId as string | undefined;
  const notificationId = route?.params?.notificationId as string | undefined;
  const videoRef = useRef<ChugProofVideoHandle | null>(null);
  const [attempt, setAttempt] = useState<ReviewAttempt | null>(null);
  const [ownerProfile, setOwnerProfile] = useState<OwnerProfile | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [reviewing, setReviewing] = useState<'verified' | 'rejected' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reviewMode, setReviewMode] = useState<ReviewMode>('review');
  const [markers, setMarkers] = useState<ChugMarkers>(NO_MARKERS);
  const [hintMarkers, setHintMarkers] = useState<ChugMarkers>(NO_MARKERS);
  const [videoDurationMs, setVideoDurationMs] = useState<number | null>(null);
  const [playheadMs, setPlayheadMs] = useState(0);
  const [nowMs, setNowMs] = useState(Date.now());
  const manualDurationMs = calculateManualChugDuration(markers.startMs, markers.endMs);
  const expiryMs = attempt?.expires_at ? Date.parse(attempt.expires_at) : Number.POSITIVE_INFINITY;
  const reviewExpired = attempt?.status === 'expired' || expiryMs <= nowMs;
  const needsManualTiming = attempt?.timing_source === 'pending_manual';
  const canFixTime = Platform.OS === 'web' && Boolean(videoUrl);
  const hasHint = hintMarkers.startMs !== null && hintMarkers.endMs !== null;

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const fetchAttempt = useCallback(async () => {
    if (!attemptId) {
      setError('Chug attempt not found.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const { data, error: fetchError } = await supabase
        .from('session_chug_attempts')
        .select(`
          id,
          user_id,
          verifier_user_id,
          status,
          duration_ms,
          timing_source,
          expires_at,
          confidence_score,
          detected_start_ms,
          detected_end_ms,
          video_path,
          verifier_note,
          sessions(pub_name),
          session_beers(beer_name, volume)
        `)
        .eq('id', attemptId)
        .maybeSingle();

      if (fetchError) throw fetchError;
      if (!data) throw new Error('Chug attempt not found.');

      const row = data as ReviewAttempt;
      const { data: profileData, error: profileError } = await supabase
        .from('profiles')
        .select('username, avatar_url')
        .eq('id', row.user_id)
        .maybeSingle();

      if (profileError) console.error('Chug owner profile fetch error:', profileError);

      setAttempt(row);
      setOwnerProfile(profileData || null);
      setNote(row.verifier_note || '');
      const rowExpired = row.status === 'expired'
        || Boolean(row.expires_at && Date.parse(row.expires_at) <= Date.now());
      setVideoUrl(!rowExpired && row.video_path ? await createChugProofSignedUrl(row.video_path) : null);
      const hint = getInitialChugMarkers({
        detectedStartMs: row.detected_start_ms,
        detectedEndMs: row.detected_end_ms,
      });
      setHintMarkers(hint);
      setMarkers(hint);
      setVideoDurationMs(null);
      setPlayheadMs(0);
      // Opening on the timing tools is safe now: nothing plays until the
      // verifier presses play.
      setReviewMode(row.status === 'unverified' && row.timing_source === 'pending_manual' ? 'fix_time' : 'review');

      if (notificationId) {
        supabase.from('notifications').update({ read: true }).eq('id', notificationId).then(() => {});
      }
    } catch (reviewError: any) {
      setError(reviewError?.message || 'Could not load chug attempt.');
    } finally {
      setLoading(false);
    }
  }, [attemptId, notificationId]);

  useFocusEffect(
    useCallback(() => {
      fetchAttempt();
    }, [fetchAttempt])
  );

  const reviewAttempt = useCallback(async (
    nextStatus: 'verified' | 'rejected',
    manualTiming?: { startMs: number; endMs: number }
  ) => {
    if (!attemptId || reviewing || reviewExpired) return;
    setReviewing(nextStatus);
    setError(null);
    try {
      const { error: reviewError } = await supabase.rpc('review_chug_attempt', {
        target_attempt_id: attemptId,
        next_status: nextStatus,
        note,
        manual_start_ms: manualTiming?.startMs ?? null,
        manual_end_ms: manualTiming?.endMs ?? null,
      });
      if (reviewError) throw reviewError;
      await fetchAttempt();
    } catch (reviewError: any) {
      setError(reviewError?.message || 'Could not review chug attempt.');
    } finally {
      setReviewing(null);
    }
  }, [attemptId, fetchAttempt, note, reviewExpired, reviewing]);

  const showMarker = useCallback((timeMs: number | null) => {
    if (timeMs === null) return;
    videoRef.current?.seekTo(timeMs);
    setPlayheadMs(timeMs);
  }, []);

  const setMarkerAtPlayhead = useCallback((which: ChugMarkerName) => {
    const timeMs = videoRef.current?.getCurrentTimeMs() ?? null;
    if (timeMs === null) {
      setError('Could not read the video position.');
      return;
    }
    setError(null);
    setMarkers((current) => moveChugMarker(current, which, timeMs, videoDurationMs));
  }, [videoDurationMs]);

  const nudgeMarker = useCallback((which: ChugMarkerName, deltaMs: number) => {
    const currentMs = which === 'start' ? markers.startMs : markers.endMs;
    const next = moveChugMarker(markers, which, (currentMs ?? playheadMs) + deltaMs, videoDurationMs);
    setMarkers(next);
    showMarker(which === 'start' ? next.startMs : next.endMs);
  }, [markers, playheadMs, showMarker, videoDurationMs]);

  const jumpToMarker = useCallback((which: ChugMarkerName) => {
    showMarker(which === 'start' ? markers.startMs : markers.endMs);
  }, [markers, showMarker]);

  const verifyWithMarkers = useCallback(() => {
    const markerError = getChugMarkerError(markers);
    if (markerError || markers.startMs === null || markers.endMs === null) {
      setError(markerError || 'Set where the chug starts and ends.');
      return;
    }
    reviewAttempt('verified', { startMs: markers.startMs, endMs: markers.endMs });
  }, [markers, reviewAttempt]);

  const reviewOpen = attempt?.status === 'unverified' && !reviewExpired;

  return (
    <View style={styles.container}>
      <View style={[styles.topBar, { paddingTop: screenTopBarPaddingTop }]}>
        <TouchableOpacity style={styles.backButton} onPress={() => navigation.goBack()}>
          <ArrowLeft color={colors.text} size={22} />
        </TouchableOpacity>
        <Text style={styles.screenTitle}>Chug verification</Text>
        <View style={styles.backButtonPlaceholder} />
      </View>

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator color={colors.primary} size="large" />
        </View>
      ) : error && !attempt ? (
        <View style={styles.centered}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : attempt ? (
        <View style={styles.content}>
          <View style={styles.panel}>
            <Text style={styles.kicker}>{attempt.sessions?.pub_name || 'Session chug'}</Text>
            <Text style={styles.meta}>{ownerProfile?.username || 'Someone'} asked you to review this</Text>
            <Text style={styles.title}>{attempt.session_beers?.beer_name || '33cl beer'}</Text>
            {attempt.duration_ms ? (
              <Text style={styles.duration}>{formatChugDuration(attempt.duration_ms)}</Text>
            ) : (
              <Text style={styles.pendingTiming}>Needs your timing</Text>
            )}
            <Text style={styles.meta}>{formatChugStatusLabel(attempt.status)}</Text>
          </View>

          {videoUrl && !reviewExpired ? (
            <View style={styles.videoPanel}>
              <ChugProofVideo
                ref={videoRef}
                uri={videoUrl}
                onDurationMs={setVideoDurationMs}
                onTimeMs={setPlayheadMs}
              />
              {Platform.OS !== 'web' ? (
                <Text style={styles.meta}>Proof video review is available in the web app for this version.</Text>
              ) : null}
            </View>
          ) : (
            <View style={styles.panel}>
              <Text style={styles.meta}>
                {reviewExpired ? 'Proof video is no longer available.' : 'Proof video has already been cleared.'}
              </Text>
            </View>
          )}

          {reviewOpen && reviewMode === 'fix_time' && canFixTime ? (
            <View style={styles.decisionPanel}>
              <Text style={styles.decisionTitle}>{needsManualTiming ? 'Time this chug' : 'Fix the time'}</Text>
              <ChugTimingEditor
                markers={markers}
                playheadMs={playheadMs}
                videoDurationMs={videoDurationMs}
                hasHint={hasHint}
                onSetMarker={setMarkerAtPlayhead}
                onNudgeMarker={nudgeMarker}
                onJumpToMarker={jumpToMarker}
              />
            </View>
          ) : null}

          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="Optional note"
            placeholderTextColor={colors.textMuted}
            style={styles.noteInput}
            multiline
            maxLength={160}
            editable={!reviewExpired}
          />

          {error ? <Text style={styles.errorText}>{error}</Text> : null}

          {reviewExpired ? (
            <View style={styles.expiredPanel}>
              <Text style={styles.expiredTitle}>Chugging verification expired.</Text>
              <Text style={styles.meta}>The temporary proof video is no longer available for review.</Text>
            </View>
          ) : null}

          {reviewOpen && reviewMode === 'review' ? (
            <View style={styles.decisionPanel}>
              {!needsManualTiming && attempt.duration_ms ? (
                <TouchableOpacity
                  style={[styles.actionButton, styles.approveButton]}
                  onPress={() => reviewAttempt('verified')}
                  disabled={Boolean(reviewing)}
                >
                  {reviewing === 'verified' ? <ActivityIndicator color={colors.background} /> : <CheckCircle2 color={colors.background} size={18} />}
                  <Text style={[styles.actionText, styles.approveText]}>Verify {formatChugDuration(attempt.duration_ms)}</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                style={[styles.actionButton, styles.rejectButton]}
                onPress={() => setReviewMode('fix_time')}
                disabled={!canFixTime || Boolean(reviewing)}
              >
                <Text style={styles.actionText}>{needsManualTiming ? 'Time this chug' : 'Fix the time'}</Text>
              </TouchableOpacity>
              {Platform.OS !== 'web' ? (
                <Text style={styles.meta}>Manual timing is available in the web app for this version.</Text>
              ) : null}
              <TouchableOpacity
                style={[styles.actionButton, styles.rejectButton]}
                onPress={() => setReviewMode('confirm_reject')}
                disabled={Boolean(reviewing)}
              >
                <XCircle color={colors.text} size={18} />
                <Text style={styles.actionText}>Reject</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {reviewOpen && reviewMode === 'fix_time' && canFixTime ? (
            <View style={styles.actions}>
              <TouchableOpacity
                style={[styles.actionButton, styles.rejectButton]}
                onPress={() => {
                  setMarkers(hintMarkers);
                  setError(null);
                  setReviewMode('review');
                }}
                disabled={Boolean(reviewing)}
              >
                <Text style={styles.actionText}>Back</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.actionButton, styles.approveButton]}
                onPress={verifyWithMarkers}
                disabled={manualDurationMs === null || Boolean(reviewing)}
              >
                {reviewing === 'verified' ? <ActivityIndicator color={colors.background} /> : <CheckCircle2 color={colors.background} size={18} />}
                <Text style={[styles.actionText, styles.approveText]}>
                  {manualDurationMs === null ? 'Verify' : `Verify ${formatChugDuration(manualDurationMs)}`}
                </Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {reviewOpen && reviewMode === 'confirm_reject' ? (
            <View style={styles.decisionPanel}>
              <Text style={styles.decisionTitle}>Reject this chug?</Text>
              <Text style={styles.meta}>
                It will not count. If only the time is wrong, go back and fix the time instead.
              </Text>
              <TouchableOpacity
                style={[styles.actionButton, styles.destructiveButton]}
                onPress={() => reviewAttempt('rejected')}
                disabled={Boolean(reviewing)}
              >
                {reviewing === 'rejected' ? <ActivityIndicator color={colors.text} /> : <XCircle color={colors.text} size={18} />}
                <Text style={styles.actionText}>Reject chug</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.secondaryButton} onPress={() => setReviewMode('review')}>
                <Text style={styles.secondaryButtonText}>Back</Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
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
  backButton: {
    width: 38,
    height: 38,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  backButtonPlaceholder: {
    width: 38,
  },
  screenTitle: {
    ...typography.h3,
    color: colors.text,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  content: {
    padding: 18,
    gap: spacing.md,
  },
  panel: {
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    padding: 16,
  },
  videoPanel: {
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    padding: 10,
  },
  kicker: {
    ...typography.caption,
    color: colors.primary,
    fontWeight: '800',
  },
  title: {
    ...typography.h3,
    color: colors.text,
  },
  duration: {
    ...typography.h1,
    color: colors.text,
    marginTop: 10,
  },
  pendingTiming: {
    ...typography.h3,
    color: colors.primary,
    marginTop: 10,
  },
  meta: {
    ...typography.caption,
    color: colors.textMuted,
  },
  noteInput: {
    minHeight: 88,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    backgroundColor: colors.surface,
    color: colors.text,
    padding: 12,
    textAlignVertical: 'top',
  },
  expiredPanel: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    backgroundColor: colors.surface,
    padding: 14,
    gap: 4,
  },
  expiredTitle: {
    ...typography.body,
    color: colors.text,
    fontWeight: '800',
  },
  actions: {
    flexDirection: 'row',
    gap: 12,
  },
  actionButton: {
    flex: 1,
    minHeight: 48,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  rejectButton: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  approveButton: {
    backgroundColor: colors.primary,
  },
  decisionPanel: {
    gap: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    padding: 16,
  },
  decisionTitle: {
    ...typography.h3,
    color: colors.text,
  },
  destructiveButton: {
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: colors.danger,
  },
  secondaryButton: {
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButtonText: {
    ...typography.body,
    color: colors.primary,
    fontWeight: '800',
  },
  actionText: {
    ...typography.body,
    color: colors.text,
    fontWeight: '800',
  },
  approveText: {
    color: colors.background,
  },
  errorText: {
    ...typography.body,
    color: colors.danger,
    textAlign: 'center',
  },
});
