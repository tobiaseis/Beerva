const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (relativePath) => fs.readFileSync(path.resolve(__dirname, '..', relativePath), 'utf8');
const hookSource = read('src/lib/useChugAttemptFlow.ts');
const followersSource = read('src/lib/chugMutualFollowers.ts');
const storageSource = read('src/lib/chugProofStorage.ts');
const recordSource = read('src/screens/RecordScreen.tsx');
const editSource = read('src/screens/EditSessionScreen.tsx');

// One chug flow, shared by the live night and the edit screen.
for (const [name, source] of [['record', recordSource], ['edit', editSource]]) {
  assert.match(source, /import \{ useChugAttemptFlow \} from '\.\.\/lib\/useChugAttemptFlow';/, `${name} screen should use the shared chug flow`);
  assert.match(source, /<ChugAttemptModal \{\.\.\.chugModalProps\} \/>/, `${name} screen should render the modal from the hook`);
  assert.doesNotMatch(source, /analyzeChugVideo|uploadChugProofVideo|session_chug_attempts|loadMutualFollowers/, `${name} screen should leave the chug flow to the hook`);
  assert.match(source, /const persistChugBeer = async \(beerName: string\)/, `${name} screen should say how to log the chug beer`);
  assert.match(source, /const discardChugBeer = async \(beer: SessionBeer\)/, `${name} screen should say how to remove the chug beer`);
}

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

// Analysis speed and feedback.
assert.match(hookSource, /setChugVisible\(true\);\s*preloadChugAnalysis\(\);/, 'opening the flow should start loading the models');
assert.match(hookSource, /onProgress: \(fraction\) => \{\s*if \(chugAnalysisRunRef\.current === analysisRunId\) setChugAnalysisProgress\(fraction\);/, 'progress from a stale run should be ignored');
assert.match(hookSource, /analysisProgress: chugAnalysisProgress/, 'the modal should get the analysis progress');

console.log('chug attempt flow checks passed');
