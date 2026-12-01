# Mate Search on the Challenge Form

## Context

The "Who" section of the Challenge a mate form (`src/screens/NewMateChallengeScreen.tsx`) lists every mutual mate as a checkbox row. With many mates it becomes a long list to scroll through. People want one search bar that suggests mates and autocompletes as they type a name.

## Goals

- One search bar instead of the list. Picked mates show as removable chips above it.
- Useful suggestions before typing, so the right mate is usually one tap away.
- Fast, forgiving matching while typing, Danish letters included.
- Two taps from a mate's profile stay two taps.

## Non-Goals

- Searching people who are not mutual mates. They still cannot be challenged.
- New server calls. Suggestions use data the app already loads.
- Changing the Log tab's pub and beer autocomplete, apart from sharing its text normalising.

## Behaviour

- **The Who section:**
  - Chips for the picked mates, each with a face, a name and an ×.
  - Under them, a search bar with the placeholder "Search your mates".
- **Before typing,** up to 5 suggestions, in this order:
  1. mates who are out right now, marked "Out now"
  2. mates you were in a mate challenge with in the last two weeks, most recent first
  3. everyone else, by name
- **While typing,** up to 6 matches, updated on every letter. A mate appears once, at their best tier:
  1. names that start with the text
  2. names with a word that starts with it. Words are split on spaces, `_`, `-` and `.`, so "long" finds jonas_with_a_long_name.
  3. names that contain it anywhere

  Within a tier, the order from "Before typing" applies. Matching ignores case and accents, and treats ø as o, æ as ae and å as a, the same way the pub and beer search does.
- **Who is never suggested:** mates already picked, and in "Invite more" anyone already in the challenge or invited.
- **Picking:**
  - Tapping a suggestion adds a chip, clears the text and keeps focus in the search bar.
  - Pressing Enter adds the first suggestion.
  - Tapping a chip's × removes that mate.
- **No match:** "No mate called "x". You can only challenge mates who follow you back."
- **Full:** at the 10-person cap, the search bar is disabled and an announced line under it says "Challenges hold up to 10 people."
- **Opening the form:** from a mate's profile, that mate arrives as a chip. From Compete, the search bar is focused straight away.
- **Empty:** with no mutual mates at all, the existing "No mutual mates yet" empty state stays.

## Architecture

- `src/lib/searchText.ts`: `normalizeSearchText`, moved out of `AutocompleteInput.tsx`, which then imports it. Its behaviour is unchanged.
- `src/lib/mateSearch.ts`: pure ranking with no React or Supabase.
  - `rankMateSuggestions({ mates, query, excludeIds, outNowIds, recentIds, limit })` returns `{ mate, outNow }[]`.
  - Default limits: 5 with an empty query, 6 otherwise.
- `src/components/compete/MateSearchField.tsx`: the chips, the search bar and the suggestions.
  - Props: `mates`, `selectedIds`, `onAdd`, `onRemove`, `outNowIds`, `recentIds`, `excludeIds`, `full`, `autoFocus`.
  - Suggestions render inline under the input, not as a floating dropdown, so nothing is clipped on small screens.
- `NewMateChallengeScreen` replaces the checkbox list with `MateSearchField`.
  - It loads `outNowIds` (the `userId` of each live mate) from `fetchLiveMateSessions()`.
  - It loads `recentIds` from `fetchMateChallenges()`. Each row carries its creator's and its leader's ids, but no other member ids, so `recentIds` is built from those two: for the challenges you are a member of, newest start first, it takes `createdBy` and `leaderUserId` whenever they are not you. In a one-on-one, that is always your opponent. This is built by a pure helper, `recentMateIds(challenges, currentUserId)`, in `mateSearch.ts`.
  - Each of those loads falls back to empty on failure, so suggestions become alphabetical.

## Accessibility

- The search bar is labelled "Search your mates".
- Each suggestion is a button: "Add mads", or "Add mads, out now".
- Each chip is a button: "Remove mads".
- The no-match and full messages are announced (`accessibilityLiveRegion="polite"`).
- Every target is at least 44 px.

## Testing

- **Unit, `scripts/mateSearch.test.js`:**
  - tier order: prefix, then word start, then contains
  - Danish letters, and `_` as a word break
  - smart picks when empty: out now, then recent, then by name
  - exclusions, both limits, and a mate listed only once
- **Source check:** `AutocompleteInput` imports `normalizeSearchText` from `src/lib/searchText`.
- **Browser, `scripts/qa/checkNavigation.js`:**
  - Flow 31 (profile, two taps) finds mads as a chip ("Remove mads") instead of a checked box.
  - Flow 32's Compete path expects the search bar focused with no chips.
  - A new flow:
    - types "so", taps "Add sofie" and sees the chip
    - removes it
    - types "zz" and sees the no-match message
- **Audit:** the strict audit on `new-mate-challenge` stays at 0 findings.
