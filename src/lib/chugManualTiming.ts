import { CHUG_VIDEO_MAX_MS } from './chugAttempts';

export const CHUG_MANUAL_PLAYBACK_RATE = 0.75;

export const getVideoPlaybackTimestampMs = (currentTimeSeconds?: number | null) => {
  if (typeof currentTimeSeconds !== 'number' || !Number.isFinite(currentTimeSeconds) || currentTimeSeconds < 0) {
    return null;
  }
  return Math.round(currentTimeSeconds * 1000);
};

export const calculateManualChugDuration = (
  startMs?: number | null,
  endMs?: number | null
) => {
  if (startMs === null || startMs === undefined || endMs === null || endMs === undefined) {
    return null;
  }
  const durationMs = endMs - startMs;
  if (startMs < 0 || durationMs <= 0 || durationMs > CHUG_VIDEO_MAX_MS) return null;
  return durationMs;
};

export const CHUG_MARKER_NUDGE_MS = 100;

export type ChugMarkers = { startMs: number | null; endMs: number | null };
export type ChugMarkerName = 'start' | 'end';

const isTimestamp = (value?: number | null): value is number => (
  typeof value === 'number' && Number.isFinite(value) && value >= 0
);

export const getInitialChugMarkers = (hint: {
  detectedStartMs?: number | null;
  detectedEndMs?: number | null;
}): ChugMarkers => {
  const { detectedStartMs, detectedEndMs } = hint;
  if (!isTimestamp(detectedStartMs) || !isTimestamp(detectedEndMs) || detectedEndMs <= detectedStartMs) {
    return { startMs: null, endMs: null };
  }
  return { startMs: detectedStartMs, endMs: detectedEndMs };
};

export const moveChugMarker = (
  markers: ChugMarkers,
  which: ChugMarkerName,
  timeMs: number,
  videoDurationMs?: number | null
): ChugMarkers => {
  const maxMs = isTimestamp(videoDurationMs) && videoDurationMs > 0 ? videoDurationMs : Number.POSITIVE_INFINITY;
  const clampedMs = Math.max(0, Math.min(Math.round(timeMs), maxMs));
  return which === 'start' ? { ...markers, startMs: clampedMs } : { ...markers, endMs: clampedMs };
};

export const getChugMarkerError = ({ startMs, endMs }: ChugMarkers) => {
  if (startMs === null) return 'Set where the chug starts.';
  if (endMs === null) return 'Set where the chug ends.';
  if (endMs <= startMs) return 'The end has to come after the start.';
  if (calculateManualChugDuration(startMs, endMs) === null) return 'A chug can be at most 15 seconds.';
  return null;
};

export const getChugTimelinePercent = (timeMs: number, videoDurationMs?: number | null) => {
  if (!isTimestamp(videoDurationMs) || videoDurationMs <= 0) return 0;
  return Math.max(0, Math.min(100, (timeMs / videoDurationMs) * 100));
};
