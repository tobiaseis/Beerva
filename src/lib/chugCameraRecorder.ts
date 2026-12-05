// Pure helpers for the in-app chug camera. No React Native imports, so the
// tests can load this file directly.
import type { ChugDetectionFrame } from './chugDetection';
import type { SelectedChugVideo } from './chugProofStorage';
import { getBaseVideoMimeType, getChugVideoExtension } from './chugVideoFormat';

// Long enough for a 15 second chug with time to set up, and at the bitrate
// below about 8 MB, well under the 50 MB bucket limit.
export const CHUG_CAMERA_MAX_RECORDING_MS = 25000;
export const CHUG_CAMERA_VIDEO_BITS_PER_SECOND = 2_500_000;
// How often the preview is checked for a face and a bottle before recording.
export const CHUG_CAMERA_FRAMING_INTERVAL_MS = 500;

export type ChugCameraFacing = 'environment' | 'user';

// MP4 first: Safari records only MP4, and an MP4 recorded in Chrome also
// plays for a verifier on an iPhone, where WebM may not.
export const CHUG_CAMERA_MIME_TYPES = [
  'video/mp4;codecs=avc1',
  'video/mp4',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
];

export const pickChugRecorderMimeType = (isTypeSupported?: (type: string) => boolean) => {
  if (!isTypeSupported) return '';
  return CHUG_CAMERA_MIME_TYPES.find((type) => {
    try {
      return isTypeSupported(type);
    } catch {
      return false;
    }
  }) || '';
};

export const getChugCameraConstraints = (facing: ChugCameraFacing) => ({
  audio: false,
  video: {
    facingMode: { ideal: facing },
    width: { ideal: 1280 },
    height: { ideal: 720 },
    frameRate: { ideal: 30, max: 30 },
  },
});

type CameraScope = {
  navigator?: { mediaDevices?: { getUserMedia?: unknown } };
  MediaRecorder?: unknown;
};

export const isChugCameraSupported = (scope: CameraScope = globalThis as CameraScope) => Boolean(
  typeof scope.navigator?.mediaDevices?.getUserMedia === 'function'
  && typeof scope.MediaRecorder === 'function'
);

export const getChugCameraErrorMessage = (error: unknown) => {
  const name = (error as { name?: string } | null)?.name;
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Camera access is blocked. Allow it in your browser settings, or use your phone camera app.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No camera was found. Use your phone camera app instead.';
    case 'NotReadableError':
    case 'AbortError':
      return 'The camera is in use by another app. Close it and try again, or use your phone camera app.';
    default:
      return 'Could not start the camera. Use your phone camera app instead.';
  }
};

export const formatChugRecordingClock = (elapsedMs: number) => {
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
  return `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, '0')}`;
};

export type ChugFraming = { faceVisible: boolean; bottleVisible: boolean };

export const getChugFraming = (
  frame: Pick<ChugDetectionFrame, 'mouthBox' | 'bottleBox'> & Partial<Pick<ChugDetectionFrame, 'faceAnchor'>>
): ChugFraming => ({
  faceVisible: Boolean(frame.faceAnchor || frame.mouthBox),
  bottleVisible: Boolean(frame.bottleBox),
});

export const getChugFramingTip = (framing: ChugFraming | null) => {
  if (!framing) return 'Checking the shot';
  if (!framing.faceVisible && !framing.bottleVisible) return 'Get the face and the bottle in the shot';
  if (!framing.faceVisible) return 'Get the whole face in the shot';
  if (!framing.bottleVisible) return 'Hold the bottle up so the camera sees it';
  return 'Good shot';
};

export const buildRecordedChugVideo = (
  chunks: Blob[],
  recorderMimeType: string,
  durationMs: number,
  createObjectUrl: (blob: Blob) => string = (blob) => URL.createObjectURL(blob)
): SelectedChugVideo & { blob: Blob; durationMs: number } => {
  const mimeType = getBaseVideoMimeType(recorderMimeType || chunks[0]?.type) || 'video/webm';
  const blob = new Blob(chunks, { type: mimeType });
  return {
    uri: createObjectUrl(blob),
    blob,
    mimeType,
    fileName: `chug-${Date.now()}.${getChugVideoExtension(mimeType)}`,
    durationMs,
  };
};
