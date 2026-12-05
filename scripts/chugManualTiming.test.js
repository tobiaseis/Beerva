const assert = require('node:assert/strict');
const Module = require('node:module');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

require.extensions['.ts'] = (module, moduleFilename) => {
  const moduleSource = fs.readFileSync(moduleFilename, 'utf8');
  const { outputText: compiledSource } = ts.transpileModule(moduleSource, {
    compilerOptions: {
      esModuleInterop: true,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
    },
    fileName: moduleFilename,
  });
  module._compile(compiledSource, moduleFilename);
};

const filename = path.resolve(__dirname, '..', 'src/lib/chugManualTiming.ts');
const source = fs.readFileSync(filename, 'utf8');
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

const {
  CHUG_MANUAL_PLAYBACK_RATE,
  CHUG_MARKER_NUDGE_MS,
  calculateManualChugDuration,
  getChugMarkerError,
  getChugTimelinePercent,
  getInitialChugMarkers,
  getVideoPlaybackTimestampMs,
  moveChugMarker,
} = compiledModule.exports;

assert.equal(CHUG_MANUAL_PLAYBACK_RATE, 0.75);
assert.equal(getVideoPlaybackTimestampMs(1.234), 1234);
assert.equal(getVideoPlaybackTimestampMs(0), 0);
assert.equal(getVideoPlaybackTimestampMs(-1), null);
assert.equal(getVideoPlaybackTimestampMs(Number.NaN), null);
assert.equal(calculateManualChugDuration(1200, 6100), 4900);
assert.equal(calculateManualChugDuration(null, 6100), null);
assert.equal(calculateManualChugDuration(6100, 1200), null);
assert.equal(calculateManualChugDuration(0, 15001), null);

// Markers start from the analyzer's window when it has one.
assert.equal(CHUG_MARKER_NUDGE_MS, 100);
assert.deepEqual(getInitialChugMarkers({ detectedStartMs: 2000, detectedEndMs: 7000 }), { startMs: 2000, endMs: 7000 });
assert.deepEqual(getInitialChugMarkers({ detectedStartMs: 2000, detectedEndMs: null }), { startMs: null, endMs: null });
assert.deepEqual(getInitialChugMarkers({ detectedStartMs: 7000, detectedEndMs: 2000 }), { startMs: null, endMs: null });
assert.deepEqual(getInitialChugMarkers({ detectedStartMs: -50, detectedEndMs: 2000 }), { startMs: null, endMs: null });
assert.deepEqual(getInitialChugMarkers({}), { startMs: null, endMs: null });

// Moving a marker rounds it and keeps it inside the video.
assert.deepEqual(moveChugMarker({ startMs: 2000, endMs: 7000 }, 'start', 2100.4, 12000), { startMs: 2100, endMs: 7000 });
assert.deepEqual(moveChugMarker({ startMs: 2000, endMs: 7000 }, 'end', 12500, 12000), { startMs: 2000, endMs: 12000 });
assert.deepEqual(moveChugMarker({ startMs: 50, endMs: 7000 }, 'start', -100, 12000), { startMs: 0, endMs: 7000 });
assert.deepEqual(moveChugMarker({ startMs: null, endMs: null }, 'end', 4000, null), { startMs: null, endMs: 4000 });

// Errors say what to fix; a valid window has none.
assert.equal(getChugMarkerError({ startMs: null, endMs: 7000 }), 'Set where the chug starts.');
assert.equal(getChugMarkerError({ startMs: 2000, endMs: null }), 'Set where the chug ends.');
assert.equal(getChugMarkerError({ startMs: 7000, endMs: 7000 }), 'The end has to come after the start.');
assert.equal(getChugMarkerError({ startMs: 1000, endMs: 16001 }), 'A chug can be at most 15 seconds.');
assert.equal(getChugMarkerError({ startMs: 2000, endMs: 7000 }), null);

// Timeline positions are percentages of the video.
assert.equal(getChugTimelinePercent(3000, 12000), 25);
assert.equal(getChugTimelinePercent(15000, 12000), 100);
assert.equal(getChugTimelinePercent(-10, 12000), 0);
assert.equal(getChugTimelinePercent(3000, 0), 0);
assert.equal(getChugTimelinePercent(3000, null), 0);

console.log('chug manual timing checks passed');
