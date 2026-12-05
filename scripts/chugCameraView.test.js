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
