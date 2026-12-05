# Chug Verifier Timing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A verifier times a chug by placing a start and an end marker on the paused video, starting from the analyzer's guess, instead of tapping Start and Stop in real time. The proof video never tries to play by itself.

**Architecture:**
- **`ChugProofVideo`:** a web `<video>` with native controls and no autoplay. It plays in slow motion when the verifier presses play. A `#t=0.001` fragment makes Safari paint the first frame. It works out the real length of recordings that report `Infinity`, and exposes `getCurrentTimeMs` and `seekTo`.
- **`ChugTimingEditor`:** a timeline with the two markers and the playhead. Each marker has Set here, minus and plus 0.1 s, and a tap to jump the video to it. It shows the duration, or what is wrong with the markers.
- **`ChugVerificationScreen`:** three modes.
  - `review`: Verify the analyzer's time, Fix the time, or Reject.
  - `fix_time`: the editor, then Verify with the markers.
  - `confirm_reject`: a confirmation before rejecting.
  - Pending-manual attempts open in `fix_time`. Markers start from `detected_start_ms`/`detected_end_ms`, which Plan 1 saves even when the analyzer would not commit to a time.
- **No database change:** `review_chug_attempt` already takes `manual_start_ms` and `manual_end_ms` and checks them.

**Tech Stack:**
- Expo SDK 54 / React Native 0.81 with react-native-web (the PWA)
- Tests: plain Node scripts with `node:assert`

**Order:** this is plan 3 of 4 for the chug improvements. Run them in order, each on top of the one before:
1. `2026-12-05-chug-1-reliability.md`: detection, phantom drinks, proof deletion, expired label
2. `2026-12-05-chug-2-analysis-speed.md`: model caching, faster analysis, progress, size check
3. `2026-12-05-chug-3-verifier-timing.md`: start and end markers for the verifier, no autoplay
4. `2026-12-05-chug-4-in-app-camera.md`: recording inside the app on the web

---

## Why each change

- **Autoplay error.** A pending-manual attempt opened straight into manual timing, and an effect called `video.play()` with sound and without a tap. Browsers block that, iOS Safari above all. The verifier landed on "Could not start slow-motion playback".
- **Tap-along timing.** Timing meant tapping Start and Stop while the video played at 0.75x. Each tap adds reaction time, a fifth of a second or more. The only fix for a late tap was to redo the whole timing.
- **Ignored guess.** The analyzer's window was saved with the attempt but never shown.
- **Fix hidden under Reject.** "Adjust time" sat under Reject, so fixing a time felt like rejecting the chug.
- **Unusable video.** Safari showed a black box until play. A WebM recorded in a browser reports an `Infinity` length, which breaks the scrubber; Plan 4's in-app camera records exactly those.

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
- **Code changes:** steps that change an existing file give a patch. Run the block from the repository root; `git apply` refuses the whole patch if the file is not as this plan expects, so nothing half-applies.
- **Type check:** `npx tsc --noEmit` prints nothing when it passes.
- **Browser checks:** they run against the built PWA. `npx expo export --platform web` writes `dist/`, then run the scripts in `scripts/qa/`. Playwright and Chromium are pre-installed; do not run `playwright install`.

## File map

| File | Status | Responsibility |
| --- | --- | --- |
| `src/lib/chugManualTiming.ts` | modify | Marker helpers: initial markers from the hint, moving, errors, timeline position |
| `scripts/chugManualTiming.test.js` | modify | Unit tests for them |
| `src/lib/chugMediaPipe.ts` | modify | Exports `resolveVideoDurationMs` |
| `src/components/ChugProofVideo.tsx` | new | The proof video, without autoplay |
| `src/components/ChugTimingEditor.tsx` | new | Timeline and marker controls |
| `src/screens/ChugVerificationScreen.tsx` | modify (rewrite) | The three modes |
| `scripts/chugVerificationScreen.test.js` | modify (rewrite) | Source checks for the screen and both components |

---

### Task 1: Marker helpers

**Files:**
- Modify: `src/lib/chugManualTiming.ts`
- Test: `scripts/chugManualTiming.test.js`

Pure functions next to the existing manual timing helpers:
- `getInitialChugMarkers` uses the hint only if both ends are valid.
- `moveChugMarker` rounds the time and keeps it inside the video.
- `getChugMarkerError` says what to fix. The 15 second rule comes from `calculateManualChugDuration`, the same limit the database checks.

- [ ] **Step 1: Write the failing tests**

Apply this change to `scripts/chugManualTiming.test.js`:

```bash
git apply <<'PATCH'
--- a/scripts/chugManualTiming.test.js
+++ b/scripts/chugManualTiming.test.js
@@ -34,8 +34,13 @@
 
 const {
   CHUG_MANUAL_PLAYBACK_RATE,
+  CHUG_MARKER_NUDGE_MS,
   calculateManualChugDuration,
+  getChugMarkerError,
+  getChugTimelinePercent,
+  getInitialChugMarkers,
   getVideoPlaybackTimestampMs,
+  moveChugMarker,
 } = compiledModule.exports;
 
 assert.equal(CHUG_MANUAL_PLAYBACK_RATE, 0.75);
@@ -48,4 +53,32 @@
 assert.equal(calculateManualChugDuration(6100, 1200), null);
 assert.equal(calculateManualChugDuration(0, 15001), null);
 
+// Markers start from the analyzer's window when it has one.
+assert.equal(CHUG_MARKER_NUDGE_MS, 100);
+assert.deepEqual(getInitialChugMarkers({ detectedStartMs: 2000, detectedEndMs: 7000 }), { startMs: 2000, endMs: 7000 });
+assert.deepEqual(getInitialChugMarkers({ detectedStartMs: 2000, detectedEndMs: null }), { startMs: null, endMs: null });
+assert.deepEqual(getInitialChugMarkers({ detectedStartMs: 7000, detectedEndMs: 2000 }), { startMs: null, endMs: null });
+assert.deepEqual(getInitialChugMarkers({ detectedStartMs: -50, detectedEndMs: 2000 }), { startMs: null, endMs: null });
+assert.deepEqual(getInitialChugMarkers({}), { startMs: null, endMs: null });
+
+// Moving a marker rounds it and keeps it inside the video.
+assert.deepEqual(moveChugMarker({ startMs: 2000, endMs: 7000 }, 'start', 2100.4, 12000), { startMs: 2100, endMs: 7000 });
+assert.deepEqual(moveChugMarker({ startMs: 2000, endMs: 7000 }, 'end', 12500, 12000), { startMs: 2000, endMs: 12000 });
+assert.deepEqual(moveChugMarker({ startMs: 50, endMs: 7000 }, 'start', -100, 12000), { startMs: 0, endMs: 7000 });
+assert.deepEqual(moveChugMarker({ startMs: null, endMs: null }, 'end', 4000, null), { startMs: null, endMs: 4000 });
+
+// Errors say what to fix; a valid window has none.
+assert.equal(getChugMarkerError({ startMs: null, endMs: 7000 }), 'Set where the chug starts.');
+assert.equal(getChugMarkerError({ startMs: 2000, endMs: null }), 'Set where the chug ends.');
+assert.equal(getChugMarkerError({ startMs: 7000, endMs: 7000 }), 'The end has to come after the start.');
+assert.equal(getChugMarkerError({ startMs: 1000, endMs: 16001 }), 'A chug can be at most 15 seconds.');
+assert.equal(getChugMarkerError({ startMs: 2000, endMs: 7000 }), null);
+
+// Timeline positions are percentages of the video.
+assert.equal(getChugTimelinePercent(3000, 12000), 25);
+assert.equal(getChugTimelinePercent(15000, 12000), 100);
+assert.equal(getChugTimelinePercent(-10, 12000), 0);
+assert.equal(getChugTimelinePercent(3000, 0), 0);
+assert.equal(getChugTimelinePercent(3000, null), 0);
+
 console.log('chug manual timing checks passed');
PATCH
```

- [ ] **Step 2: Run them to see them fail**

Run: `node scripts/chugManualTiming.test.js`
Expected: FAIL with `AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:`. The first new assertion finds `CHUG_MARKER_NUDGE_MS` undefined instead of `100`.

- [ ] **Step 3: Add the helpers**

Apply this change to `src/lib/chugManualTiming.ts`:

```bash
git apply <<'PATCH'
--- a/src/lib/chugManualTiming.ts
+++ b/src/lib/chugManualTiming.ts
@@ -20,3 +20,47 @@
   if (startMs < 0 || durationMs <= 0 || durationMs > CHUG_VIDEO_MAX_MS) return null;
   return durationMs;
 };
+
+export const CHUG_MARKER_NUDGE_MS = 100;
+
+export type ChugMarkers = { startMs: number | null; endMs: number | null };
+export type ChugMarkerName = 'start' | 'end';
+
+const isTimestamp = (value?: number | null): value is number => (
+  typeof value === 'number' && Number.isFinite(value) && value >= 0
+);
+
+export const getInitialChugMarkers = (hint: {
+  detectedStartMs?: number | null;
+  detectedEndMs?: number | null;
+}): ChugMarkers => {
+  const { detectedStartMs, detectedEndMs } = hint;
+  if (!isTimestamp(detectedStartMs) || !isTimestamp(detectedEndMs) || detectedEndMs <= detectedStartMs) {
+    return { startMs: null, endMs: null };
+  }
+  return { startMs: detectedStartMs, endMs: detectedEndMs };
+};
+
+export const moveChugMarker = (
+  markers: ChugMarkers,
+  which: ChugMarkerName,
+  timeMs: number,
+  videoDurationMs?: number | null
+): ChugMarkers => {
+  const maxMs = isTimestamp(videoDurationMs) && videoDurationMs > 0 ? videoDurationMs : Number.POSITIVE_INFINITY;
+  const clampedMs = Math.max(0, Math.min(Math.round(timeMs), maxMs));
+  return which === 'start' ? { ...markers, startMs: clampedMs } : { ...markers, endMs: clampedMs };
+};
+
+export const getChugMarkerError = ({ startMs, endMs }: ChugMarkers) => {
+  if (startMs === null) return 'Set where the chug starts.';
+  if (endMs === null) return 'Set where the chug ends.';
+  if (endMs <= startMs) return 'The end has to come after the start.';
+  if (calculateManualChugDuration(startMs, endMs) === null) return 'A chug can be at most 15 seconds.';
+  return null;
+};
+
+export const getChugTimelinePercent = (timeMs: number, videoDurationMs?: number | null) => {
+  if (!isTimestamp(videoDurationMs) || videoDurationMs <= 0) return 0;
+  return Math.max(0, Math.min(100, (timeMs / videoDurationMs) * 100));
+};
PATCH
```

- [ ] **Step 4: Run the tests again**

Run: `node scripts/chugManualTiming.test.js`
Expected: PASS, ending with `chug manual timing checks passed`.

- [ ] **Step 5: Commit**

```bash
git add src/lib/chugManualTiming.ts \
  scripts/chugManualTiming.test.js
git commit -q -F - <<'MSG'
feat(chug): marker helpers for verifier timing

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoZbzxSfEpAv6EesLza
MSG
```

---

### Task 2: Proof video, timing editor and the new review screen

**Files:**
- Create: `src/components/ChugProofVideo.tsx`
- Create: `src/components/ChugTimingEditor.tsx`
- Modify: `src/lib/chugMediaPipe.ts`
- Modify: `src/screens/ChugVerificationScreen.tsx`
- Test: `scripts/chugVerificationScreen.test.js`

One test file covers the screen and both components, so they land together, one file per step.

Things to keep while editing:
- Nothing calls `.play()`, and nothing sets `autoPlay`. The verifier presses play.
- `seekTo` pauses first, so the verifier sees the exact frame a marker points at.
- The native-app message stays word for word ("Manual timing is available in the web app for this version."); `scripts/nativePwaParity.test.js` checks it.

- [ ] **Step 1: Write the failing checks**

This replaces the old checks, which described the Start/Stop flow.

Replace the whole of `scripts/chugVerificationScreen.test.js`:

```js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
const source = read('src/screens/ChugVerificationScreen.tsx');
const videoSource = read('src/components/ChugProofVideo.tsx');
const editorSource = read('src/components/ChugTimingEditor.tsx');

// Loading and reviewing.
assert.match(source, /createChugProofSignedUrl/, 'review screen should create a signed proof video URL');
assert.match(source, /\.from\('session_chug_attempts'\)/, 'review screen should fetch the assigned chug attempt');
assert.match(source, /detected_start_ms,\s*detected_end_ms,/, 'review screen should fetch the analyzer window');
assert.match(source, /timing_source/, 'review screen should fetch the timing source');
assert.match(source, /expires_at/, 'review screen should fetch the expiry deadline');
assert.match(source, /review_chug_attempt/, 'review screen should use the secure review RPC');
assert.match(source, /next_status:\s*nextStatus/, 'review screen should pass the chosen review status');
assert.match(source, /manual_start_ms:\s*manualTiming\?\.startMs \?\? null/, 'review RPC should receive manual start');
assert.match(source, /manual_end_ms:\s*manualTiming\?\.endMs \?\? null/, 'review RPC should receive manual end');
assert.match(source, /Proof video has already been cleared\./, 'review screen should handle cleared proof videos');

// Modes: verify, fix the time with markers, or confirm a rejection.
assert.match(source, /type ReviewMode = 'review' \| 'fix_time' \| 'confirm_reject'/, 'review screen should use explicit modes');
assert.match(source, /row\.timing_source === 'pending_manual' \? 'fix_time' : 'review'/, 'pending-manual review should open on the timing tools');
assert.match(source, /Verify \{formatChugDuration\(attempt\.duration_ms\)\}/, 'verify should show the time being approved');
assert.match(source, /!needsManualTiming && attempt\.duration_ms/, 'a pending-manual attempt cannot be verified without timing');
assert.match(source, /Fix the time/, 'review should offer to fix the time');
assert.match(source, /Reject this chug\?/, 'rejecting should ask for confirmation');
assert.match(source, /Reject chug</, 'confirmation should offer the final rejection');
assert.match(source, /<ChugTimingEditor/, 'fixing the time should use the marker editor');
assert.match(source, /getInitialChugMarkers\(\{\s*detectedStartMs: row\.detected_start_ms,\s*detectedEndMs: row\.detected_end_ms,\s*\}\)/, 'markers should start from the analyzer window');
assert.match(source, /reviewAttempt\('verified', \{ startMs: markers\.startMs, endMs: markers\.endMs \}\)/, 'verifying fixed timing should send both markers');
assert.match(source, /getChugMarkerError\(markers\)/, 'invalid markers should be explained before saving');

// Expiry.
assert.match(source, /Chugging verification expired\./, 'expired review should show a clear disabled state');
assert.match(source, /setInterval\(\(\) => setNowMs\(Date\.now\(\)\), 1000\)/, 'open verifier screen should notice expiry without a reload');
assert.match(source, /const reviewOpen = attempt\?\.status === 'unverified' && !reviewExpired;/, 'review actions should be disabled after the deadline');

// Nothing plays by itself.
for (const [name, text] of [['screen', source], ['proof video', videoSource], ['timing editor', editorSource]]) {
  assert.doesNotMatch(text, /\.play\(/, `${name} should never start playback itself`);
  assert.doesNotMatch(text, /autoPlay/, `${name} should not autoplay`);
}
assert.match(videoSource, /playsInline: true/, 'proof video should play inline on iOS');
assert.match(videoSource, /controls: true/, 'proof video should show native controls');
assert.match(videoSource, /`\$\{uri\}#t=0\.001`/, 'proof video should ask Safari to paint the first frame');
assert.match(videoSource, /resolveVideoDurationMs\(video\)/, 'proof video should resolve Infinity durations');
assert.match(videoSource, /CHUG_MANUAL_PLAYBACK_RATE/, 'proof video should play in slow motion by default');
assert.match(videoSource, /video\.pause\(\);\s*video\.currentTime = /, 'seeking should pause the video on the chosen frame');

// The editor.
assert.match(editorSource, /CHUG_MARKER_NUDGE_MS/, 'markers should move in fixed steps');
assert.match(editorSource, /Set here/, 'each marker should be settable at the current frame');
assert.match(editorSource, /onJumpToMarker\(which\)/, 'tapping a marker time should show that frame');
assert.match(editorSource, /accessibilityLabel=\{`Move the \$\{label\.toLowerCase\(\)\} back/, 'nudge buttons should be labelled for screen readers');

console.log('chug verification screen checks passed');
```

- [ ] **Step 2: Run them to see them fail**

Run: `node scripts/chugVerificationScreen.test.js`
Expected: FAIL with `Error: ENOENT: no such file or directory, open '<repo>/src/components/ChugProofVideo.tsx'`.

- [ ] **Step 3: Export the duration helper from the analyzer**

The proof video needs the same `Infinity` handling the analyzer uses.

Apply this change to `src/lib/chugMediaPipe.ts`:

```bash
git apply <<'PATCH'
--- a/src/lib/chugMediaPipe.ts
+++ b/src/lib/chugMediaPipe.ts
@@ -275,7 +275,7 @@
 
 // Files made by MediaRecorder often say their duration is Infinity. Seeking
 // far past the end makes the browser work out the real length.
-const resolveVideoDurationMs = async (video: HTMLVideoElement, knownDurationMs?: number) => {
+export const resolveVideoDurationMs = async (video: HTMLVideoElement, knownDurationMs?: number) => {
   if (Number.isFinite(video.duration) && video.duration > 0) return Math.round(video.duration * 1000);
 
   await withTimeout(
PATCH
```

- [ ] **Step 4: Create the proof video**

Create `src/components/ChugProofVideo.tsx`:

```tsx
import React, { useImperativeHandle, useRef } from 'react';
import { Platform } from 'react-native';

import { CHUG_MANUAL_PLAYBACK_RATE, getVideoPlaybackTimestampMs } from '../lib/chugManualTiming';
import { resolveVideoDurationMs } from '../lib/chugMediaPipe';

export type ChugProofVideoHandle = {
  getCurrentTimeMs: () => number | null;
  seekTo: (timeMs: number) => void;
};

type ChugProofVideoProps = {
  uri: string;
  onDurationMs?: (durationMs: number) => void;
  onTimeMs?: (timeMs: number) => void;
};

// Safari shows a black box until it has decoded a frame. Asking for a time
// just after zero makes it load and paint the first frame without playing.
export const getChugProofVideoSource = (uri: string) => (uri.includes('#') ? uri : `${uri}#t=0.001`);

// The proof video never starts by itself: browsers block unmuted autoplay,
// and the verifier should choose when to watch.
export const ChugProofVideo = React.forwardRef<ChugProofVideoHandle, ChugProofVideoProps>(
  ({ uri, onDurationMs, onTimeMs }, ref) => {
    const videoRef = useRef<HTMLVideoElement | null>(null);

    useImperativeHandle(ref, () => ({
      getCurrentTimeMs: () => getVideoPlaybackTimestampMs(videoRef.current?.currentTime),
      seekTo: (timeMs: number) => {
        const video = videoRef.current;
        if (!video) return;
        video.pause();
        video.currentTime = Math.max(0, timeMs) / 1000;
      },
    }), []);

    const handleLoadedMetadata = async () => {
      const video = videoRef.current;
      if (!video) return;
      video.defaultPlaybackRate = CHUG_MANUAL_PLAYBACK_RATE;
      video.playbackRate = CHUG_MANUAL_PLAYBACK_RATE;
      // Recordings made in the browser often report an Infinity duration
      // until the player has seen their end.
      const lengthUnknown = !Number.isFinite(video.duration);
      const durationMs = await resolveVideoDurationMs(video);
      if (lengthUnknown) video.currentTime = 0;
      if (durationMs > 0) onDurationMs?.(durationMs);
    };

    const handleTimeUpdate = () => {
      const timeMs = getVideoPlaybackTimestampMs(videoRef.current?.currentTime);
      if (timeMs !== null) onTimeMs?.(timeMs);
    };

    if (Platform.OS !== 'web') return null;
    return React.createElement('video', {
      ref: videoRef,
      src: getChugProofVideoSource(uri),
      controls: true,
      playsInline: true,
      preload: 'auto',
      onLoadedMetadata: handleLoadedMetadata,
      onTimeUpdate: handleTimeUpdate,
      onSeeked: handleTimeUpdate,
      style: {
        width: '100%',
        maxHeight: 360,
        borderRadius: 8,
        backgroundColor: '#000',
      },
    });
  }
);

ChugProofVideo.displayName = 'ChugProofVideo';
```

- [ ] **Step 5: Create the timing editor**

Create `src/components/ChugTimingEditor.tsx`:

```tsx
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { formatChugDuration } from '../lib/chugAttempts';
import {
  CHUG_MARKER_NUDGE_MS,
  calculateManualChugDuration,
  getChugMarkerError,
  getChugTimelinePercent,
  type ChugMarkerName,
  type ChugMarkers,
} from '../lib/chugManualTiming';
import { colors } from '../theme/colors';
import { radius, spacing } from '../theme/layout';
import { typography } from '../theme/typography';

type ChugTimingEditorProps = {
  markers: ChugMarkers;
  playheadMs: number;
  videoDurationMs: number | null;
  hasHint: boolean;
  onSetMarker: (which: ChugMarkerName) => void;
  onNudgeMarker: (which: ChugMarkerName, deltaMs: number) => void;
  onJumpToMarker: (which: ChugMarkerName) => void;
};

const NUDGE_LABEL = `${CHUG_MARKER_NUDGE_MS / 1000}s`;

const MarkerRow = ({
  which,
  label,
  timeMs,
  onSetMarker,
  onNudgeMarker,
  onJumpToMarker,
}: {
  which: ChugMarkerName;
  label: string;
  timeMs: number | null;
} & Pick<ChugTimingEditorProps, 'onSetMarker' | 'onNudgeMarker' | 'onJumpToMarker'>) => (
  <View style={styles.markerRow}>
    <TouchableOpacity
      style={styles.markerValue}
      onPress={() => onJumpToMarker(which)}
      disabled={timeMs === null}
      accessibilityRole="button"
      accessibilityLabel={timeMs === null ? `${label} not set` : `Show the ${label.toLowerCase()} in the video`}
    >
      <Text style={styles.markerLabel}>{label}</Text>
      <Text style={styles.markerTime}>{timeMs === null ? 'Not set' : formatChugDuration(timeMs)}</Text>
    </TouchableOpacity>
    <TouchableOpacity
      style={styles.nudgeButton}
      onPress={() => onNudgeMarker(which, -CHUG_MARKER_NUDGE_MS)}
      accessibilityRole="button"
      accessibilityLabel={`Move the ${label.toLowerCase()} back ${NUDGE_LABEL}`}
    >
      <Text style={styles.nudgeText}>-{NUDGE_LABEL}</Text>
    </TouchableOpacity>
    <TouchableOpacity
      style={styles.setButton}
      onPress={() => onSetMarker(which)}
      accessibilityRole="button"
      accessibilityLabel={`Set the ${label.toLowerCase()} at the current video frame`}
    >
      <Text style={styles.setText}>Set here</Text>
    </TouchableOpacity>
    <TouchableOpacity
      style={styles.nudgeButton}
      onPress={() => onNudgeMarker(which, CHUG_MARKER_NUDGE_MS)}
      accessibilityRole="button"
      accessibilityLabel={`Move the ${label.toLowerCase()} forward ${NUDGE_LABEL}`}
    >
      <Text style={styles.nudgeText}>+{NUDGE_LABEL}</Text>
    </TouchableOpacity>
  </View>
);

export const ChugTimingEditor = ({
  markers,
  playheadMs,
  videoDurationMs,
  hasHint,
  onSetMarker,
  onNudgeMarker,
  onJumpToMarker,
}: ChugTimingEditorProps) => {
  const durationMs = calculateManualChugDuration(markers.startMs, markers.endMs);
  const markerError = getChugMarkerError(markers);
  const startPercent = markers.startMs === null ? null : getChugTimelinePercent(markers.startMs, videoDurationMs);
  const endPercent = markers.endMs === null ? null : getChugTimelinePercent(markers.endMs, videoDurationMs);

  return (
    <View style={styles.container}>
      <Text style={styles.help}>
        {hasHint
          ? 'We marked where we think the chug starts and ends. Check both and move them if they are off.'
          : 'Pause where the bottle touches the lips and tap Set here for the start. Then pause where it leaves the lips and set the end.'}
      </Text>

      <View style={styles.track} accessibilityLabel="Chug timeline">
        {startPercent !== null && endPercent !== null && endPercent > startPercent ? (
          <View style={[styles.range, { left: `${startPercent}%`, width: `${endPercent - startPercent}%` }]} />
        ) : null}
        {startPercent !== null ? <View style={[styles.marker, { left: `${startPercent}%` }]} /> : null}
        {endPercent !== null ? <View style={[styles.marker, { left: `${endPercent}%` }]} /> : null}
        <View style={[styles.playhead, { left: `${getChugTimelinePercent(playheadMs, videoDurationMs)}%` }]} />
      </View>

      <MarkerRow
        which="start"
        label="Start"
        timeMs={markers.startMs}
        onSetMarker={onSetMarker}
        onNudgeMarker={onNudgeMarker}
        onJumpToMarker={onJumpToMarker}
      />
      <MarkerRow
        which="end"
        label="End"
        timeMs={markers.endMs}
        onSetMarker={onSetMarker}
        onNudgeMarker={onNudgeMarker}
        onJumpToMarker={onJumpToMarker}
      />

      {durationMs !== null ? (
        <Text style={styles.duration}>{formatChugDuration(durationMs)}</Text>
      ) : (
        <Text style={styles.markerError}>{markerError}</Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    gap: spacing.sm,
  },
  help: {
    ...typography.caption,
    color: colors.textMuted,
  },
  track: {
    height: 28,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceRaised,
    overflow: 'hidden',
    position: 'relative',
  },
  range: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    backgroundColor: colors.primarySoft,
  },
  marker: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 3,
    marginLeft: -1,
    backgroundColor: colors.primary,
  },
  playhead: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 2,
    marginLeft: -1,
    backgroundColor: colors.text,
  },
  markerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  markerValue: {
    flex: 1,
    minHeight: 44,
    justifyContent: 'center',
  },
  markerLabel: {
    ...typography.caption,
    color: colors.textMuted,
  },
  markerTime: {
    ...typography.body,
    color: colors.text,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  nudgeButton: {
    minWidth: 56,
    minHeight: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nudgeText: {
    ...typography.body,
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  setButton: {
    minWidth: 84,
    minHeight: 44,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  setText: {
    ...typography.body,
    color: colors.primary,
    fontWeight: '800',
  },
  duration: {
    ...typography.h1,
    color: colors.text,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  markerError: {
    ...typography.body,
    color: colors.textMuted,
    textAlign: 'center',
  },
});
```

- [ ] **Step 6: Rewrite the review screen**

The data loading, expiry timer and RPC call are as before. The screen also loads `detected_start_ms` and `detected_end_ms`. The modes, the marker state and the actions are new, and the unused Start/Stop styles are gone.

Replace the whole of `src/screens/ChugVerificationScreen.tsx`:

```tsx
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
```

- [ ] **Step 7: Run the checks again, the parity check and the type check**

Run: `node scripts/chugVerificationScreen.test.js && node scripts/nativePwaParity.test.js && node scripts/polishRedesign.test.js`
Expected: PASS, ending with `polish checks passed`.

Run: `npx tsc --noEmit`
Expected: PASS with no output.

- [ ] **Step 8: Commit**

```bash
git add src/lib/chugMediaPipe.ts \
  src/components/ChugProofVideo.tsx \
  src/components/ChugTimingEditor.tsx \
  src/screens/ChugVerificationScreen.tsx \
  scripts/chugVerificationScreen.test.js
git commit -q -F - <<'MSG'
feat(chug): verifiers place start and end markers instead of tapping along

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoZbzxSfEpAv6EesLza
MSG
```

---

### Task 3: Full verification and push

- [ ] **Step 1: Run every unit test**

Run:

```bash
for f in scripts/*.test.js; do node "$f" > /dev/null 2>&1 || echo "FAILED $f"; done
```

Expected: no `FAILED` lines, except possibly `FAILED scripts/serveDist.test.js`.

That one is allowed here: `serveDist.test.js` needs a fresh `dist/`, and it runs again after the build in the browser step. Any other `FAILED` line is a real failure.

- [ ] **Step 2: Type check and hooks lint**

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
mkdir "$LINT/src" && cp src/screens/ChugVerificationScreen.tsx src/components/ChugProofVideo.tsx src/components/ChugTimingEditor.tsx "$LINT/src/"
(cd "$LINT" && ./node_modules/.bin/eslint src/) && echo "hooks lint passed"
rm -rf "$LINT"
```

Expected: `hooks lint passed`.

- [ ] **Step 3: Browser checks on a fresh build**

Run:

```bash
npx expo export --platform web > /dev/null && node scripts/serveDist.test.js && node scripts/qa/checkNavigation.js | tail -1 && node scripts/qa/auditScreens.js --strict | tail -1 && node scripts/qa/checkPwaUpdates.js | tail -1
```

Expected: these lines, in order: `serve-dist routing checks passed`, `navigation checks passed (60)`, `audit finished: 0 finding group(s)` and `7/7 PWA update checks passed`.

- [ ] **Step 4: Check it on a phone**

Open a chug verification link on an iPhone (Safari) and on Android (Chrome):
1. The first frame of the video shows, and nothing plays until you press play.
2. Press play: it runs at 0.75x.
3. Fix the time: the markers start where the analyzer put them. Press -0.1s or +0.1s, and the video jumps to that frame and stays paused.
4. Scrub to a frame, press Set here, and the duration updates. Verify, and the feed shows the new time.
5. A pending-manual attempt opens on the timing tools. Without a hint, the markers start empty and the help text says how to set them.

- [ ] **Step 5: Push the branch**

```bash
git push -u origin ccr-99f5b96e-fwj4i6
```

Do not merge to master. Report to the user and ask before merging.
