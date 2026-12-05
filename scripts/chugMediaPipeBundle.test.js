const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.resolve(__dirname, '..', 'src/lib/chugMediaPipe.ts'), 'utf8');

assert.doesNotMatch(
  source,
  /import\(['"]@mediapipe\/tasks-vision['"]\)/,
  'MediaPipe loading should not expose a package import to Metro web bundling'
);
assert.match(source, /MEDIAPIPE_MODULE_URL/, 'MediaPipe runtime loader should pin the CDN module URL');
assert.match(source, /new Function\(/, 'MediaPipe runtime loader should use a browser-only dynamic import wrapper');
assert.match(source, /'cup'/, 'MediaPipe detector should accept cup as a bottle-like fallback label');
assert.match(source, /'wine glass'/, 'MediaPipe detector should accept wine glass as a bottle-like fallback label');
assert.match(source, /getFaceBoxFromLandmarks/, 'MediaPipe analyzer should derive full-face geometry for occlusion scoring');
assert.match(source, /getLowerFaceBoxFromFaceBox/, 'MediaPipe analyzer should send lower-face geometry to the detector');
assert.match(source, /getFaceAnchorFromLandmarks/, 'MediaPipe analyzer should send a stable face anchor to the detector');
assert.match(source, /getAverageLandmarkVisibility/, 'MediaPipe analyzer should send mouth landmark visibility to the detector');
assert.match(source, /bottleScore/, 'MediaPipe analyzer should send object detector confidence to the detector');
assert.match(source, /CHUG_VIDEO_SEEK_TIMEOUT_MS/, 'MediaPipe analyzer should bound video seek waits');
assert.match(source, /CHUG_ANALYSIS_TIMEOUT_MS/, 'MediaPipe analyzer should bound total analysis time');
assert.match(source, /seekVideoTo/, 'MediaPipe analyzer should use a guarded seek helper');
assert.match(source, /waitForVideoEvent/, 'MediaPipe analyzer should time out video loading events');
assert.match(
  source,
  /Automatic chug timing took too long/,
  'MediaPipe analyzer should explain timeout fallback to manual timing'
);

// Speed: one detector load per app session, small frames, two-pass sampling.
assert.match(source, /export const preloadChugAnalysis = \(\) =>/, 'the analyzer should offer a preload hook for the modal');
assert.match(source, /let chugDetectorsPromise/, 'loaded detectors should be cached for later chugs');
assert.match(source, /export const CHUG_ANALYSIS_FRAME_MAX_EDGE = 640;/, 'frames should be scaled down before detection');
assert.doesNotMatch(source, /runningMode: 'VIDEO'/, 'random-access seeks should use IMAGE mode, not VIDEO mode');
assert.match(source, /runningMode: 'IMAGE'/, 'detectors should run in IMAGE mode');
assert.match(source, /createOnCpu\(ObjectDetector/, 'the object detector should stay on the CPU (its GPU delegate crashes on detect)');
assert.match(source, /createWithGpuFallback\(FaceLandmarker/, 'the face model should try the GPU and fall back to the CPU');
assert.match(source, /task\.detect\(createFrameCanvas\(64, 64\)\.canvas\)/, 'a GPU task should prove it can detect before it is used');
assert.match(source, /float16\/1\/face_landmarker\.task/, 'the face model URL should be pinned to a version the service worker can cache');
assert.doesNotMatch(source, /\/latest\//, 'no model URL should float on latest');
assert.match(source, /from '\.\/chugSampling'/, 'sampling should come from the tested sampling helpers');
assert.match(source, /getCoarseSampleTimes\(/, 'the analyzer should start with a coarse pass');
assert.match(source, /getRefineSampleTimes\(/, 'the analyzer should refine around the detected edges');
assert.match(source, /resolveVideoDurationMs/, 'recordings that report an Infinity duration should still be analyzed');
assert.match(source, /onProgress\?\.\(1\)/, 'the analyzer should report completion');

console.log('chug MediaPipe bundle guard passed');
