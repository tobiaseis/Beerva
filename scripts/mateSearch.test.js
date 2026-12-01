// The mate search on the challenge form: smart picks before typing, three
// match tiers while typing, Danish letters, exclusions and limits. Also keeps
// the pub and beer autocomplete on the shared normaliser.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');

require.extensions['.ts'] = (module, filename) => {
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { esModuleInterop: true, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    fileName: filename,
  });
  module._compile(outputText, filename);
};

const { normalizeSearchText } = require(path.join(root, 'src/lib/searchText.ts'));
const { rankMateSuggestions, recentMateIds } = require(path.join(root, 'src/lib/mateSearch.ts'));

// 1. The shared normaliser, unchanged: case, accents and Danish letters.
assert.equal(normalizeSearchText('Søren'), 'soren');
assert.equal(normalizeSearchText('Æble'), 'aeble');
assert.equal(normalizeSearchText('Ålborg'), 'alborg');
assert.equal(normalizeSearchText('Café'), 'cafe');
assert.match(fs.readFileSync(path.join(root, 'src/components/AutocompleteInput.tsx'), 'utf8'), /import \{ normalizeSearchText \} from '\.\.\/lib\/searchText';/);

const mate = (id, username) => ({ id, username, avatarUrl: null });
const mates = [
  mate('a', 'anna'),
  mate('j', 'jonas_with_a_long_name'),
  mate('m', 'mads'),
  mate('s', 'sofie'),
  mate('o', 'søren'),
  mate('l', 'olivia'),
  mate('b', 'bo'),
];
const names = (suggestions) => suggestions.map((suggestion) => suggestion.mate.username);

// 2. Before typing: out now, then challenged lately (most recent first), then by name. At most 5.
const picks = rankMateSuggestions({ mates, query: '', outNowIds: new Set(['s']), recentIds: ['j', 'm'] });
assert.deepEqual(names(picks), ['sofie', 'jonas_with_a_long_name', 'mads', 'anna', 'bo']);
assert.deepEqual(picks.map((suggestion) => suggestion.outNow), [true, false, false, false, false]);
assert.deepEqual(names(rankMateSuggestions({ mates, query: '   ' })), ['anna', 'bo', 'jonas_with_a_long_name', 'mads', 'olivia'], 'blank text counts as empty');

// 3. While typing: starts with, then a word starts with, then contains anywhere. At most 6.
assert.deepEqual(names(rankMateSuggestions({ mates, query: 'so' })), ['sofie', 'søren']);
// 'o': olivia starts with it; nobody has a word starting with it; bo, jonas, sofie and søren contain it (by name).
assert.deepEqual(names(rankMateSuggestions({ mates, query: 'o' })), ['olivia', 'bo', 'jonas_with_a_long_name', 'sofie', 'søren']);
assert.deepEqual(names(rankMateSuggestions({ mates, query: 'long' })), ['jonas_with_a_long_name'], '_ breaks words');
assert.deepEqual(names(rankMateSuggestions({ mates, query: 'ads' })), ['mads'], 'contains anywhere');
assert.deepEqual(names(rankMateSuggestions({ mates, query: 'Soren' })), ['søren'], 'Danish letters and case');
assert.deepEqual(names(rankMateSuggestions({ mates, query: 'zz' })), []);
// Within a tier, the smart order still applies.
assert.deepEqual(names(rankMateSuggestions({ mates, query: 's', outNowIds: new Set(['o']) })), ['søren', 'sofie', 'jonas_with_a_long_name', 'mads']);
const many = Array.from({ length: 10 }, (_, index) => mate(`x${index}`, `sam${index}`));
assert.equal(rankMateSuggestions({ mates: many, query: 'sam' }).length, 6);
assert.equal(rankMateSuggestions({ mates: many, query: '' }).length, 5);
assert.equal(rankMateSuggestions({ mates: many, query: 'sam', limit: 2 }).length, 2);

// 4. Exclusions and duplicates.
assert.deepEqual(names(rankMateSuggestions({ mates, query: 'so', excludeIds: new Set(['s']) })), ['søren'], 'picked mates are not suggested');
assert.deepEqual(names(rankMateSuggestions({ mates: [mate('m', 'mads'), mate('m', 'mads')], query: '' })), ['mads'], 'a mate is listed once');
assert.deepEqual(names(rankMateSuggestions({ mates: [mate('n', null)], query: '' })), [null], 'a mate without a name is still suggested before typing');

// 5. Who you were in challenges with lately.
const challenge = (id, startsAt, createdBy, leaderUserId, role = 'member') => ({ id, startsAt, createdBy, leaderUserId, role });
assert.deepEqual(
  recentMateIds([
    challenge('old', '2026-11-20T18:00:00Z', 'me', 'k'),
    challenge('new', '2026-11-30T18:00:00Z', 's', 'me'),
    challenge('mid', '2026-11-25T18:00:00Z', 'me', 'm'),
    challenge('watched', '2026-12-01T18:00:00Z', 'x', 'y', 'watcher'),
    challenge('again', '2026-11-24T18:00:00Z', 's', 's'),
  ], 'me'),
  ['s', 'm', 'k'],
  'newest first, never you, each mate once, not challenges you only watch'
);
assert.deepEqual(recentMateIds([], 'me'), []);

console.log('mate search tests passed');
