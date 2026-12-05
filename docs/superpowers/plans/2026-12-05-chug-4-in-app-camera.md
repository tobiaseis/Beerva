# Chug In-App Camera Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On the web, a chug is recorded inside the app. The camera view gives framing tips, a time limit and small MP4 files, and the phone's camera app stays one tap away.

**Architecture:**
- **`chugCameraRecorder.ts`** (pure):
  - camera constraints: back camera, no microphone, up to 720p at 30 fps
  - the recorder type: MP4 first, then WebM
  - camera error messages, the recording clock and framing tips
  - turning recorded chunks into the same `SelectedChugVideo` the rest of the flow uses, with its known length
- **`detectChugFraming`** in the analyzer checks one preview frame for a face and a bottle, with the detectors Plan 2 preloads.
- **`ChugCameraView`** (web only):
  - Opens the camera with `getUserMedia` and shows a muted inline preview with tips twice a second before recording.
  - Records with `MediaRecorder` at 2.5 Mbps and stops by itself at 25 s.
  - Frees the camera on stop or close. A recording abandoned midway is thrown away.
  - Any camera error offers the phone camera app.
- **Flow:** on the web, Record Chug opens the camera view when the browser can record, and the existing phone-camera path when it cannot. A finished recording is size checked and goes into the same analysis as before. The native app is unchanged.

**Tech Stack:**
- MediaDevices `getUserMedia` and `MediaRecorder` in the browser
- Expo SDK 54 / React Native 0.81 with react-native-web (the PWA)
- `@mediapipe/tasks-vision` detectors from Plan 2
- Tests: plain Node scripts with `node:assert`

**Order:** this is plan 4 of 4 for the chug improvements. Run them in order, each on top of the one before:
1. `2026-12-05-chug-1-reliability.md`: detection, phantom drinks, proof deletion, expired label
2. `2026-12-05-chug-2-analysis-speed.md`: model caching, faster analysis, progress, size check
3. `2026-12-05-chug-3-verifier-timing.md`: start and end markers for the verifier, no autoplay
4. `2026-12-05-chug-4-in-app-camera.md`: recording inside the app on the web

---

## Why each change

- **The camera app ignores the app's limits.** On the web, `ImagePicker.launchCameraAsync` is a file input with `capture`, which hands over to the phone's camera app. That ignores `videoMaxDuration` and `quality`. People come back with long 4K clips that analyze slowly and can pass the 50 MB bucket limit.
- **Formats a verifier may not play.** iPhones record HEVC `.mov` files, which a verifier on another phone may not be able to play.
- **No help while filming.** Nothing tells the person filming whether the face and the bottle are in the shot. That is the most common reason the analyzer finds no contact.
- **Checked in headless Chromium with a fake camera:** the preview plays at 720p, the tip comes from the real detectors, a 3 s recording is a 200 KB MP4 that the analyzer reads in under 2 s, the clock stops itself at 25.0 s, and closing mid-recording ends the camera track.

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
| `src/lib/chugCameraRecorder.ts` | new | Pure camera and recording helpers |
| `scripts/chugCameraRecorder.test.js` | new | Unit tests for them |
| `src/lib/chugProofStorage.ts` | modify | `SelectedChugVideo.durationMs` |
| `src/lib/chugMediaPipe.ts` | modify | `detectChugFraming` |
| `src/components/ChugCameraView.tsx` | new | The camera view |
| `scripts/chugCameraView.test.js` | new | Source checks for the view, the modal, the hook and the analyzer |
| `src/lib/useChugAttemptFlow.ts` | modify | Opens the camera on the web; size check; phone camera fallback |
| `src/components/ChugAttemptModal.tsx` | modify | Shows the camera in its sheet |
| `package.json` | modify | `test:chug-camera` |

---

### Task 1: Recorder helpers

**Files:**
- Create: `src/lib/chugCameraRecorder.ts`
- Modify: `src/lib/chugProofStorage.ts`
- Test: `scripts/chugCameraRecorder.test.js`

Everything the camera view decides without a browser lives here, so it is unit tested.
- MP4 comes first because Safari records only MP4, and an MP4 from Chrome also plays on an iPhone.
- `buildRecordedChugVideo` keeps the recording's length, because these files report `Infinity`. The analyzer falls back to that length if it cannot measure the file.

- [ ] **Step 1: Write the failing tests**

Create `scripts/chugCameraRecorder.test.js`:

```js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

require.extensions['.ts'] = (module, moduleFilename) => {
  const { outputText } = ts.transpileModule(fs.readFileSync(moduleFilename, 'utf8'), {
    compilerOptions: { esModuleInterop: true, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    fileName: moduleFilename,
  });
  module._compile(outputText, moduleFilename);
};

const {
  CHUG_CAMERA_MAX_RECORDING_MS,
  buildRecordedChugVideo,
  formatChugRecordingClock,
  getChugCameraConstraints,
  getChugCameraErrorMessage,
  getChugFraming,
  getChugFramingTip,
  isChugCameraSupported,
  pickChugRecorderMimeType,
} = require(path.resolve(__dirname, '..', 'src/lib/chugCameraRecorder.ts'));

(async () => {
  // Long enough for a 15 second chug with time to set up, short enough to stay
  // well under the 50 MB bucket limit at the recording bitrate.
  assert.equal(CHUG_CAMERA_MAX_RECORDING_MS, 25000);

  // MP4 first, so a verifier on an iPhone can play a clip recorded in Chrome.
  assert.equal(pickChugRecorderMimeType(() => true), 'video/mp4;codecs=avc1');
  assert.equal(pickChugRecorderMimeType((type) => type.startsWith('video/webm')), 'video/webm;codecs=vp9');
  assert.equal(pickChugRecorderMimeType((type) => type === 'video/webm'), 'video/webm');
  assert.equal(pickChugRecorderMimeType(() => false), '', 'no match lets the browser choose');
  assert.equal(pickChugRecorderMimeType(undefined), '');
  assert.equal(pickChugRecorderMimeType(() => { throw new Error('old browser'); }), '');

  // Back camera by default, no microphone, 720p at most.
  assert.deepEqual(getChugCameraConstraints('environment'), {
    audio: false,
    video: {
      facingMode: { ideal: 'environment' },
      width: { ideal: 1280 },
      height: { ideal: 720 },
      frameRate: { ideal: 30, max: 30 },
    },
  });
  assert.deepEqual(getChugCameraConstraints('user').video.facingMode, { ideal: 'user' });

  // Support needs both a camera API and a recorder.
  assert.equal(isChugCameraSupported({ navigator: { mediaDevices: { getUserMedia() {} } }, MediaRecorder: function MediaRecorder() {} }), true);
  assert.equal(isChugCameraSupported({ navigator: { mediaDevices: { getUserMedia() {} } } }), false);
  assert.equal(isChugCameraSupported({ navigator: {}, MediaRecorder: function MediaRecorder() {} }), false);
  assert.equal(isChugCameraSupported({}), false);

  // Camera errors say what to do next.
  assert.match(getChugCameraErrorMessage({ name: 'NotAllowedError' }), /Camera access is blocked/);
  assert.match(getChugCameraErrorMessage({ name: 'NotFoundError' }), /No camera was found/);
  assert.match(getChugCameraErrorMessage({ name: 'OverconstrainedError' }), /No camera was found/);
  assert.match(getChugCameraErrorMessage({ name: 'NotReadableError' }), /in use by another app/);
  assert.match(getChugCameraErrorMessage(new Error('boom')), /Could not start the camera/);
  assert.match(getChugCameraErrorMessage(null), /phone camera app/);

  // Recording clock.
  assert.equal(formatChugRecordingClock(0), '0:00');
  assert.equal(formatChugRecordingClock(7400), '0:07');
  assert.equal(formatChugRecordingClock(25000), '0:25');
  assert.equal(formatChugRecordingClock(-5), '0:00');

  // Framing tips from one analyzed preview frame.
  const box = { x: 1, y: 1, width: 10, height: 10 };
  assert.deepEqual(getChugFraming({ faceAnchor: { x: 5, y: 5 }, mouthBox: null, bottleBox: box }), { faceVisible: true, bottleVisible: true });
  assert.deepEqual(getChugFraming({ faceAnchor: null, mouthBox: box, bottleBox: null }), { faceVisible: true, bottleVisible: false });
  assert.deepEqual(getChugFraming({ mouthBox: null, bottleBox: null }), { faceVisible: false, bottleVisible: false });
  assert.equal(getChugFramingTip(null), 'Checking the shot');
  assert.equal(getChugFramingTip({ faceVisible: false, bottleVisible: false }), 'Get the face and the bottle in the shot');
  assert.equal(getChugFramingTip({ faceVisible: false, bottleVisible: true }), 'Get the whole face in the shot');
  assert.equal(getChugFramingTip({ faceVisible: true, bottleVisible: false }), 'Hold the bottle up so the camera sees it');
  assert.equal(getChugFramingTip({ faceVisible: true, bottleVisible: true }), 'Good shot');

  // A finished recording becomes a proof video the flow can analyze and upload.
  const urls = [];
  const video = buildRecordedChugVideo(
    [new Blob(['ab'], { type: 'video/mp4' }), new Blob(['cd'], { type: 'video/mp4' })],
    'video/mp4;codecs=avc1',
    6400,
    (blob) => { urls.push(blob); return 'blob:chug'; }
  );
  assert.equal(video.uri, 'blob:chug');
  assert.equal(video.mimeType, 'video/mp4', 'codec parameters are dropped for the bucket');
  assert.match(video.fileName, /^chug-\d+\.mp4$/);
  assert.equal(video.durationMs, 6400, 'the recorder knows the length the file does not report');
  assert.equal(video.blob.size, 4);
  assert.equal(await video.blob.text(), 'abcd');
  assert.equal(urls[0], video.blob);
  const fallback = buildRecordedChugVideo([new Blob(['x'], { type: 'video/webm;codecs=vp8' })], '', 1000, () => 'blob:x');
  assert.equal(fallback.mimeType, 'video/webm', 'without a recorder type the chunk type is used');
  assert.match(fallback.fileName, /\.webm$/);

  console.log('chug camera recorder checks passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `node scripts/chugCameraRecorder.test.js`
Expected: FAIL with `Error: Cannot find module '<repo>/src/lib/chugCameraRecorder.ts'`.

- [ ] **Step 3: Create the helpers**

Create `src/lib/chugCameraRecorder.ts`:

```ts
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
```

- [ ] **Step 4: Let a selected video carry its length**

Apply this change to `src/lib/chugProofStorage.ts`:

```bash
git apply <<'PATCH'
--- a/src/lib/chugProofStorage.ts
+++ b/src/lib/chugProofStorage.ts
@@ -12,6 +12,8 @@
   file?: File;
   mimeType?: string;
   fileName?: string;
+  // Known length for in-app recordings, whose files report Infinity.
+  durationMs?: number;
 };
 
 const cleanPathSegment = (segment: string) => segment.replace(/[^a-zA-Z0-9_-]/g, '');
PATCH
```

- [ ] **Step 5: Run the tests again**

Run: `node scripts/chugCameraRecorder.test.js && node scripts/chugProofStorage.test.js`
Expected: PASS, ending with `chug proof storage checks passed`.

- [ ] **Step 6: Commit**

```bash
git add src/lib/chugCameraRecorder.ts \
  src/lib/chugProofStorage.ts \
  scripts/chugCameraRecorder.test.js
git commit -q -F - <<'MSG'
feat(chug): pure helpers for recording chugs in the browser

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoZbzxSfEpAv6EesLza
MSG
```

---

### Task 2: Camera view and framing tips

**Files:**
- Create: `src/components/ChugCameraView.tsx`
- Modify: `src/lib/chugMediaPipe.ts`
- Test: `scripts/chugCameraView.test.js`

`detectChugFraming` draws one preview frame onto a canvas it keeps between calls, and runs both detectors. It reuses `detectChugFrame`, so tips and analysis agree.

The view has three effects:
1. Start the camera, and restart it after a flip or Try again. Its clean-up stops the tracks.
2. Throw away a recording that is still running when the view goes away, so nothing is reported after close.
3. Check framing every 500 ms before recording. It stops during recording, so detection never costs recorded frames.

A fourth effect runs the clock while recording and stops the recorder at the limit.

- [ ] **Step 1: Write the failing checks**

The checks for the modal and the hook come in Task 3.

Create `scripts/chugCameraView.test.js`:

```js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
const view = read('src/components/ChugCameraView.tsx');
const analyzer = read('src/lib/chugMediaPipe.ts');

// The camera view.
assert.match(view, /getUserMedia\(getChugCameraConstraints\(facing\)\)/, 'the camera should open with the shared constraints');
assert.match(view, /getTracks\(\)\.forEach\(\(track\) => track\.stop\(\)\)/, 'the camera should be released');
assert.match(view, /recorder\.onstop = null;\s*recorder\.stop\(\);/, 'leaving mid-recording should discard the recording');
assert.match(view, /elapsed >= CHUG_CAMERA_MAX_RECORDING_MS\) stopRecording\(\)/, 'recording should stop at the limit');
assert.match(view, /videoBitsPerSecond: CHUG_CAMERA_VIDEO_BITS_PER_SECOND/, 'recordings should use a bounded bitrate');
assert.match(view, /pickChugRecorderMimeType\(\(type\) => MediaRecorder\.isTypeSupported\(type\)\)/, 'the recorder type should be chosen by support');
assert.match(view, /buildRecordedChugVideo\(chunksRef\.current, recorder\.mimeType \|\| mimeType, durationMs\)/, 'the recording should carry its length');
assert.match(view, /preview\.muted = true;/, 'the live preview should be muted so it may play');
assert.match(view, /playsInline: true/, 'the live preview should stay inline on iOS');
assert.match(view, /if \(starting \|\| cameraError \|\| recording\) return;/, 'framing checks should stop while recording');
assert.match(view, /detectChugFraming\(preview\)/, 'framing tips should come from the analyzer');
assert.match(view, /Use phone camera app/, 'there should always be a way back to the phone camera app');
assert.match(view, /accessibilityLabel=\{recording \? 'Stop recording' : 'Start recording'\}/, 'the record button should be labelled');

// Framing uses the same detectors as analysis.
assert.match(analyzer, /export const detectChugFraming = async \(preview: HTMLVideoElement\)/, 'the analyzer should offer a framing check');
assert.match(analyzer, /getChugFraming\(detectChugFrame\(detectors, framingCanvas\.frameCanvas, preview, 0\)\)/, 'framing should reuse frame detection');

console.log('chug camera view checks passed');
```

- [ ] **Step 2: Run them to see them fail**

Run: `node scripts/chugCameraView.test.js`
Expected: FAIL with `Error: ENOENT: no such file or directory, open '<repo>/src/components/ChugCameraView.tsx'`.

- [ ] **Step 3: Add the framing check to the analyzer**

Apply this change to `src/lib/chugMediaPipe.ts`:

```bash
git apply <<'PATCH'
--- a/src/lib/chugMediaPipe.ts
+++ b/src/lib/chugMediaPipe.ts
@@ -10,6 +10,7 @@
   getLowerFaceBoxFromFaceBox,
   getMouthBoxFromLandmarks,
 } from './chugDetection';
+import { getChugFraming, type ChugFraming } from './chugCameraRecorder';
 import {
   CHUG_EXPECTED_REFINE_FRAMES,
   getCoarseSampleTimes,
@@ -402,3 +403,18 @@
     if (input.blob) URL.revokeObjectURL(objectUrl);
   }
 };
+
+// Reused between preview checks; rebuilt when the camera size changes.
+let framingCanvas: { sourceSize: string; frameCanvas: FrameCanvas } | null = null;
+
+// One quick look at the live camera preview: is there a face and a bottle?
+// Returns null until the preview has a frame or when analysis cannot run here.
+export const detectChugFraming = async (preview: HTMLVideoElement): Promise<ChugFraming | null> => {
+  if (!canAnalyzeChugsHere() || !preview.videoWidth || !preview.videoHeight) return null;
+  const detectors = await loadChugDetectors();
+  const sourceSize = `${preview.videoWidth}x${preview.videoHeight}`;
+  if (framingCanvas?.sourceSize !== sourceSize) {
+    framingCanvas = { sourceSize, frameCanvas: createFrameCanvas(preview.videoWidth, preview.videoHeight) };
+  }
+  return getChugFraming(detectChugFrame(detectors, framingCanvas.frameCanvas, preview, 0));
+};
PATCH
```

- [ ] **Step 4: Create the camera view**

Create `src/components/ChugCameraView.tsx`:

```tsx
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
```

- [ ] **Step 5: Run the checks again, and the type check**

Run: `node scripts/chugCameraView.test.js && node scripts/chugMediaPipeBundle.test.js`
Expected: PASS, ending with `chug MediaPipe bundle guard passed`.

Run: `npx tsc --noEmit`
Expected: PASS with no output.

- [ ] **Step 6: Commit**

```bash
git add src/lib/chugMediaPipe.ts \
  src/components/ChugCameraView.tsx \
  scripts/chugCameraView.test.js
git commit -q -F - <<'MSG'
feat(chug): in-app camera view with framing tips and a time limit

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoZbzxSfEpAv6EesLza
MSG
```

---

### Task 3: Record in the app from the chug flow

**Files:**
- Modify: `src/lib/useChugAttemptFlow.ts`
- Modify: `src/components/ChugAttemptModal.tsx`
- Modify: `package.json`
- Test: `scripts/chugCameraView.test.js`

In the hook, the old `recordChugVideo` body becomes `recordWithPhoneCamera`. The new `recordChugVideo` opens the camera view on the web when `isChugCameraSupported()`, and falls back to `recordWithPhoneCamera` otherwise.
- `acceptCameraRecording` closes the camera, checks the size and starts the same analysis as before.
- `switchToPhoneCamera` closes the camera and runs the old path. It is not called `use...`, so the hook rules do not mistake it for a hook.

The modal shows the camera in its sheet in place of the form. The rest of the modal is the same, indented one level inside the new branch; the patch includes that re-indent.

- [ ] **Step 1: Write the failing checks**

Apply this change to `scripts/chugCameraView.test.js`:

```bash
git apply <<'PATCH'
--- a/scripts/chugCameraView.test.js
+++ b/scripts/chugCameraView.test.js
@@ -4,6 +4,8 @@
 
 const read = (file) => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
 const view = read('src/components/ChugCameraView.tsx');
+const modal = read('src/components/ChugAttemptModal.tsx');
+const hook = read('src/lib/useChugAttemptFlow.ts');
 const analyzer = read('src/lib/chugMediaPipe.ts');
 
 // The camera view.
@@ -21,6 +23,21 @@
 assert.match(view, /Use phone camera app/, 'there should always be a way back to the phone camera app');
 assert.match(view, /accessibilityLabel=\{recording \? 'Stop recording' : 'Start recording'\}/, 'the record button should be labelled');
 
+// The modal swaps its form for the camera.
+assert.match(modal, /\{cameraVisible \? \(\s*<View style=\{\[styles\.sheet, styles\.cameraSheet\]\}>\s*<ChugCameraView/, 'the modal should show the camera in its sheet');
+for (const prop of ['onRecorded={onCameraRecorded}', 'onClose={onCameraClose}', 'onUsePhoneCamera={onUsePhoneCamera}']) {
+  assert.ok(modal.includes(prop), `the modal should pass ${prop}`);
+}
+
+// The flow picks the camera and checks what it records.
+assert.match(hook, /if \(Platform\.OS === 'web' && isChugCameraSupported\(\)\) \{\s*clearPreviousRecording\(\);\s*setChugCameraVisible\(true\);\s*return;\s*\}\s*await recordWithPhoneCamera\(\);/, 'web should record in the page when it can');
+assert.match(hook, /const sizeError = getChugVideoSizeError\(video\.blob\?\.size\);/, 'in-app recordings should be size checked');
+assert.match(hook, /setChugCameraVisible\(false\);\s*await recordWithPhoneCamera\(\);/, 'the phone camera app should stay available');
+assert.match(hook, /setChugCameraVisible\(false\);\s*setMutualFollowers\(\[\]\);/, 'a reset should close the camera');
+for (const prop of ['cameraVisible: chugCameraVisible', 'onCameraRecorded: acceptCameraRecording', 'onUsePhoneCamera: switchToPhoneCamera']) {
+  assert.ok(hook.includes(prop), `the hook should wire ${prop}`);
+}
+
 // Framing uses the same detectors as analysis.
 assert.match(analyzer, /export const detectChugFraming = async \(preview: HTMLVideoElement\)/, 'the analyzer should offer a framing check');
 assert.match(analyzer, /getChugFraming\(detectChugFrame\(detectors, framingCanvas\.frameCanvas, preview, 0\)\)/, 'framing should reuse frame detection');
PATCH
```

- [ ] **Step 2: Run them to see them fail**

Run: `node scripts/chugCameraView.test.js`
Expected: FAIL with `AssertionError [ERR_ASSERTION]: the modal should show the camera in its sheet`.

- [ ] **Step 3: Open the camera from the hook**

Apply this change to `src/lib/useChugAttemptFlow.ts`:

```bash
git apply <<'PATCH'
--- a/src/lib/useChugAttemptFlow.ts
+++ b/src/lib/useChugAttemptFlow.ts
@@ -1,7 +1,9 @@
 import { useCallback, useEffect, useRef, useState } from 'react';
+import { Platform } from 'react-native';
 import * as ImagePicker from 'expo-image-picker';
 
 import { CHUG_CONTAINER_TYPE, CHUG_REQUIRED_VOLUME, CHUG_VIDEO_MAX_SECONDS } from './chugAttempts';
+import { isChugCameraSupported } from './chugCameraRecorder';
 import { analyzeChugVideo, preloadChugAnalysis } from './chugMediaPipe';
 import { loadMutualFollowers, MutualFollowerProfile } from './chugMutualFollowers';
 import {
@@ -10,6 +12,7 @@
   SelectedChugVideo,
   uploadChugProofVideo,
 } from './chugProofStorage';
+import { getChugVideoSizeError } from './chugVideoFormat';
 import { showAlert } from './dialogs';
 import { hapticError, hapticSuccess } from './haptics';
 import type { SessionBeer } from './sessionBeers';
@@ -58,6 +61,7 @@
   const [chugAnalysisPreview, setChugAnalysisPreview] = useState<ChugAnalysisPreview | null>(null);
   const [chugTimingHint, setChugTimingHint] = useState<ChugTimingHint | null>(null);
   const [chugVideo, setChugVideo] = useState<SelectedChugVideo | null>(null);
+  const [chugCameraVisible, setChugCameraVisible] = useState(false);
   const [mutualFollowers, setMutualFollowers] = useState<MutualFollowerProfile[]>([]);
   const chugAnalysisRunRef = useRef(0);
 
@@ -75,6 +79,7 @@
     setChugAnalysisPreview(null);
     setChugTimingHint(null);
     setChugVideo(null);
+    setChugCameraVisible(false);
     setMutualFollowers([]);
     chugAnalysisRunRef.current += 1;
   }, []);
@@ -158,15 +163,25 @@
     }
   };
 
-  const recordChugVideo = async () => {
-    if (!sessionId || !chugSelectedBeerName || !chugSelectedVerifierId || chugBusy || chugSkippingAnalysis) return;
-
-    setChugBusy(true);
+  const canStartRecording = () => Boolean(
+    sessionId && chugSelectedBeerName && chugSelectedVerifierId && !chugBusy && !chugSkippingAnalysis
+  );
+
+  const clearPreviousRecording = () => {
     setChugError(null);
     setChugAnalysisPreview(null);
     setChugTimingHint(null);
     setChugNeedsManualTiming(false);
     setChugVideo(null);
+  };
+
+  // The phone's own camera app: expo-image-picker on native, and a file input
+  // with capture on the web.
+  const recordWithPhoneCamera = async () => {
+    if (!canStartRecording()) return;
+
+    setChugBusy(true);
+    clearPreviousRecording();
 
     let preparedVideo: SelectedChugVideo | null = null;
     try {
@@ -195,6 +210,33 @@
     }
 
     await analyzeRecordedChug(preparedVideo);
+  };
+
+  // On the web, record in the page when the browser can: tips on framing,
+  // a time limit and small files. Otherwise use the phone camera app.
+  const recordChugVideo = async () => {
+    if (!canStartRecording()) return;
+    if (Platform.OS === 'web' && isChugCameraSupported()) {
+      clearPreviousRecording();
+      setChugCameraVisible(true);
+      return;
+    }
+    await recordWithPhoneCamera();
+  };
+
+  const acceptCameraRecording = async (video: SelectedChugVideo) => {
+    setChugCameraVisible(false);
+    const sizeError = getChugVideoSizeError(video.blob?.size);
+    if (sizeError) {
+      setChugError(sizeError);
+      return;
+    }
+    await analyzeRecordedChug(video);
+  };
+
+  const switchToPhoneCamera = async () => {
+    setChugCameraVisible(false);
+    await recordWithPhoneCamera();
   };
 
   const saveChugAttempt = async (
@@ -338,6 +380,10 @@
       onAccept: acceptChugAttempt,
       onSubmitManualTiming: sendChugForManualTiming,
       onSkipAnalysis: skipChugAnalysis,
+      cameraVisible: chugCameraVisible,
+      onCameraRecorded: acceptCameraRecording,
+      onCameraClose: () => setChugCameraVisible(false),
+      onUsePhoneCamera: switchToPhoneCamera,
     },
   };
 };
PATCH
```

- [ ] **Step 4: Show the camera in the modal**

Apply this change to `src/components/ChugAttemptModal.tsx`:

```bash
git apply <<'PATCH'
--- a/src/components/ChugAttemptModal.tsx
+++ b/src/components/ChugAttemptModal.tsx
@@ -14,6 +14,7 @@
 
 import { AppButton } from './AppButton';
 import { AutocompleteInput } from './AutocompleteInput';
+import { ChugCameraView } from './ChugCameraView';
 import { getBeverageOptionSearchText } from '../lib/sessionBeers';
 import {
   CHUG_CONTAINER_TYPE,
@@ -22,6 +23,7 @@
   getChugBeerOptions,
 } from '../lib/chugAttempts';
 import { useBeverageCatalog } from '../lib/beverageCatalogContext';
+import type { SelectedChugVideo } from '../lib/chugProofStorage';
 import { colors } from '../theme/colors';
 import { radius, spacing } from '../theme/layout';
 import { typography } from '../theme/typography';
@@ -66,6 +68,10 @@
   onAccept: () => void;
   onSubmitManualTiming: () => void;
   onSkipAnalysis: () => void;
+  cameraVisible: boolean;
+  onCameraRecorded: (video: SelectedChugVideo) => void;
+  onCameraClose: () => void;
+  onUsePhoneCamera: () => void;
 };
 
 export const ChugAttemptModal = ({
@@ -89,6 +95,10 @@
   onAccept,
   onSubmitManualTiming,
   onSkipAnalysis,
+  cameraVisible,
+  onCameraRecorded,
+  onCameraClose,
+  onUsePhoneCamera,
 }: ChugAttemptModalProps) => {
   const { catalog } = useBeverageCatalog();
   const [beerSearch, setBeerSearch] = useState('');
@@ -115,172 +125,182 @@
   return (
     <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
       <View style={styles.backdrop}>
-        <View style={styles.sheet}>
-          <View style={styles.header}>
-            <View>
-              <Text style={styles.kicker}>33cl bottle challenge</Text>
-              <Text style={styles.title}>How fast can you chug?</Text>
+        {cameraVisible ? (
+          <View style={[styles.sheet, styles.cameraSheet]}>
+            <ChugCameraView
+              onRecorded={onCameraRecorded}
+              onClose={onCameraClose}
+              onUsePhoneCamera={onUsePhoneCamera}
+            />
+          </View>
+        ) : (
+          <View style={styles.sheet}>
+            <View style={styles.header}>
+              <View>
+                <Text style={styles.kicker}>33cl bottle challenge</Text>
+                <Text style={styles.title}>How fast can you chug?</Text>
+              </View>
+              <TouchableOpacity style={styles.closeButton} onPress={onClose} disabled={busy}>
+                <X color={colors.text} size={22} />
+              </TouchableOpacity>
             </View>
-            <TouchableOpacity style={styles.closeButton} onPress={onClose} disabled={busy}>
-              <X color={colors.text} size={22} />
-            </TouchableOpacity>
-          </View>
-
-          <ScrollView contentContainerStyle={styles.content}>
-            <View style={styles.guidancePanel}>
-              <Image
-                source={recordingAngleImage}
-                style={styles.guidanceImage}
-                resizeMode="cover"
-                accessibilityLabel="Example of filming a drinker and bottle from a slight side angle"
-              />
-              <View style={styles.guidanceCopy}>
-                <Text style={styles.guidanceTitle}>Best recording angle</Text>
-                <View style={styles.stepList}>
-                  {chugSetupSteps.map((step, index) => (
-                    <View key={step} style={styles.stepRow}>
-                      <Text style={styles.stepNumber}>{index + 1}</Text>
-                      <Text style={styles.stepText}>{step}</Text>
-                    </View>
-                  ))}
+
+            <ScrollView contentContainerStyle={styles.content}>
+              <View style={styles.guidancePanel}>
+                <Image
+                  source={recordingAngleImage}
+                  style={styles.guidanceImage}
+                  resizeMode="cover"
+                  accessibilityLabel="Example of filming a drinker and bottle from a slight side angle"
+                />
+                <View style={styles.guidanceCopy}>
+                  <Text style={styles.guidanceTitle}>Best recording angle</Text>
+                  <View style={styles.stepList}>
+                    {chugSetupSteps.map((step, index) => (
+                      <View key={step} style={styles.stepRow}>
+                        <Text style={styles.stepNumber}>{index + 1}</Text>
+                        <Text style={styles.stepText}>{step}</Text>
+                      </View>
+                    ))}
+                  </View>
                 </View>
               </View>
+
+              <Text style={styles.ruleText}>Chugs are 33cl bottled beers only for now.</Text>
+
+              <Text style={styles.sectionTitle}>Beer</Text>
+              {selectedBeerName ? (
+                <View style={[styles.optionRow, styles.optionRowActive]}>
+                  <Beer color={colors.background} size={18} />
+                  <View style={styles.optionText}>
+                    <Text style={[styles.optionTitle, styles.optionTitleActive]}>{selectedBeerName}</Text>
+                    <Text style={[styles.optionMeta, styles.optionMetaActive]}>
+                      {CHUG_REQUIRED_VOLUME} {CHUG_CONTAINER_TYPE} - logged when you save the chug
+                    </Text>
+                  </View>
+                  <TouchableOpacity
+                    onPress={onClearBeer}
+                    disabled={busy}
+                    accessibilityRole="button"
+                    accessibilityLabel="Change beer"
+                    style={styles.changeButton}
+                  >
+                    <Text style={styles.changeButtonText}>Change</Text>
+                  </TouchableOpacity>
+                </View>
+              ) : (
+                <AutocompleteInput
+                  value={beerSearch}
+                  onChangeText={setBeerSearch}
+                  onSelectItem={onSelectBeer}
+                  data={chugBeerOptions}
+                  placeholder="Search bottled beer"
+                  icon={<Beer color={colors.textMuted} size={20} />}
+                  getSearchText={(beerName) => getBeverageOptionSearchText(beerName, catalog)}
+                />
+              )}
+
+              <Text style={styles.sectionTitle}>Verifier</Text>
+              {mutualFollowers.length === 0 ? (
+                <View style={styles.emptyBox}>
+                  <UserCheck color={colors.textMuted} size={22} />
+                  <Text style={styles.emptyText}>Add a mutual follower before chug verification.</Text>
+                </View>
+              ) : (
+                <>
+                  <View style={styles.searchBox}>
+                    <Search color={colors.textMuted} size={18} />
+                    <TextInput
+                      value={verifierSearch}
+                      onChangeText={setVerifierSearch}
+                      placeholder="Search mutual followers"
+                      placeholderTextColor={colors.textMuted}
+                      style={styles.searchInput}
+                    />
+                  </View>
+                  {filteredFollowers.map((follower) => (
+                    <TouchableOpacity
+                      key={follower.id}
+                      style={[styles.optionRow, selectedVerifierId === follower.id ? styles.optionRowActive : null]}
+                      onPress={() => onSelectVerifier(follower.id)}
+                      activeOpacity={0.76}
+                    >
+                      <Image
+                        source={{ uri: follower.avatar_url || `https://i.pravatar.cc/150?u=${follower.id}` }}
+                        style={styles.avatar}
+                      />
+                      <Text style={[styles.optionTitle, selectedVerifierId === follower.id ? styles.optionTitleActive : null]}>
+                        {follower.username || 'Someone'}
+                      </Text>
+                    </TouchableOpacity>
+                  ))}
+                </>
+              )}
+
+              {error ? <Text style={styles.errorText}>{error}</Text> : null}
+
+              {analysisPreview ? (
+                <View style={styles.resultBox}>
+                  <Timer color={colors.primary} size={24} />
+                  <View style={styles.optionText}>
+                    <Text style={styles.resultValue}>{formatChugDuration(analysisPreview.durationMs)}</Text>
+                    <Text style={styles.resultMeta}>
+                      Unverified until {selectedVerifier?.username || 'your mate'} reviews it
+                    </Text>
+                  </View>
+                </View>
+              ) : null}
+            </ScrollView>
+
+            <View style={styles.footer}>
+              {analysisPreview ? (
+                <>
+                  <TouchableOpacity style={styles.secondaryButton} onPress={onRetry} disabled={busy}>
+                    <Text style={styles.secondaryButtonText}>Retry</Text>
+                  </TouchableOpacity>
+                  <View style={styles.primaryWrap}>
+                    <AppButton label="Accept Attempt" onPress={onAccept} loading={busy} disabled={!canAccept} />
+                  </View>
+                </>
+              ) : needsManualTiming ? (
+                <>
+                  <TouchableOpacity style={styles.secondaryButton} onPress={onRetry} disabled={busy}>
+                    <Text style={styles.secondaryButtonText}>Try again</Text>
+                  </TouchableOpacity>
+                  <View style={styles.primaryWrap}>
+                    <AppButton
+                      label="Send for manual timing"
+                      onPress={onSubmitManualTiming}
+                      loading={busy}
+                      disabled={!canSubmitManualTiming}
+                    />
+                  </View>
+                </>
+              ) : (
+                <AppButton label="Record Chug" onPress={onRecord} loading={busy} disabled={!canRecord} />
+              )}
             </View>
 
-            <Text style={styles.ruleText}>Chugs are 33cl bottled beers only for now.</Text>
-
-            <Text style={styles.sectionTitle}>Beer</Text>
-            {selectedBeerName ? (
-              <View style={[styles.optionRow, styles.optionRowActive]}>
-                <Beer color={colors.background} size={18} />
-                <View style={styles.optionText}>
-                  <Text style={[styles.optionTitle, styles.optionTitleActive]}>{selectedBeerName}</Text>
-                  <Text style={[styles.optionMeta, styles.optionMetaActive]}>
-                    {CHUG_REQUIRED_VOLUME} {CHUG_CONTAINER_TYPE} - logged when you save the chug
-                  </Text>
-                </View>
-                <TouchableOpacity
-                  onPress={onClearBeer}
-                  disabled={busy}
-                  accessibilityRole="button"
-                  accessibilityLabel="Change beer"
-                  style={styles.changeButton}
-                >
-                  <Text style={styles.changeButtonText}>Change</Text>
-                </TouchableOpacity>
-              </View>
-            ) : (
-              <AutocompleteInput
-                value={beerSearch}
-                onChangeText={setBeerSearch}
-                onSelectItem={onSelectBeer}
-                data={chugBeerOptions}
-                placeholder="Search bottled beer"
-                icon={<Beer color={colors.textMuted} size={20} />}
-                getSearchText={(beerName) => getBeverageOptionSearchText(beerName, catalog)}
-              />
-            )}
-
-            <Text style={styles.sectionTitle}>Verifier</Text>
-            {mutualFollowers.length === 0 ? (
-              <View style={styles.emptyBox}>
-                <UserCheck color={colors.textMuted} size={22} />
-                <Text style={styles.emptyText}>Add a mutual follower before chug verification.</Text>
-              </View>
-            ) : (
-              <>
-                <View style={styles.searchBox}>
-                  <Search color={colors.textMuted} size={18} />
-                  <TextInput
-                    value={verifierSearch}
-                    onChangeText={setVerifierSearch}
-                    placeholder="Search mutual followers"
-                    placeholderTextColor={colors.textMuted}
-                    style={styles.searchInput}
+            {analyzing ? (
+              <View style={styles.analysisOverlay}>
+                <ActivityIndicator color={colors.primary} size="large" />
+                <Text style={styles.analysisTitle}>Your chug is being analyzed. Be patient...</Text>
+                {typeof analysisProgress === 'number' ? (
+                  <Text style={styles.analysisProgress}>{Math.round(analysisProgress * 100)}%</Text>
+                ) : null}
+                <Text style={styles.analysisHint}>Taking too long? Send the video to your mate for manual timing.</Text>
+                <View style={styles.analysisActions}>
+                  <AppButton
+                    label="Skip ML and send"
+                    onPress={onSkipAnalysis}
+                    loading={skipAnalysisBusy}
+                    variant="secondary"
                   />
-                </View>
-                {filteredFollowers.map((follower) => (
-                  <TouchableOpacity
-                    key={follower.id}
-                    style={[styles.optionRow, selectedVerifierId === follower.id ? styles.optionRowActive : null]}
-                    onPress={() => onSelectVerifier(follower.id)}
-                    activeOpacity={0.76}
-                  >
-                    <Image
-                      source={{ uri: follower.avatar_url || `https://i.pravatar.cc/150?u=${follower.id}` }}
-                      style={styles.avatar}
-                    />
-                    <Text style={[styles.optionTitle, selectedVerifierId === follower.id ? styles.optionTitleActive : null]}>
-                      {follower.username || 'Someone'}
-                    </Text>
-                  </TouchableOpacity>
-                ))}
-              </>
-            )}
-
-            {error ? <Text style={styles.errorText}>{error}</Text> : null}
-
-            {analysisPreview ? (
-              <View style={styles.resultBox}>
-                <Timer color={colors.primary} size={24} />
-                <View style={styles.optionText}>
-                  <Text style={styles.resultValue}>{formatChugDuration(analysisPreview.durationMs)}</Text>
-                  <Text style={styles.resultMeta}>
-                    Unverified until {selectedVerifier?.username || 'your mate'} reviews it
-                  </Text>
                 </View>
               </View>
             ) : null}
-          </ScrollView>
-
-          <View style={styles.footer}>
-            {analysisPreview ? (
-              <>
-                <TouchableOpacity style={styles.secondaryButton} onPress={onRetry} disabled={busy}>
-                  <Text style={styles.secondaryButtonText}>Retry</Text>
-                </TouchableOpacity>
-                <View style={styles.primaryWrap}>
-                  <AppButton label="Accept Attempt" onPress={onAccept} loading={busy} disabled={!canAccept} />
-                </View>
-              </>
-            ) : needsManualTiming ? (
-              <>
-                <TouchableOpacity style={styles.secondaryButton} onPress={onRetry} disabled={busy}>
-                  <Text style={styles.secondaryButtonText}>Try again</Text>
-                </TouchableOpacity>
-                <View style={styles.primaryWrap}>
-                  <AppButton
-                    label="Send for manual timing"
-                    onPress={onSubmitManualTiming}
-                    loading={busy}
-                    disabled={!canSubmitManualTiming}
-                  />
-                </View>
-              </>
-            ) : (
-              <AppButton label="Record Chug" onPress={onRecord} loading={busy} disabled={!canRecord} />
-            )}
           </View>
-
-          {analyzing ? (
-            <View style={styles.analysisOverlay}>
-              <ActivityIndicator color={colors.primary} size="large" />
-              <Text style={styles.analysisTitle}>Your chug is being analyzed. Be patient...</Text>
-              {typeof analysisProgress === 'number' ? (
-                <Text style={styles.analysisProgress}>{Math.round(analysisProgress * 100)}%</Text>
-              ) : null}
-              <Text style={styles.analysisHint}>Taking too long? Send the video to your mate for manual timing.</Text>
-              <View style={styles.analysisActions}>
-                <AppButton
-                  label="Skip ML and send"
-                  onPress={onSkipAnalysis}
-                  loading={skipAnalysisBusy}
-                  variant="secondary"
-                />
-              </View>
-            </View>
-          ) : null}
-        </View>
+        )}
       </View>
     </Modal>
   );
@@ -300,6 +320,10 @@
     borderTopRightRadius: radius.lg,
     borderWidth: 1,
     borderColor: colors.borderSoft,
+  },
+  cameraSheet: {
+    height: '92%',
+    overflow: 'hidden',
   },
   header: {
     flexDirection: 'row',
PATCH
```

- [ ] **Step 5: Run the checks again, the other chug flow checks and the type check**

Run: `node scripts/chugCameraView.test.js && node scripts/chugAttemptFlow.test.js && node scripts/chugRecordScreen.test.js && node scripts/polishRedesign.test.js`
Expected: PASS, ending with `polish checks passed`.

Run: `npx tsc --noEmit`
Expected: PASS with no output.

- [ ] **Step 6: Add the npm script**

Apply this change to `package.json`:

```bash
git apply <<'PATCH'
--- a/package.json
+++ b/package.json
@@ -39,6 +39,7 @@
     "test:chug-flow": "node scripts/chugAttemptFlow.test.js",
     "test:chug-proof-cleanup": "node scripts/chugProofCleanup.test.js",
     "test:chug-video-format": "node scripts/chugVideoFormat.test.js",
+    "test:chug-camera": "node scripts/chugCameraRecorder.test.js && node scripts/chugCameraView.test.js",
     "test:hangover": "node scripts/hangover.test.js",
     "test:app-theme": "node scripts/appThemeTokens.test.js",
     "test:app-theme-screens": "node scripts/appThemeScreens.test.js",
PATCH
```

Run: `npm run test:chug-camera --silent`
Expected: PASS, ending with `chug camera view checks passed`.

- [ ] **Step 7: Commit**

```bash
git add src/lib/useChugAttemptFlow.ts \
  src/components/ChugAttemptModal.tsx \
  scripts/chugCameraView.test.js \
  package.json
git commit -q -F - <<'MSG'
feat(chug): record chugs inside the app on the web

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoZbzxSfEpAv6EesLza
MSG
```

---

### Task 4: Full verification and push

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
mkdir "$LINT/src" && cp src/components/ChugCameraView.tsx src/lib/useChugAttemptFlow.ts src/components/ChugAttemptModal.tsx "$LINT/src/"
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

The camera needs HTTPS (or localhost), so use a preview deploy. Check on an iPhone (Safari, and the installed PWA) and on Android (Chrome):
1. Record Chug asks for the camera once, then the back camera fills the sheet with a tip at the top.
2. Point it at someone holding a bottle: the tip turns green and says Good shot.
3. Flip to the front camera: the preview is mirrored. The flip button is disabled while recording.
4. Record a few seconds and stop. Analysis starts with a percentage, and the upload is a `.mp4` file (in Supabase Storage, `chug_videos`).
5. Start a recording and close the camera: no analysis starts, and the camera light goes off.
6. Deny camera access: the message offers Use phone camera app, which opens the phone's camera app as before.
7. Let a recording run: it stops by itself at 0:25.

- [ ] **Step 5: Push the branch**

```bash
git push -u origin ccr-99f5b96e-fwj4i6
```

Do not merge to master. Report to the user and ask before merging.
