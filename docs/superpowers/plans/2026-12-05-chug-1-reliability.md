# Chug Reliability Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Chug timing survives real phone videos, giving up on a chug never leaves a drink behind, proof videos are really deleted after review or expiry, and overdue attempts stop showing as pending.

**Architecture:**
- **Detection (`src/lib/chugDetection.ts`):** sampled frames are scored for mouth-to-bottle contact.
  - A face lost for up to 1.5 s is held at its last position.
  - Contact windows use hysteresis, and gaps up to 0.9 s are merged.
  - The longest window wins. A failure says why (`no_contact`, `too_short`, `too_long`, `low_confidence`) and keeps the window as a hint for the verifier.
- **Flow (`src/lib/useChugAttemptFlow.ts`):** one hook runs the chug flow for both the live night (`RecordScreen`) and the edit screen (`EditSessionScreen`).
  - The 33cl beer is logged only when the attempt is saved.
  - If saving fails, both the beer and the uploaded proof are removed again.
- **Proof deletion:** `review_chug_attempt` and the expiry sweep no longer delete from `storage.objects` in SQL. They add paths to a private queue table.
  - A pg_cron job runs every 15 minutes. It expires overdue attempts and, when the queue has paths, calls the `cleanup-chug-proofs` edge function.
  - The edge function deletes the files through the Storage API.
- **Feed:** an attempt past its deadline reads as expired even before the sweep has run.

**Tech Stack:**
- Expo SDK 54 / React Native 0.81 with react-native-web (the PWA)
- Supabase Postgres (plpgsql, RLS, pg_cron, pg_net, Vault) and a Deno edge function
- Tests: plain Node scripts with `node:assert`, and PGlite for SQL

**Order:** this is plan 1 of 4 for the chug improvements. Run them in order, each on top of the one before:
1. `2026-12-05-chug-1-reliability.md`: detection, phantom drinks, proof deletion, expired label
2. `2026-12-05-chug-2-analysis-speed.md`: model caching, faster analysis, progress, size check
3. `2026-12-05-chug-3-verifier-timing.md`: start and end markers for the verifier, no autoplay
4. `2026-12-05-chug-4-in-app-camera.md`: recording inside the app on the web

---

## Why each change

- **Detection.** The old detector needed nearly unbroken contact: a gap over 160 ms ended the start, and 300 ms without contact ended the chug. A head tilt that hides the mouth, or a bottle the detector misses for half a second, cut a 5 second chug into pieces. Then it failed or timed only one piece. A sip before the real chug could also become "the chug". It never said why it failed.
- **Phantom drinks.** Choosing the beer in the chug modal inserted a `session_beers` row straight away (`onCreateBeer`). Closing the modal, a failed analysis or a failed upload left that drink on the night.
- **Proof deletion.** `review_chug_attempt` and `expire_stale_chug_attempts` ran `delete from storage.objects`. Supabase now blocks SQL deletes on the storage tables. Where they still run, they remove only the row and leave the file in the bucket. The Storage API is the supported way to delete ([Supabase docs: deleting objects](https://supabase.com/docs/guides/storage/management/delete-objects)).
- **Expiry.** The expiry job was unscheduled in June over connection-pool worries and never came back. Five other pg_cron jobs run today, one of them every 15 minutes, so one more light job is in line with them.
- **Feed label.** Until the sweep ran, an overdue attempt still said "Pending manual timing" on the feed.

---

## Ground rules for whoever runs this

- **Git:**
  - Work on branch `ccr-99f5b96e-fwj4i6`. Never push to master without the user saying so.
  - End every commit message with these two lines (the commit steps below already do):
    ```
    Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
    Claude-Session: https://claude.ai/code/session_01A8tAoZbzxSfEpAv6EesLza
    ```
- **Tests:**
  - Unit tests are plain scripts: `node scripts/<name>.test.js`. They print a `... checks passed` line and exit 0. A failed `assert` exits non-zero.
  - Many of them read source files and match patterns. Keep the code exactly as written here, or update the pattern in the same step.
  - UI strings must not contain the middle dot `·`; `scripts/polishRedesign.test.js` rejects it.
- **SQL checks:** they need PGlite, which is not a dependency.
  - If `node_modules/@electric-sql/pglite` is missing, run `npm i --no-save @electric-sql/pglite` once.
  - Then run `node scripts/sql/<name>.check.mjs`.

- **Code changes:** steps that change an existing file give a patch. Run the block from the repository root; `git apply` refuses the whole patch if the file is not as this plan expects, so nothing half-applies.
- **Type check:** `npx tsc --noEmit` prints nothing when it passes.
- **Browser checks:** they run against the built PWA. `npx expo export --platform web` writes `dist/`, then run the scripts in `scripts/qa/`. Playwright and Chromium are pre-installed; do not run `playwright install`.

## File map

| File | Status | Responsibility |
| --- | --- | --- |
| `src/lib/chugDetection.ts` | modify | Frame scoring with a face hold, contact windows, failure kinds and hints |
| `scripts/chugDetection.test.js` | modify | Realistic 10 fps frame streams: lost face, lost bottle, sips, brushes, long and patchy videos |
| `src/lib/chugAttempts.ts` | modify | `getEffectiveChugStatus`, used by the feed's chug stat |
| `scripts/chugAttempts.test.js` | modify | Overdue attempts read as expired |
| `src/lib/chugMutualFollowers.ts` | new | The verifier list loader both screens used to copy |
| `src/lib/chugProofStorage.ts` | modify | `removeChugProofVideo`, to roll back an upload |
| `src/lib/useChugAttemptFlow.ts` | new | The whole chug flow: open, pick, record, analyze, save, roll back |
| `scripts/chugAttemptFlow.test.js` | new | Source checks for the hook and both screens |
| `src/components/ChugAttemptModal.tsx` | modify | Shows the chosen beer without logging it; a Change button |
| `src/screens/RecordScreen.tsx` | modify | Uses the hook; says how to log and remove the chug beer |
| `src/screens/EditSessionScreen.tsx` | modify | The same |
| `scripts/chugRecordScreen.test.js`, `scripts/chugEditSession.test.js` | modify | Checks that moved to the hook test are dropped |
| `supabase/migrations/20261205130000_queue_chug_proof_cleanup.sql` | new | Deletion queue, review and expiry functions, maintenance job |
| `scripts/sql/chugProofCleanup.check.mjs` | new | The migration on PGlite |
| `supabase/functions/cleanup-chug-proofs/index.ts` | new | Deletes queued files through the Storage API |
| `supabase/config.toml` | modify | The function takes the webhook secret, not a user token |
| `scripts/chugProofCleanup.test.js` | new | Source checks for the migration, function and config |
| `package.json` | modify | `test:chug-flow`, `test:chug-proof-cleanup` |

---

### Task 1: Segment-based chug detection

**Files:**
- Modify: `src/lib/chugDetection.ts`
- Test: `scripts/chugDetection.test.js`

The detector gets a list of frames, each with the mouth box, the bottle box and the face geometry. Three steps turn it into a time:
1. **Score:** each frame gets a contact score. A face that drops out is held at its last position for up to `CHUG_FACE_HOLD_MS` (1.5 s). A held frame counts as not usable for confidence.
2. **Windows:** contact starts at a score of 0.58 and ends below 0.42. A gap of up to `CHUG_CONTACT_MERGE_GAP_MS` (0.9 s) does not end a window. A window needs two contact frames and at least 120 ms.
3. **Pick:** the longest window wins.
   - Shorter than 1.5 s is `too_short`; longer than 15 s is `too_long`.
   - A confidence below 0.45 is `low_confidence`. Confidence is 35% the share of usable frames and 65% the average score.
   - When a window was found, a failure still returns its start and end as a hint.

- [ ] **Step 1: Write the failing tests**

These go at the end of the existing test file. They build realistic 10 fps streams instead of hand-placed frames.

Apply this change to `scripts/chugDetection.test.js`:

```bash
git apply <<'PATCH'
--- a/scripts/chugDetection.test.js
+++ b/scripts/chugDetection.test.js
@@ -145,4 +145,79 @@
 assert.equal(failed.ok, false);
 assert.equal(failed.reason, 'No stable mouth and bottle contact detected.');
 
+// Real analysis samples a frame every 100ms. These streams model what the
+// detectors report during a chug filmed from the recommended angle.
+const realisticMouth = { x: 500, y: 400, width: 120, height: 70 };
+const realisticLowerFace = { x: 470, y: 380, width: 180, height: 140 };
+const realisticAnchor = { x: 560, y: 360 };
+const bottleAtMouth = { x: 540, y: 380, width: 90, height: 260 };
+const bottleAway = { x: 900, y: 700, width: 90, height: 260 };
+
+const buildStream = (totalMs, stateAt) => {
+  const stream = [];
+  for (let timeMs = 0; timeMs <= totalMs; timeMs += 100) {
+    const state = stateAt(timeMs);
+    const faceLost = state === 'faceLost';
+    stream.push({
+      timeMs,
+      mouthBox: faceLost ? null : realisticMouth,
+      lowerFaceBox: faceLost ? null : realisticLowerFace,
+      faceAnchor: faceLost ? null : realisticAnchor,
+      bottleBox: state === 'bottleLost' ? null : state === 'away' ? bottleAway : bottleAtMouth,
+      bottleScore: 0.6,
+    });
+  }
+  return stream;
+};
+const chugFrom = (startMs, endMs, extra = () => null) => (timeMs) => (
+  extra(timeMs) || (timeMs >= startMs && timeMs < endMs ? 'contact' : 'away')
+);
+
+const clean = analyzeChugContactFrames(buildStream(12000, chugFrom(2000, 7000)));
+assert.equal(clean.ok, true);
+assert.equal(clean.detectedStartMs, 2000);
+assert.equal(clean.detectedEndMs, 7000);
+assert.equal(clean.durationMs, 5000);
+
+for (const lostMs of [400, 1000]) {
+  const faceLost = analyzeChugContactFrames(buildStream(12000, chugFrom(2000, 7000, (timeMs) => (
+    timeMs >= 4000 && timeMs < 4000 + lostMs ? 'faceLost' : null
+  ))));
+  assert.equal(faceLost.ok, true, `losing the face for ${lostMs}ms while the head is tilted back keeps timing`);
+  assert.equal(faceLost.durationMs, 5000, `losing the face for ${lostMs}ms does not cut the chug short`);
+}
+
+const bottleLost = analyzeChugContactFrames(buildStream(12000, chugFrom(2000, 7000, (timeMs) => (
+  timeMs >= 4000 && timeMs < 4600 ? 'bottleLost' : null
+))));
+assert.equal(bottleLost.durationMs, 5000, 'a 600ms bottle detection dropout is bridged');
+
+const sipFirst = analyzeChugContactFrames(buildStream(12000, chugFrom(3000, 8000, (timeMs) => (
+  timeMs >= 500 && timeMs < 1000 ? 'contact' : null
+))));
+assert.equal(sipFirst.ok, true);
+assert.equal(sipFirst.detectedStartMs, 3000, 'the longest contact is the chug, not the first one');
+assert.equal(sipFirst.durationMs, 5000);
+
+const brush = analyzeChugContactFrames(buildStream(6000, chugFrom(2000, 2400)));
+assert.equal(brush.ok, false, 'a brush of the lips is not a chug');
+assert.equal(brush.failure, 'too_short');
+assert.equal(brush.detectedStartMs, 2000, 'a rejected window is still offered as a hint');
+assert.equal(brush.detectedEndMs, 2400);
+
+const marathon = analyzeChugContactFrames(buildStream(20000, chugFrom(1000, 17000)));
+assert.equal(marathon.ok, false, 'over 15 seconds cannot be stored as a timed chug');
+assert.equal(marathon.failure, 'too_long');
+
+const flickering = analyzeChugContactFrames(buildStream(12000, (timeMs) => {
+  if (timeMs < 2000 || timeMs >= 7000) return 'away';
+  // The bottle is found in only one frame in three.
+  return timeMs % 300 === 0 ? 'contact' : 'bottleLost';
+}));
+assert.equal(flickering.ok, false, 'a window with little real signal is not trusted');
+assert.equal(flickering.failure, 'low_confidence');
+assert.ok(typeof flickering.durationMs === 'number', 'a low-confidence window is still offered as a hint');
+
+assert.equal(failed.failure, 'no_contact');
+
 console.log('chug detection checks passed');
PATCH
```

- [ ] **Step 2: Run them to see them fail**

Run: `node scripts/chugDetection.test.js`
Expected: FAIL with `AssertionError [ERR_ASSERTION]: losing the face for 400ms does not cut the chug short`.

- [ ] **Step 3: Replace the detector**

The geometry helpers at the top are unchanged. Everything from the constants down is new.

Replace the whole of `src/lib/chugDetection.ts`:

```ts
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
```

- [ ] **Step 4: Run the tests again**

Run: `node scripts/chugDetection.test.js`
Expected: PASS, ending with `chug detection checks passed`.

- [ ] **Step 5: Commit**

```bash
git add src/lib/chugDetection.ts \
  scripts/chugDetection.test.js
git commit -q -F - <<'MSG'
fix(chug): time chugs from merged contact windows, not unbroken contact

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoZbzxSfEpAv6EesLza
MSG
```

---

### Task 2: Overdue attempts read as expired

**Files:**
- Modify: `src/lib/chugAttempts.ts`
- Test: `scripts/chugAttempts.test.js`

The sweep only runs every 15 minutes. `getEffectiveChugStatus` treats an `unverified` attempt whose `expiresAt` has passed as `expired`. `getVisibleChugStat`, which the feed card uses (`src/screens/FeedScreen.tsx`), now goes through it. The feed already loads `expires_at` through `get_session_chug_attempt_summaries`, and `mapChugAttemptRow` maps it to `expiresAt`.

- [ ] **Step 1: Write the failing tests**

Apply this change to `scripts/chugAttempts.test.js`:

```bash
git apply <<'PATCH'
--- a/scripts/chugAttempts.test.js
+++ b/scripts/chugAttempts.test.js
@@ -41,6 +41,7 @@
   getChugBeerOptions,
   getFastestVisibleChugAttempt,
   getChugStatSubtitle,
+  getEffectiveChugStatus,
   getVisibleChugStat,
   isBottleChugEligibleBeer,
   mapChugAttemptRow,
@@ -94,6 +95,25 @@
 assert.equal(getVisibleChugStat([expiredAttempt, pendingAttempt]).kind, 'pending_manual');
 assert.equal(getVisibleChugStat([expiredAttempt, pendingAttempt, ...attempts]).kind, 'timed');
 assert.equal(getFastestVisibleChugAttempt([expiredAttempt, ...attempts]).id, 'fast');
+
+// An open attempt past its deadline counts as expired before the sweep runs.
+const reviewNow = Date.parse('2026-06-03T12:00:00Z');
+const overduePending = { ...pendingAttempt, id: 'overdue-pending', expiresAt: '2026-06-02T12:00:00Z' };
+const openPending = { ...pendingAttempt, id: 'open-pending', expiresAt: '2026-06-04T12:00:00Z' };
+const overdueTimed = {
+  id: 'overdue-timed',
+  sessionId: 's1',
+  status: 'unverified',
+  timingSource: 'ai',
+  durationMs: 2000,
+  expiresAt: '2026-06-02T12:00:00Z',
+};
+assert.equal(getEffectiveChugStatus(overduePending, reviewNow), 'expired');
+assert.equal(getEffectiveChugStatus(openPending, reviewNow), 'unverified');
+assert.equal(getEffectiveChugStatus({ status: 'verified', expiresAt: '2026-06-02T12:00:00Z' }, reviewNow), 'verified', 'a reviewed attempt never expires');
+assert.equal(getVisibleChugStat([overduePending], reviewNow).kind, 'expired', 'an overdue pending attempt shows as expired');
+assert.equal(getVisibleChugStat([openPending], reviewNow).kind, 'pending_manual');
+assert.equal(getVisibleChugStat([overdueTimed, attempts[0]], reviewNow).attempt.id, 'slow', 'an overdue unreviewed time is not the fastest chug');
 
 assert.deepEqual(
   mapChugAttemptRow({
PATCH
```

- [ ] **Step 2: Run them to see them fail**

Run: `node scripts/chugAttempts.test.js`
Expected: FAIL with `TypeError: getEffectiveChugStatus is not a function`.

- [ ] **Step 3: Add the effective status**

Apply this change to `src/lib/chugAttempts.ts`:

```bash
git apply <<'PATCH'
--- a/src/lib/chugAttempts.ts
+++ b/src/lib/chugAttempts.ts
@@ -98,15 +98,30 @@
   return `${volume} ${container} - ${formatChugStatusLabel(attempt.status)}`;
 };
 
-export const getFastestVisibleChugAttempt = <T extends Pick<SessionChugAttempt, 'status' | 'durationMs'>>(
-  attempts: T[] = []
+type ChugDeadlineFields = Pick<SessionChugAttempt, 'status'> & { expiresAt?: string | null };
+
+// The expiry sweep runs every 15 minutes, so an open attempt can still say
+// 'unverified' for a while after its deadline. Treat it as expired already.
+export const getEffectiveChugStatus = (
+  attempt: ChugDeadlineFields,
+  nowMs = Date.now()
+): ChugVerificationStatus => {
+  if (attempt.status !== 'unverified' || !attempt.expiresAt) return attempt.status;
+  const deadlineMs = Date.parse(attempt.expiresAt);
+  return Number.isFinite(deadlineMs) && deadlineMs <= nowMs ? 'expired' : 'unverified';
+};
+
+export const getFastestVisibleChugAttempt = <T extends Pick<SessionChugAttempt, 'status' | 'durationMs'> & { expiresAt?: string | null }>(
+  attempts: T[] = [],
+  nowMs = Date.now()
 ) => {
   return [...attempts]
-    .filter((attempt) => (
-      (attempt.status === 'verified' || attempt.status === 'unverified')
-      && typeof attempt.durationMs === 'number'
-      && attempt.durationMs > 0
-    ))
+    .filter((attempt) => {
+      const status = getEffectiveChugStatus(attempt, nowMs);
+      return (status === 'verified' || status === 'unverified')
+        && typeof attempt.durationMs === 'number'
+        && attempt.durationMs > 0;
+    })
     .sort((a, b) => (a.durationMs || 0) - (b.durationMs || 0))[0] || null;
 };
 
@@ -116,17 +131,18 @@
   | { kind: 'expired'; attempt: SessionChugAttempt };
 
 export const getVisibleChugStat = (
-  attempts: SessionChugAttempt[] = []
+  attempts: SessionChugAttempt[] = [],
+  nowMs = Date.now()
 ): VisibleChugStat | null => {
-  const fastest = getFastestVisibleChugAttempt(attempts);
+  const fastest = getFastestVisibleChugAttempt(attempts, nowMs);
   if (fastest) return { kind: 'timed', attempt: fastest };
 
   const pendingManual = attempts.find((attempt) => (
-    attempt.status === 'unverified' && attempt.timingSource === 'pending_manual'
+    getEffectiveChugStatus(attempt, nowMs) === 'unverified' && attempt.timingSource === 'pending_manual'
   ));
   if (pendingManual) return { kind: 'pending_manual', attempt: pendingManual };
 
-  const expired = attempts.find((attempt) => attempt.status === 'expired');
+  const expired = attempts.find((attempt) => getEffectiveChugStatus(attempt, nowMs) === 'expired');
   return expired ? { kind: 'expired', attempt: expired } : null;
 };
 
PATCH
```

- [ ] **Step 4: Run the tests again, and the feed test that uses the stat**

Run: `node scripts/chugAttempts.test.js && node scripts/chugFeedStats.test.js`
Expected: PASS, ending with `chug feed stat checks passed`.

- [ ] **Step 5: Commit**

```bash
git add src/lib/chugAttempts.ts \
  scripts/chugAttempts.test.js
git commit -q -F - <<'MSG'
fix(chug): show overdue attempts as expired before the sweep runs

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoZbzxSfEpAv6EesLza
MSG
```

---

### Task 3: One chug flow hook

**Files:**
- Create: `src/lib/chugMutualFollowers.ts`
- Create: `src/lib/useChugAttemptFlow.ts`
- Modify: `src/lib/chugProofStorage.ts`
- Modify: `package.json`
- Test: `scripts/chugAttemptFlow.test.js`

Today `RecordScreen` and `EditSessionScreen` each carry a copy of the flow: about 300 lines of state, recording, analysis and saving. The hook replaces both copies. The screens only tell it how to log the beer (`persistChugBeer`) and how to remove it again (`discardChugBeer`), because each screen keeps its own drink list.

`saveChugAttempt` works in this order: upload the proof, log the beer, insert the attempt, notify the verifier. If any step fails, it removes the beer and the uploaded file. `resetChugFlow` is stable, and an effect resets the flow whenever `sessionId` changes, so the screens never need to call it.

- [ ] **Step 1: Write the failing test**

The checks on the screens come in Task 4.

Create `scripts/chugAttemptFlow.test.js`:

```js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (relativePath) => fs.readFileSync(path.resolve(__dirname, '..', relativePath), 'utf8');
const hookSource = read('src/lib/useChugAttemptFlow.ts');
const followersSource = read('src/lib/chugMutualFollowers.ts');
const storageSource = read('src/lib/chugProofStorage.ts');

assert.match(followersSource, /export const loadMutualFollowers/, 'mutual followers should load from one shared helper');
assert.match(storageSource, /export const removeChugProofVideo/, 'storage should be able to roll back an uploaded proof');

// Recording and analysis.
assert.match(hookSource, /ImagePicker\.launchCameraAsync\(\{[\s\S]*mediaTypes:\s*\['videos'\]/, 'flow should launch camera in video mode');
assert.match(hookSource, /videoMaxDuration:\s*CHUG_VIDEO_MAX_SECONDS/, 'flow should ask native cameras to cap the video');
assert.match(hookSource, /analyzeChugVideo/, 'flow should analyze chug video locally');
assert.match(hookSource, /const \[chugAnalyzing, setChugAnalyzing\]/, 'flow should separate analysis progress from general busy state');
assert.match(hookSource, /const \[chugSkippingAnalysis, setChugSkippingAnalysis\]/, 'flow should track skip-save progress separately');
assert.match(hookSource, /chugAnalysisRunRef/, 'flow should ignore stale analysis results after skipping');
assert.match(hookSource, /setChugTimingHint/, 'a rejected analysis should keep its window as a hint for the verifier');

// The beer is logged only when the attempt is saved.
assert.doesNotMatch(hookSource, /persistChugBeer\([^)]*\)[\s\S]*?const recordChugVideo/, 'choosing a beer should not log it');
const saveBody = hookSource.slice(hookSource.indexOf('const saveChugAttempt'), hookSource.indexOf('const acceptChugAttempt'));
assert.ok(saveBody.length > 0, 'saveChugAttempt should exist');
assert.ok(
  saveBody.indexOf('uploadChugProofVideo') < saveBody.indexOf('persistChugBeer(') &&
  saveBody.indexOf('persistChugBeer(') < saveBody.indexOf(".from('session_chug_attempts')"),
  'save should upload, then log the beer, then insert the attempt'
);
assert.match(saveBody, /discardChugBeer\(chugBeer\)/, 'a failed save should remove the beer it logged');
assert.match(saveBody, /removeChugProofVideo\(videoPath\)/, 'a failed save should remove the proof it uploaded');
assert.match(saveBody, /session_beer_id:\s*chugBeer\.id/, 'the attempt should point at the beer logged for it');
assert.match(saveBody, /ai_duration_ms:\s*durationMs/, 'save should preserve the original AI timing');
assert.match(saveBody, /timing_source:\s*timingSource/, 'save should persist the timing source');
assert.match(saveBody, /duration_ms:\s*durationMs/, 'save should allow a missing pending-manual duration');
assert.match(saveBody, /detected_start_ms:\s*markers\?\.detectedStartMs \?\? null/, 'pending-manual attempts should carry the hint window');
assert.match(saveBody, /type:\s*'chug_verification'/, 'save should notify the chosen verifier');
assert.match(hookSource, /timingSource: 'ai' \| 'pending_manual'/, 'flow should save timed and pending-manual attempts');
assert.match(hookSource, /allowWhileBusy\?: boolean/, 'manual skip should be able to save while analysis is busy');

// Stable reset, and a fresh flow whenever the session changes.
assert.match(hookSource, /const resetChugFlow = useCallback\(\(\) => \{[\s\S]*?\}, \[\]\);/, 'reset should be stable');
assert.match(hookSource, /useEffect\(\(\) => \{\s*resetChugFlow\(\);\s*\}, \[resetChugFlow, sessionId\]\);/, 'a new session should reset the flow');

// Modal wiring.
for (const prop of ['onSelectBeer: selectChugBeer', 'onClearBeer: clearChugBeer', 'onSubmitManualTiming: sendChugForManualTiming', 'onSkipAnalysis: skipChugAnalysis']) {
  assert.ok(hookSource.includes(prop), `hook should wire ${prop}`);
}

console.log('chug attempt flow checks passed');
```

- [ ] **Step 2: Run it to see it fail**

Run: `node scripts/chugAttemptFlow.test.js`
Expected: FAIL with `Error: ENOENT: no such file or directory, open '<repo>/src/lib/useChugAttemptFlow.ts'`.

- [ ] **Step 3: Move the verifier list loader into its own file**

Create `src/lib/chugMutualFollowers.ts`:

```ts
import { supabase } from './supabase';

export type MutualFollowerProfile = {
  id: string;
  username?: string | null;
  avatar_url?: string | null;
};

type FollowOutRow = {
  following_id: string;
};

type FollowInRow = {
  follower_id: string;
};

// A chug verifier must be a mutual follower: you follow them and they follow you.
export const loadMutualFollowers = async (): Promise<MutualFollowerProfile[]> => {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return [];

  const [followingResult, followersResult] = await Promise.all([
    supabase.from('follows').select('following_id').eq('follower_id', user.id),
    supabase.from('follows').select('follower_id').eq('following_id', user.id),
  ]);

  if (followingResult.error) throw followingResult.error;
  if (followersResult.error) throw followersResult.error;

  const followers = new Set(((followersResult.data || []) as FollowInRow[]).map((row) => row.follower_id));
  const mutualIds = ((followingResult.data || []) as FollowOutRow[])
    .map((row) => row.following_id)
    .filter((id) => followers.has(id));

  if (mutualIds.length === 0) return [];

  const { data, error } = await supabase
    .from('profiles')
    .select('id, username, avatar_url')
    .in('id', mutualIds)
    .order('username', { ascending: true });

  if (error) throw error;
  return (data || []) as MutualFollowerProfile[];
};
```

- [ ] **Step 4: Add the upload rollback to proof storage**

Apply this change to `src/lib/chugProofStorage.ts`:

```bash
git apply <<'PATCH'
--- a/src/lib/chugProofStorage.ts
+++ b/src/lib/chugProofStorage.ts
@@ -105,3 +105,10 @@
   if (error) throw error;
   return data.signedUrl;
 };
+
+// Rolls back a proof whose attempt then failed to save. The storage policy lets
+// owners delete files in their own folder.
+export const removeChugProofVideo = async (path: string) => {
+  const { error } = await supabase.storage.from(CHUG_VIDEO_BUCKET).remove([path]);
+  if (error) throw error;
+};
PATCH
```

- [ ] **Step 5: Create the hook**

Create `src/lib/useChugAttemptFlow.ts`:

```ts
import { useCallback, useEffect, useRef, useState } from 'react';
import * as ImagePicker from 'expo-image-picker';

import { CHUG_CONTAINER_TYPE, CHUG_REQUIRED_VOLUME, CHUG_VIDEO_MAX_SECONDS } from './chugAttempts';
import { analyzeChugVideo } from './chugMediaPipe';
import { loadMutualFollowers, MutualFollowerProfile } from './chugMutualFollowers';
import {
  chugVideoFromPickerAsset,
  removeChugProofVideo,
  SelectedChugVideo,
  uploadChugProofVideo,
} from './chugProofStorage';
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
  const [chugSkippingAnalysis, setChugSkippingAnalysis] = useState(false);
  const [chugNeedsManualTiming, setChugNeedsManualTiming] = useState(false);
  const [chugError, setChugError] = useState<string | null>(null);
  const [chugSelectedBeerName, setChugSelectedBeerName] = useState<string | null>(null);
  const [chugSelectedVerifierId, setChugSelectedVerifierId] = useState<string | null>(null);
  const [chugAnalysisPreview, setChugAnalysisPreview] = useState<ChugAnalysisPreview | null>(null);
  const [chugTimingHint, setChugTimingHint] = useState<ChugTimingHint | null>(null);
  const [chugVideo, setChugVideo] = useState<SelectedChugVideo | null>(null);
  const [mutualFollowers, setMutualFollowers] = useState<MutualFollowerProfile[]>([]);
  const chugAnalysisRunRef = useRef(0);

  // Stable, so screens can call it from their own useCallback loaders.
  const resetChugFlow = useCallback(() => {
    setChugVisible(false);
    setChugBusy(false);
    setChugAnalyzing(false);
    setChugSkippingAnalysis(false);
    setChugNeedsManualTiming(false);
    setChugError(null);
    setChugSelectedBeerName(null);
    setChugSelectedVerifierId(null);
    setChugAnalysisPreview(null);
    setChugTimingHint(null);
    setChugVideo(null);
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
    setChugBusy(true);

    try {
      const analysis = await analyzeChugVideo(preparedVideo);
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
        setChugBusy(false);
      }
    }
  };

  const recordChugVideo = async () => {
    if (!sessionId || !chugSelectedBeerName || !chugSelectedVerifierId || chugBusy || chugSkippingAnalysis) return;

    setChugBusy(true);
    setChugError(null);
    setChugAnalysisPreview(null);
    setChugTimingHint(null);
    setChugNeedsManualTiming(false);
    setChugVideo(null);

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
    },
  };
};
```

- [ ] **Step 6: Run the test again, and the type check**

Run: `node scripts/chugAttemptFlow.test.js`
Expected: PASS, ending with `chug attempt flow checks passed`.

Run: `npx tsc --noEmit`
Expected: PASS with no output.

- [ ] **Step 7: Add the npm script**

Apply this change to `package.json`:

```bash
git apply <<'PATCH'
--- a/package.json
+++ b/package.json
@@ -36,6 +36,7 @@
     "test:chug-edit": "node scripts/chugEditSession.test.js",
     "test:chug-review": "node scripts/chugVerificationScreen.test.js",
     "test:chug-feed": "node scripts/chugFeedStats.test.js",
+    "test:chug-flow": "node scripts/chugAttemptFlow.test.js",
     "test:hangover": "node scripts/hangover.test.js",
     "test:app-theme": "node scripts/appThemeTokens.test.js",
     "test:app-theme-screens": "node scripts/appThemeScreens.test.js",
PATCH
```

- [ ] **Step 8: Commit**

```bash
git add src/lib/useChugAttemptFlow.ts \
  src/lib/chugMutualFollowers.ts \
  src/lib/chugProofStorage.ts \
  scripts/chugAttemptFlow.test.js \
  package.json
git commit -q -F - <<'MSG'
refactor(chug): one chug flow hook that logs the beer only on save

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoZbzxSfEpAv6EesLza
MSG
```

---

### Task 4: Both screens use the hook

**Files:**
- Modify: `src/components/ChugAttemptModal.tsx`
- Modify: `src/screens/RecordScreen.tsx`
- Modify: `src/screens/EditSessionScreen.tsx`
- Test: `scripts/chugAttemptFlow.test.js`
- Test: `scripts/chugRecordScreen.test.js`
- Test: `scripts/chugEditSession.test.js`

The modal now gets the chosen beer's name (`selectedBeerName`) instead of a logged `SessionBeer`. It says the beer is logged when the chug is saved, and offers Change.

Each screen loses its copy of the flow, defines `persistChugBeer` and `discardChugBeer`, and renders `<ChugAttemptModal {...chugModalProps} />`. The hook call sits before the screen's early `return` for loading, as hooks must.

- [ ] **Step 1: Write the failing checks**

Add the screen checks to the flow test, and drop the checks that moved there from the two screen tests.

Apply this change to `scripts/chugAttemptFlow.test.js`:

```bash
git apply <<'PATCH'
--- a/scripts/chugAttemptFlow.test.js
+++ b/scripts/chugAttemptFlow.test.js
@@ -6,6 +6,17 @@
 const hookSource = read('src/lib/useChugAttemptFlow.ts');
 const followersSource = read('src/lib/chugMutualFollowers.ts');
 const storageSource = read('src/lib/chugProofStorage.ts');
+const recordSource = read('src/screens/RecordScreen.tsx');
+const editSource = read('src/screens/EditSessionScreen.tsx');
+
+// One chug flow, shared by the live night and the edit screen.
+for (const [name, source] of [['record', recordSource], ['edit', editSource]]) {
+  assert.match(source, /import \{ useChugAttemptFlow \} from '\.\.\/lib\/useChugAttemptFlow';/, `${name} screen should use the shared chug flow`);
+  assert.match(source, /<ChugAttemptModal \{\.\.\.chugModalProps\} \/>/, `${name} screen should render the modal from the hook`);
+  assert.doesNotMatch(source, /analyzeChugVideo|uploadChugProofVideo|session_chug_attempts|loadMutualFollowers/, `${name} screen should leave the chug flow to the hook`);
+  assert.match(source, /const persistChugBeer = async \(beerName: string\)/, `${name} screen should say how to log the chug beer`);
+  assert.match(source, /const discardChugBeer = async \(beer: SessionBeer\)/, `${name} screen should say how to remove the chug beer`);
+}
 
 assert.match(followersSource, /export const loadMutualFollowers/, 'mutual followers should load from one shared helper');
 assert.match(storageSource, /export const removeChugProofVideo/, 'storage should be able to roll back an uploaded proof');
PATCH
```

Apply this change to `scripts/chugRecordScreen.test.js`:

```bash
git apply <<'PATCH'
--- a/scripts/chugRecordScreen.test.js
+++ b/scripts/chugRecordScreen.test.js
@@ -8,13 +8,6 @@
 assert.match(recordSource, /ChugAttemptModal/, 'record screen should render the chug modal');
 assert.match(recordSource, /import \{ ChugBottleButton \} from '\.\.\/components\/ChugBottleButton';/, 'record screen should import the shared bottle button');
 assert.match(recordSource, /<ChugBottleButton onPress=\{openChugFlow\} \/>/, 'record screen should render the shared bottle button');
-assert.match(recordSource, /ImagePicker\.launchCameraAsync\(\{[\s\S]*mediaTypes:\s*\['videos'\]/, 'record flow should launch camera in video mode');
-assert.match(recordSource, /videoMaxDuration:\s*CHUG_VIDEO_MAX_SECONDS/, 'record flow should cap chug video length');
-assert.match(recordSource, /analyzeChugVideo/, 'record flow should analyze chug video locally');
-assert.match(recordSource, /uploadChugProofVideo/, 'record flow should upload accepted proof video');
-assert.match(recordSource, /\.from\('session_chug_attempts'\)\s*[\s\S]*?\.insert/, 'record flow should insert a chug attempt');
-assert.match(recordSource, /ai_duration_ms:\s*durationMs/, 'record flow should preserve the original AI timing');
-assert.match(recordSource, /type:\s*'chug_verification'/, 'record flow should notify chosen verifier');
 assert.match(modalSource, /mutualFollowers/, 'chug modal should receive mutual followers');
 assert.match(modalSource, /Chugs are 33cl bottled beers only for now\./, 'modal should explain 33cl-only rule');
 assert.match(modalSource, /person_drinking\.png/, 'modal should render the supplied recording-angle illustration');
@@ -44,15 +37,10 @@
 assert.match(modalSource, /Skip ML and send/, 'analysis overlay should let users skip ML and send to the verifier');
 assert.match(modalSource, /onSkipAnalysis/, 'chug modal should expose an analysis skip action');
 assert.match(modalSource, /Send for manual timing/, 'failed detection should allow verifier timing');
-assert.match(recordSource, /const \[chugAnalyzing, setChugAnalyzing\]/, 'record flow should separate analysis progress from general busy state');
-assert.match(recordSource, /const \[chugSkippingAnalysis, setChugSkippingAnalysis\]/, 'record flow should track skip-save progress separately');
-assert.match(recordSource, /chugAnalysisRunRef/, 'record flow should ignore stale analysis results after skipping');
-assert.match(recordSource, /timingSource: 'ai' \| 'pending_manual'/, 'record flow should save timed and pending-manual attempts');
-assert.match(recordSource, /allowWhileBusy\?: boolean/, 'manual skip should be able to save while analysis is busy');
-assert.match(recordSource, /timing_source:\s*timingSource/, 'record insert should persist timing source');
-assert.match(recordSource, /duration_ms:\s*durationMs/, 'record insert should allow missing pending-manual duration');
-assert.match(recordSource, /onSubmitManualTiming=\{sendChugForManualTiming\}/, 'modal should submit preserved failed-analysis proof');
-assert.match(recordSource, /onSkipAnalysis=\{skipChugAnalysis\}/, 'modal should send the recorded proof without waiting for ML');
+assert.match(modalSource, /selectedBeerName: string \| null/, 'modal should show the chosen beer before it is logged');
+assert.match(modalSource, /logged when you save the chug/, 'modal should say the beer is logged only on save');
+assert.match(modalSource, /onClearBeer/, 'modal should let you change the chosen beer');
+assert.doesNotMatch(modalSource, /onCreateBeer/, 'choosing a beer should no longer create a drink');
 
 const addDrinkIndex = recordSource.indexOf('submitLabel="Add Drink"');
 const chugPanelIndex = recordSource.indexOf('<ChugBottleButton');
PATCH
```

Apply this change to `scripts/chugEditSession.test.js`:

```bash
git apply <<'PATCH'
--- a/scripts/chugEditSession.test.js
+++ b/scripts/chugEditSession.test.js
@@ -7,28 +7,6 @@
 assert.match(editSource, /ChugAttemptModal/, 'edit screen should render the chug modal');
 assert.match(editSource, /import \{ ChugBottleButton \} from '\.\.\/components\/ChugBottleButton';/, 'edit screen should import the shared bottle button');
 assert.match(editSource, /<ChugBottleButton onPress=\{openChugFlow\} disabled=\{saving\} style=\{styles\.chugBottleMargin\} \/>/, 'edit screen should render the shared bottle button');
-assert.match(editSource, /loadMutualFollowers/, 'edit chug flow should load mutual followers for verification');
-assert.match(editSource, /ImagePicker\.launchCameraAsync\(\{[\s\S]*mediaTypes:\s*\['videos'\]/, 'edit chug flow should launch camera in video mode');
-assert.match(editSource, /videoMaxDuration:\s*CHUG_VIDEO_MAX_SECONDS/, 'edit chug flow should cap chug video length');
-assert.match(editSource, /analyzeChugVideo/, 'edit chug flow should analyze chug video locally');
-assert.match(editSource, /uploadChugProofVideo/, 'edit chug flow should upload accepted proof video');
-assert.match(
-  editSource,
-  /\.from\('session_beers'\)\s*[\s\S]*?\.insert\([\s\S]*?CHUG_REQUIRED_VOLUME[\s\S]*?\.select\('id, session_id, beer_name, volume, quantity, abv, beverage_category[\s\S]*?created_at[\s\S]*?excluded_from_stats_reason'\)/,
-  'edit chug flow should persist the chug beer before saving an attempt'
-);
-assert.match(editSource, /\.from\('session_chug_attempts'\)\s*[\s\S]*?\.insert/, 'edit chug flow should insert a chug attempt');
-assert.match(editSource, /ai_duration_ms:\s*durationMs/, 'edit chug flow should preserve the original AI timing');
-assert.match(editSource, /const \[chugSkippingAnalysis, setChugSkippingAnalysis\]/, 'edit chug flow should track skip-save progress separately');
-assert.match(editSource, /chugAnalysisRunRef/, 'edit chug flow should ignore stale analysis results after skipping');
-assert.match(editSource, /timingSource: 'ai' \| 'pending_manual'/, 'edit chug flow should save timed and pending-manual attempts');
-assert.match(editSource, /allowWhileBusy\?: boolean/, 'edit manual skip should be able to save while analysis is busy');
-assert.match(editSource, /timing_source:\s*timingSource/, 'edit chug insert should persist timing source');
-assert.match(editSource, /duration_ms:\s*durationMs/, 'edit chug insert should allow missing pending-manual duration');
-assert.match(editSource, /type:\s*'chug_verification'/, 'edit chug flow should notify chosen verifier');
-assert.match(editSource, /onSubmitManualTiming=\{sendChugForManualTiming\}/, 'edit modal should submit preserved failed-analysis proof');
-assert.match(editSource, /onSkipAnalysis=\{skipChugAnalysis\}/, 'edit modal should send the recorded proof without waiting for ML');
-
 const addBoozeIndex = editSource.indexOf('submitLabel="Add Booze"');
 const chugPanelIndex = editSource.indexOf('<ChugBottleButton');
 const detailsIndex = editSource.indexOf('<Text style={styles.sectionTitle}>Details</Text>');
PATCH
```

- [ ] **Step 2: Run them to see them fail**

Run: `node scripts/chugAttemptFlow.test.js`
Expected: FAIL with `AssertionError [ERR_ASSERTION]: record screen should use the shared chug flow`.

Run: `node scripts/chugRecordScreen.test.js`
Expected: FAIL with `AssertionError [ERR_ASSERTION]: modal should show the chosen beer before it is logged`.

- [ ] **Step 3: Update the modal**

Apply this change to `src/components/ChugAttemptModal.tsx`:

```bash
git apply <<'PATCH'
--- a/src/components/ChugAttemptModal.tsx
+++ b/src/components/ChugAttemptModal.tsx
@@ -14,8 +14,13 @@
 
 import { AppButton } from './AppButton';
 import { AutocompleteInput } from './AutocompleteInput';
-import { getBeverageOptionSearchText, getBeerLine, SessionBeer } from '../lib/sessionBeers';
-import { formatChugDuration, getChugBeerOptions } from '../lib/chugAttempts';
+import { getBeverageOptionSearchText } from '../lib/sessionBeers';
+import {
+  CHUG_CONTAINER_TYPE,
+  CHUG_REQUIRED_VOLUME,
+  formatChugDuration,
+  getChugBeerOptions,
+} from '../lib/chugAttempts';
 import { useBeverageCatalog } from '../lib/beverageCatalogContext';
 import { colors } from '../theme/colors';
 import { radius, spacing } from '../theme/layout';
@@ -43,7 +48,7 @@
 type ChugAttemptModalProps = {
   visible: boolean;
   mutualFollowers: MutualFollower[];
-  selectedBeer: SessionBeer | null;
+  selectedBeerName: string | null;
   selectedVerifierId: string | null;
   analysisPreview: AnalysisPreview | null;
   needsManualTiming: boolean;
@@ -52,7 +57,8 @@
   busy: boolean;
   error: string | null;
   onClose: () => void;
-  onCreateBeer: (beerName: string) => void;
+  onSelectBeer: (beerName: string) => void;
+  onClearBeer: () => void;
   onSelectVerifier: (verifierId: string) => void;
   onRecord: () => void;
   onRetry: () => void;
@@ -64,7 +70,7 @@
 export const ChugAttemptModal = ({
   visible,
   mutualFollowers,
-  selectedBeer,
+  selectedBeerName,
   selectedVerifierId,
   analysisPreview,
   needsManualTiming,
@@ -73,7 +79,8 @@
   busy,
   error,
   onClose,
-  onCreateBeer,
+  onSelectBeer,
+  onClearBeer,
   onSelectVerifier,
   onRecord,
   onRetry,
@@ -93,9 +100,9 @@
       || (follower.username || '').toLowerCase().includes(normalizedVerifierSearch)
     ))
     .slice(0, 20);
-  const canRecord = Boolean(selectedBeer && selectedVerifier && !busy);
-  const canAccept = Boolean(analysisPreview && selectedBeer && selectedVerifier && !busy);
-  const canSubmitManualTiming = Boolean(needsManualTiming && selectedBeer && selectedVerifier && !busy);
+  const canRecord = Boolean(selectedBeerName && selectedVerifier && !busy);
+  const canAccept = Boolean(analysisPreview && selectedBeerName && selectedVerifier && !busy);
+  const canSubmitManualTiming = Boolean(needsManualTiming && selectedBeerName && selectedVerifier && !busy);
 
   useEffect(() => {
     if (!visible) return;
@@ -141,19 +148,30 @@
             <Text style={styles.ruleText}>Chugs are 33cl bottled beers only for now.</Text>
 
             <Text style={styles.sectionTitle}>Beer</Text>
-            {selectedBeer ? (
+            {selectedBeerName ? (
               <View style={[styles.optionRow, styles.optionRowActive]}>
                 <Beer color={colors.background} size={18} />
                 <View style={styles.optionText}>
-                  <Text style={[styles.optionTitle, styles.optionTitleActive]}>{selectedBeer.beer_name}</Text>
-                  <Text style={[styles.optionMeta, styles.optionMetaActive]}>{getBeerLine(selectedBeer)}</Text>
+                  <Text style={[styles.optionTitle, styles.optionTitleActive]}>{selectedBeerName}</Text>
+                  <Text style={[styles.optionMeta, styles.optionMetaActive]}>
+                    {CHUG_REQUIRED_VOLUME} {CHUG_CONTAINER_TYPE} - logged when you save the chug
+                  </Text>
                 </View>
+                <TouchableOpacity
+                  onPress={onClearBeer}
+                  disabled={busy}
+                  accessibilityRole="button"
+                  accessibilityLabel="Change beer"
+                  style={styles.changeButton}
+                >
+                  <Text style={styles.changeButtonText}>Change</Text>
+                </TouchableOpacity>
               </View>
             ) : (
               <AutocompleteInput
                 value={beerSearch}
                 onChangeText={setBeerSearch}
-                onSelectItem={onCreateBeer}
+                onSelectItem={onSelectBeer}
                 data={chugBeerOptions}
                 placeholder="Search bottled beer"
                 icon={<Beer color={colors.textMuted} size={20} />}
@@ -411,6 +429,18 @@
   optionMetaActive: {
     color: colors.background,
   },
+  changeButton: {
+    minHeight: 34,
+    paddingHorizontal: 10,
+    alignItems: 'center',
+    justifyContent: 'center',
+  },
+  changeButtonText: {
+    ...typography.caption,
+    color: colors.background,
+    fontWeight: '800',
+    textDecorationLine: 'underline',
+  },
   avatar: {
     width: 34,
     height: 34,
PATCH
```

- [ ] **Step 4: Move the live night screen onto the hook**

Apply this change to `src/screens/RecordScreen.tsx`:

```bash
git apply <<'PATCH'
--- a/src/screens/RecordScreen.tsx
+++ b/src/screens/RecordScreen.tsx
@@ -51,13 +51,8 @@
   BeverageSubmissionCategory,
   submitSessionBeverage,
 } from '../lib/beverageSubmissions';
-import {
-  CHUG_CONTAINER_TYPE,
-  CHUG_REQUIRED_VOLUME,
-  CHUG_VIDEO_MAX_SECONDS,
-} from '../lib/chugAttempts';
-import { analyzeChugVideo } from '../lib/chugMediaPipe';
-import { chugVideoFromPickerAsset, SelectedChugVideo, uploadChugProofVideo } from '../lib/chugProofStorage';
+import { CHUG_REQUIRED_VOLUME } from '../lib/chugAttempts';
+import { useChugAttemptFlow } from '../lib/useChugAttemptFlow';
 import {
   createUserPub,
   fetchAndCacheNearbyPubs,
@@ -132,19 +127,6 @@
   follower_id: string;
 };
 
-type MutualFollowerProfile = {
-  id: string;
-  username?: string | null;
-  avatar_url?: string | null;
-};
-
-type ChugAnalysisPreview = {
-  durationMs: number;
-  confidenceScore?: number | null;
-  detectedStartMs?: number | null;
-  detectedEndMs?: number | null;
-};
-
 const PUB_SEARCH_MIN_LENGTH = 3;
 const NEARBY_CACHE_MIN_RESULTS = 8;
 const COMMENT_AUTOSAVE_DELAY_MS = 750;
@@ -213,17 +195,6 @@
   const [savingDevicePhoto, setSavingDevicePhoto] = useState(false);
   const [pubCategoryChoiceVisible, setPubCategoryChoiceVisible] = useState(false);
   const [pubCategoryTarget, setPubCategoryTarget] = useState<PubDraftTarget>('session');
-  const [chugVisible, setChugVisible] = useState(false);
-  const [chugBusy, setChugBusy] = useState(false);
-  const [chugAnalyzing, setChugAnalyzing] = useState(false);
-  const [chugSkippingAnalysis, setChugSkippingAnalysis] = useState(false);
-  const [chugNeedsManualTiming, setChugNeedsManualTiming] = useState(false);
-  const [chugError, setChugError] = useState<string | null>(null);
-  const [chugSelectedBeerId, setChugSelectedBeerId] = useState<string | null>(null);
-  const [chugSelectedVerifierId, setChugSelectedVerifierId] = useState<string | null>(null);
-  const [chugAnalysisPreview, setChugAnalysisPreview] = useState<ChugAnalysisPreview | null>(null);
-  const [chugVideo, setChugVideo] = useState<SelectedChugVideo | null>(null);
-  const [mutualFollowers, setMutualFollowers] = useState<MutualFollowerProfile[]>([]);
 
   const [loadingActive, setLoadingActive] = useState(true);
   // Which night is on screen, read by background checks when they answer.
@@ -268,7 +239,6 @@
   const passiveLocationAttempted = useRef(false);
   const passiveSeedAttempted = useRef(false);
   const photoWarningBypassAction = useRef<'next' | 'end' | null>(null);
-  const chugAnalysisRunRef = useRef(0);
   const lastSavedComment = useRef<{ sessionId: string | null; comment: string }>({
     sessionId: null,
     comment: '',
@@ -440,16 +410,6 @@
     setSavingPhoto(false);
     setPhotoSaveChoice(null);
     setSavingDevicePhoto(false);
-    setChugVisible(false);
-    setChugBusy(false);
-    setChugAnalyzing(false);
-    setChugNeedsManualTiming(false);
-    setChugError(null);
-    setChugSelectedBeerId(null);
-    setChugSelectedVerifierId(null);
-    setChugAnalysisPreview(null);
-    setChugVideo(null);
-    setMutualFollowers([]);
     setSelectedPub(null);
     setCrawlPubAction(null);
     setCrawlPubDraft('');
@@ -1100,8 +1060,6 @@
     }
   };
 
-  const chugSelectedBeer = sessionBeers.find((beer) => beer.id === chugSelectedBeerId) || null;
-
   const addBeerToSession = async (draftOverride?: typeof beerDraft): Promise<SessionBeer | null> => {
     if (!activeSession) return null;
     const draftToAdd = draftOverride || beerDraft;
@@ -1273,256 +1231,52 @@
     scrollRef.current?.scrollTo({ y: 0, animated: false });
   };
 
-  const loadMutualFollowers = async () => {
-    const { data: { user } } = await supabase.auth.getUser();
-    if (!user) return [];
-
-    const [followingResult, followersResult] = await Promise.all([
-      supabase.from('follows').select('following_id').eq('follower_id', user.id),
-      supabase.from('follows').select('follower_id').eq('following_id', user.id),
-    ]);
-
-    if (followingResult.error) throw followingResult.error;
-    if (followersResult.error) throw followersResult.error;
-
-    const followers = new Set(((followersResult.data || []) as FollowInRow[]).map((row) => row.follower_id));
-    const mutualIds = ((followingResult.data || []) as FollowOutRow[])
-      .map((row) => row.following_id)
-      .filter((id) => followers.has(id));
-
-    if (mutualIds.length === 0) return [];
+  // The chug flow logs its 33cl bottle only when the attempt is saved.
+  // Unlike addBeerToSession, this leaves the drink form alone and throws
+  // instead of alerting, because the chug modal shows its own errors.
+  const persistChugBeer = async (beerName: string): Promise<SessionBeer | null> => {
+    if (!activeSession) return null;
 
     const { data, error } = await supabase
-      .from('profiles')
-      .select('id, username, avatar_url')
-      .in('id', mutualIds)
-      .order('username', { ascending: true });
+      .from('session_beers')
+      .insert({
+        session_id: activeSession.id,
+        ...beerDraftToPayload({ beerName, volume: CHUG_REQUIRED_VOLUME, quantity: 1 }, catalog),
+        consumed_at: new Date().toISOString(),
+      })
+      .select('id, session_id, beer_name, volume, quantity, abv, beverage_category, beverage_submission_id, beverage_submission_status, note, consumed_at, created_at')
+      .single();
 
     if (error) throw error;
-    return (data || []) as MutualFollowerProfile[];
-  };
-
-  const openChugFlow = async () => {
-    if (!activeSession) return;
-
-    setChugVisible(true);
-    setChugError(null);
-    setChugAnalysisPreview(null);
-    setChugNeedsManualTiming(false);
-    setChugAnalyzing(false);
-    setChugSkippingAnalysis(false);
-    setChugVideo(null);
-    setChugSelectedBeerId(null);
-    setChugSelectedVerifierId(null);
-    chugAnalysisRunRef.current += 1;
-
-    try {
-      const followers = await loadMutualFollowers();
-      setMutualFollowers(followers);
-    } catch (error: any) {
-      setChugError(error?.message || 'Could not load mutual followers.');
-    }
-  };
-
-  const createChugBeer = async (beerName: string) => {
-    if (chugBusy) return;
-    setChugBusy(true);
-
-    try {
-      const createdBeer = await addBeerToSession({
-        beerName,
-        volume: CHUG_REQUIRED_VOLUME,
-        quantity: 1,
-      });
-      if (createdBeer?.id) {
-        setChugSelectedBeerId(createdBeer.id);
-        setChugError(null);
-      }
-    } finally {
-      setChugBusy(false);
-    }
-  };
-
-  const recordChugVideo = async () => {
-    if (!activeSession || !chugSelectedBeerId || !chugSelectedVerifierId || chugBusy || chugSkippingAnalysis) return;
-
-    setChugBusy(true);
-    setChugError(null);
-    setChugAnalysisPreview(null);
-    setChugNeedsManualTiming(false);
-    setChugSkippingAnalysis(false);
-    setChugVideo(null);
-    let analysisRunId: number | null = null;
-
-    try {
-      const permission = await ImagePicker.requestCameraPermissionsAsync();
-      if (!permission.granted) {
-        setChugError('Camera access is needed to record a chug attempt.');
-        return;
-      }
-
-      const result = await ImagePicker.launchCameraAsync({
-        mediaTypes: ['videos'],
-        allowsEditing: false,
-        quality: 0.65,
-        videoMaxDuration: CHUG_VIDEO_MAX_SECONDS,
-        videoQuality: ImagePicker.UIImagePickerControllerQualityType.Low,
-        cameraType: ImagePicker.CameraType.back,
-      });
-
-      if (result.canceled || !result.assets[0]) return;
-
-      const preparedVideo = await chugVideoFromPickerAsset(result.assets[0]);
-      setChugVideo(preparedVideo);
-      analysisRunId = chugAnalysisRunRef.current + 1;
-      chugAnalysisRunRef.current = analysisRunId;
-      setChugAnalyzing(true);
-
-      try {
-        const analysis = await analyzeChugVideo(preparedVideo);
-        if (chugAnalysisRunRef.current !== analysisRunId) return;
-
-        if (!analysis.ok || !analysis.durationMs) {
-          setChugNeedsManualTiming(true);
-          setChugError(analysis.reason || 'Could not detect a clean chug start and stop.');
-          return;
-        }
-
-        setChugAnalysisPreview({
-          durationMs: analysis.durationMs,
-          confidenceScore: analysis.confidenceScore,
-          detectedStartMs: analysis.detectedStartMs,
-          detectedEndMs: analysis.detectedEndMs,
-        });
-      } catch (analysisError: any) {
-        if (chugAnalysisRunRef.current !== analysisRunId) return;
-        setChugNeedsManualTiming(true);
-        setChugError(analysisError?.message || 'Could not analyze this chug attempt.');
-      } finally {
-        if (chugAnalysisRunRef.current === analysisRunId) {
-          setChugAnalyzing(false);
-        }
-      }
-    } catch (error: any) {
-      if (analysisRunId === null || chugAnalysisRunRef.current === analysisRunId) {
-        setChugError(error?.message || 'Could not analyze this chug attempt.');
-      }
-    } finally {
-      if (analysisRunId === null || chugAnalysisRunRef.current === analysisRunId) {
-        setChugBusy(false);
-      }
-    }
-  };
-
-  const saveChugAttempt = async (
-    timingSource: 'ai' | 'pending_manual',
-    options: { allowWhileBusy?: boolean } = {}
-  ) => {
-    const durationMs = timingSource === 'ai' ? chugAnalysisPreview?.durationMs ?? null : null;
-    if (
-      !activeSession
-      || !chugSelectedBeerId
-      || !chugSelectedVerifierId
-      || !chugVideo
-      || (timingSource === 'ai' && !chugAnalysisPreview)
-      || (chugBusy && !options.allowWhileBusy)
-    ) {
-      return;
-    }
-
-    setChugBusy(true);
-    setChugError(null);
-
-    try {
-      const { data: { user } } = await supabase.auth.getUser();
-      if (!user) throw new Error('Not logged in.');
-
-      const videoPath = await uploadChugProofVideo(chugVideo, user.id);
-      const { data: attempt, error } = await supabase
-        .from('session_chug_attempts')
-        .insert({
-          session_id: activeSession.id,
-          session_beer_id: chugSelectedBeerId,
-          user_id: user.id,
-          verifier_user_id: chugSelectedVerifierId,
-          status: 'unverified',
-          duration_ms: durationMs,
-          ai_duration_ms: durationMs,
-          timing_source: timingSource,
-          confidence_score: chugAnalysisPreview?.confidenceScore ?? null,
-          detected_start_ms: chugAnalysisPreview?.detectedStartMs ?? null,
-          detected_end_ms: chugAnalysisPreview?.detectedEndMs ?? null,
-          container_type: CHUG_CONTAINER_TYPE,
-          required_volume: CHUG_REQUIRED_VOLUME,
-          video_path: videoPath,
-        })
-        .select('id')
-        .single();
-
-      if (error) throw error;
-
-      const selectedBeer = sessionBeers.find((beer) => beer.id === chugSelectedBeerId);
-      const { error: notifError } = await supabase.from('notifications').insert({
-        user_id: chugSelectedVerifierId,
-        actor_id: user.id,
-        type: 'chug_verification',
-        reference_id: attempt.id,
-        metadata: {
-          target_type: 'chug_attempt',
-          session_id: activeSession.id,
-          beer_name: selectedBeer?.beer_name || null,
-          duration_ms: durationMs,
-          pub_name: activeSession.pub_name,
-        },
-      });
-
-      if (notifError) console.error('Chug verification notification insert error:', notifError);
-
-      setChugVisible(false);
-      setChugAnalysisPreview(null);
-      setChugNeedsManualTiming(false);
-      setChugSkippingAnalysis(false);
-      setChugVideo(null);
-      hapticSuccess();
-      showAlert(
-        'Chug saved',
-        timingSource === 'pending_manual'
-          ? 'Your mate will set the time while reviewing the video.'
-          : 'Your result is on the post as unverified until your mate reviews it.'
-      );
-    } catch (error: any) {
-      setChugError(error?.message || 'Could not save chug attempt.');
-    } finally {
-      setChugBusy(false);
-    }
-  };
-
-  const acceptChugAttempt = () => saveChugAttempt('ai');
-  const sendChugForManualTiming = () => saveChugAttempt('pending_manual');
-  const skipChugAnalysis = async () => {
-    if (chugSkippingAnalysis || !chugAnalyzing) return;
-    if (!activeSession || !chugSelectedBeerId || !chugSelectedVerifierId || !chugVideo) {
-      chugAnalysisRunRef.current += 1;
-      setChugAnalyzing(false);
-      setChugBusy(false);
-      setChugNeedsManualTiming(true);
-      setChugError('Could not send this chug yet. Try recording it again.');
-      return;
-    }
-
-    chugAnalysisRunRef.current += 1;
-    setChugSkippingAnalysis(true);
-    setChugAnalysisPreview(null);
-    setChugNeedsManualTiming(true);
-    setChugError(null);
-
-    try {
-      await saveChugAttempt('pending_manual', { allowWhileBusy: true });
-    } finally {
-      setChugSkippingAnalysis(false);
-      setChugAnalyzing(false);
-    }
-  };
+
+    const createdBeer = data as SessionBeer;
+    const nextBeers = [...sessionBeers, createdBeer];
+    setSessionBeers(nextBeers);
+    syncLegacyFields(activeSession.id, nextBeers);
+    return createdBeer;
+  };
+
+  const discardChugBeer = async (beer: SessionBeer) => {
+    if (!activeSession || !beer.id) return;
+
+    const { error } = await supabase
+      .from('session_beers')
+      .delete()
+      .eq('id', beer.id)
+      .eq('session_id', activeSession.id);
+
+    if (error) throw error;
+
+    setSessionBeers((previous) => previous.filter((item) => item.id !== beer.id));
+    syncLegacyFields(activeSession.id, sessionBeers.filter((item) => item.id !== beer.id));
+  };
+
+  const { openChugFlow, chugModalProps } = useChugAttemptFlow({
+    sessionId: activeSession?.id ?? null,
+    pubName: activeSession?.pub_name ?? null,
+    persistChugBeer,
+    discardChugBeer,
+  });
 
   const prepareSessionImageAsset = async (asset: ImagePicker.ImagePickerAsset): Promise<SessionImageDraft> => {
     if (Platform.OS === 'web') {
@@ -2678,26 +2432,7 @@
         {!activeSession ? renderIdle() : publishOpen ? renderPublish(activeSession) : renderLive(activeSession)}
       </View>
 
-      <ChugAttemptModal
-        visible={chugVisible}
-        mutualFollowers={mutualFollowers}
-        selectedBeer={chugSelectedBeer}
-        selectedVerifierId={chugSelectedVerifierId}
-        analysisPreview={chugAnalysisPreview}
-        needsManualTiming={chugNeedsManualTiming}
-        analyzing={chugAnalyzing}
-        skipAnalysisBusy={chugSkippingAnalysis}
-        busy={chugBusy}
-        error={chugError}
-        onClose={() => setChugVisible(false)}
-        onCreateBeer={createChugBeer}
-        onSelectVerifier={setChugSelectedVerifierId}
-        onRecord={recordChugVideo}
-        onRetry={recordChugVideo}
-        onAccept={acceptChugAttempt}
-        onSubmitManualTiming={sendChugForManualTiming}
-        onSkipAnalysis={skipChugAnalysis}
-      />
+      <ChugAttemptModal {...chugModalProps} />
 
       <PubRouletteModal
         visible={rouletteVisible}
PATCH
```

- [ ] **Step 5: Move the edit screen onto the hook**

Apply this change to `src/screens/EditSessionScreen.tsx`:

```bash
git apply <<'PATCH'
--- a/src/screens/EditSessionScreen.tsx
+++ b/src/screens/EditSessionScreen.tsx
@@ -1,4 +1,4 @@
-import React, { useCallback, useRef, useState } from 'react';
+import React, { useCallback, useState } from 'react';
 import {
   ActivityIndicator,
   Image,
@@ -51,13 +51,8 @@
   getAllSessionPhotoUrls,
   SessionPhoto,
 } from '../lib/sessionPhotos';
-import {
-  CHUG_CONTAINER_TYPE,
-  CHUG_REQUIRED_VOLUME,
-  CHUG_VIDEO_MAX_SECONDS,
-} from '../lib/chugAttempts';
-import { analyzeChugVideo } from '../lib/chugMediaPipe';
-import { chugVideoFromPickerAsset, SelectedChugVideo, uploadChugProofVideo } from '../lib/chugProofStorage';
+import { CHUG_REQUIRED_VOLUME } from '../lib/chugAttempts';
+import { useChugAttemptFlow } from '../lib/useChugAttemptFlow';
 import { supabase } from '../lib/supabase';
 import { useFocused } from '../lib/useFocused';
 import { useBeverageCatalog } from '../lib/beverageCatalogContext';
@@ -75,27 +70,6 @@
   comment: string | null;
   image_url: string | null;
   status: string | null;
-};
-
-type FollowOutRow = {
-  following_id: string;
-};
-
-type FollowInRow = {
-  follower_id: string;
-};
-
-type MutualFollowerProfile = {
-  id: string;
-  username?: string | null;
-  avatar_url?: string | null;
-};
-
-type ChugAnalysisPreview = {
-  durationMs: number;
-  confidenceScore?: number | null;
-  detectedStartMs?: number | null;
-  detectedEndMs?: number | null;
 };
 
 const SubmissionStatusChip = ({ status }: { status?: SessionBeer['beverage_submission_status'] }) => {
@@ -124,21 +98,9 @@
   const [existingImageUrl, setExistingImageUrl] = useState<string | null>(null);
   const [removeExistingImage, setRemoveExistingImage] = useState(false);
   const [photoChoiceVisible, setPhotoChoiceVisible] = useState(false);
-  const [chugVisible, setChugVisible] = useState(false);
-  const [chugBusy, setChugBusy] = useState(false);
-  const [chugAnalyzing, setChugAnalyzing] = useState(false);
-  const [chugSkippingAnalysis, setChugSkippingAnalysis] = useState(false);
-  const [chugNeedsManualTiming, setChugNeedsManualTiming] = useState(false);
-  const [chugError, setChugError] = useState<string | null>(null);
-  const [chugSelectedBeerId, setChugSelectedBeerId] = useState<string | null>(null);
-  const [chugSelectedVerifierId, setChugSelectedVerifierId] = useState<string | null>(null);
-  const [chugAnalysisPreview, setChugAnalysisPreview] = useState<ChugAnalysisPreview | null>(null);
-  const [chugVideo, setChugVideo] = useState<SelectedChugVideo | null>(null);
-  const [mutualFollowers, setMutualFollowers] = useState<MutualFollowerProfile[]>([]);
 
   const [loading, setLoading] = useState(true);
   const [saving, setSaving] = useState(false);
-  const chugAnalysisRunRef = useRef(0);
 
   const fetchSession = useCallback(async () => {
     if (!sessionId) return;
@@ -175,18 +137,6 @@
       setRemoveExistingImage(false);
       setSelectedImage(null);
       setBeerDraft(createEmptyBeerDraft());
-      setChugVisible(false);
-      setChugBusy(false);
-      setChugAnalyzing(false);
-      setChugSkippingAnalysis(false);
-      setChugNeedsManualTiming(false);
-      setChugError(null);
-      setChugSelectedBeerId(null);
-      setChugSelectedVerifierId(null);
-      setChugAnalysisPreview(null);
-      setChugVideo(null);
-      setMutualFollowers([]);
-      chugAnalysisRunRef.current += 1;
     } catch (error: any) {
       console.error('Edit session fetch error:', error);
       showAlert('Could not load post', error?.message || 'Please try again.');
@@ -201,8 +151,6 @@
       fetchSession();
     }, [fetchSession])
   );
-
-  const chugSelectedBeer = beers.find((beer) => beer.id === chugSelectedBeerId) || null;
 
   const addDraftBeer = () => {
     if (!beerDraft.beerName.trim()) {
@@ -261,291 +209,58 @@
     }
   };
 
-  const addPersistedChugBeer = async (beerName: string): Promise<SessionBeer | null> => {
+  // The chug flow logs its 33cl bottle only when the attempt is saved. It is
+  // written straight away (not on Save) because the attempt row points at it.
+  const persistChugBeer = async (beerName: string): Promise<SessionBeer | null> => {
     if (!sessionId) return null;
 
-    try {
-      const { data, error } = await supabase
-        .from('session_beers')
-        .insert({
-          session_id: sessionId,
-          ...beerDraftToPayload({
-            beerName,
-            volume: CHUG_REQUIRED_VOLUME,
-            quantity: 1,
-          }, catalog),
-          consumed_at: new Date().toISOString(),
-        })
-        .select('id, session_id, beer_name, volume, quantity, abv, beverage_category, beverage_submission_id, beverage_submission_status, note, consumed_at, created_at, excluded_from_stats, excluded_from_stats_at, excluded_from_stats_reason')
-        .single();
-
-      if (error) throw error;
-
-      const createdBeer = data as SessionBeer;
-      setBeers((previous) => [...previous, createdBeer]);
-      if (createdBeer.id) {
-        setInitialBeerIds((previous) => (
-          previous.includes(createdBeer.id as string) ? previous : [...previous, createdBeer.id as string]
-        ));
-      }
-      hapticSuccess();
-      return createdBeer;
-    } catch (error: any) {
-      console.error('Add chug beer error:', error);
-      hapticError();
-      setChugError(error?.message || 'Could not add the chug beer.');
-      return null;
+    const { data, error } = await supabase
+      .from('session_beers')
+      .insert({
+        session_id: sessionId,
+        ...beerDraftToPayload({
+          beerName,
+          volume: CHUG_REQUIRED_VOLUME,
+          quantity: 1,
+        }, catalog),
+        consumed_at: new Date().toISOString(),
+      })
+      .select('id, session_id, beer_name, volume, quantity, abv, beverage_category, beverage_submission_id, beverage_submission_status, note, consumed_at, created_at, excluded_from_stats, excluded_from_stats_at, excluded_from_stats_reason')
+      .single();
+
+    if (error) throw error;
+
+    const createdBeer = data as SessionBeer;
+    setBeers((previous) => [...previous, createdBeer]);
+    if (createdBeer.id) {
+      setInitialBeerIds((previous) => (
+        previous.includes(createdBeer.id as string) ? previous : [...previous, createdBeer.id as string]
+      ));
     }
-  };
-
-  const loadMutualFollowers = async () => {
-    const { data: { user } } = await supabase.auth.getUser();
-    if (!user) return [];
-
-    const [followingResult, followersResult] = await Promise.all([
-      supabase.from('follows').select('following_id').eq('follower_id', user.id),
-      supabase.from('follows').select('follower_id').eq('following_id', user.id),
-    ]);
-
-    if (followingResult.error) throw followingResult.error;
-    if (followersResult.error) throw followersResult.error;
-
-    const followers = new Set(((followersResult.data || []) as FollowInRow[]).map((row) => row.follower_id));
-    const mutualIds = ((followingResult.data || []) as FollowOutRow[])
-      .map((row) => row.following_id)
-      .filter((id) => followers.has(id));
-
-    if (mutualIds.length === 0) return [];
-
-    const { data, error } = await supabase
-      .from('profiles')
-      .select('id, username, avatar_url')
-      .in('id', mutualIds)
-      .order('username', { ascending: true });
+    return createdBeer;
+  };
+
+  const discardChugBeer = async (beer: SessionBeer) => {
+    if (!sessionId || !beer.id) return;
+
+    const { error } = await supabase
+      .from('session_beers')
+      .delete()
+      .eq('id', beer.id)
+      .eq('session_id', sessionId);
 
     if (error) throw error;
-    return (data || []) as MutualFollowerProfile[];
-  };
-
-  const openChugFlow = async () => {
-    if (!sessionId || saving) return;
-
-    setChugVisible(true);
-    setChugError(null);
-    setChugAnalysisPreview(null);
-    setChugNeedsManualTiming(false);
-    setChugAnalyzing(false);
-    setChugSkippingAnalysis(false);
-    setChugVideo(null);
-    setChugSelectedBeerId(null);
-    setChugSelectedVerifierId(null);
-    chugAnalysisRunRef.current += 1;
-
-    try {
-      const followers = await loadMutualFollowers();
-      setMutualFollowers(followers);
-    } catch (error: any) {
-      setChugError(error?.message || 'Could not load mutual followers.');
-    }
-  };
-
-  const createChugBeer = async (beerName: string) => {
-    if (chugBusy) return;
-    setChugBusy(true);
-
-    try {
-      const createdBeer = await addPersistedChugBeer(beerName);
-      if (createdBeer?.id) {
-        setChugSelectedBeerId(createdBeer.id);
-        setChugError(null);
-      }
-    } finally {
-      setChugBusy(false);
-    }
-  };
-
-  const recordChugVideo = async () => {
-    if (!sessionId || !chugSelectedBeerId || !chugSelectedVerifierId || chugBusy || chugSkippingAnalysis) return;
-
-    setChugBusy(true);
-    setChugError(null);
-    setChugAnalysisPreview(null);
-    setChugNeedsManualTiming(false);
-    setChugSkippingAnalysis(false);
-    setChugVideo(null);
-    let analysisRunId: number | null = null;
-
-    try {
-      const permission = await ImagePicker.requestCameraPermissionsAsync();
-      if (!permission.granted) {
-        setChugError('Camera access is needed to record a chug attempt.');
-        return;
-      }
-
-      const result = await ImagePicker.launchCameraAsync({
-        mediaTypes: ['videos'],
-        allowsEditing: false,
-        quality: 0.65,
-        videoMaxDuration: CHUG_VIDEO_MAX_SECONDS,
-        videoQuality: ImagePicker.UIImagePickerControllerQualityType.Low,
-        cameraType: ImagePicker.CameraType.back,
-      });
-
-      if (result.canceled || !result.assets[0]) return;
-
-      const preparedVideo = await chugVideoFromPickerAsset(result.assets[0]);
-      setChugVideo(preparedVideo);
-      analysisRunId = chugAnalysisRunRef.current + 1;
-      chugAnalysisRunRef.current = analysisRunId;
-      setChugAnalyzing(true);
-
-      try {
-        const analysis = await analyzeChugVideo(preparedVideo);
-        if (chugAnalysisRunRef.current !== analysisRunId) return;
-
-        if (!analysis.ok || !analysis.durationMs) {
-          setChugNeedsManualTiming(true);
-          setChugError(analysis.reason || 'Could not detect a clean chug start and stop.');
-          return;
-        }
-
-        setChugAnalysisPreview({
-          durationMs: analysis.durationMs,
-          confidenceScore: analysis.confidenceScore,
-          detectedStartMs: analysis.detectedStartMs,
-          detectedEndMs: analysis.detectedEndMs,
-        });
-      } catch (analysisError: any) {
-        if (chugAnalysisRunRef.current !== analysisRunId) return;
-        setChugNeedsManualTiming(true);
-        setChugError(analysisError?.message || 'Could not analyze this chug attempt.');
-      } finally {
-        if (chugAnalysisRunRef.current === analysisRunId) {
-          setChugAnalyzing(false);
-        }
-      }
-    } catch (error: any) {
-      if (analysisRunId === null || chugAnalysisRunRef.current === analysisRunId) {
-        setChugError(error?.message || 'Could not analyze this chug attempt.');
-      }
-    } finally {
-      if (analysisRunId === null || chugAnalysisRunRef.current === analysisRunId) {
-        setChugBusy(false);
-      }
-    }
-  };
-
-  const saveChugAttempt = async (
-    timingSource: 'ai' | 'pending_manual',
-    options: { allowWhileBusy?: boolean } = {}
-  ) => {
-    const durationMs = timingSource === 'ai' ? chugAnalysisPreview?.durationMs ?? null : null;
-    if (
-      !session
-      || !sessionId
-      || !chugSelectedBeerId
-      || !chugSelectedVerifierId
-      || !chugVideo
-      || (timingSource === 'ai' && !chugAnalysisPreview)
-      || (chugBusy && !options.allowWhileBusy)
-    ) {
-      return;
-    }
-
-    setChugBusy(true);
-    setChugError(null);
-
-    try {
-      const { data: { user } } = await supabase.auth.getUser();
-      if (!user) throw new Error('Not logged in.');
-
-      const videoPath = await uploadChugProofVideo(chugVideo, user.id);
-      const { data: attempt, error } = await supabase
-        .from('session_chug_attempts')
-        .insert({
-          session_id: sessionId,
-          session_beer_id: chugSelectedBeerId,
-          user_id: user.id,
-          verifier_user_id: chugSelectedVerifierId,
-          status: 'unverified',
-          duration_ms: durationMs,
-          ai_duration_ms: durationMs,
-          timing_source: timingSource,
-          confidence_score: chugAnalysisPreview?.confidenceScore ?? null,
-          detected_start_ms: chugAnalysisPreview?.detectedStartMs ?? null,
-          detected_end_ms: chugAnalysisPreview?.detectedEndMs ?? null,
-          container_type: CHUG_CONTAINER_TYPE,
-          required_volume: CHUG_REQUIRED_VOLUME,
-          video_path: videoPath,
-        })
-        .select('id')
-        .single();
-
-      if (error) throw error;
-
-      const selectedBeer = beers.find((beer) => beer.id === chugSelectedBeerId);
-      const { error: notifError } = await supabase.from('notifications').insert({
-        user_id: chugSelectedVerifierId,
-        actor_id: user.id,
-        type: 'chug_verification',
-        reference_id: attempt.id,
-        metadata: {
-          target_type: 'chug_attempt',
-          session_id: sessionId,
-          beer_name: selectedBeer?.beer_name || null,
-          duration_ms: durationMs,
-          pub_name: session.pub_name,
-        },
-      });
-
-      if (notifError) console.error('Chug verification notification insert error:', notifError);
-
-      setChugVisible(false);
-      setChugAnalysisPreview(null);
-      setChugNeedsManualTiming(false);
-      setChugSkippingAnalysis(false);
-      setChugVideo(null);
-      hapticSuccess();
-      showAlert(
-        'Chug saved',
-        timingSource === 'pending_manual'
-          ? 'Your mate will set the time while reviewing the video.'
-          : 'Your result is on the post as unverified until your mate reviews it.'
-      );
-    } catch (error: any) {
-      hapticError();
-      setChugError(error?.message || 'Could not save chug attempt.');
-    } finally {
-      setChugBusy(false);
-    }
-  };
-
-  const acceptChugAttempt = () => saveChugAttempt('ai');
-  const sendChugForManualTiming = () => saveChugAttempt('pending_manual');
-  const skipChugAnalysis = async () => {
-    if (chugSkippingAnalysis || !chugAnalyzing) return;
-    if (!session || !sessionId || !chugSelectedBeerId || !chugSelectedVerifierId || !chugVideo) {
-      chugAnalysisRunRef.current += 1;
-      setChugAnalyzing(false);
-      setChugBusy(false);
-      setChugNeedsManualTiming(true);
-      setChugError('Could not send this chug yet. Try recording it again.');
-      return;
-    }
-
-    chugAnalysisRunRef.current += 1;
-    setChugSkippingAnalysis(true);
-    setChugAnalysisPreview(null);
-    setChugNeedsManualTiming(true);
-    setChugError(null);
-
-    try {
-      await saveChugAttempt('pending_manual', { allowWhileBusy: true });
-    } finally {
-      setChugSkippingAnalysis(false);
-      setChugAnalyzing(false);
-    }
-  };
+
+    setBeers((previous) => previous.filter((item) => item.id !== beer.id));
+    setInitialBeerIds((previous) => previous.filter((id) => id !== beer.id));
+  };
+
+  const { openChugFlow, chugModalProps } = useChugAttemptFlow({
+    sessionId: session?.id ?? null,
+    pubName: session?.pub_name ?? null,
+    persistChugBeer,
+    discardChugBeer,
+  });
 
   const removeBeer = (beer: SessionBeer) => {
     hapticWarning();
@@ -929,26 +644,7 @@
         <AppButton label="Save Changes" onPress={saveChanges} loading={saving} />
       </Surface>
 
-      <ChugAttemptModal
-        visible={chugVisible}
-        mutualFollowers={mutualFollowers}
-        selectedBeer={chugSelectedBeer}
-        selectedVerifierId={chugSelectedVerifierId}
-        analysisPreview={chugAnalysisPreview}
-        needsManualTiming={chugNeedsManualTiming}
-        analyzing={chugAnalyzing}
-        skipAnalysisBusy={chugSkippingAnalysis}
-        busy={chugBusy}
-        error={chugError}
-        onClose={() => setChugVisible(false)}
-        onCreateBeer={createChugBeer}
-        onSelectVerifier={setChugSelectedVerifierId}
-        onRecord={recordChugVideo}
-        onRetry={recordChugVideo}
-        onAccept={acceptChugAttempt}
-        onSubmitManualTiming={sendChugForManualTiming}
-        onSkipAnalysis={skipChugAnalysis}
-      />
+      <ChugAttemptModal {...chugModalProps} />
 
       <Modal
         visible={photoChoiceVisible}
PATCH
```

- [ ] **Step 6: Run the checks again, the other chug tests and the type check**

Run: `node scripts/chugAttemptFlow.test.js && node scripts/chugRecordScreen.test.js && node scripts/chugEditSession.test.js && node scripts/chugBottleButton.test.js && node scripts/polishRedesign.test.js`
Expected: PASS, ending with `polish checks passed`.

Run: `npx tsc --noEmit`
Expected: PASS with no output.

- [ ] **Step 7: Commit**

```bash
git add src/components/ChugAttemptModal.tsx \
  src/screens/RecordScreen.tsx \
  src/screens/EditSessionScreen.tsx \
  scripts/chugAttemptFlow.test.js \
  scripts/chugRecordScreen.test.js \
  scripts/chugEditSession.test.js
git commit -q -F - <<'MSG'
fix(chug): stop logging a drink before the chug is saved

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoZbzxSfEpAv6EesLza
MSG
```

---

### Task 5: Queue proof deletions in the database

**Files:**
- Create: `supabase/migrations/20261205130000_queue_chug_proof_cleanup.sql`
- Test: `scripts/sql/chugProofCleanup.check.mjs`

One migration does all of this:
- Adds a private queue table, `chug_proof_deletions`. Nobody but the service role can touch it.
- Replaces `review_chug_attempt` and `expire_stale_chug_attempts` so they queue paths instead of deleting from `storage.objects`.
- Adds `invoke_chug_proof_cleanup`, which calls the edge function. It uses the same Vault secrets and `net.http_post` pattern as `invoke_native_push_receipt_checker`.
- Schedules `run_chug_proof_maintenance` every 15 minutes. It expires overdue attempts, then calls the function only if the queue has paths.

The check runs the migration on PGlite with stand-ins for `cron`, `net` and `vault`.

- [ ] **Step 1: Write the failing SQL check**

Create `scripts/sql/chugProofCleanup.check.mjs`:

```js
// Chug proof clean-up on a real Postgres engine (PGlite): reviews and expiry
// queue proof files for the Storage API instead of deleting storage rows, the
// queue is private, and the scheduled job wakes the Edge Function only when
// there is something to delete.
//
// PGlite is not a project dependency. Run it with:
//   npm i --no-save @electric-sql/pglite && node scripts/sql/chugProofCleanup.check.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

let PGlite;
try {
  ({ PGlite } = await import('@electric-sql/pglite'));
} catch {
  console.error('PGlite is not installed. Run: npm i --no-save @electric-sql/pglite');
  process.exit(1);
}

const repo = process.argv[2] || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const MIGRATION = '20261205130000_queue_chug_proof_cleanup.sql';

// Just enough of the real schema, plus stand-ins for pg_cron, pg_net and Vault
// that record what the migration asks of them.
const db = new PGlite();
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin;
  create schema auth;
  grant usage on schema auth to anon, authenticated, service_role;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  grant execute on function auth.uid() to anon, authenticated;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated;

  create schema cron;
  create table cron.job (jobname text primary key, schedule text, command text);
  create function cron.schedule(job_name text, job_schedule text, job_command text) returns bigint language sql as $$
    insert into cron.job values (job_name, job_schedule, job_command) on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command;
    select 1::bigint;
  $$;
  create function cron.unschedule(job_name text) returns boolean language sql as $$
    delete from cron.job where jobname = job_name returning true;
  $$;
  insert into cron.job values ('beerva-expire-chug-attempts', '* * * * *', 'select public.expire_stale_chug_attempts();');

  create schema net;
  create table net.requests (url text, headers jsonb);
  create function net.http_post(url text, body jsonb, headers jsonb, timeout_milliseconds integer) returns bigint language sql as $$
    insert into net.requests values (url, headers);
    select 1::bigint;
  $$;
  create schema vault;
  create table vault.decrypted_secrets (name text, decrypted_secret text);
  insert into vault.decrypted_secrets values ('beerva_push_webhook_secret', 'webhook-secret');
  create schema extensions;

  create table public.sessions (id uuid primary key default gen_random_uuid(), user_id uuid, status text);
  create table public.session_beers (id uuid primary key default gen_random_uuid(), session_id uuid references public.sessions(id), volume text);
  create table public.session_chug_attempts (
    id uuid primary key default gen_random_uuid(),
    session_id uuid not null references public.sessions(id),
    session_beer_id uuid not null references public.session_beers(id),
    user_id uuid not null,
    verifier_user_id uuid not null,
    status text not null default 'unverified' check (status in ('unverified', 'verified', 'rejected', 'expired')),
    duration_ms integer,
    ai_duration_ms integer,
    manual_start_ms integer,
    manual_end_ms integer,
    manual_duration_ms integer,
    timing_source text not null default 'ai' check (timing_source in ('ai', 'manual', 'pending_manual')),
    confidence_score double precision,
    detected_start_ms integer,
    detected_end_ms integer,
    video_path text,
    thumbnail_path text,
    verifier_note text,
    created_at timestamptz not null default now(),
    verified_at timestamptz,
    expires_at timestamptz not null default (now() + interval '24 hours'),
    constraint session_chug_attempts_timing_state_check check (
      (timing_source = 'ai' and duration_ms is not null and ai_duration_ms is not null)
      or (timing_source = 'pending_manual' and status in ('unverified', 'rejected', 'expired')
        and duration_ms is null and ai_duration_ms is null and manual_duration_ms is null)
      or (timing_source = 'manual' and duration_ms is not null and manual_duration_ms is not null)
    )
  );
`);
await db.exec(fs.readFileSync(path.join(repo, 'supabase/migrations', MIGRATION), 'utf8'));
console.log(`applied ${MIGRATION}`);

const U = {
  owner: '00000000-0000-4000-8000-000000000001',
  mate: '00000000-0000-4000-8000-000000000002',
  stranger: '00000000-0000-4000-8000-000000000003',
};
for (const id of Object.values(U)) await db.query('insert into auth.users values ($1)', [id]);

const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
const SESSION = (await one(`insert into public.sessions (user_id, status) values ($1, 'published') returning id`, [U.owner])).id;
const BEER = (await one(`insert into public.session_beers (session_id, volume) values ($1, '33cl') returning id`, [SESSION])).id;

const attempt = async ({ timing = 'ai', video, thumbnail = null, expiresIn = '24 hours' }) => (await one(
  `insert into public.session_chug_attempts
     (session_id, session_beer_id, user_id, verifier_user_id, timing_source, duration_ms, ai_duration_ms, video_path, thumbnail_path, expires_at)
   values ($1, $2, $3, $4, $5, $6, $6, $7, $8, now() + $9::interval)
   returning id`,
  [SESSION, BEER, U.owner, U.mate, timing, timing === 'ai' ? 4200 : null, video, thumbnail, expiresIn]
)).id;

const as = async (who) => {
  await db.exec('reset role');
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [who ? U[who] : '']);
  await db.exec('set role authenticated');
};
const call = async (who, sql, params = []) => {
  await as(who);
  try {
    return (await db.query(sql, params)).rows;
  } finally {
    await db.exec('reset role');
  }
};
const review = (who, id, status, start = null, end = null) => call(
  who,
  'select status, video_path, thumbnail_path, duration_ms, timing_source from public.review_chug_attempt($1, $2, null, $3, $4)',
  [id, status, start, end]
);
const queued = async () => (await db.query('select path from public.chug_proof_deletions order by path')).rows.map((row) => row.path);
const row = (id) => one('select status, video_path, thumbnail_path, duration_ms, timing_source from public.session_chug_attempts where id = $1', [id]);

// --- No SQL deletes on storage tables any more.
assert.doesNotMatch(
  fs.readFileSync(path.join(repo, 'supabase/migrations', MIGRATION), 'utf8'),
  /delete\s+from\s+storage\.objects/i
);
console.log('ok  nothing deletes storage rows with SQL');

// --- Verify: the result is kept, the proof is queued, the path is cleared.
const VERIFIED = await attempt({ video: 'users/owner/chugs/verified.mp4', thumbnail: 'users/owner/chugs/verified.jpg' });
const [verified] = await review('mate', VERIFIED, 'verified');
assert.equal(verified.status, 'verified');
assert.equal(verified.video_path, null);
assert.equal(verified.thumbnail_path, null);
assert.equal(verified.duration_ms, 4200);
assert.deepEqual(await queued(), ['users/owner/chugs/verified.jpg', 'users/owner/chugs/verified.mp4']);
console.log('ok  verifying queues the proof and its thumbnail for deletion');

// --- Only the chosen verifier may review, and a refused review queues nothing.
const OPEN = await attempt({ video: 'users/owner/chugs/open.mp4' });
await assert.rejects(review('stranger', OPEN, 'verified'), /Only the chosen verifier/);
await assert.rejects(review('owner', OPEN, 'verified'), /Only the chosen verifier/);
assert.equal((await row(OPEN)).video_path, 'users/owner/chugs/open.mp4');
assert.equal((await queued()).includes('users/owner/chugs/open.mp4'), false);
console.log('ok  a refused review changes nothing');

// --- Pending manual timing: the verifier's time is stored.
const PENDING = await attempt({ timing: 'pending_manual', video: 'users/owner/chugs/pending.mp4' });
await assert.rejects(review('mate', PENDING, 'verified'), /require manual timing/);
const [timed] = await review('mate', PENDING, 'verified', 1200, 5300);
assert.equal(timed.timing_source, 'manual');
assert.equal(timed.duration_ms, 4100);
assert.ok((await queued()).includes('users/owner/chugs/pending.mp4'));
console.log('ok  a pending attempt is verified with the verifier\'s time and its proof queued');

// --- Reject.
const REJECTED = await attempt({ video: 'users/owner/chugs/rejected.mp4' });
const [rejected] = await review('mate', REJECTED, 'rejected');
assert.equal(rejected.status, 'rejected');
assert.ok((await queued()).includes('users/owner/chugs/rejected.mp4'));
console.log('ok  rejecting queues the proof');

// --- Expiry: overdue open attempts expire and queue their proof; others are untouched.
const OVERDUE = await attempt({ video: 'users/owner/chugs/overdue.mp4', expiresIn: '-1 minute' });
const expiredCount = (await one('select public.expire_stale_chug_attempts() as n')).n;
assert.equal(expiredCount, 1);
assert.equal((await row(OVERDUE)).status, 'expired');
assert.equal((await row(OVERDUE)).video_path, null);
assert.ok((await queued()).includes('users/owner/chugs/overdue.mp4'));
assert.equal((await row(OPEN)).status, 'unverified', 'an attempt before its deadline is left alone');
assert.equal((await one('select public.expire_stale_chug_attempts() as n')).n, 0, 'running it again changes nothing');
console.log('ok  overdue attempts expire and queue their proof, once');

// --- The queue is private.
await assert.rejects(call('owner', 'select * from public.chug_proof_deletions'), /permission denied/);
await assert.rejects(call('owner', 'select public.expire_stale_chug_attempts()'), /permission denied/);
await assert.rejects(call('owner', `select public.queue_chug_proof_deletion(array['users/x/y.mp4'])`), /permission denied/);
console.log('ok  signed-in users cannot read the queue or run the sweep');

// --- The scheduled job replaces the old one and wakes the function only when needed.
assert.deepEqual(
  (await db.query('select jobname, schedule, command from cron.job')).rows,
  [{ jobname: 'beerva-chug-proof-maintenance', schedule: '7-59/15 * * * *', command: 'select public.run_chug_proof_maintenance();' }]
);
await db.exec('select public.run_chug_proof_maintenance()');
const requests = (await db.query('select url, headers from net.requests')).rows;
assert.equal(requests.length, 1);
assert.equal(requests[0].url, 'https://yzrfihijpusvjypypnip.supabase.co/functions/v1/cleanup-chug-proofs');
assert.equal(requests[0].headers['x-beerva-webhook-secret'], 'webhook-secret');
await db.exec('delete from public.chug_proof_deletions; delete from net.requests;');
await db.exec('select public.run_chug_proof_maintenance()');
assert.equal((await db.query('select * from net.requests')).rows.length, 0);
console.log('ok  every 15 minutes, off the quarter hour, and the Edge Function is called only when files are queued');

console.log('chug proof clean-up checks passed');
```

- [ ] **Step 2: Run it to see it fail**

Run: `node scripts/sql/chugProofCleanup.check.mjs`
Expected: FAIL with `Error: ENOENT: no such file or directory, open '<repo>/supabase/migrations/20261205130000_queue_chug_proof_cleanup.sql'`.

- [ ] **Step 3: Write the migration**

Create `supabase/migrations/20261205130000_queue_chug_proof_cleanup.sql`:

```sql
-- Chug proof videos are now deleted through the Storage API, never with SQL.
--
-- A SQL delete on storage.objects removes the row but leaves the file in the
-- bucket (still billed), and Supabase now rejects such deletes outright, which
-- made every Verify and Reject fail. The review RPC and the expiry sweep now
-- queue the paths here, and the cleanup-chug-proofs Edge Function removes them
-- through the Storage API. A reviewed or expired proof is unreadable as soon
-- as its path is cleared (the storage read policy needs the path on an
-- attempt), so the file itself can wait for the next sweep.

create table if not exists public.chug_proof_deletions (
  path text primary key,
  queued_at timestamp with time zone not null default now()
);

alter table public.chug_proof_deletions enable row level security;
revoke all on table public.chug_proof_deletions from anon, authenticated;

create or replace function public.queue_chug_proof_deletion(paths text[])
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.chug_proof_deletions (path)
  select distinct btrim(media.path)
  from unnest(paths) as media(path)
  where media.path is not null
    and btrim(media.path) <> ''
  on conflict (path) do nothing;
$$;

revoke execute on function public.queue_chug_proof_deletion(text[]) from public, anon, authenticated;

create or replace function public.review_chug_attempt(
  target_attempt_id uuid,
  next_status text,
  note text default null,
  manual_start_ms integer default null,
  manual_end_ms integer default null
)
returns public.session_chug_attempts
language plpgsql
security definer
set search_path = public
as $$
declare
  attempt public.session_chug_attempts;
  cleaned_note text := nullif(btrim(coalesce(note, '')), '');
  reviewed_manual_start_ms integer := $4;
  reviewed_manual_end_ms integer := $5;
  reviewed_manual_duration_ms integer;
  has_manual_timing boolean := reviewed_manual_start_ms is not null or reviewed_manual_end_ms is not null;
begin
  if next_status not in ('verified', 'rejected') then
    raise exception 'Chug review status must be verified or rejected.';
  end if;

  if (reviewed_manual_start_ms is null) <> (reviewed_manual_end_ms is null) then
    raise exception 'Manual timing requires both start and end timestamps.';
  end if;

  if next_status = 'rejected' and has_manual_timing then
    raise exception 'Manual timing is only allowed when verifying a chug attempt.';
  end if;

  if has_manual_timing then
    reviewed_manual_duration_ms := reviewed_manual_end_ms - reviewed_manual_start_ms;
    if reviewed_manual_start_ms < 0
      or reviewed_manual_duration_ms <= 0
      or reviewed_manual_duration_ms > 15000 then
      raise exception 'Manual chug timing must be between 1 and 15000 milliseconds.';
    end if;
  end if;

  select *
  into attempt
  from public.session_chug_attempts
  where id = target_attempt_id
  for update;

  if attempt.id is null then
    raise exception 'Chug attempt not found.';
  end if;

  if attempt.verifier_user_id <> (select auth.uid()) then
    raise exception 'Only the chosen verifier can review this chug attempt.';
  end if;

  if attempt.status <> 'unverified' then
    raise exception 'This chug attempt has already been reviewed.';
  end if;

  if attempt.expires_at <= now() then
    raise exception 'This chug verification has expired.';
  end if;

  if next_status = 'verified'
    and attempt.timing_source = 'pending_manual'
    and not has_manual_timing then
    raise exception 'Pending manual chug attempts require manual timing before verification.';
  end if;

  perform public.queue_chug_proof_deletion(array[attempt.video_path, attempt.thumbnail_path]);

  update public.session_chug_attempts
  set
    status = next_status,
    verifier_note = cleaned_note,
    verified_at = now(),
    video_path = null,
    thumbnail_path = null,
    manual_start_ms = case when has_manual_timing then reviewed_manual_start_ms else null end,
    manual_end_ms = case when has_manual_timing then reviewed_manual_end_ms else null end,
    manual_duration_ms = case when has_manual_timing then reviewed_manual_duration_ms else null end,
    timing_source = case when has_manual_timing then 'manual' else attempt.timing_source end,
    duration_ms = case when has_manual_timing then reviewed_manual_duration_ms else attempt.duration_ms end
  where id = target_attempt_id
  returning * into attempt;

  return attempt;
end;
$$;

grant execute on function public.review_chug_attempt(uuid, text, text, integer, integer) to authenticated;

create or replace function public.expire_stale_chug_attempts()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  expired_count integer;
begin
  -- now() is fixed for the whole transaction, so both statements see the same
  -- overdue attempts.
  perform public.queue_chug_proof_deletion(array(
    select media.path
    from public.session_chug_attempts attempts
    cross join lateral unnest(array[attempts.video_path, attempts.thumbnail_path]) as media(path)
    where attempts.status = 'unverified'
      and attempts.expires_at <= now()
  ));

  update public.session_chug_attempts
  set
    status = 'expired',
    video_path = null,
    thumbnail_path = null
  where status = 'unverified'
    and expires_at <= now();

  get diagnostics expired_count = row_count;
  return expired_count;
end;
$$;

revoke execute on function public.expire_stale_chug_attempts() from public, anon, authenticated;
grant execute on function public.expire_stale_chug_attempts() to service_role;

create or replace function public.invoke_chug_proof_cleanup()
returns void
language plpgsql
security definer
set search_path = public, extensions, net, vault
as $$
declare
  webhook_secret text;
  edge_function_jwt text;
  request_headers jsonb := '{"Content-Type": "application/json"}'::jsonb;
begin
  begin
    select decrypted_secret into webhook_secret
    from vault.decrypted_secrets
    where name = 'beerva_push_webhook_secret'
    limit 1;
  exception
    when invalid_schema_name or undefined_table or insufficient_privilege then
      webhook_secret := null;
  end;

  begin
    select decrypted_secret into edge_function_jwt
    from vault.decrypted_secrets
    where name = 'beerva_edge_function_jwt'
    limit 1;
  exception
    when invalid_schema_name or undefined_table or insufficient_privilege then
      edge_function_jwt := null;
  end;

  if nullif(btrim(coalesce(edge_function_jwt, '')), '') is not null then
    request_headers := request_headers || jsonb_build_object('Authorization', 'Bearer ' || edge_function_jwt);
  end if;
  if nullif(btrim(coalesce(webhook_secret, '')), '') is not null then
    request_headers := request_headers || jsonb_build_object('x-beerva-webhook-secret', webhook_secret);
  end if;

  perform net.http_post(
    url := 'https://yzrfihijpusvjypypnip.supabase.co/functions/v1/cleanup-chug-proofs',
    body := '{}'::jsonb,
    headers := request_headers,
    timeout_milliseconds := 10000
  );
end;
$$;

revoke execute on function public.invoke_chug_proof_cleanup() from public, anon, authenticated;
grant execute on function public.invoke_chug_proof_cleanup() to service_role;

-- One scheduled job: expire overdue attempts, then wake the Edge Function only
-- when there is something to delete.
create or replace function public.run_chug_proof_maintenance()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.expire_stale_chug_attempts();
  if exists (select 1 from public.chug_proof_deletions) then
    perform public.invoke_chug_proof_cleanup();
  end if;
end;
$$;

revoke execute on function public.run_chug_proof_maintenance() from public, anon, authenticated;
grant execute on function public.run_chug_proof_maintenance() to service_role;

-- Every 15 minutes, like the native push receipt check, but at minutes 7, 22,
-- 37 and 52 so it does not start together with the jobs that run on the
-- quarter hour. The old every-minute job was removed because it exhausted the
-- connection pool.
do $$
begin
  if exists (select 1 from cron.job where jobname = 'beerva-expire-chug-attempts') then
    perform cron.unschedule('beerva-expire-chug-attempts');
  end if;
  if exists (select 1 from cron.job where jobname = 'beerva-chug-proof-maintenance') then
    perform cron.unschedule('beerva-chug-proof-maintenance');
  end if;

  perform cron.schedule(
    'beerva-chug-proof-maintenance',
    '7-59/15 * * * *',
    $job$select public.run_chug_proof_maintenance();$job$
  );
end;
$$;

notify pgrst, 'reload schema';
```

- [ ] **Step 4: Run the check again**

Run: `node scripts/sql/chugProofCleanup.check.mjs`
Expected: PASS, ending with `chug proof clean-up checks passed`.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/20261205130000_queue_chug_proof_cleanup.sql \
  scripts/sql/chugProofCleanup.check.mjs
git commit -q -F - <<'MSG'
fix(chug): queue proof deletions and run expiry every 15 minutes

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoZbzxSfEpAv6EesLza
MSG
```

---

### Task 6: The clean-up edge function

**Files:**
- Create: `supabase/functions/cleanup-chug-proofs/index.ts`
- Modify: `supabase/config.toml`
- Modify: `package.json`
- Test: `scripts/chugProofCleanup.test.js`

The function checks the `x-beerva-webhook-secret` header, as `check-native-push-receipts` does. It then takes up to 100 queued paths, oldest first, and deletes them with `storage.remove()`. Only after that does it delete the rows from the queue. It answers `{ removed, more }`; when `more` is true, the next run takes the rest.

`WEBHOOK_SECRET` is already set for the other functions. `verify_jwt = false` lets the secret header, not a user token, guard it.

- [ ] **Step 1: Write the failing check**

Create `scripts/chugProofCleanup.test.js`:

```js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (relativePath) => fs.readFileSync(path.resolve(__dirname, '..', relativePath), 'utf8');
const migration = read('supabase/migrations/20261205130000_queue_chug_proof_cleanup.sql');
const edgeFunction = read('supabase/functions/cleanup-chug-proofs/index.ts');
const config = read('supabase/config.toml');

assert.doesNotMatch(migration, /delete\s+from\s+storage\.objects/i, 'proof files must not be deleted with SQL');
assert.match(migration, /create table if not exists public\.chug_proof_deletions/, 'proof files should be queued for deletion');
assert.match(migration, /alter table public\.chug_proof_deletions enable row level security/, 'the queue should be private');
assert.match(migration, /create or replace function public\.review_chug_attempt\(/, 'the review RPC should be redefined');
assert.match(migration, /perform public\.queue_chug_proof_deletion\(array\[attempt\.video_path, attempt\.thumbnail_path\]\)/, 'a review should queue its proof');
assert.match(migration, /create or replace function public\.expire_stale_chug_attempts\(\)/, 'the expiry sweep should be redefined');
assert.match(migration, /cron\.unschedule\('beerva-expire-chug-attempts'\)/, 'the old every-minute job should be removed');
assert.match(migration, /cron\.schedule\(\s*'beerva-chug-proof-maintenance',\s*'7-59\/15 \* \* \* \*'/, 'maintenance should run every 15 minutes, off the quarter hour');
assert.match(migration, /functions\/v1\/cleanup-chug-proofs/, 'maintenance should call the clean-up Edge Function');

assert.match(edgeFunction, /\.storage\.from\(CHUG_VIDEO_BUCKET\)\.remove\(paths\)/, 'the Edge Function should delete through the Storage API');
assert.match(edgeFunction, /\.from\('chug_proof_deletions'\)\s*\.delete\(\)\s*\.in\('path', paths\)/, 'deleted paths should leave the queue');
assert.match(edgeFunction, /x-beerva-webhook-secret/, 'the Edge Function should check the webhook secret');
assert.match(config, /\[functions\.cleanup-chug-proofs\]\s*verify_jwt = false/, 'the Edge Function should be configured like the other scheduled functions');

console.log('chug proof clean-up checks passed');
```

- [ ] **Step 2: Run it to see it fail**

Run: `node scripts/chugProofCleanup.test.js`
Expected: FAIL with `Error: ENOENT: no such file or directory, open '<repo>/supabase/functions/cleanup-chug-proofs/index.ts'`.

- [ ] **Step 3: Write the function**

Create `supabase/functions/cleanup-chug-proofs/index.ts`:

```ts
import { createClient } from 'jsr:@supabase/supabase-js@2';

// Deletes chug proof videos queued by review_chug_attempt and
// expire_stale_chug_attempts. Storage files must be removed through the
// Storage API: a SQL delete on storage.objects leaves the file behind and is
// now rejected by Supabase. Called by the beerva-chug-proof-maintenance job.
const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const webhookSecret = Deno.env.get('WEBHOOK_SECRET') || '';
const CHUG_VIDEO_BUCKET = 'chug_videos';
const BATCH_SIZE = 100;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json' },
});

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (webhookSecret && req.headers.get('x-beerva-webhook-secret') !== webhookSecret) {
    return json({ error: 'Unauthorized' }, 401);
  }

  const supabase = createClient(supabaseUrl, serviceKey);
  const { data, error } = await supabase
    .from('chug_proof_deletions')
    .select('path')
    .order('queued_at', { ascending: true })
    .limit(BATCH_SIZE);

  if (error) return json({ error: error.message }, 500);
  const paths = (data || []).map((row: { path: string }) => row.path);
  if (!paths.length) return json({ removed: 0 });

  // remove() also succeeds for paths that are already gone, so every queued
  // path is finished once it returns without an error.
  const { error: removeError } = await supabase.storage.from(CHUG_VIDEO_BUCKET).remove(paths);
  if (removeError) return json({ error: removeError.message }, 502);

  const { error: dequeueError } = await supabase
    .from('chug_proof_deletions')
    .delete()
    .in('path', paths);

  if (dequeueError) return json({ error: dequeueError.message }, 500);
  return json({ removed: paths.length, more: paths.length === BATCH_SIZE });
});
```

- [ ] **Step 4: Register it in the Supabase config**

Apply this change to `supabase/config.toml`:

```bash
git apply <<'PATCH'
--- a/supabase/config.toml
+++ b/supabase/config.toml
@@ -11,3 +11,6 @@
 
 [functions.check-native-push-receipts]
 verify_jwt = false
+
+[functions.cleanup-chug-proofs]
+verify_jwt = false
PATCH
```

- [ ] **Step 5: Run the check again**

Run: `node scripts/chugProofCleanup.test.js`
Expected: PASS, ending with `chug proof clean-up checks passed`.

- [ ] **Step 6: Add the npm script**

Apply this change to `package.json`:

```bash
git apply <<'PATCH'
--- a/package.json
+++ b/package.json
@@ -37,6 +37,7 @@
     "test:chug-review": "node scripts/chugVerificationScreen.test.js",
     "test:chug-feed": "node scripts/chugFeedStats.test.js",
     "test:chug-flow": "node scripts/chugAttemptFlow.test.js",
+    "test:chug-proof-cleanup": "node scripts/chugProofCleanup.test.js",
     "test:hangover": "node scripts/hangover.test.js",
     "test:app-theme": "node scripts/appThemeTokens.test.js",
     "test:app-theme-screens": "node scripts/appThemeScreens.test.js",
PATCH
```

- [ ] **Step 7: Commit**

```bash
git add supabase/functions/cleanup-chug-proofs/index.ts \
  supabase/config.toml \
  scripts/chugProofCleanup.test.js \
  package.json
git commit -q -F - <<'MSG'
feat(chug): delete queued proof videos through the Storage API

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoZbzxSfEpAv6EesLza
MSG
```

---

### Task 7: Full verification and push

- [ ] **Step 1: Run every unit test**

Run:

```bash
for f in scripts/*.test.js; do node "$f" > /dev/null 2>&1 || echo "FAILED $f"; done
```

Expected: no `FAILED` lines, except possibly `FAILED scripts/serveDist.test.js`.

That one is allowed here: `serveDist.test.js` needs a fresh `dist/`, and it runs again after the build in the browser step. Any other `FAILED` line is a real failure.

- [ ] **Step 2: Run the SQL check**

Run: `node scripts/sql/chugProofCleanup.check.mjs`
Expected: PASS, ending with `chug proof clean-up checks passed`.

- [ ] **Step 3: Type check and hooks lint**

Run: `npx tsc --noEmit`
Expected: PASS with no output.

Then lint the hook rules in the files this plan touched. ESLint is not a project dependency, so it runs from a temporary folder:

Run:

```bash
LINT=$(mktemp -d)
(cd "$LINT" && npm init -y > /dev/null && npm i --no-save eslint@9 @typescript-eslint/parser@8 eslint-plugin-react-hooks@5 > /dev/null 2>&1)
cat > "$LINT/eslint.config.mjs" <<'CONFIG'
import tsParser from '@typescript-eslint/parser';
import reactHooks from 'eslint-plugin-react-hooks';
export default [{
  files: ['**/*.ts', '**/*.tsx'],
  languageOptions: { parser: tsParser, parserOptions: { ecmaFeatures: { jsx: true } } },
  plugins: { 'react-hooks': reactHooks },
  rules: { 'react-hooks/rules-of-hooks': 'error' },
}];
CONFIG
mkdir "$LINT/src" && cp src/lib/useChugAttemptFlow.ts src/screens/RecordScreen.tsx src/screens/EditSessionScreen.tsx src/components/ChugAttemptModal.tsx "$LINT/src/"
(cd "$LINT" && ./node_modules/.bin/eslint src/) && echo "hooks lint passed"
rm -rf "$LINT"
```

Expected: `hooks lint passed`.

- [ ] **Step 4: Browser checks on a fresh build**

Run:

```bash
npx expo export --platform web > /dev/null && node scripts/serveDist.test.js && node scripts/qa/checkNavigation.js | tail -1 && node scripts/qa/auditScreens.js --strict | tail -1 && node scripts/qa/checkPwaUpdates.js | tail -1
```

Expected: these lines, in order: `serve-dist routing checks passed`, `navigation checks passed (60)`, `audit finished: 0 finding group(s)` and `7/7 PWA update checks passed`.

- [ ] **Step 5: Check it on a phone**

On the PWA from this build (`npm run preview:web`, then open it on a phone on the same network, or use a preview deploy):
1. Open a night, tap the bottle, choose a beer, then close the modal. The night has no new drink.
2. Choose a beer and a verifier, record a short chug, and accept it. The night now has the 33cl drink, and the verifier gets the notification.
3. Record a clip where you look away for a moment mid-chug. It should still time the whole chug, not part of it.

- [ ] **Step 6: Push the branch**

```bash
git push -u origin ccr-99f5b96e-fwj4i6
```

Do not merge to master. Report to the user and ask before merging.

- [ ] **Step 7: Tell the user the rollout**

These are the user's to run after a merge:
- `npx supabase db push`, which applies `20261205130000_queue_chug_proof_cleanup.sql`
- `npx supabase functions deploy cleanup-chug-proofs --project-ref yzrfihijpusvjypypnip`

Then check it once in the SQL editor:
- `select jobname, schedule from cron.job where jobname = 'beerva-chug-proof-maintenance';` shows one row, `7-59/15 * * * *`.
- After a review, `select count(*) from public.chug_proof_deletions;` drops back to 0 within 15 minutes, and the file is gone from the `chug_videos` bucket.

Two follow-ups to mention:
- **Calibration.** The thresholds (0.9 s merge gap, 1.5 s face hold, 0.45 confidence) are tuned on synthetic frame streams. After a week of real chugs, compare the analyzer with the verifiers: `select ai_duration_ms, manual_duration_ms from public.session_chug_attempts where timing_source = 'manual' and ai_duration_ms is not null;`. If the analyzer runs long or short, adjust the constants at the top of `src/lib/chugDetection.ts`.
- **Old orphans.** Files whose rows were deleted by the old SQL are still in the bucket. To clear them, list `chug_videos` in the dashboard and remove files no `session_chug_attempts` row points at. This plan does not do that.
