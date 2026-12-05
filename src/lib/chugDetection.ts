export type ChugRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type ChugLandmark = {
  x: number;
  y: number;
  visibility?: number;
};

export type ChugPoint = {
  x: number;
  y: number;
};

export type ChugDetectionFrame = {
  timeMs: number;
  mouthBox: ChugRect | null;
  bottleBox: ChugRect | null;
  lowerFaceBox?: ChugRect | null;
  faceAnchor?: ChugPoint | null;
  mouthVisibility?: number | null;
  bottleScore?: number | null;
};

export type ChugDetectionFailure = 'no_contact' | 'too_short' | 'too_long' | 'low_confidence';

// When ok is false but a contact window was found, the timing fields are still
// filled in as hints for the verifier, who sets the real time by hand.
export type ChugDetectionResult = {
  ok: boolean;
  durationMs?: number;
  detectedStartMs?: number;
  detectedEndMs?: number;
  confidenceScore?: number;
  reason?: string;
  failure?: ChugDetectionFailure;
};

// A contact window needs at least this much steady contact to count.
const CONTACT_DEBOUNCE_MS = 120;
// Contact lost for longer than this ends a window; shorter losses are detector
// flicker (head tilted back, hand over the bottle) and are bridged.
export const CHUG_CONTACT_MERGE_GAP_MS = 900;
// When the face disappears but the bottle is still there, assume the face is
// where it was last seen for this long. Tilting the head back to drink is
// exactly when the face landmarker loses the face.
export const CHUG_FACE_HOLD_MS = 1500;
// Anything faster than this from a 33cl bottle is almost certainly a brush of
// the lips or a toast, not a chug. It goes to the verifier instead.
export const CHUG_MIN_PLAUSIBLE_MS = 1500;
// The database caps a chug at 15 seconds.
export const CHUG_MAX_DURATION_MS = 15000;
// Below this the time is a guess. It goes to the verifier instead.
export const CHUG_MIN_CONFIDENCE = 0.45;
const MOUTH_PADDING_X = 20;
const MOUTH_PADDING_Y = 20;
const CONTACT_PROXIMITY_PX = 24;
const LOWER_FACE_PROXIMITY_PX = 24;
const CONTACT_START_SCORE = 0.58;
const CONTACT_END_SCORE = 0.42;
const MOUTH_OCCLUDED_VISIBILITY = 0.45;

export const boxesOverlap = (a: ChugRect | null, b: ChugRect | null) => {
  if (!a || !b) return false;
  return a.x < b.x + b.width
    && a.x + a.width > b.x
    && a.y < b.y + b.height
    && a.y + a.height > b.y;
};

const expandRect = (rect: ChugRect, padding: number): ChugRect => ({
  x: rect.x - padding,
  y: rect.y - padding,
  width: rect.width + (padding * 2),
  height: rect.height + (padding * 2),
});

const boxesAreInContactRange = (mouthBox: ChugRect | null, bottleBox: ChugRect | null) => {
  if (!mouthBox || !bottleBox) return false;
  return boxesOverlap(expandRect(mouthBox, CONTACT_PROXIMITY_PX), bottleBox);
};

const clamp = (value: number, min = 0, max = 1) => Math.min(Math.max(value, min), max);

const getRectCenter = (rect: ChugRect): ChugPoint => ({
  x: rect.x + (rect.width / 2),
  y: rect.y + (rect.height / 2),
});

const getPointToRectDistance = (point: ChugPoint, rect: ChugRect) => {
  const closestX = Math.min(Math.max(point.x, rect.x), rect.x + rect.width);
  const closestY = Math.min(Math.max(point.y, rect.y), rect.y + rect.height);
  return Math.hypot(point.x - closestX, point.y - closestY);
};

const hasLowMouthVisibility = (visibility?: number | null) => (
  typeof visibility === 'number' && Number.isFinite(visibility) && visibility < MOUTH_OCCLUDED_VISIBILITY
);

const getFaceAnchorRadius = (frame: ChugDetectionFrame) => {
  if (frame.lowerFaceBox) {
    return Math.max(72, Math.min(150, Math.max(frame.lowerFaceBox.width, frame.lowerFaceBox.height) * 0.72));
  }
  return 96;
};

export const getChugContactScore = (frame: ChugDetectionFrame) => {
  const bottleBox = frame.bottleBox;
  if (!bottleBox) return 0;

  let score = 0;
  const mouthContact = boxesAreInContactRange(frame.mouthBox, bottleBox);
  if (mouthContact) score = Math.max(score, 0.95);

  const lowerFaceContact = frame.lowerFaceBox
    ? boxesOverlap(expandRect(frame.lowerFaceBox, LOWER_FACE_PROXIMITY_PX), bottleBox)
    : false;
  if (lowerFaceContact) score = Math.max(score, 0.74);

  const anchorDistance = frame.faceAnchor ? getPointToRectDistance(frame.faceAnchor, bottleBox) : Number.POSITIVE_INFINITY;
  const anchorContact = anchorDistance <= getFaceAnchorRadius(frame);
  if (anchorContact) score = Math.max(score, 0.66);

  const mouthOccluded = !frame.mouthBox || hasLowMouthVisibility(frame.mouthVisibility);
  if (mouthOccluded && (lowerFaceContact || anchorContact)) {
    score = Math.max(score, 0.86);
  }

  if (!mouthContact && frame.mouthBox && frame.lowerFaceBox) {
    const mouthCenter = getRectCenter(frame.mouthBox);
    const lowerFaceCenter = getRectCenter(frame.lowerFaceBox);
    const expectedMouthY = lowerFaceCenter.y;
    if (Math.abs(mouthCenter.y - expectedMouthY) > Math.max(36, frame.lowerFaceBox.height * 0.45) && lowerFaceContact) {
      score = Math.max(score, 0.8);
    }
  }

  const objectConfidence = typeof frame.bottleScore === 'number' && Number.isFinite(frame.bottleScore)
    ? clamp(frame.bottleScore)
    : 0.7;
  return Number(clamp(score * (0.85 + (objectConfidence * 0.15))).toFixed(3));
};

export const getMouthBoxFromLandmarks = (
  landmarks: ChugLandmark[] = [],
  videoWidth: number,
  videoHeight: number
): ChugRect | null => {
  if (landmarks.length === 0 || videoWidth <= 0 || videoHeight <= 0) return null;
  const xs = landmarks.map((landmark) => landmark.x * videoWidth);
  const ys = landmarks.map((landmark) => landmark.y * videoHeight);
  const minX = Math.min(...xs) - MOUTH_PADDING_X;
  const maxX = Math.max(...xs) + MOUTH_PADDING_X;
  const minY = Math.min(...ys) - MOUTH_PADDING_Y;
  const maxY = Math.max(...ys) + MOUTH_PADDING_Y;
  return {
    x: Math.round(minX),
    y: Math.round(minY),
    width: Math.round(maxX - minX),
    height: Math.round(maxY - minY),
  };
};

export const getFaceBoxFromLandmarks = (
  landmarks: ChugLandmark[] = [],
  videoWidth: number,
  videoHeight: number
): ChugRect | null => {
  if (landmarks.length === 0 || videoWidth <= 0 || videoHeight <= 0) return null;
  const xs = landmarks.map((landmark) => landmark.x * videoWidth);
  const ys = landmarks.map((landmark) => landmark.y * videoHeight);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return {
    x: Math.round(minX),
    y: Math.round(minY),
    width: Math.round(maxX - minX),
    height: Math.round(maxY - minY),
  };
};

export const getLowerFaceBoxFromFaceBox = (faceBox: ChugRect | null): ChugRect | null => {
  if (!faceBox) return null;
  const y = faceBox.y + (faceBox.height * 0.44);
  const height = faceBox.height * 0.62;
  const xPadding = faceBox.width * 0.16;
  return {
    x: Math.round(faceBox.x - xPadding),
    y: Math.round(y),
    width: Math.round(faceBox.width + (xPadding * 2)),
    height: Math.round(height),
  };
};

export const getFaceAnchorFromLandmarks = (
  landmarks: ChugLandmark[] = [],
  videoWidth: number,
  videoHeight: number
): ChugPoint | null => {
  const landmark = landmarks[1] || landmarks[4] || landmarks[0];
  if (!landmark || videoWidth <= 0 || videoHeight <= 0) return null;
  return {
    x: Math.round(landmark.x * videoWidth),
    y: Math.round(landmark.y * videoHeight),
  };
};

export const getAverageLandmarkVisibility = (landmarks: ChugLandmark[] = []) => {
  const visibleValues = landmarks
    .map((landmark) => landmark.visibility)
    .filter((visibility): visibility is number => typeof visibility === 'number' && Number.isFinite(visibility));
  if (visibleValues.length === 0) return null;
  return visibleValues.reduce((sum, visibility) => sum + visibility, 0) / visibleValues.length;
};

const hasUsableFrameSignal = (frame: ChugDetectionFrame) => (
  Boolean(frame.bottleBox && (frame.mouthBox || frame.lowerFaceBox || frame.faceAnchor))
);

const hasFaceSignal = (frame: ChugDetectionFrame) => (
  Boolean(frame.mouthBox || frame.lowerFaceBox || frame.faceAnchor)
);

type ScoredChugFrame = {
  timeMs: number;
  score: number;
  usable: boolean;
};

type ChugContactWindow = {
  startMs: number;
  endMs: number;
};

const NO_CONTACT_REASON = 'No stable mouth and bottle contact detected.';
const TOO_SHORT_REASON = 'That looked too quick to time automatically. Send it to your mate to time.';
const TOO_LONG_REASON = 'That looked longer than 15 seconds. Send it to your mate to time.';
const LOW_CONFIDENCE_REASON = 'The camera lost the face or bottle too often to time this. Send it to your mate to time.';

export const scoreChugFrames = (frames: ChugDetectionFrame[]): ScoredChugFrame[] => {
  const scored: ScoredChugFrame[] = [];
  let lastFaceFrame: ChugDetectionFrame | null = null;

  for (const frame of frames) {
    if (hasFaceSignal(frame)) {
      lastFaceFrame = frame;
      scored.push({ timeMs: frame.timeMs, score: getChugContactScore(frame), usable: hasUsableFrameSignal(frame) });
      continue;
    }

    if (lastFaceFrame && frame.timeMs - lastFaceFrame.timeMs <= CHUG_FACE_HOLD_MS) {
      // The mouth itself is hidden, so only the lower face and anchor are held.
      const heldFrame: ChugDetectionFrame = {
        ...frame,
        mouthBox: null,
        mouthVisibility: 0,
        lowerFaceBox: lastFaceFrame.lowerFaceBox ?? null,
        faceAnchor: lastFaceFrame.faceAnchor ?? null,
      };
      scored.push({ timeMs: frame.timeMs, score: getChugContactScore(heldFrame), usable: false });
      continue;
    }

    scored.push({ timeMs: frame.timeMs, score: getChugContactScore(frame), usable: false });
  }

  return scored;
};

export const findChugContactWindows = (scored: ScoredChugFrame[]): ChugContactWindow[] => {
  const windows: ChugContactWindow[] = [];
  let current: { startMs: number; lastContactMs: number; contactFrames: number; gapStartMs: number | null } | null = null;

  const closeCurrent = () => {
    if (!current) return;
    const lastsLongEnough = current.contactFrames >= 2 && current.lastContactMs - current.startMs >= CONTACT_DEBOUNCE_MS;
    if (lastsLongEnough) {
      windows.push({ startMs: current.startMs, endMs: current.gapStartMs ?? current.lastContactMs });
    }
    current = null;
  };

  for (const frame of scored) {
    // Hysteresis: harder to start a window than to stay in one.
    const touching = frame.score >= (current ? CONTACT_END_SCORE : CONTACT_START_SCORE);

    if (touching) {
      if (current && current.gapStartMs !== null && frame.timeMs - current.gapStartMs > CHUG_CONTACT_MERGE_GAP_MS) {
        closeCurrent();
      }
      if (!current) {
        current = { startMs: frame.timeMs, lastContactMs: frame.timeMs, contactFrames: 0, gapStartMs: null };
      }
      current.lastContactMs = frame.timeMs;
      current.contactFrames += 1;
      current.gapStartMs = null;
      continue;
    }

    if (!current) continue;
    if (current.gapStartMs === null) current.gapStartMs = frame.timeMs;
    if (frame.timeMs - current.gapStartMs > CHUG_CONTACT_MERGE_GAP_MS) closeCurrent();
  }

  closeCurrent();
  return windows;
};

const getWindowConfidence = (scored: ScoredChugFrame[], window: ChugContactWindow) => {
  const inside = scored.filter((frame) => frame.timeMs >= window.startMs && frame.timeMs < window.endMs);
  if (inside.length === 0) return 0.1;
  const usableRatio = inside.filter((frame) => frame.usable).length / inside.length;
  const averageScore = inside.reduce((sum, frame) => sum + frame.score, 0) / inside.length;
  return Number(clamp((usableRatio * 0.35) + (averageScore * 0.65), 0.1, 1).toFixed(2));
};

export const analyzeChugContactFrames = (frames: ChugDetectionFrame[] = []): ChugDetectionResult => {
  const scored = scoreChugFrames([...frames].sort((a, b) => a.timeMs - b.timeMs));
  const windows = findChugContactWindows(scored);
  if (windows.length === 0) {
    return { ok: false, failure: 'no_contact', reason: NO_CONTACT_REASON };
  }

  // The chug is the longest contact, not the first: a toast or a sip before
  // the real attempt must not win.
  const best = windows.reduce((longest, window) => (
    window.endMs - window.startMs > longest.endMs - longest.startMs ? window : longest
  ));
  const timing = {
    durationMs: best.endMs - best.startMs,
    detectedStartMs: best.startMs,
    detectedEndMs: best.endMs,
    confidenceScore: getWindowConfidence(scored, best),
  };

  if (timing.durationMs < CHUG_MIN_PLAUSIBLE_MS) {
    return { ok: false, failure: 'too_short', reason: TOO_SHORT_REASON, ...timing };
  }
  if (timing.durationMs > CHUG_MAX_DURATION_MS) {
    return { ok: false, failure: 'too_long', reason: TOO_LONG_REASON, ...timing };
  }
  if (timing.confidenceScore < CHUG_MIN_CONFIDENCE) {
    return { ok: false, failure: 'low_confidence', reason: LOW_CONFIDENCE_REASON, ...timing };
  }
  return { ok: true, ...timing };
};
