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
