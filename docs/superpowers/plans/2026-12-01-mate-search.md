# Mate Search Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the long mate list on the Challenge a mate form with one search bar. It suggests mates before you type (out now, then challenged lately, then by name) and autocompletes as you type.

**Architecture:** A pure ranking module (`src/lib/mateSearch.ts`) on top of the text normaliser that pub and beer search already use, which moves to `src/lib/searchText.ts`. A presentational `MateSearchField` component (chips, input, inline suggestions), used by `NewMateChallengeScreen`. The data comes from calls the app already has: live mates and the mate challenge list.

**Tech Stack:** Expo React Native and react-native-web, TypeScript, Node test scripts with the TypeScript transpiler, Playwright checks against the built PWA.

**Spec:** `docs/superpowers/specs/2026-12-01-mate-search-design.md`

Ground rules:

- Branch `ccr-0031fbe7-33j07b`.
- End every commit with:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01A8tAoVcVcRiWBqkMMSTcLa
  ```
- Type check: `npx tsc --noEmit -p .`
- Web build: `npm run build:web`

## Files

| File | Responsibility |
| --- | --- |
| `src/lib/searchText.ts` (new) | `normalizeSearchText`, moved unchanged from `AutocompleteInput.tsx` |
| `src/lib/mateSearch.ts` (new) | `rankMateSuggestions`, `recentMateIds`: pure ranking |
| `scripts/mateSearch.test.js` (new) | Unit and source tests |
| `src/components/compete/MateSearchField.tsx` (new) | Chips, search bar, suggestions |
| `src/components/AutocompleteInput.tsx` | Imports the shared normaliser |
| `src/screens/NewMateChallengeScreen.tsx` | Uses `MateSearchField`; loads out-now and recent ids |
| `scripts/qa/checkNavigation.js` | Flows 31 and 32 updated; new flow 36 |
| `package.json` | `test:mate-search` script |

---

### Task 1: Ranking and the shared normaliser

**Files:**
- Create: `scripts/mateSearch.test.js`, `src/lib/searchText.ts`, `src/lib/mateSearch.ts`
- Modify: `src/components/AutocompleteInput.tsx`, `package.json`

- [ ] **Step 1: Write the failing test**

Create `scripts/mateSearch.test.js`:

```js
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
```

- [ ] **Step 2: Run it and see it fail**

Run: `node scripts/mateSearch.test.js`
Expected: FAIL with `Cannot find module '.../src/lib/searchText.ts'`.

- [ ] **Step 3: Move the normaliser out**

Create `src/lib/searchText.ts`:

```ts
// Search text normalising shared by every autocomplete: lower case, no
// accents, and Danish letters folded so "soren" finds "Søren".
export const normalizeSearchText = (text: string) => (
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[øö]/g, 'o')
    .replace(/[æä]/g, 'ae')
    .replace(/å/g, 'a')
);
```

In `src/components/AutocompleteInput.tsx`, delete the local `normalizeSearchText` (the `const normalizeSearchText = (text: string) => (` block up to its closing `);`), and add this after `import { radius, shadows } from '../theme/layout';`:

```ts
import { normalizeSearchText } from '../lib/searchText';
```

- [ ] **Step 4: Write the ranking**

Create `src/lib/mateSearch.ts`:

```ts
// Ranking for the mate search on the challenge form. Pure (no React, no
// Supabase), so the order can be tested directly.
import type { MateChallengeSummary } from './mateChallenges';
import { normalizeSearchText } from './searchText';

export type SearchableMate = {
  id: string;
  username: string | null;
  avatarUrl: string | null;
};

export type MateSuggestion<T extends SearchableMate = SearchableMate> = {
  mate: T;
  outNow: boolean;
};

export const MATE_SUGGESTION_LIMIT_EMPTY = 5;
export const MATE_SUGGESTION_LIMIT_TYPING = 6;

const WORD_BREAK = /[\s_.-]+/;

// 0: the name starts with the text; 1: a word in it does; 2: it contains the
// text anywhere; null: no match.
const matchTier = (name: string, query: string) => {
  if (name.startsWith(query)) return 0;
  if (name.split(WORD_BREAK).some((word) => word.startsWith(query))) return 1;
  if (name.includes(query)) return 2;
  return null;
};

export const rankMateSuggestions = <T extends SearchableMate>({
  mates,
  query,
  excludeIds = new Set<string>(),
  outNowIds = new Set<string>(),
  recentIds = [],
  limit,
}: {
  mates: T[];
  query: string;
  excludeIds?: Set<string>;
  outNowIds?: Set<string>;
  recentIds?: string[];
  limit?: number;
}): MateSuggestion<T>[] => {
  const text = normalizeSearchText(query.trim());
  const recentRank = new Map(recentIds.map((id, index) => [id, index]));

  // The smart order: out now, then challenged lately (newest first), then by name.
  const group = (mate: T) => (outNowIds.has(mate.id) ? 0 : recentRank.has(mate.id) ? 1 : 2);
  const compareSmart = (a: T, b: T) => (
    group(a) - group(b)
    || (group(a) === 1 ? (recentRank.get(a.id) ?? 0) - (recentRank.get(b.id) ?? 0) : 0)
    || (a.username || '').localeCompare(b.username || '', undefined, { sensitivity: 'base' })
    || a.id.localeCompare(b.id)
  );

  const seen = new Set<string>();
  const candidates = mates.filter((mate) => {
    if (excludeIds.has(mate.id) || seen.has(mate.id)) return false;
    seen.add(mate.id);
    return true;
  });

  const ranked = text
    ? candidates
      .map((mate) => ({ mate, tier: matchTier(normalizeSearchText(mate.username || ''), text) }))
      .filter((entry): entry is { mate: T; tier: number } => entry.tier !== null)
      .sort((a, b) => a.tier - b.tier || compareSmart(a.mate, b.mate))
      .map((entry) => entry.mate)
    : [...candidates].sort(compareSmart);

  const max = limit ?? (text ? MATE_SUGGESTION_LIMIT_TYPING : MATE_SUGGESTION_LIMIT_EMPTY);
  return ranked.slice(0, max).map((mate) => ({ mate, outNow: outNowIds.has(mate.id) }));
};

// Mates you were in a challenge with lately, newest start first. The list
// carries each challenge's creator and leader but no other members, so those
// two are used; in a one-on-one that is always your opponent.
export const recentMateIds = (
  challenges: Array<Pick<MateChallengeSummary, 'startsAt' | 'createdBy' | 'leaderUserId' | 'role'>>,
  currentUserId: string | null
) => {
  const ids: string[] = [];
  [...challenges]
    .filter((challenge) => challenge.role === 'member')
    .sort((a, b) => new Date(b.startsAt).getTime() - new Date(a.startsAt).getTime())
    .forEach((challenge) => {
      [challenge.createdBy, challenge.leaderUserId].forEach((id) => {
        if (id && id !== currentUserId && !ids.includes(id)) ids.push(id);
      });
    });
  return ids;
};
```

- [ ] **Step 5: npm script**

In `package.json`, after `"test:mate-challenges": "node scripts/mateChallenges.test.js",` add:

```json
    "test:mate-search": "node scripts/mateSearch.test.js",
```

- [ ] **Step 6: Run the tests and the type check**

Run: `node scripts/mateSearch.test.js && npx tsc --noEmit -p . && node scripts/recordPlaceCategory.test.js`
Expected: `mate search tests passed`, no tsc output, and the existing record test passes. That test exercises the Log's autocomplete.

- [ ] **Step 7: Commit**

```bash
git add scripts/mateSearch.test.js src/lib/searchText.ts src/lib/mateSearch.ts src/components/AutocompleteInput.tsx package.json
git commit -m "feat(mate-search): smart mate suggestions and forgiving matching

Out now first, then mates you challenged lately, then by name; while
typing, names that start with the text, then a word that does, then any
match. The pub and beer search now shares its normaliser.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoVcVcRiWBqkMMSTcLa"
```

---

### Task 2: The search field on the form

**Files:**
- Create: `src/components/compete/MateSearchField.tsx`
- Modify: `src/screens/NewMateChallengeScreen.tsx`

- [ ] **Step 1: The component**

Create `src/components/compete/MateSearchField.tsx`:

```tsx
import React, { useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Search, X } from 'lucide-react-native';

import { CachedImage } from '../CachedImage';
import { rankMateSuggestions, SearchableMate } from '../../lib/mateSearch';
import { colors } from '../../theme/colors';
import { radius } from '../../theme/layout';
import { fontFamily, typography } from '../../theme/typography';

type MateSearchFieldProps = {
  mates: SearchableMate[];
  selectedIds: string[];
  onAdd: (mateId: string) => void;
  onRemove: (mateId: string) => void;
  outNowIds?: Set<string>;
  recentIds?: string[];
  full?: boolean;
  autoFocus?: boolean;
};

const nameOf = (mate: SearchableMate) => mate.username || 'Beer Lover';

// Picked mates as chips, one search bar, and suggestions right under it:
// smart picks before you type, matches as you type. Enter adds the first.
export const MateSearchField = ({
  mates,
  selectedIds,
  onAdd,
  onRemove,
  outNowIds,
  recentIds,
  full = false,
  autoFocus = false,
}: MateSearchFieldProps) => {
  const [query, setQuery] = useState('');
  const inputRef = useRef<TextInput>(null);
  const byId = useMemo(() => new Map(mates.map((mate) => [mate.id, mate])), [mates]);
  const selectedMates = selectedIds
    .map((id) => byId.get(id))
    .filter((mate): mate is SearchableMate => Boolean(mate));
  const suggestions = full
    ? []
    : rankMateSuggestions({ mates, query, excludeIds: new Set(selectedIds), outNowIds, recentIds });
  const typed = query.trim();

  const add = (mateId: string) => {
    onAdd(mateId);
    setQuery('');
    inputRef.current?.focus();
  };

  return (
    <View style={styles.container}>
      {selectedMates.length > 0 ? (
        <View style={styles.chips}>
          {selectedMates.map((mate) => (
            <Pressable
              key={mate.id}
              style={({ pressed }) => [styles.chip, pressed ? styles.pressed : null]}
              onPress={() => onRemove(mate.id)}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${nameOf(mate)}`}
            >
              <CachedImage
                uri={mate.avatarUrl}
                fallbackUri={`https://i.pravatar.cc/150?u=${mate.id}`}
                style={styles.chipAvatar}
                recyclingKey={`mate-chip-${mate.id}-${mate.avatarUrl || 'fallback'}`}
                accessibilityLabel={`${nameOf(mate)}'s avatar`}
              />
              <Text style={styles.chipName} numberOfLines={1}>{nameOf(mate)}</Text>
              <X color={colors.textMuted} size={16} />
            </Pressable>
          ))}
        </View>
      ) : null}

      <View style={[styles.searchBox, full ? styles.searchBoxDisabled : null]}>
        <Search color={colors.textMuted} size={18} />
        <TextInput
          ref={inputRef}
          value={query}
          onChangeText={setQuery}
          editable={!full}
          autoFocus={autoFocus}
          placeholder="Search your mates"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="done"
          blurOnSubmit={false}
          onSubmitEditing={() => {
            if (suggestions[0]) add(suggestions[0].mate.id);
          }}
          style={styles.input}
          accessibilityLabel="Search your mates"
        />
      </View>

      {full ? (
        <Text style={styles.hint} accessibilityLiveRegion="polite">Challenges hold up to 10 people.</Text>
      ) : suggestions.length > 0 ? (
        <View style={styles.suggestions}>
          {suggestions.map(({ mate, outNow }) => (
            <Pressable
              key={mate.id}
              style={({ pressed }) => [styles.suggestion, pressed ? styles.pressed : null]}
              onPress={() => add(mate.id)}
              accessibilityRole="button"
              accessibilityLabel={`Add ${nameOf(mate)}${outNow ? ', out now' : ''}`}
            >
              <CachedImage
                uri={mate.avatarUrl}
                fallbackUri={`https://i.pravatar.cc/150?u=${mate.id}`}
                style={styles.suggestionAvatar}
                recyclingKey={`mate-suggestion-${mate.id}-${mate.avatarUrl || 'fallback'}`}
                accessibilityLabel={`${nameOf(mate)}'s avatar`}
              />
              <Text style={styles.suggestionName} numberOfLines={1}>{nameOf(mate)}</Text>
              {outNow ? <Text style={styles.outNow}>Out now</Text> : null}
            </Pressable>
          ))}
        </View>
      ) : typed ? (
        <Text style={styles.hint} accessibilityLiveRegion="polite">
          No mate called "{typed}". You can only challenge mates who follow you back.
        </Text>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    gap: 10,
  },
  pressed: {
    opacity: 0.86,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 6,
    paddingRight: 12,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    backgroundColor: colors.primarySoft,
    maxWidth: '100%',
  },
  chipAvatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
  },
  chipName: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
    flexShrink: 1,
  },
  searchBox: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    backgroundColor: colors.surface,
  },
  searchBoxDisabled: {
    opacity: 0.5,
  },
  input: {
    flex: 1,
    minHeight: 44,
    color: colors.text,
    fontSize: 16,
  },
  suggestions: {
    borderRadius: radius.lg,
    backgroundColor: colors.card,
    paddingVertical: 4,
  },
  suggestion: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
  },
  suggestionAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
  },
  suggestionName: {
    ...typography.body,
    flex: 1,
  },
  outNow: {
    ...typography.caption,
    fontFamily: fontFamily.bodySemiBold,
    color: colors.danger,
  },
  hint: {
    ...typography.caption,
  },
});
```

- [ ] **Step 2: Use it in the form**

In `src/screens/NewMateChallengeScreen.tsx`:

Replace:
```tsx
import { Check, Minus, Plus, X } from 'lucide-react-native';

import { CachedImage } from '../components/CachedImage';
import { EmptyState } from '../components/EmptyState';
```
with:
```tsx
import { Minus, Plus, X } from 'lucide-react-native';

import { EmptyState } from '../components/EmptyState';
import { MateSearchField } from '../components/compete/MateSearchField';
import { fetchLiveMateSessions } from '../lib/liveMateSessions';
import { recentMateIds } from '../lib/mateSearch';
```

Replace:
```tsx
import { createMateChallenge, fetchMateChallenge, inviteToMateChallenge } from '../lib/mateChallengesApi';
```
with:
```tsx
import { createMateChallenge, fetchMateChallenge, fetchMateChallenges, inviteToMateChallenge } from '../lib/mateChallengesApi';
```

Replace:
```tsx
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
```
with:
```tsx
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [outNowIds, setOutNowIds] = useState<Set<string>>(() => new Set());
  const [recentIds, setRecentIds] = useState<string[]>([]);

  useEffect(() => {
```

Replace:
```tsx
        if (existing) setSeatsLeft(Math.max(0, MATE_CHALLENGE_MAX_PEOPLE - taken.size));
```
with:
```tsx
        if (existing) setSeatsLeft(Math.max(0, MATE_CHALLENGE_MAX_PEOPLE - taken.size));
        // Smart picks: who is out now and who you challenged lately. Extras
        // only: if either fails, suggestions fall back to by name.
        Promise.all([
          fetchLiveMateSessions().catch(() => []),
          fetchMateChallenges().catch(() => null),
        ]).then(([live, challenges]) => {
          if (cancelled) return;
          setOutNowIds(new Set(live.map((session) => session.userId)));
          setRecentIds(recentMateIds(challenges || [], userId));
        });
```

Replace the whole `toggleMate` function:
```tsx
  const toggleMate = (mateId: string) => {
    hapticLight();
    setErrorMessage(null);
    if (selected.has(mateId)) {
      const next = new Set(selected);
      next.delete(mateId);
      setSelected(next);
      return;
    }
    if (selected.size >= seatsLeft) {
      showAlert('Challenges hold up to 10 people', 'Leave someone out to add this mate.');
      return;
    }
    setSelected(new Set(selected).add(mateId));
  };
```
with:
```tsx
  const addMate = (mateId: string) => {
    hapticLight();
    setErrorMessage(null);
    if (selected.has(mateId)) return;
    if (selected.size >= seatsLeft) {
      showAlert('Challenges hold up to 10 people', 'Leave someone out to add this mate.');
      return;
    }
    setSelected(new Set(selected).add(mateId));
  };

  const removeMate = (mateId: string) => {
    hapticLight();
    const next = new Set(selected);
    next.delete(mateId);
    setSelected(next);
  };
```

Replace the Who list. Everything from `<View style={styles.mateList}>` down to its closing `</View>`, just before `{!inviteMode ? (`, becomes:
```tsx
            <MateSearchField
              mates={mates}
              selectedIds={[...selected]}
              onAdd={addMate}
              onRemove={removeMate}
              outNowIds={outNowIds}
              recentIds={recentIds}
              full={selected.size >= seatsLeft}
              autoFocus={!presetMateId}
            />
```

Delete the now-unused styles `mateList`, `mateRow`, `mateRowChecked`, `avatar`, `mateName`, `checkCircle` and `checkCircleOn` from the `StyleSheet`.

- [ ] **Step 3: Type check and tests**

Run: `npx tsc --noEmit -p . && node scripts/mateSearch.test.js && node scripts/mateChallenges.test.js`
Expected: no tsc output, and both tests pass.

- [ ] **Step 4: Commit**

```bash
git add src/components/compete/MateSearchField.tsx src/screens/NewMateChallengeScreen.tsx
git commit -m "feat(mate-search): one search bar instead of the mate list

Picked mates are chips; the search bar suggests who is out now and who
you challenged lately, autocompletes as you type and adds the top match
on Enter. Focused straight away when opened from Compete.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoVcVcRiWBqkMMSTcLa"
```

---

### Task 3: Browser checks, full verification, push

**Files:**
- Modify: `scripts/qa/checkNavigation.js`

- [ ] **Step 1: Update flows 31 and 32, add flow 36**

In flow 31, replace:
```js
      const madsBox = page.getByRole('checkbox', { name: 'mads' });
      await madsBox.waitFor({ timeout: 15000 });
      assert.equal(await madsBox.getAttribute('aria-checked'), 'true', 'the mate whose profile you came from is picked');
```
with:
```js
      // The mate whose profile you came from arrives as a chip.
      await page.getByRole('button', { name: 'Remove mads' }).waitFor({ timeout: 15000 });
```

In flow 32, replace:
```js
      await page.getByRole('checkbox', { name: 'sofie' }).waitFor({ timeout: 15000 });
      assert.equal(await page.getByRole('checkbox', { name: 'mads' }).getAttribute('aria-checked'), 'false', 'from Compete nobody is picked yet');
      ok('Challenge a mate on Compete opens the form with nobody picked');
```
with:
```js
      await page.getByLabel('Search your mates').waitFor({ timeout: 15000 });
      await page.waitForFunction(() => document.activeElement && document.activeElement.getAttribute('aria-label') === 'Search your mates', null, { timeout: 5000 });
      assert.equal(await page.getByRole('button', { name: /^Remove / }).count(), 0, 'from Compete nobody is picked yet');
      await page.getByRole('button', { name: /^Add / }).first().waitFor({ timeout: 10000 });
      ok('Challenge a mate on Compete opens the search focused, with nobody picked and mates already suggested');
```

Insert this flow directly above `    assert.deepEqual(boundaryErrors, [], 'no flow hit the error screen');`:
```js
    // 36. The mate search: smart picks, type to find, chips to drop.
    {
      const { context, page, errors } = await openContext(browser);
      await page.goto(`${base}/challenge-a-mate`);
      const search = page.getByLabel('Search your mates');
      await search.waitFor({ timeout: 20000 });
      const firstPick = page.getByRole('button', { name: /^Add / }).first();
      await firstPick.waitFor({ timeout: 10000 });
      await page.getByRole('button', { name: 'Add mads, out now' }).waitFor({ timeout: 10000 });
      assert.equal(await firstPick.getAttribute('aria-label'), 'Add mads, out now', 'mates who are out now come first');
      await search.fill('so');
      await page.getByRole('button', { name: 'Add sofie' }).click();
      await page.getByRole('button', { name: 'Remove sofie' }).waitFor({ timeout: 5000 });
      assert.equal(await search.inputValue(), '', 'picking clears the search');
      assert.equal(await page.getByRole('button', { name: 'Add sofie' }).count(), 0, 'a picked mate is not suggested again');
      await page.getByRole('button', { name: 'Remove sofie' }).click();
      await page.getByRole('button', { name: 'Remove sofie' }).waitFor({ state: 'detached', timeout: 5000 });
      await search.fill('zz');
      await page.getByText('No mate called "zz". You can only challenge mates who follow you back.', { exact: true }).waitFor({ timeout: 5000 });
      ok('the mate search suggests who is out first, finds mates as you type, and picks and drops them as chips');
      assert.deepEqual(errors, []);
      await context.close();
    }
```

- [ ] **Step 2: Build and run the browser checks**

Run: `npm run build:web && node scripts/qa/checkNavigation.js | tail -1 && node scripts/qa/auditScreens.js --strict | tail -1`
Expected: `navigation checks passed (41)` and `audit finished: 0 finding group(s)`.

- [ ] **Step 3: Everything else**

Run:
```bash
fail=0; n=0; for f in scripts/*.test.js; do n=$((n+1)); node "$f" >/dev/null 2>&1 || { fail=$((fail+1)); echo "FAIL $f"; }; done; echo "ran $n test files, $fail failed"; npx tsc --noEmit -p .
```
Expected: `ran 86 test files, 0 failed`, and no tsc output.

- [ ] **Step 4: Screenshot, commit and push**

Capture the form at 390x844 and deviceScaleFactor 2 in three states: from Compete before typing, after typing "so", and with a chip. Send them to the user. Then:

```bash
git add scripts/qa/checkNavigation.js
git commit -m "test(mate-search): browser flows for the mate search

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoVcVcRiWBqkMMSTcLa"
for i in 1 2 3 4; do git push -u origin ccr-0031fbe7-33j07b && break || sleep $((2**i)); done
```
