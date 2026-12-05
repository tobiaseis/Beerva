// Which video frames chug analysis looks at. Pure, so it can be tested in Node.

// First pass: the whole clip at 4 frames a second, to find the chug.
export const CHUG_COARSE_STEP_MS = 250;
// Second pass: 10 frames a second around the start and the end, for precision.
export const CHUG_FINE_STEP_MS = 100;
export const CHUG_EDGE_REFINE_WINDOW_MS = 500;
// On the web the phone's camera app does not stop at 15 seconds, so the whole
// clip is analyzed, up to a minute.
export const CHUG_ANALYSIS_MAX_VIDEO_MS = 60000;
// Two edges of +-500ms at 100ms steps, less what the first pass already has.
export const CHUG_EXPECTED_REFINE_FRAMES = 18;

const getLastSampleMs = (videoDurationMs: number) => (
  Number.isFinite(videoDurationMs)
    ? Math.min(Math.max(0, Math.floor(videoDurationMs)), CHUG_ANALYSIS_MAX_VIDEO_MS)
    : 0
);

export const getCoarseSampleTimes = (videoDurationMs: number) => {
  const lastMs = getLastSampleMs(videoDurationMs);
  const times: number[] = [];
  for (let timeMs = 0; timeMs <= lastMs; timeMs += CHUG_COARSE_STEP_MS) times.push(timeMs);
  return times;
};

export const getRefineSampleTimes = (
  window: { detectedStartMs?: number | null; detectedEndMs?: number | null },
  videoDurationMs: number,
  sampledTimes: number[]
) => {
  if (typeof window.detectedStartMs !== 'number' || typeof window.detectedEndMs !== 'number') return [];

  const lastMs = getLastSampleMs(videoDurationMs);
  const sampled = new Set(sampledTimes);
  const times = new Set<number>();
  for (const edgeMs of [window.detectedStartMs, window.detectedEndMs]) {
    const fromMs = Math.max(0, edgeMs - CHUG_EDGE_REFINE_WINDOW_MS);
    const toMs = Math.min(lastMs, edgeMs + CHUG_EDGE_REFINE_WINDOW_MS);
    const firstMs = Math.ceil(fromMs / CHUG_FINE_STEP_MS) * CHUG_FINE_STEP_MS;
    for (let timeMs = firstMs; timeMs <= toMs; timeMs += CHUG_FINE_STEP_MS) {
      if (!sampled.has(timeMs)) times.add(timeMs);
    }
  }
  return [...times].sort((a, b) => a - b);
};
