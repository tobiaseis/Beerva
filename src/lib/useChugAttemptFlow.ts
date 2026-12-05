import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';

import { CHUG_CONTAINER_TYPE, CHUG_REQUIRED_VOLUME, CHUG_VIDEO_MAX_SECONDS } from './chugAttempts';
import { isChugCameraSupported } from './chugCameraRecorder';
import { analyzeChugVideo, preloadChugAnalysis } from './chugMediaPipe';
import { loadMutualFollowers, MutualFollowerProfile } from './chugMutualFollowers';
import {
  chugVideoFromPickerAsset,
  removeChugProofVideo,
  SelectedChugVideo,
  uploadChugProofVideo,
} from './chugProofStorage';
import { getChugVideoSizeError } from './chugVideoFormat';
import { showAlert } from './dialogs';
import { hapticError, hapticSuccess } from './haptics';
import type { SessionBeer } from './sessionBeers';
import { supabase } from './supabase';

export type ChugAnalysisPreview = {
  durationMs: number;
  confidenceScore?: number | null;
  detectedStartMs?: number | null;
  detectedEndMs?: number | null;
};

// Where the analyzer thought the chug was when it would not commit to a time.
// Saved with a pending-manual attempt so the verifier starts from it.
export type ChugTimingHint = {
  detectedStartMs: number;
  detectedEndMs: number;
  confidenceScore?: number | null;
};

type UseChugAttemptFlowArgs = {
  sessionId: string | null;
  pubName: string | null;
  // Logs the 33cl bottle on the session. Called only when the chug is saved,
  // so an abandoned attempt never leaves a drink behind.
  persistChugBeer: (beerName: string) => Promise<SessionBeer | null>;
  // Removes that drink again if the attempt then fails to save.
  discardChugBeer: (beer: SessionBeer) => Promise<void>;
};

export const useChugAttemptFlow = ({
  sessionId,
  pubName,
  persistChugBeer,
  discardChugBeer,
}: UseChugAttemptFlowArgs) => {
  const [chugVisible, setChugVisible] = useState(false);
  const [chugBusy, setChugBusy] = useState(false);
  const [chugAnalyzing, setChugAnalyzing] = useState(false);
  const [chugAnalysisProgress, setChugAnalysisProgress] = useState<number | null>(null);
  const [chugSkippingAnalysis, setChugSkippingAnalysis] = useState(false);
  const [chugNeedsManualTiming, setChugNeedsManualTiming] = useState(false);
  const [chugError, setChugError] = useState<string | null>(null);
  const [chugSelectedBeerName, setChugSelectedBeerName] = useState<string | null>(null);
  const [chugSelectedVerifierId, setChugSelectedVerifierId] = useState<string | null>(null);
  const [chugAnalysisPreview, setChugAnalysisPreview] = useState<ChugAnalysisPreview | null>(null);
  const [chugTimingHint, setChugTimingHint] = useState<ChugTimingHint | null>(null);
  const [chugVideo, setChugVideo] = useState<SelectedChugVideo | null>(null);
  const [chugCameraVisible, setChugCameraVisible] = useState(false);
  const [mutualFollowers, setMutualFollowers] = useState<MutualFollowerProfile[]>([]);
  const chugAnalysisRunRef = useRef(0);

  // Stable, so screens can call it from their own useCallback loaders.
  const resetChugFlow = useCallback(() => {
    setChugVisible(false);
    setChugBusy(false);
    setChugAnalyzing(false);
    setChugAnalysisProgress(null);
    setChugSkippingAnalysis(false);
    setChugNeedsManualTiming(false);
    setChugError(null);
    setChugSelectedBeerName(null);
    setChugSelectedVerifierId(null);
    setChugAnalysisPreview(null);
    setChugTimingHint(null);
    setChugVideo(null);
    setChugCameraVisible(false);
    setMutualFollowers([]);
    chugAnalysisRunRef.current += 1;
  }, []);

  // A different session (or none) starts the chug flow from scratch.
  useEffect(() => {
    resetChugFlow();
  }, [resetChugFlow, sessionId]);

  const openChugFlow = async () => {
    if (!sessionId) return;

    resetChugFlow();
    setChugVisible(true);
    preloadChugAnalysis();

    try {
      setMutualFollowers(await loadMutualFollowers());
    } catch (error: any) {
      setChugError(error?.message || 'Could not load mutual followers.');
    }
  };

  const selectChugBeer = (beerName: string) => {
    setChugSelectedBeerName(beerName);
    setChugError(null);
  };

  const clearChugBeer = () => {
    if (chugBusy) return;
    setChugSelectedBeerName(null);
  };

  const analyzeRecordedChug = async (preparedVideo: SelectedChugVideo) => {
    setChugVideo(preparedVideo);
    const analysisRunId = chugAnalysisRunRef.current + 1;
    chugAnalysisRunRef.current = analysisRunId;
    setChugAnalyzing(true);
    setChugAnalysisProgress(0);
    setChugBusy(true);

    try {
      const analysis = await analyzeChugVideo(preparedVideo, {
        onProgress: (fraction) => {
          if (chugAnalysisRunRef.current === analysisRunId) setChugAnalysisProgress(fraction);
        },
      });
      if (chugAnalysisRunRef.current !== analysisRunId) return;

      if (!analysis.ok || !analysis.durationMs) {
        setChugNeedsManualTiming(true);
        setChugError(analysis.reason || 'Could not detect a clean chug start and stop.');
        setChugTimingHint(
          typeof analysis.detectedStartMs === 'number' && typeof analysis.detectedEndMs === 'number'
            ? {
              detectedStartMs: analysis.detectedStartMs,
              detectedEndMs: analysis.detectedEndMs,
              confidenceScore: analysis.confidenceScore ?? null,
            }
            : null
        );
        return;
      }

      setChugAnalysisPreview({
        durationMs: analysis.durationMs,
        confidenceScore: analysis.confidenceScore,
        detectedStartMs: analysis.detectedStartMs,
        detectedEndMs: analysis.detectedEndMs,
      });
    } catch (analysisError: any) {
      if (chugAnalysisRunRef.current !== analysisRunId) return;
      setChugNeedsManualTiming(true);
      setChugError(analysisError?.message || 'Could not analyze this chug attempt.');
    } finally {
      if (chugAnalysisRunRef.current === analysisRunId) {
        setChugAnalyzing(false);
        setChugAnalysisProgress(null);
        setChugBusy(false);
      }
    }
  };

  const canStartRecording = () => Boolean(
    sessionId && chugSelectedBeerName && chugSelectedVerifierId && !chugBusy && !chugSkippingAnalysis
  );

  const clearPreviousRecording = () => {
    setChugError(null);
    setChugAnalysisPreview(null);
    setChugTimingHint(null);
    setChugNeedsManualTiming(false);
    setChugVideo(null);
  };

  // The phone's own camera app: expo-image-picker on native, and a file input
  // with capture on the web.
  const recordWithPhoneCamera = async () => {
    if (!canStartRecording()) return;

    setChugBusy(true);
    clearPreviousRecording();

    let preparedVideo: SelectedChugVideo | null = null;
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        setChugError('Camera access is needed to record a chug attempt.');
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['videos'],
        allowsEditing: false,
        quality: 0.65,
        videoMaxDuration: CHUG_VIDEO_MAX_SECONDS,
        videoQuality: ImagePicker.UIImagePickerControllerQualityType.Low,
        cameraType: ImagePicker.CameraType.back,
      });

      if (result.canceled || !result.assets[0]) return;
      preparedVideo = await chugVideoFromPickerAsset(result.assets[0]);
    } catch (error: any) {
      setChugError(error?.message || 'Could not record this chug attempt.');
      return;
    } finally {
      if (!preparedVideo) setChugBusy(false);
    }

    await analyzeRecordedChug(preparedVideo);
  };

  // On the web, record in the page when the browser can: tips on framing,
  // a time limit and small files. Otherwise use the phone camera app.
  const recordChugVideo = async () => {
    if (!canStartRecording()) return;
    if (Platform.OS === 'web' && isChugCameraSupported()) {
      clearPreviousRecording();
      setChugCameraVisible(true);
      return;
    }
    await recordWithPhoneCamera();
  };

  const acceptCameraRecording = async (video: SelectedChugVideo) => {
    setChugCameraVisible(false);
    const sizeError = getChugVideoSizeError(video.blob?.size);
    if (sizeError) {
      setChugError(sizeError);
      return;
    }
    await analyzeRecordedChug(video);
  };

  const switchToPhoneCamera = async () => {
    setChugCameraVisible(false);
    await recordWithPhoneCamera();
  };

  const saveChugAttempt = async (
    timingSource: 'ai' | 'pending_manual',
    options: { allowWhileBusy?: boolean } = {}
  ) => {
    const durationMs = timingSource === 'ai' ? chugAnalysisPreview?.durationMs ?? null : null;
    const markers = timingSource === 'ai' ? chugAnalysisPreview : chugTimingHint;
    if (
      !sessionId
      || !chugSelectedBeerName
      || !chugSelectedVerifierId
      || !chugVideo
      || (timingSource === 'ai' && !chugAnalysisPreview)
      || (chugBusy && !options.allowWhileBusy)
    ) {
      return;
    }

    setChugBusy(true);
    setChugError(null);

    let videoPath: string | null = null;
    let chugBeer: SessionBeer | null = null;
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Not logged in.');

      // Upload first: it is the step most likely to fail, and it touches nothing else.
      videoPath = await uploadChugProofVideo(chugVideo, user.id);
      chugBeer = await persistChugBeer(chugSelectedBeerName);
      if (!chugBeer?.id) throw new Error('Could not add the chug beer.');

      const { data: attempt, error } = await supabase
        .from('session_chug_attempts')
        .insert({
          session_id: sessionId,
          session_beer_id: chugBeer.id,
          user_id: user.id,
          verifier_user_id: chugSelectedVerifierId,
          status: 'unverified',
          duration_ms: durationMs,
          ai_duration_ms: durationMs,
          timing_source: timingSource,
          confidence_score: markers?.confidenceScore ?? null,
          detected_start_ms: markers?.detectedStartMs ?? null,
          detected_end_ms: markers?.detectedEndMs ?? null,
          container_type: CHUG_CONTAINER_TYPE,
          required_volume: CHUG_REQUIRED_VOLUME,
          video_path: videoPath,
        })
        .select('id')
        .single();

      if (error) throw error;

      const { error: notifError } = await supabase.from('notifications').insert({
        user_id: chugSelectedVerifierId,
        actor_id: user.id,
        type: 'chug_verification',
        reference_id: attempt.id,
        metadata: {
          target_type: 'chug_attempt',
          session_id: sessionId,
          beer_name: chugBeer.beer_name || chugSelectedBeerName,
          duration_ms: durationMs,
          pub_name: pubName,
        },
      });

      if (notifError) console.error('Chug verification notification insert error:', notifError);

      resetChugFlow();
      hapticSuccess();
      showAlert(
        'Chug saved',
        timingSource === 'pending_manual'
          ? 'Your mate will set the time while reviewing the video.'
          : 'Your result is on the post as unverified until your mate reviews it.'
      );
    } catch (error: any) {
      // Leave nothing behind from an attempt that did not save.
      if (chugBeer) await discardChugBeer(chugBeer).catch(() => undefined);
      if (videoPath) await removeChugProofVideo(videoPath).catch(() => undefined);
      hapticError();
      setChugError(error?.message || 'Could not save chug attempt.');
    } finally {
      setChugBusy(false);
    }
  };

  const acceptChugAttempt = () => saveChugAttempt('ai');
  const sendChugForManualTiming = () => saveChugAttempt('pending_manual');

  const skipChugAnalysis = async () => {
    if (chugSkippingAnalysis || !chugAnalyzing) return;
    if (!sessionId || !chugSelectedBeerName || !chugSelectedVerifierId || !chugVideo) {
      chugAnalysisRunRef.current += 1;
      setChugAnalyzing(false);
      setChugBusy(false);
      setChugNeedsManualTiming(true);
      setChugError('Could not send this chug yet. Try recording it again.');
      return;
    }

    chugAnalysisRunRef.current += 1;
    setChugSkippingAnalysis(true);
    setChugAnalysisPreview(null);
    setChugNeedsManualTiming(true);
    setChugError(null);

    try {
      await saveChugAttempt('pending_manual', { allowWhileBusy: true });
    } finally {
      setChugSkippingAnalysis(false);
      setChugAnalyzing(false);
    }
  };

  return {
    openChugFlow,
    resetChugFlow,
    chugModalProps: {
      visible: chugVisible,
      mutualFollowers,
      selectedBeerName: chugSelectedBeerName,
      selectedVerifierId: chugSelectedVerifierId,
      analysisPreview: chugAnalysisPreview,
      needsManualTiming: chugNeedsManualTiming,
      analyzing: chugAnalyzing,
      analysisProgress: chugAnalysisProgress,
      skipAnalysisBusy: chugSkippingAnalysis,
      busy: chugBusy,
      error: chugError,
      onClose: () => setChugVisible(false),
      onSelectBeer: selectChugBeer,
      onClearBeer: clearChugBeer,
      onSelectVerifier: setChugSelectedVerifierId,
      onRecord: recordChugVideo,
      onRetry: recordChugVideo,
      onAccept: acceptChugAttempt,
      onSubmitManualTiming: sendChugForManualTiming,
      onSkipAnalysis: skipChugAnalysis,
      cameraVisible: chugCameraVisible,
      onCameraRecorded: acceptCameraRecording,
      onCameraClose: () => setChugCameraVisible(false),
      onUsePhoneCamera: switchToPhoneCamera,
    },
  };
};
