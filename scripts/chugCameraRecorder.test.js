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
