const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');
const ts = require('typescript');

const loadTypeScriptModule = (relativePath) => {
  const filename = path.resolve(__dirname, '..', relativePath);
  const source = require('node:fs').readFileSync(filename, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      esModuleInterop: true,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
    },
    fileName: filename,
  });
  const compiledModule = new Module(filename, module);
  compiledModule.filename = filename;
  compiledModule.paths = Module._nodeModulePaths(path.dirname(filename));
  compiledModule._compile(outputText, filename);
  return compiledModule.exports;
};

const {
  analyzeChugContactFrames,
  boxesOverlap,
  getMouthBoxFromLandmarks,
} = loadTypeScriptModule('src/lib/chugDetection.ts');

assert.equal(
  boxesOverlap({ x: 10, y: 10, width: 20, height: 20 }, { x: 25, y: 25, width: 20, height: 20 }),
  true
);
assert.equal(
  boxesOverlap({ x: 10, y: 10, width: 10, height: 10 }, { x: 40, y: 40, width: 10, height: 10 }),
  false
);

assert.deepEqual(
  getMouthBoxFromLandmarks([
    { x: 0.45, y: 0.5 },
    { x: 0.55, y: 0.5 },
    { x: 0.5, y: 0.54 },
  ], 1000, 1000),
  { x: 430, y: 480, width: 140, height: 80 }
);

const frames = [
  { timeMs: 0, mouthBox: { x: 100, y: 100, width: 60, height: 40 }, bottleBox: null },
  { timeMs: 200, mouthBox: { x: 100, y: 100, width: 60, height: 40 }, bottleBox: { x: 120, y: 100, width: 80, height: 120 } },
  { timeMs: 350, mouthBox: { x: 100, y: 100, width: 60, height: 40 }, bottleBox: { x: 120, y: 100, width: 80, height: 120 } },
  { timeMs: 1000, mouthBox: { x: 100, y: 100, width: 60, height: 40 }, bottleBox: { x: 120, y: 100, width: 80, height: 120 } },
  { timeMs: 4300, mouthBox: { x: 100, y: 100, width: 60, height: 40 }, bottleBox: { x: 240, y: 100, width: 80, height: 120 } },
  { timeMs: 4650, mouthBox: { x: 100, y: 100, width: 60, height: 40 }, bottleBox: { x: 240, y: 100, width: 80, height: 120 } },
];

const result = analyzeChugContactFrames(frames);
assert.equal(result.ok, true);
assert.equal(result.detectedStartMs, 200);
assert.equal(result.detectedEndMs, 4300);
assert.equal(result.durationMs, 4100);
assert.ok(result.confidenceScore > 0.5);

const jitteryNearContactFrames = [
  { timeMs: 0, mouthBox: { x: 100, y: 100, width: 60, height: 40 }, bottleBox: { x: 166, y: 96, width: 72, height: 118 } },
  { timeMs: 100, mouthBox: { x: 100, y: 100, width: 60, height: 40 }, bottleBox: null },
  { timeMs: 200, mouthBox: { x: 100, y: 100, width: 60, height: 40 }, bottleBox: { x: 168, y: 98, width: 70, height: 118 } },
  { timeMs: 300, mouthBox: { x: 100, y: 100, width: 60, height: 40 }, bottleBox: { x: 164, y: 98, width: 70, height: 118 } },
  { timeMs: 1800, mouthBox: { x: 100, y: 100, width: 60, height: 40 }, bottleBox: { x: 166, y: 98, width: 70, height: 118 } },
  { timeMs: 1950, mouthBox: { x: 100, y: 100, width: 60, height: 40 }, bottleBox: { x: 240, y: 100, width: 80, height: 120 } },
  { timeMs: 2300, mouthBox: { x: 100, y: 100, width: 60, height: 40 }, bottleBox: { x: 240, y: 100, width: 80, height: 120 } },
];

const jitteryNearContactResult = analyzeChugContactFrames(jitteryNearContactFrames);
assert.equal(jitteryNearContactResult.ok, true);
assert.equal(jitteryNearContactResult.detectedStartMs, 0);
assert.equal(jitteryNearContactResult.detectedEndMs, 1950);
assert.equal(jitteryNearContactResult.durationMs, 1950);

const occludedMouthFrames = [
  {
    timeMs: 0,
    mouthBox: null,
    lowerFaceBox: { x: 90, y: 95, width: 140, height: 105 },
    faceAnchor: { x: 155, y: 112 },
    mouthVisibility: 0.18,
    bottleBox: { x: 122, y: 130, width: 62, height: 120 },
    bottleScore: 0.78,
  },
  {
    timeMs: 100,
    mouthBox: null,
    lowerFaceBox: { x: 90, y: 95, width: 140, height: 105 },
    faceAnchor: { x: 155, y: 112 },
    mouthVisibility: 0.12,
    bottleBox: { x: 124, y: 128, width: 62, height: 120 },
    bottleScore: 0.81,
  },
  {
    timeMs: 250,
    mouthBox: null,
    lowerFaceBox: { x: 90, y: 95, width: 140, height: 105 },
    faceAnchor: { x: 155, y: 112 },
    mouthVisibility: 0.2,
    bottleBox: { x: 121, y: 126, width: 64, height: 120 },
    bottleScore: 0.79,
  },
  {
    timeMs: 1500,
    mouthBox: null,
    lowerFaceBox: { x: 90, y: 95, width: 140, height: 105 },
    faceAnchor: { x: 155, y: 112 },
    mouthVisibility: 0.16,
    bottleBox: { x: 126, y: 130, width: 62, height: 120 },
    bottleScore: 0.76,
  },
  {
    timeMs: 1720,
    mouthBox: null,
    lowerFaceBox: { x: 90, y: 95, width: 140, height: 105 },
    faceAnchor: { x: 155, y: 112 },
    mouthVisibility: 0.88,
    bottleBox: { x: 280, y: 135, width: 60, height: 120 },
    bottleScore: 0.74,
  },
  {
    timeMs: 2070,
    mouthBox: null,
    lowerFaceBox: { x: 90, y: 95, width: 140, height: 105 },
    faceAnchor: { x: 155, y: 112 },
    mouthVisibility: 0.9,
    bottleBox: { x: 280, y: 135, width: 60, height: 120 },
    bottleScore: 0.72,
  },
];

const occludedMouthResult = analyzeChugContactFrames(occludedMouthFrames);
assert.equal(occludedMouthResult.ok, true);
assert.equal(occludedMouthResult.detectedStartMs, 0);
assert.equal(occludedMouthResult.detectedEndMs, 1720);
assert.equal(occludedMouthResult.durationMs, 1720);
assert.ok(occludedMouthResult.confidenceScore > 0.5);

const failed = analyzeChugContactFrames([{ timeMs: 0, mouthBox: null, bottleBox: null }]);
assert.equal(failed.ok, false);
assert.equal(failed.reason, 'No stable mouth and bottle contact detected.');

// Real analysis samples a frame every 100ms. These streams model what the
// detectors report during a chug filmed from the recommended angle.
const realisticMouth = { x: 500, y: 400, width: 120, height: 70 };
const realisticLowerFace = { x: 470, y: 380, width: 180, height: 140 };
const realisticAnchor = { x: 560, y: 360 };
const bottleAtMouth = { x: 540, y: 380, width: 90, height: 260 };
const bottleAway = { x: 900, y: 700, width: 90, height: 260 };

const buildStream = (totalMs, stateAt) => {
  const stream = [];
  for (let timeMs = 0; timeMs <= totalMs; timeMs += 100) {
    const state = stateAt(timeMs);
    const faceLost = state === 'faceLost';
    stream.push({
      timeMs,
      mouthBox: faceLost ? null : realisticMouth,
      lowerFaceBox: faceLost ? null : realisticLowerFace,
      faceAnchor: faceLost ? null : realisticAnchor,
      bottleBox: state === 'bottleLost' ? null : state === 'away' ? bottleAway : bottleAtMouth,
      bottleScore: 0.6,
    });
  }
  return stream;
};
const chugFrom = (startMs, endMs, extra = () => null) => (timeMs) => (
  extra(timeMs) || (timeMs >= startMs && timeMs < endMs ? 'contact' : 'away')
);

const clean = analyzeChugContactFrames(buildStream(12000, chugFrom(2000, 7000)));
assert.equal(clean.ok, true);
assert.equal(clean.detectedStartMs, 2000);
assert.equal(clean.detectedEndMs, 7000);
assert.equal(clean.durationMs, 5000);

for (const lostMs of [400, 1000]) {
  const faceLost = analyzeChugContactFrames(buildStream(12000, chugFrom(2000, 7000, (timeMs) => (
    timeMs >= 4000 && timeMs < 4000 + lostMs ? 'faceLost' : null
  ))));
  assert.equal(faceLost.ok, true, `losing the face for ${lostMs}ms while the head is tilted back keeps timing`);
  assert.equal(faceLost.durationMs, 5000, `losing the face for ${lostMs}ms does not cut the chug short`);
}

const bottleLost = analyzeChugContactFrames(buildStream(12000, chugFrom(2000, 7000, (timeMs) => (
  timeMs >= 4000 && timeMs < 4600 ? 'bottleLost' : null
))));
assert.equal(bottleLost.durationMs, 5000, 'a 600ms bottle detection dropout is bridged');

const sipFirst = analyzeChugContactFrames(buildStream(12000, chugFrom(3000, 8000, (timeMs) => (
  timeMs >= 500 && timeMs < 1000 ? 'contact' : null
))));
assert.equal(sipFirst.ok, true);
assert.equal(sipFirst.detectedStartMs, 3000, 'the longest contact is the chug, not the first one');
assert.equal(sipFirst.durationMs, 5000);

const brush = analyzeChugContactFrames(buildStream(6000, chugFrom(2000, 2400)));
assert.equal(brush.ok, false, 'a brush of the lips is not a chug');
assert.equal(brush.failure, 'too_short');
assert.equal(brush.detectedStartMs, 2000, 'a rejected window is still offered as a hint');
assert.equal(brush.detectedEndMs, 2400);

const marathon = analyzeChugContactFrames(buildStream(20000, chugFrom(1000, 17000)));
assert.equal(marathon.ok, false, 'over 15 seconds cannot be stored as a timed chug');
assert.equal(marathon.failure, 'too_long');

const flickering = analyzeChugContactFrames(buildStream(12000, (timeMs) => {
  if (timeMs < 2000 || timeMs >= 7000) return 'away';
  // The bottle is found in only one frame in three.
  return timeMs % 300 === 0 ? 'contact' : 'bottleLost';
}));
assert.equal(flickering.ok, false, 'a window with little real signal is not trusted');
assert.equal(flickering.failure, 'low_confidence');
assert.ok(typeof flickering.durationMs === 'number', 'a low-confidence window is still offered as a hint');

assert.equal(failed.failure, 'no_contact');

console.log('chug detection checks passed');
