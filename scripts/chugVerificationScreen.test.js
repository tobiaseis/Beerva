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
