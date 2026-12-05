import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SwitchCamera, X } from 'lucide-react-native';

import {
  buildRecordedChugVideo,
  CHUG_CAMERA_FRAMING_INTERVAL_MS,
  CHUG_CAMERA_MAX_RECORDING_MS,
  CHUG_CAMERA_VIDEO_BITS_PER_SECOND,
  formatChugRecordingClock,
  getChugCameraConstraints,
  getChugCameraErrorMessage,
  getChugFramingTip,
  pickChugRecorderMimeType,
  type ChugCameraFacing,
  type ChugFraming,
} from '../lib/chugCameraRecorder';
import { detectChugFraming } from '../lib/chugMediaPipe';
import type { SelectedChugVideo } from '../lib/chugProofStorage';
import { colors } from '../theme/colors';
import { radius, spacing } from '../theme/layout';
import { typography } from '../theme/typography';

type ChugCameraViewProps = {
  onRecorded: (video: SelectedChugVideo) => void;
  onClose: () => void;
  onUsePhoneCamera: () => void;
};

// Web only: ChugAttemptModal shows it when the browser can record in-page.
export const ChugCameraView = ({ onRecorded, onClose, onUsePhoneCamera }: ChugCameraViewProps) => {
  const previewRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAtRef = useRef(0);
  const [facing, setFacing] = useState<ChugCameraFacing>('environment');
  const [cameraAttempt, setCameraAttempt] = useState(0);
  const [starting, setStarting] = useState(true);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [framing, setFraming] = useState<ChugFraming | null>(null);

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  // Start the camera, and restart it after a flip or a retry.
  useEffect(() => {
    let cancelled = false;
    setStarting(true);
    setCameraError(null);
    setFraming(null);

    navigator.mediaDevices.getUserMedia(getChugCameraConstraints(facing))
      .then(async (stream) => {
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        const preview = previewRef.current;
        if (preview) {
          preview.muted = true;
          preview.srcObject = stream;
          // A muted live preview may play without a tap, on iOS too.
          await preview.play().catch(() => undefined);
        }
        setStarting(false);
      })
      .catch((error) => {
        if (cancelled) return;
        setCameraError(getChugCameraErrorMessage(error));
        setStarting(false);
      });

    return () => {
      cancelled = true;
      stopStream();
    };
  }, [cameraAttempt, facing, stopStream]);

  // Leaving mid-recording throws the recording away and frees the camera.
  useEffect(() => () => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.onstop = null;
      recorder.stop();
    }
    stopStream();
  }, [stopStream]);

  // Framing tips before recording only, so detection never costs recorded frames.
  useEffect(() => {
    if (starting || cameraError || recording) return;
    let cancelled = false;
    let checking = false;
    const timer = setInterval(async () => {
      const preview = previewRef.current;
      if (!preview || checking) return;
      checking = true;
      try {
        const next = await detectChugFraming(preview);
        if (!cancelled && next) setFraming(next);
      } catch {
        // Tips are a nice-to-have; recording works without them.
      } finally {
        checking = false;
      }
    }, CHUG_CAMERA_FRAMING_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [cameraError, recording, starting]);

  const stopRecording = useCallback(() => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
  }, []);

  const startRecording = useCallback(() => {
    const stream = streamRef.current;
    if (!stream || recording) return;

    const mimeType = pickChugRecorderMimeType((type) => MediaRecorder.isTypeSupported(type));
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        videoBitsPerSecond: CHUG_CAMERA_VIDEO_BITS_PER_SECOND,
      });
    } catch {
      setCameraError('This browser cannot record video here. Use your phone camera app instead.');
      return;
    }

    chunksRef.current = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunksRef.current.push(event.data);
    };
    recorder.onstop = () => {
      const durationMs = Date.now() - startedAtRef.current;
      setRecording(false);
      stopStream();
      onRecorded(buildRecordedChugVideo(chunksRef.current, recorder.mimeType || mimeType, durationMs));
    };
    recorderRef.current = recorder;
    startedAtRef.current = Date.now();
    setElapsedMs(0);
    recorder.start(1000);
    setRecording(true);
  }, [onRecorded, recording, stopStream]);

  // Clock, and the automatic stop at the limit.
  useEffect(() => {
    if (!recording) return;
    const timer = setInterval(() => {
      const elapsed = Date.now() - startedAtRef.current;
      setElapsedMs(elapsed);
      if (elapsed >= CHUG_CAMERA_MAX_RECORDING_MS) stopRecording();
    }, 200);
    return () => clearInterval(timer);
  }, [recording, stopRecording]);

  const framingGood = Boolean(framing?.faceVisible && framing?.bottleVisible);

  return (
    <View style={styles.container}>
      {React.createElement('video', {
        ref: previewRef,
        muted: true,
        playsInline: true,
        style: {
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          backgroundColor: '#000',
          transform: facing === 'user' ? 'scaleX(-1)' : undefined,
        },
      })}

      <View style={styles.topRow}>
        <TouchableOpacity
          style={styles.iconButton}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={recording ? 'Stop and discard this recording' : 'Close the camera'}
        >
          <X color={colors.text} size={22} />
        </TouchableOpacity>
        {recording ? (
          <View style={styles.clock}>
            <View style={styles.recordingDot} />
            <Text style={styles.clockText}>
              {formatChugRecordingClock(elapsedMs)} / {formatChugRecordingClock(CHUG_CAMERA_MAX_RECORDING_MS)}
            </Text>
          </View>
        ) : !starting && !cameraError ? (
          <View style={[styles.tip, framingGood ? styles.tipGood : null]}>
            <Text style={[styles.tipText, framingGood ? styles.tipTextGood : null]}>{getChugFramingTip(framing)}</Text>
          </View>
        ) : (
          <View />
        )}
        <TouchableOpacity
          style={styles.iconButton}
          onPress={() => setFacing((current) => (current === 'environment' ? 'user' : 'environment'))}
          disabled={recording || starting}
          accessibilityRole="button"
          accessibilityLabel="Switch camera"
        >
          <SwitchCamera color={colors.text} size={22} />
        </TouchableOpacity>
      </View>

      {starting ? (
        <View style={styles.centerMessage}>
          <ActivityIndicator color={colors.primary} size="large" />
        </View>
      ) : cameraError ? (
        <View style={styles.centerMessage}>
          <Text style={styles.errorText}>{cameraError}</Text>
          <TouchableOpacity style={styles.primaryButton} onPress={onUsePhoneCamera} accessibilityRole="button">
            <Text style={styles.primaryButtonText}>Use phone camera app</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.linkButton} onPress={() => setCameraAttempt((count) => count + 1)} accessibilityRole="button">
            <Text style={styles.linkText}>Try again</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {!starting && !cameraError ? (
        <View style={styles.bottomRow}>
          <TouchableOpacity
            style={[styles.recordButton, recording ? styles.recordButtonActive : null]}
            onPress={recording ? stopRecording : startRecording}
            accessibilityRole="button"
            accessibilityLabel={recording ? 'Stop recording' : 'Start recording'}
          >
            <View style={recording ? styles.stopIcon : styles.recordIcon} />
          </TouchableOpacity>
          {!recording ? (
            <TouchableOpacity style={styles.linkButton} onPress={onUsePhoneCamera} accessibilityRole="button">
              <Text style={styles.linkText}>Use phone camera app</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    minHeight: 480,
    backgroundColor: '#000',
    overflow: 'hidden',
    justifyContent: 'space-between',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: spacing.md,
    gap: spacing.sm,
  },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.overlay,
  },
  tip: {
    flexShrink: 1,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    backgroundColor: colors.overlay,
  },
  tipGood: {
    backgroundColor: colors.successSoft,
    borderWidth: 1,
    borderColor: colors.success,
  },
  tipText: {
    ...typography.caption,
    color: colors.text,
    fontWeight: '800',
    textAlign: 'center',
  },
  tipTextGood: {
    color: colors.success,
  },
  clock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    backgroundColor: colors.overlay,
  },
  recordingDot: {
    width: 10,
    height: 10,
    borderRadius: radius.pill,
    backgroundColor: colors.danger,
  },
  clockText: {
    ...typography.body,
    color: colors.text,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  centerMessage: {
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.xl,
  },
  errorText: {
    ...typography.body,
    color: colors.text,
    textAlign: 'center',
  },
  primaryButton: {
    minHeight: 48,
    borderRadius: radius.md,
    paddingHorizontal: spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
  },
  primaryButtonText: {
    ...typography.body,
    color: colors.onPrimary,
    fontWeight: '800',
  },
  bottomRow: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingBottom: spacing.xl,
  },
  recordButton: {
    width: 76,
    height: 76,
    borderRadius: radius.pill,
    borderWidth: 4,
    borderColor: colors.text,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recordButtonActive: {
    borderColor: colors.danger,
  },
  recordIcon: {
    width: 56,
    height: 56,
    borderRadius: radius.pill,
    backgroundColor: colors.danger,
  },
  stopIcon: {
    width: 28,
    height: 28,
    borderRadius: radius.sm,
    backgroundColor: colors.danger,
  },
  linkButton: {
    minHeight: 44,
    paddingHorizontal: spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linkText: {
    ...typography.body,
    color: colors.text,
    fontWeight: '800',
    textDecorationLine: 'underline',
  },
});
