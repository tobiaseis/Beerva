# Chug Analysis Speed Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Chug analysis starts sooner, runs about twice as fast, shows its progress, and refuses a video the bucket would reject before anyone waits for it.

**Architecture:**
- **Models load once.** The MediaPipe detectors load once per app session, starting when the chug modal opens, and are reused for every chug.
- **Models are cached.** The service worker keeps the MediaPipe module, its WASM and the two model files in a cache of their own that survives app updates. The module and the face model are pinned to exact versions. The object model's URL (`mediapipe-tasks/object_detector/efficientdet_lite0_uint8.tflite`, unchanged from today) has no version in it, so a cached copy stays until the cache is renamed.
- **Less work per video.** Analysis first samples every 250 ms, then re-samples every 100 ms only around the start and end it found. Frames are scaled to at most 640 px before detection.
- **Safer analysis.** The object detector stays on the CPU, because its GPU delegate crashes on `detect` in Chromium. The face model tries the GPU and falls back to the CPU if a test frame fails.
- **Robust videos.** Recordings that report an `Infinity` duration (MediaRecorder WebM) are measured by seeking to the end. Safari gets a `play()`/`pause()` nudge so it decodes frames.
- **Pure helpers.** File type, extension, size and sampling rules live in two React-free modules with unit tests.

**Tech Stack:**
- `@mediapipe/tasks-vision` 0.10.35, loaded from jsDelivr at run time (not bundled by Metro)
- Expo SDK 54 / React Native 0.81 with react-native-web (the PWA), and its service worker `public/sw.js`
- Tests: plain Node scripts with `node:assert`

**Order:** this is plan 2 of 4 for the chug improvements. Run them in order, each on top of the one before:
1. `2026-12-05-chug-1-reliability.md`: detection, phantom drinks, proof deletion, expired label
2. `2026-12-05-chug-2-analysis-speed.md`: model caching, faster analysis, progress, size check
3. `2026-12-05-chug-3-verifier-timing.md`: start and end markers for the verifier, no autoplay
4. `2026-12-05-chug-4-in-app-camera.md`: recording inside the app on the web

---

## Why each change

- **Slow.** The old analyzer did all of this on every analysis:
  - It downloaded and built both detectors (about 19 MB the first time, with 20 s timeouts that slow phone networks miss).
  - It sampled every 100 ms across the whole video at full camera resolution.
  - It used `VIDEO` running mode, which expects frames in order, with random seeks.

  Measured in headless Chromium on the same 12 s clip, the old analyzer took 26 s every time. This plan's analyzer takes 13 s the first time and 10 s after that. Phones are slower than that machine, but the gap scales.
- **No feedback.** The overlay said "Be patient..." with no progress.
- **Unpinned model.** The face model URL ended in `/latest/`, so it could change under the app, and a service worker could never safely cache it.
- **Late size failures.** Video MIME types like `video/webm;codecs=vp9` reached the bucket as-is, and the bucket's type list does not include them. A file over the 50 MB bucket limit was only refused at upload, after the whole analysis.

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
| `src/lib/chugVideoFormat.ts` | new | Base MIME type, extension, content type and the 50 MB size message |
| `src/lib/chugSampling.ts` | new | Coarse sample times, and fine times around the found edges |
| `scripts/chugVideoFormat.test.js` | new | Unit tests for both |
| `src/lib/chugProofStorage.ts` | modify | Uses the format helpers; checks the size before analysis |
| `scripts/chugProofStorage.test.js` | modify | Checks for the size check |
| `src/lib/chugMediaPipe.ts` | modify (rewrite) | Cached detectors, preload, CPU/GPU choice, two-pass sampling, progress |
| `scripts/chugMediaPipeBundle.test.js` | modify | Source checks for the above |
| `src/lib/useChugAttemptFlow.ts` | modify | Preloads on open; tracks progress |
| `src/components/ChugAttemptModal.tsx` | modify | Shows the percentage |
| `scripts/chugAttemptFlow.test.js` | modify | Checks for preload and progress |
| `public/sw.js` | modify | Cache-first MediaPipe cache that app updates keep |
| `scripts/serviceWorker.test.js` | modify | MediaPipe caching cases |
| `package.json` | modify | `test:chug-video-format` |

---

### Task 1: Video format and sampling helpers

**Files:**
- Create: `src/lib/chugVideoFormat.ts`
- Create: `src/lib/chugSampling.ts`
- Modify: `package.json`
- Test: `scripts/chugVideoFormat.test.js`

Two small modules with no React Native imports, so the tests load them directly.
- **`chugVideoFormat.ts`:** drops codec parameters from MIME types, picks the file extension (`quicktime` becomes `mov`), and writes the size message.
- **`chugSampling.ts`:** gives the coarse sample times (every 250 ms) and the fine times (every 100 ms, within 500 ms of each edge, skipping times already sampled).

- [ ] **Step 1: Write the failing tests**

Create `scripts/chugVideoFormat.test.js`:

```js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const ts = require('typescript');

const loadTypeScriptModule = (relativePath) => {
  const filename = path.resolve(__dirname, '..', relativePath);
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { esModuleInterop: true, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    fileName: filename,
  });
  const compiledModule = new Module(filename, module);
  compiledModule.filename = filename;
  compiledModule.paths = Module._nodeModulePaths(path.dirname(filename));
  compiledModule._compile(outputText, filename);
  return compiledModule.exports;
};

const {
  CHUG_VIDEO_MAX_BYTES,
  getBaseVideoMimeType,
  getChugVideoContentType,
  getChugVideoExtension,
  getChugVideoSizeError,
} = loadTypeScriptModule('src/lib/chugVideoFormat.ts');
const {
  CHUG_ANALYSIS_MAX_VIDEO_MS,
  getCoarseSampleTimes,
  getRefineSampleTimes,
} = loadTypeScriptModule('src/lib/chugSampling.ts');

// Video formats.
assert.equal(CHUG_VIDEO_MAX_BYTES, 52428800, 'the limit matches the chug_videos bucket');
assert.equal(getBaseVideoMimeType('video/webm;codecs=vp9'), 'video/webm');
assert.equal(getBaseVideoMimeType(' Video/MP4 '), 'video/mp4');
assert.equal(getBaseVideoMimeType(undefined), '');
assert.equal(getChugVideoExtension('video/quicktime'), 'mov');
assert.equal(getChugVideoExtension('video/webm;codecs=vp8'), 'webm', 'codec parameters never end up in a file name');
assert.equal(getChugVideoExtension(null, 'file:///x/chug.MOV?x=1'), 'mov');
assert.equal(getChugVideoExtension(null, 'blob:https://beerva.app/1234'), 'mp4', 'a blob URL without an extension is mp4');
assert.equal(getChugVideoContentType('video/mp4;codecs=avc1'), 'video/mp4');
assert.equal(getChugVideoContentType(null, 'clip.webm'), 'video/webm');
assert.equal(getChugVideoContentType(null, 'clip.mov'), 'video/quicktime');
assert.equal(getChugVideoSizeError(10 * 1024 * 1024), null);
assert.equal(getChugVideoSizeError(null), null);
assert.equal(getChugVideoSizeError(80 * 1024 * 1024), 'That video is 80 MB and the limit is 50 MB. Record a shorter clip.');

// Sampling: the whole clip, coarse first.
assert.deepEqual(getCoarseSampleTimes(1000), [0, 250, 500, 750, 1000]);
assert.equal(getCoarseSampleTimes(25000).at(-1), 25000, 'a 25 second clip is analyzed to the end');
assert.equal(getCoarseSampleTimes(120000).at(-1), CHUG_ANALYSIS_MAX_VIDEO_MS, 'analysis stops at one minute');
assert.equal(getCoarseSampleTimes(Number.NaN).length, 1);

// Then 10 frames a second around each edge, skipping frames already seen.
const coarse = getCoarseSampleTimes(12000);
const refine = getRefineSampleTimes({ detectedStartMs: 2250, detectedEndMs: 7000 }, 12000, coarse);
assert.deepEqual(refine, [1800, 1900, 2100, 2200, 2300, 2400, 2600, 2700, 6600, 6700, 6800, 6900, 7100, 7200, 7300, 7400]);
assert.ok(refine.every((timeMs) => !coarse.includes(timeMs)), 'no frame is analyzed twice');
assert.deepEqual(getRefineSampleTimes({ detectedStartMs: 0, detectedEndMs: 300 }, 300, [0, 250]), [100, 200, 300], 'edges stay inside the clip');
assert.deepEqual(getRefineSampleTimes({}, 12000, coarse), [], 'nothing to refine without a window');

console.log('chug video format and sampling checks passed');
```

- [ ] **Step 2: Run them to see them fail**

Run: `node scripts/chugVideoFormat.test.js`
Expected: FAIL with `Error: ENOENT: no such file or directory, open '<repo>/src/lib/chugVideoFormat.ts'`.

- [ ] **Step 3: Create the format helpers**

Create `src/lib/chugVideoFormat.ts`:

```ts
// Pure helpers for chug proof video files. No React Native imports, so the
// tests can load this file directly.

// The chug_videos bucket rejects anything bigger (migration 20260604120000).
export const CHUG_VIDEO_MAX_BYTES = 50 * 1024 * 1024;

// 'video/webm;codecs=vp9' -> 'video/webm'. Storage checks the bucket's allowed
// types against the whole string, so codec parameters must be dropped.
export const getBaseVideoMimeType = (type?: string | null) => (
  (type || '').split(';')[0].trim().toLowerCase()
);

export const getChugVideoExtension = (mimeType?: string | null, uri = '') => {
  const subtype = getBaseVideoMimeType(mimeType).split('/')[1];
  if (subtype) return subtype === 'quicktime' ? 'mov' : subtype;
  const fileName = uri.split('?')[0].split('/').pop() || '';
  const uriExtension = fileName.includes('.') ? fileName.split('.').pop()?.toLowerCase() : null;
  return uriExtension && uriExtension.length <= 5 ? uriExtension : 'mp4';
};

export const getChugVideoContentType = (mimeType?: string | null, uri = '') => {
  const baseType = getBaseVideoMimeType(mimeType);
  if (baseType) return baseType;
  const extension = getChugVideoExtension(null, uri);
  if (extension === 'webm') return 'video/webm';
  if (extension === 'mov') return 'video/quicktime';
  return 'video/mp4';
};

export const getChugVideoSizeError = (bytes?: number | null) => {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= CHUG_VIDEO_MAX_BYTES) return null;
  const megabytes = Math.ceil(bytes / (1024 * 1024));
  return `That video is ${megabytes} MB and the limit is 50 MB. Record a shorter clip.`;
};
```

- [ ] **Step 4: Create the sampling helpers**

Create `src/lib/chugSampling.ts`:

```ts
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
```

- [ ] **Step 5: Run the tests again**

Run: `node scripts/chugVideoFormat.test.js`
Expected: PASS, ending with `chug video format and sampling checks passed`.

- [ ] **Step 6: Add the npm script**

Apply this change to `package.json`:

```bash
git apply <<'PATCH'
--- a/package.json
+++ b/package.json
@@ -38,6 +38,7 @@
     "test:chug-feed": "node scripts/chugFeedStats.test.js",
     "test:chug-flow": "node scripts/chugAttemptFlow.test.js",
     "test:chug-proof-cleanup": "node scripts/chugProofCleanup.test.js",
+    "test:chug-video-format": "node scripts/chugVideoFormat.test.js",
     "test:hangover": "node scripts/hangover.test.js",
     "test:app-theme": "node scripts/appThemeTokens.test.js",
     "test:app-theme-screens": "node scripts/appThemeScreens.test.js",
PATCH
```

- [ ] **Step 7: Commit**

```bash
git add src/lib/chugVideoFormat.ts \
  src/lib/chugSampling.ts \
  scripts/chugVideoFormat.test.js \
  package.json
git commit -q -F - <<'MSG'
feat(chug): pure helpers for video formats and two-pass sampling

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoZbzxSfEpAv6EesLza
MSG
```

---

### Task 2: Check the size before analysis

**Files:**
- Modify: `src/lib/chugProofStorage.ts`
- Test: `scripts/chugProofStorage.test.js`

`chugVideoFromPickerAsset` runs right after recording. It now throws the size message for a file over 50 MB, so the flow shows it before analysis starts. Extension and content type come from the new helpers, so `video/webm;codecs=vp9` uploads as `video/webm`.

- [ ] **Step 1: Write the failing checks**

Apply this change to `scripts/chugProofStorage.test.js`:

```bash
git apply <<'PATCH'
--- a/scripts/chugProofStorage.test.js
+++ b/scripts/chugProofStorage.test.js
@@ -10,4 +10,9 @@
 assert.match(source, /export const createChugProofSignedUrl/, 'storage helper should create temporary signed URLs');
 assert.match(source, /sb_publishable_s-eJ6PwDoAIjnVlAH_ul1w_E3sgmM9v/, 'native uploads should reuse the existing Supabase publishable key');
 
+// Format and size rules come from the tested pure helpers.
+assert.match(source, /from '\.\/chugVideoFormat'/, 'file types should come from the shared video format helpers');
+assert.match(source, /assertChugVideoSize\(blob\.size\);/, 'web recordings should be size checked before analysis');
+assert.match(source, /assertChugVideoSize\(asset\.fileSize\);/, 'native recordings should be size checked before analysis');
+
 console.log('chug proof storage checks passed');
PATCH
```

- [ ] **Step 2: Run them to see them fail**

Run: `node scripts/chugProofStorage.test.js`
Expected: FAIL with `AssertionError [ERR_ASSERTION]: file types should come from the shared video format helpers`.

- [ ] **Step 3: Use the helpers in proof storage**

Apply this change to `src/lib/chugProofStorage.ts`:

```bash
git apply <<'PATCH'
--- a/src/lib/chugProofStorage.ts
+++ b/src/lib/chugProofStorage.ts
@@ -1,6 +1,7 @@
 import { Platform } from 'react-native';
 import type { ImagePickerAsset } from 'expo-image-picker';
 
+import { getChugVideoContentType, getChugVideoExtension, getChugVideoSizeError } from './chugVideoFormat';
 import { supabase } from './supabase';
 
 export const CHUG_VIDEO_BUCKET = 'chug_videos';
@@ -15,16 +16,16 @@
 
 const cleanPathSegment = (segment: string) => segment.replace(/[^a-zA-Z0-9_-]/g, '');
 
-const getExtension = (video: SelectedChugVideo) => {
-  const typeExtension = video.mimeType?.split('/')[1];
-  if (typeExtension) return typeExtension === 'quicktime' ? 'mov' : typeExtension;
-  const uriExtension = video.uri.split('?')[0].split('.').pop();
-  return uriExtension && uriExtension.length <= 5 ? uriExtension : 'mp4';
+const getExtension = (video: SelectedChugVideo) => getChugVideoExtension(video.mimeType, video.uri);
+
+const getContentType = (video: SelectedChugVideo) => getChugVideoContentType(video.mimeType, video.uri);
+
+// Checked before analysis, so nobody waits for a minute of analysis and an
+// upload only to have the bucket refuse the file.
+const assertChugVideoSize = (bytes?: number | null) => {
+  const sizeError = getChugVideoSizeError(bytes);
+  if (sizeError) throw new Error(sizeError);
 };
-
-const getContentType = (video: SelectedChugVideo) => (
-  video.mimeType || (getExtension(video) === 'webm' ? 'video/webm' : 'video/mp4')
-);
 
 export const chugVideoFromPickerAsset = async (asset: ImagePickerAsset): Promise<SelectedChugVideo> => {
   if (Platform.OS === 'web') {
@@ -34,6 +35,7 @@
       if (!response.ok) throw new Error('Could not read the recorded chug video.');
       blob = await response.blob() as File;
     }
+    assertChugVideoSize(blob.size);
     return {
       uri: asset.uri,
       blob,
@@ -43,6 +45,7 @@
     };
   }
 
+  assertChugVideoSize(asset.fileSize);
   return {
     uri: asset.uri,
     mimeType: asset.mimeType || 'video/mp4',
PATCH
```

- [ ] **Step 4: Run the checks again**

Run: `node scripts/chugProofStorage.test.js && node scripts/chugVideoFormat.test.js`
Expected: PASS, ending with `chug video format and sampling checks passed`.

- [ ] **Step 5: Commit**

```bash
git add src/lib/chugProofStorage.ts \
  scripts/chugProofStorage.test.js
git commit -q -F - <<'MSG'
fix(chug): refuse oversized videos before analysis and drop codec suffixes

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoZbzxSfEpAv6EesLza
MSG
```

---

### Task 3: Faster analyzer

**Files:**
- Modify: `src/lib/chugMediaPipe.ts`
- Test: `scripts/chugMediaPipeBundle.test.js`

The analyzer is rewritten; the frame-to-geometry code is the same as before.

Loading:
- `loadChugDetectors` caches one promise for both detectors in `IMAGE` mode. A failure clears the cache, so the next try starts over.
- `preloadChugAnalysis` starts that load and swallows errors; analysis reports them later.
- `createWithGpuFallback` creates the face model on the GPU and runs one `detect` on a blank 64 px canvas. If that throws, it closes the task and makes a CPU one.
- The object detector always uses the CPU. Its GPU delegate is created without error but throws `divide by zero` on the first `detect`.

Analysis:
- `analyzeChugVideo` loads the video, unlocks decoding with `play()`/`pause()`, and resolves the real duration.
- It runs the coarse pass and analyzes it. If a window was found, it samples around the window's edges and analyzes all the frames together.
- The total frame time stays capped at 45 s, and `onProgress` reports from 0 to 1.

- [ ] **Step 1: Write the failing checks**

Apply this change to `scripts/chugMediaPipeBundle.test.js`:

```bash
git apply <<'PATCH'
--- a/scripts/chugMediaPipeBundle.test.js
+++ b/scripts/chugMediaPipeBundle.test.js
@@ -28,4 +28,21 @@
   'MediaPipe analyzer should explain timeout fallback to manual timing'
 );
 
+// Speed: one detector load per app session, small frames, two-pass sampling.
+assert.match(source, /export const preloadChugAnalysis = \(\) =>/, 'the analyzer should offer a preload hook for the modal');
+assert.match(source, /let chugDetectorsPromise/, 'loaded detectors should be cached for later chugs');
+assert.match(source, /export const CHUG_ANALYSIS_FRAME_MAX_EDGE = 640;/, 'frames should be scaled down before detection');
+assert.doesNotMatch(source, /runningMode: 'VIDEO'/, 'random-access seeks should use IMAGE mode, not VIDEO mode');
+assert.match(source, /runningMode: 'IMAGE'/, 'detectors should run in IMAGE mode');
+assert.match(source, /createOnCpu\(ObjectDetector/, 'the object detector should stay on the CPU (its GPU delegate crashes on detect)');
+assert.match(source, /createWithGpuFallback\(FaceLandmarker/, 'the face model should try the GPU and fall back to the CPU');
+assert.match(source, /task\.detect\(createFrameCanvas\(64, 64\)\.canvas\)/, 'a GPU task should prove it can detect before it is used');
+assert.match(source, /float16\/1\/face_landmarker\.task/, 'the face model URL should be pinned to a version the service worker can cache');
+assert.doesNotMatch(source, /\/latest\//, 'no model URL should float on latest');
+assert.match(source, /from '\.\/chugSampling'/, 'sampling should come from the tested sampling helpers');
+assert.match(source, /getCoarseSampleTimes\(/, 'the analyzer should start with a coarse pass');
+assert.match(source, /getRefineSampleTimes\(/, 'the analyzer should refine around the detected edges');
+assert.match(source, /resolveVideoDurationMs/, 'recordings that report an Infinity duration should still be analyzed');
+assert.match(source, /onProgress\?\.\(1\)/, 'the analyzer should report completion');
+
 console.log('chug MediaPipe bundle guard passed');
PATCH
```

- [ ] **Step 2: Run them to see them fail**

Run: `node scripts/chugMediaPipeBundle.test.js`
Expected: FAIL with `AssertionError [ERR_ASSERTION]: the analyzer should offer a preload hook for the modal`.

- [ ] **Step 3: Rewrite the analyzer**

Replace the whole of `src/lib/chugMediaPipe.ts`:

```ts
import { Platform } from 'react-native';

import {
  analyzeChugContactFrames,
  ChugDetectionFrame,
  ChugDetectionResult,
  getAverageLandmarkVisibility,
  getFaceAnchorFromLandmarks,
  getFaceBoxFromLandmarks,
  getLowerFaceBoxFromFaceBox,
  getMouthBoxFromLandmarks,
} from './chugDetection';
import {
  CHUG_EXPECTED_REFINE_FRAMES,
  getCoarseSampleTimes,
  getRefineSampleTimes,
} from './chugSampling';

// Exact versions only: public/sw.js keeps these files for good, so a URL must
// never change what it points at.
const FACE_MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const OBJECT_MODEL_URL = 'https://storage.googleapis.com/mediapipe-tasks/object_detector/efficientdet_lite0_uint8.tflite';
const MEDIAPIPE_VERSION = '0.10.35';
const MEDIAPIPE_MODULE_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}`;
const WASM_URL = `${MEDIAPIPE_MODULE_URL}/wasm`;
// Every frame is scaled to this long edge before detection. The models work
// at 192-320px inside, so nothing is lost, and the pixel distances in
// chugDetection.ts mean the same thing on every phone.
export const CHUG_ANALYSIS_FRAME_MAX_EDGE = 640;
// About 19 MB on first use; preloadChugAnalysis starts it when the modal opens.
const CHUG_MODEL_LOAD_TIMEOUT_MS = 60000;
const CHUG_VIDEO_LOAD_TIMEOUT_MS = 10000;
const CHUG_VIDEO_SEEK_TIMEOUT_MS = 5000;
// Frame analysis only. Loading the models has its own budget above.
const CHUG_ANALYSIS_TIMEOUT_MS = 45000;
const CHUG_ANALYSIS_TIMEOUT_MESSAGE = 'Automatic chug timing took too long. Send it to a mate for manual timing.';
const MOUTH_LANDMARK_IDS = [13, 14, 61, 291, 78, 308];
const BOTTLE_LABELS = new Set(['bottle', 'cup', 'wine glass']);

export type ChugVideoAnalysisInput = {
  uri: string;
  blob?: Blob;
  // Known length, for recordings whose file does not say how long they are.
  durationMs?: number;
};

export type ChugAnalysisOptions = {
  // 0 to 1, as frames are analyzed.
  onProgress?: (fraction: number) => void;
};

type MediaPipeVisionModule = {
  FilesetResolver: any;
  FaceLandmarker: any;
  ObjectDetector: any;
};

type MediaPipeDetectionCategory = {
  categoryName?: string;
  score?: number;
};

type MediaPipeDetection = {
  categories?: MediaPipeDetectionCategory[];
  boundingBox?: {
    originX: number;
    originY: number;
    width: number;
    height: number;
  };
};

type MediaPipeNormalizedLandmark = {
  x: number;
  y: number;
  visibility?: number;
};

type ChugDetectors = {
  faceLandmarker: any;
  objectDetector: any;
};

type FrameCanvas = {
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
};

let mediaPipeVisionPromise: Promise<MediaPipeVisionModule> | null = null;
let chugDetectorsPromise: Promise<ChugDetectors> | null = null;

const withTimeout = async <T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> => {
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timeoutId = setTimeout(() => reject(new Error(message)), timeoutMs);
      }),
    ]);
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
};

const canAnalyzeChugsHere = () => Platform.OS === 'web' && typeof document !== 'undefined';

const getBottleDetectionScore = (detection: MediaPipeDetection) => (
  Math.max(
    0,
    ...(detection.categories || [])
      .filter((category) => BOTTLE_LABELS.has((category.categoryName || '').toLowerCase()))
      .map((category) => category.score || 0)
  )
);

const loadMediaPipeVision = () => {
  if (!mediaPipeVisionPromise) {
    const browserImport = new Function('moduleUrl', 'return import(moduleUrl)') as (
      moduleUrl: string
    ) => Promise<MediaPipeVisionModule>;
    mediaPipeVisionPromise = browserImport(MEDIAPIPE_MODULE_URL).catch((error) => {
      mediaPipeVisionPromise = null;
      throw error;
    });
  }
  return mediaPipeVisionPromise;
};

const createOnCpu = (
  TaskClass: any,
  vision: unknown,
  modelAssetPath: string,
  options: Record<string, unknown>
) => TaskClass.createFromOptions(vision, { ...options, baseOptions: { modelAssetPath, delegate: 'CPU' } });

// The GPU is faster for the face model, but some phones refuse it, and a GPU
// task can be created and still crash on its first frame. So it must detect
// one blank frame before it is trusted; otherwise the CPU is used.
const createWithGpuFallback = async (
  TaskClass: any,
  vision: unknown,
  modelAssetPath: string,
  options: Record<string, unknown>
) => {
  try {
    const task = await TaskClass.createFromOptions(vision, { ...options, baseOptions: { modelAssetPath, delegate: 'GPU' } });
    try {
      task.detect(createFrameCanvas(64, 64).canvas);
      return task;
    } catch {
      task.close?.();
    }
  } catch {
    // Fall through to the CPU.
  }
  return createOnCpu(TaskClass, vision, modelAssetPath, options);
};

// Created once and kept. IMAGE mode, because analysis jumps between frames
// and VIDEO mode would need ever-increasing timestamps across attempts.
const loadChugDetectors = () => {
  if (!chugDetectorsPromise) {
    chugDetectorsPromise = withTimeout(
      (async () => {
        const { FilesetResolver, FaceLandmarker, ObjectDetector } = await loadMediaPipeVision();
        const vision = await FilesetResolver.forVisionTasks(WASM_URL);
        const [faceLandmarker, objectDetector] = await Promise.all([
          createWithGpuFallback(FaceLandmarker, vision, FACE_MODEL_URL, {
            runningMode: 'IMAGE',
            numFaces: 1,
          }),
          // The quantized object model is built for the CPU. On the GPU it
          // crashes on its first frame ("divide by zero").
          createOnCpu(ObjectDetector, vision, OBJECT_MODEL_URL, {
            runningMode: 'IMAGE',
            scoreThreshold: 0.35,
            maxResults: 5,
          }),
        ]);
        return { faceLandmarker, objectDetector };
      })(),
      CHUG_MODEL_LOAD_TIMEOUT_MS,
      CHUG_ANALYSIS_TIMEOUT_MESSAGE
    ).catch((error) => {
      chugDetectorsPromise = null;
      throw error;
    });
  }
  return chugDetectorsPromise;
};

// Starts the download while the user picks a beer and a verifier, so the
// models are ready by the time the chug is filmed.
export const preloadChugAnalysis = () => {
  if (!canAnalyzeChugsHere()) return;
  loadChugDetectors().catch(() => undefined);
};

const waitForVideoEvent = (
  video: HTMLVideoElement,
  eventName: keyof HTMLMediaElementEventMap,
  timeoutMs: number,
  message: string
) => withTimeout(
  new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      video.removeEventListener(eventName, handleEvent);
      video.removeEventListener('error', handleError);
    };
    const handleEvent = () => {
      cleanup();
      resolve();
    };
    const handleError = () => {
      cleanup();
      reject(new Error(video.error?.message || message));
    };

    video.addEventListener(eventName, handleEvent);
    video.addEventListener('error', handleError);
  }),
  timeoutMs,
  message
);

const waitForVideoMetadata = (video: HTMLVideoElement) => {
  if (video.readyState >= 1) return Promise.resolve();
  return waitForVideoEvent(video, 'loadedmetadata', CHUG_VIDEO_LOAD_TIMEOUT_MS, 'Could not load chug video for analysis.');
};

const waitForVideoFrame = (video: HTMLVideoElement) => {
  if (video.readyState >= 2) return Promise.resolve();
  return waitForVideoEvent(video, 'loadeddata', CHUG_VIDEO_LOAD_TIMEOUT_MS, 'Could not prepare chug video for analysis.');
};

const seekVideoTo = async (video: HTMLVideoElement, timeSeconds: number) => {
  const finiteDuration = Number.isFinite(video.duration) ? video.duration : null;
  const maxSeekSeconds = finiteDuration && finiteDuration > 0 ? Math.max(0, finiteDuration - 0.001) : timeSeconds;
  const targetSeconds = Math.max(0, Math.min(timeSeconds, maxSeekSeconds));
  if (Math.abs(video.currentTime - targetSeconds) < 0.001) {
    await waitForVideoFrame(video);
    return;
  }

  await withTimeout(
    new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        video.removeEventListener('seeked', handleSeeked);
        video.removeEventListener('error', handleError);
      };
      const handleSeeked = () => {
        cleanup();
        resolve();
      };
      const handleError = () => {
        cleanup();
        reject(new Error(video.error?.message || CHUG_ANALYSIS_TIMEOUT_MESSAGE));
      };

      video.addEventListener('seeked', handleSeeked);
      video.addEventListener('error', handleError);
      try {
        video.currentTime = targetSeconds;
      } catch (error) {
        cleanup();
        reject(error);
      }
    }),
    CHUG_VIDEO_SEEK_TIMEOUT_MS,
    CHUG_ANALYSIS_TIMEOUT_MESSAGE
  );
  await waitForVideoFrame(video);
};

// Files made by MediaRecorder often say their duration is Infinity. Seeking
// far past the end makes the browser work out the real length.
const resolveVideoDurationMs = async (video: HTMLVideoElement, knownDurationMs?: number) => {
  if (Number.isFinite(video.duration) && video.duration > 0) return Math.round(video.duration * 1000);

  await withTimeout(
    new Promise<void>((resolve) => {
      const handleDurationChange = () => {
        if (!Number.isFinite(video.duration)) return;
        video.removeEventListener('durationchange', handleDurationChange);
        resolve();
      };
      video.addEventListener('durationchange', handleDurationChange);
      video.currentTime = Number.MAX_SAFE_INTEGER;
    }),
    CHUG_VIDEO_SEEK_TIMEOUT_MS,
    'Could not read the chug video length.'
  ).catch(() => undefined);

  if (Number.isFinite(video.duration) && video.duration > 0) return Math.round(video.duration * 1000);
  return knownDurationMs ?? 0;
};

const createFrameCanvas = (width: number, height: number): FrameCanvas => {
  const scale = Math.min(1, CHUG_ANALYSIS_FRAME_MAX_EDGE / Math.max(width, height, 1));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not prepare chug video for analysis.');
  return { canvas, context };
};

// One frame through both models, in the canvas's (at most 640px) coordinates.
const detectChugFrame = (
  detectors: ChugDetectors,
  frameCanvas: FrameCanvas,
  source: HTMLVideoElement,
  timeMs: number
): ChugDetectionFrame => {
  const { canvas, context } = frameCanvas;
  context.drawImage(source, 0, 0, canvas.width, canvas.height);

  const faceResult = detectors.faceLandmarker.detect(canvas);
  const objectResult = detectors.objectDetector.detect(canvas);
  const faceLandmarks = (faceResult.faceLandmarks?.[0] || []) as MediaPipeNormalizedLandmark[];
  const normalizedFaceLandmarks = faceLandmarks
    .filter(Boolean)
    .map((landmark) => ({ x: landmark.x, y: landmark.y, visibility: landmark.visibility }));
  const mouthLandmarks = MOUTH_LANDMARK_IDS
    .map((index) => faceLandmarks[index])
    .filter(Boolean)
    .map((landmark) => ({ x: landmark.x, y: landmark.y, visibility: landmark.visibility }));

  const mouthBox = getMouthBoxFromLandmarks(mouthLandmarks, canvas.width, canvas.height);
  const faceBox = getFaceBoxFromLandmarks(normalizedFaceLandmarks, canvas.width, canvas.height);
  const lowerFaceBox = getLowerFaceBoxFromFaceBox(faceBox);
  const faceAnchor = getFaceAnchorFromLandmarks(normalizedFaceLandmarks, canvas.width, canvas.height);
  const mouthVisibility = getAverageLandmarkVisibility(mouthLandmarks);
  const bottle = (objectResult.detections as MediaPipeDetection[] | undefined)
    ?.filter((detection) => getBottleDetectionScore(detection) > 0)
    .sort((a, b) => getBottleDetectionScore(b) - getBottleDetectionScore(a))[0];
  const box = bottle?.boundingBox;
  const bottleBox = box
    ? { x: box.originX, y: box.originY, width: box.width, height: box.height }
    : null;
  const bottleScore = bottle ? getBottleDetectionScore(bottle) : null;

  return { timeMs, mouthBox, bottleBox, lowerFaceBox, faceAnchor, mouthVisibility, bottleScore };
};

export const analyzeChugVideo = async (
  input: ChugVideoAnalysisInput,
  options: ChugAnalysisOptions = {}
): Promise<ChugDetectionResult> => {
  if (!canAnalyzeChugsHere()) {
    throw new Error('Chug timing is available in the web app for this version.');
  }

  const detectors = await loadChugDetectors();
  const objectUrl = input.blob ? URL.createObjectURL(input.blob) : input.uri;

  try {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.src = objectUrl;
    video.load();

    await waitForVideoMetadata(video);
    await waitForVideoFrame(video);
    // Safari decodes no frames for a video that has never played. Muted
    // videos may play without a tap, so a play and pause unlocks seeking.
    await video.play().catch(() => undefined);
    video.pause();

    const videoDurationMs = await resolveVideoDurationMs(video, input.durationMs);
    const frameCanvas = createFrameCanvas(video.videoWidth, video.videoHeight);
    const analysisStartedAt = Date.now();
    const coarseTimes = getCoarseSampleTimes(videoDurationMs);
    const expectedFrames = coarseTimes.length + CHUG_EXPECTED_REFINE_FRAMES;
    let analyzedFrames = 0;

    const sampleFrames = async (times: number[]) => {
      const frames: ChugDetectionFrame[] = [];
      for (const timeMs of times) {
        if (Date.now() - analysisStartedAt > CHUG_ANALYSIS_TIMEOUT_MS) {
          throw new Error(CHUG_ANALYSIS_TIMEOUT_MESSAGE);
        }
        await seekVideoTo(video, timeMs / 1000);
        frames.push(detectChugFrame(detectors, frameCanvas, video, timeMs));
        analyzedFrames += 1;
        options.onProgress?.(Math.min(0.99, analyzedFrames / expectedFrames));
      }
      return frames;
    };

    // Find the chug in the whole clip, then sharpen its start and end.
    const coarseFrames = await sampleFrames(coarseTimes);
    const coarseResult = analyzeChugContactFrames(coarseFrames);
    const refineTimes = getRefineSampleTimes(coarseResult, videoDurationMs, coarseTimes);
    const fineFrames = await sampleFrames(refineTimes);
    options.onProgress?.(1);
    return fineFrames.length ? analyzeChugContactFrames([...coarseFrames, ...fineFrames]) : coarseResult;
  } finally {
    if (input.blob) URL.revokeObjectURL(objectUrl);
  }
};
```

- [ ] **Step 4: Run the checks again, and the type check**

Run: `node scripts/chugMediaPipeBundle.test.js && node scripts/chugDetection.test.js`
Expected: PASS, ending with `chug detection checks passed`.

Run: `npx tsc --noEmit`
Expected: PASS with no output.

- [ ] **Step 5: Commit**

```bash
git add src/lib/chugMediaPipe.ts \
  scripts/chugMediaPipeBundle.test.js
git commit -q -F - <<'MSG'
perf(chug): load detectors once and sample coarse then fine

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoZbzxSfEpAv6EesLza
MSG
```

---

### Task 4: Preload on open and show progress

**Files:**
- Modify: `src/lib/useChugAttemptFlow.ts`
- Modify: `src/components/ChugAttemptModal.tsx`
- Test: `scripts/chugAttemptFlow.test.js`

Opening the chug modal starts the model download, while the person picks a beer and a verifier. During analysis the overlay shows a percentage. Progress from an analysis the person skipped is ignored, because its run id is no longer current.

- [ ] **Step 1: Write the failing checks**

Apply this change to `scripts/chugAttemptFlow.test.js`:

```bash
git apply <<'PATCH'
--- a/scripts/chugAttemptFlow.test.js
+++ b/scripts/chugAttemptFlow.test.js
@@ -59,4 +59,9 @@
   assert.ok(hookSource.includes(prop), `hook should wire ${prop}`);
 }
 
+// Analysis speed and feedback.
+assert.match(hookSource, /setChugVisible\(true\);\s*preloadChugAnalysis\(\);/, 'opening the flow should start loading the models');
+assert.match(hookSource, /onProgress: \(fraction\) => \{\s*if \(chugAnalysisRunRef\.current === analysisRunId\) setChugAnalysisProgress\(fraction\);/, 'progress from a stale run should be ignored');
+assert.match(hookSource, /analysisProgress: chugAnalysisProgress/, 'the modal should get the analysis progress');
+
 console.log('chug attempt flow checks passed');
PATCH
```

- [ ] **Step 2: Run them to see them fail**

Run: `node scripts/chugAttemptFlow.test.js`
Expected: FAIL with `AssertionError [ERR_ASSERTION]: opening the flow should start loading the models`.

- [ ] **Step 3: Preload and track progress in the hook**

Apply this change to `src/lib/useChugAttemptFlow.ts`:

```bash
git apply <<'PATCH'
--- a/src/lib/useChugAttemptFlow.ts
+++ b/src/lib/useChugAttemptFlow.ts
@@ -2,7 +2,7 @@
 import * as ImagePicker from 'expo-image-picker';
 
 import { CHUG_CONTAINER_TYPE, CHUG_REQUIRED_VOLUME, CHUG_VIDEO_MAX_SECONDS } from './chugAttempts';
-import { analyzeChugVideo } from './chugMediaPipe';
+import { analyzeChugVideo, preloadChugAnalysis } from './chugMediaPipe';
 import { loadMutualFollowers, MutualFollowerProfile } from './chugMutualFollowers';
 import {
   chugVideoFromPickerAsset,
@@ -49,6 +49,7 @@
   const [chugVisible, setChugVisible] = useState(false);
   const [chugBusy, setChugBusy] = useState(false);
   const [chugAnalyzing, setChugAnalyzing] = useState(false);
+  const [chugAnalysisProgress, setChugAnalysisProgress] = useState<number | null>(null);
   const [chugSkippingAnalysis, setChugSkippingAnalysis] = useState(false);
   const [chugNeedsManualTiming, setChugNeedsManualTiming] = useState(false);
   const [chugError, setChugError] = useState<string | null>(null);
@@ -65,6 +66,7 @@
     setChugVisible(false);
     setChugBusy(false);
     setChugAnalyzing(false);
+    setChugAnalysisProgress(null);
     setChugSkippingAnalysis(false);
     setChugNeedsManualTiming(false);
     setChugError(null);
@@ -87,6 +89,7 @@
 
     resetChugFlow();
     setChugVisible(true);
+    preloadChugAnalysis();
 
     try {
       setMutualFollowers(await loadMutualFollowers());
@@ -110,10 +113,15 @@
     const analysisRunId = chugAnalysisRunRef.current + 1;
     chugAnalysisRunRef.current = analysisRunId;
     setChugAnalyzing(true);
+    setChugAnalysisProgress(0);
     setChugBusy(true);
 
     try {
-      const analysis = await analyzeChugVideo(preparedVideo);
+      const analysis = await analyzeChugVideo(preparedVideo, {
+        onProgress: (fraction) => {
+          if (chugAnalysisRunRef.current === analysisRunId) setChugAnalysisProgress(fraction);
+        },
+      });
       if (chugAnalysisRunRef.current !== analysisRunId) return;
 
       if (!analysis.ok || !analysis.durationMs) {
@@ -144,6 +152,7 @@
     } finally {
       if (chugAnalysisRunRef.current === analysisRunId) {
         setChugAnalyzing(false);
+        setChugAnalysisProgress(null);
         setChugBusy(false);
       }
     }
@@ -316,6 +325,7 @@
       analysisPreview: chugAnalysisPreview,
       needsManualTiming: chugNeedsManualTiming,
       analyzing: chugAnalyzing,
+      analysisProgress: chugAnalysisProgress,
       skipAnalysisBusy: chugSkippingAnalysis,
       busy: chugBusy,
       error: chugError,
PATCH
```

- [ ] **Step 4: Show the percentage in the modal**

Apply this change to `src/components/ChugAttemptModal.tsx`:

```bash
git apply <<'PATCH'
--- a/src/components/ChugAttemptModal.tsx
+++ b/src/components/ChugAttemptModal.tsx
@@ -53,6 +53,7 @@
   analysisPreview: AnalysisPreview | null;
   needsManualTiming: boolean;
   analyzing: boolean;
+  analysisProgress?: number | null;
   skipAnalysisBusy: boolean;
   busy: boolean;
   error: string | null;
@@ -75,6 +76,7 @@
   analysisPreview,
   needsManualTiming,
   analyzing,
+  analysisProgress = null,
   skipAnalysisBusy,
   busy,
   error,
@@ -264,6 +266,9 @@
             <View style={styles.analysisOverlay}>
               <ActivityIndicator color={colors.primary} size="large" />
               <Text style={styles.analysisTitle}>Your chug is being analyzed. Be patient...</Text>
+              {typeof analysisProgress === 'number' ? (
+                <Text style={styles.analysisProgress}>{Math.round(analysisProgress * 100)}%</Text>
+              ) : null}
               <Text style={styles.analysisHint}>Taking too long? Send the video to your mate for manual timing.</Text>
               <View style={styles.analysisActions}>
                 <AppButton
@@ -522,6 +527,11 @@
     color: colors.text,
     textAlign: 'center',
   },
+  analysisProgress: {
+    ...typography.h2,
+    color: colors.primary,
+    textAlign: 'center',
+  },
   analysisHint: {
     ...typography.caption,
     color: colors.textMuted,
PATCH
```

- [ ] **Step 5: Run the checks again, and the type check**

Run: `node scripts/chugAttemptFlow.test.js && node scripts/chugRecordScreen.test.js && node scripts/polishRedesign.test.js`
Expected: PASS, ending with `polish checks passed`.

Run: `npx tsc --noEmit`
Expected: PASS with no output.

- [ ] **Step 6: Commit**

```bash
git add src/lib/useChugAttemptFlow.ts \
  src/components/ChugAttemptModal.tsx \
  scripts/chugAttemptFlow.test.js
git commit -q -F - <<'MSG'
feat(chug): start loading models when the modal opens and show progress

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoZbzxSfEpAv6EesLza
MSG
```

---

### Task 5: Cache the models in the service worker

**Files:**
- Modify: `public/sw.js`
- Test: `scripts/serviceWorker.test.js`

The service worker gets a second cache, `beerva-mediapipe-v1`, for three URL prefixes: the pinned tasks-vision package on jsDelivr, `storage.googleapis.com/mediapipe-models/`, and `storage.googleapis.com/mediapipe-tasks/`. It answers from the cache first and stores successful responses. MediaPipe requests are handled before the same-origin check, which would otherwise leave them to the browser.

`activate` keeps this cache when it deletes old app caches, so an app update does not throw away 19 MB of models. To force a fresh download after changing a model URL or the MediaPipe version, rename the cache, for example to `beerva-mediapipe-v2`. `activate` keeps only the current names, so it then deletes the old cache.

- [ ] **Step 1: Write the failing checks**

The test helper learns absolute URLs, and a new block covers the MediaPipe cache.

Apply this change to `scripts/serviceWorker.test.js`:

```bash
git apply <<'PATCH'
--- a/scripts/serviceWorker.test.js
+++ b/scripts/serviceWorker.test.js
@@ -139,7 +139,7 @@
   worker.fetch = async (pathname, mode = 'no-cors') => {
     const event = extendable();
     let responded = null;
-    event.request = { url: `${ORIGIN}${pathname}`, method: 'GET', mode };
+    event.request = { url: /^https?:/.test(pathname) ? pathname : `${ORIGIN}${pathname}`, method: 'GET', mode };
     event.respondWith = (promise) => { responded = promise; };
     handlers.fetch(event);
     const response = responded ? await responded : null;
@@ -282,6 +282,32 @@
     assert.equal(response.status, 503, 'offline with nothing cached gives an error page, not a crash');
   }
 
+  // --- MediaPipe for chug timing -------------------------------------------------
+  {
+    const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
+    const caches = createCaches();
+    const server = createServer({ ...a.files, '/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task': 'face model' });
+    const worker = loadWorker(a.sw, { caches, server });
+    await worker.install();
+    await worker.activate();
+
+    const first = await worker.fetch(MODEL, 'cors');
+    await first.background;
+    assert.equal(await first.response.text(), 'face model', 'a MediaPipe file comes from the network the first time');
+    server.offline = true;
+    const again = await worker.fetch(MODEL, 'cors');
+    assert.equal(await again.response.text(), 'face model', 'and from the cache after that, even offline');
+    const elsewhere = await worker.fetch('https://example.com/script.js');
+    assert.equal(elsewhere.response, null, 'other sites are left to the browser');
+
+    server.offline = false;
+    const next = loadWorker(b.sw, { caches, server: createServer(b.files) });
+    await next.install();
+    await next.activate();
+    assert.ok([...caches.stores.keys()].includes('beerva-mediapipe-v1'), 'an app update keeps the MediaPipe files');
+    assert.ok(!caches.stores.has(a.cacheName), 'while the old app version is removed');
+  }
+
   // --- Activate ----------------------------------------------------------------
   {
     const caches = createCaches();
PATCH
```

- [ ] **Step 2: Run them to see them fail**

Run: `node scripts/serviceWorker.test.js`
Expected: FAIL with `TypeError: Cannot read properties of null (reading 'text')`. The current worker leaves MediaPipe requests to the browser, so the test's fetch gets no response.

- [ ] **Step 3: Add the cache to the service worker**

Apply this change to `public/sw.js`:

```bash
git apply <<'PATCH'
--- a/public/sw.js
+++ b/public/sw.js
@@ -27,6 +27,28 @@
 
 const isHtmlResponse = (response) => {
   return (response.headers.get('Content-Type') || '').toLowerCase().includes('text/html');
+};
+
+// MediaPipe's code and models for chug timing (about 19 MB) come from CDNs.
+// src/lib/chugMediaPipe.ts pins every URL to an exact version, so the files
+// are kept for good, in their own cache that survives app updates.
+const MEDIAPIPE_CACHE = 'beerva-mediapipe-v1';
+const MEDIAPIPE_URL_PREFIXES = [
+  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@',
+  'https://storage.googleapis.com/mediapipe-models/',
+  'https://storage.googleapis.com/mediapipe-tasks/',
+];
+const isMediaPipeAsset = (url) => MEDIAPIPE_URL_PREFIXES.some((prefix) => url.startsWith(prefix));
+
+const serveMediaPipeAsset = async (event) => {
+  const cache = await caches.open(MEDIAPIPE_CACHE);
+  const cached = await cache.match(event.request);
+  if (cached) return cached;
+  const response = await fetch(event.request);
+  if (response.ok) {
+    event.waitUntil(cache.put(event.request, response.clone()).catch(() => null));
+  }
+  return response;
 };
 
 // Same-origin scripts the page loads at startup.
@@ -105,7 +127,7 @@
 self.addEventListener('activate', (event) => {
   event.waitUntil((async () => {
     const cacheNames = await caches.keys();
-    await Promise.all(cacheNames.filter((name) => name !== CACHE_NAME).map((name) => caches.delete(name)));
+    await Promise.all(cacheNames.filter((name) => name !== CACHE_NAME && name !== MEDIAPIPE_CACHE).map((name) => caches.delete(name)));
     await self.clients.claim();
   })());
 });
@@ -167,6 +189,11 @@
 };
 
 self.addEventListener('fetch', (event) => {
+  if (event.request.method === 'GET' && isMediaPipeAsset(event.request.url)) {
+    event.respondWith(serveMediaPipeAsset(event));
+    return;
+  }
+
   // Only handle GET requests for our origin
   if (event.request.method !== 'GET' || !event.request.url.startsWith(self.location.origin)) {
     return;
PATCH
```

- [ ] **Step 4: Run the checks again**

Run: `node scripts/serviceWorker.test.js`
Expected: PASS, ending with `service worker checks passed`.

- [ ] **Step 5: Commit**

```bash
git add public/sw.js \
  scripts/serviceWorker.test.js
git commit -q -F - <<'MSG'
perf(chug): keep MediaPipe models in their own service worker cache

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoZbzxSfEpAv6EesLza
MSG
```

---

### Task 6: Full verification and push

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
mkdir "$LINT/src" && cp src/lib/useChugAttemptFlow.ts src/components/ChugAttemptModal.tsx "$LINT/src/"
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

On the PWA from this build, on a phone:
1. Open the chug modal. In desktop Chrome's DevTools (Network), the MediaPipe files start loading at once, before you record.
2. Record a chug. The overlay counts up to 100%.
3. Record a second one. It starts analyzing without a model download, and finishes faster than the first.
4. Reload the app and record again. In DevTools (Application, Cache storage), `beerva-mediapipe-v1` holds the module, the WASM and both models.

- [ ] **Step 5: Push the branch**

```bash
git push -u origin ccr-99f5b96e-fwj4i6
```

Do not merge to master. Report to the user and ask before merging.
