# Beerva "Bar Tab" Redesign Roadmap

> **For agentic workers:** This is the roadmap and design spec for the whole redesign. It is not a step-by-step plan. Before each phase starts, write that phase's detailed TDD plan with superpowers:writing-plans, using this document and the approved mockups (Phase 0) as the spec. Then execute it with superpowers:subagent-driven-development or superpowers:executing-plans. Master must stay releasable after every phase.

**Goal:** Redesign Beerva so it is easier to navigate, more engaging and unmistakably a pub app. It gets a new "bar tab" visual language, five clear tabs (Home · Compete · Log · Mates · Me), and engagement built into the screens instead of bolted on.

**Architecture:** The redesign is front-end only, with the same Supabase backend. A new token layer and font, plus a small set of shared primitives (`Receipt`, `StatLine`, `ScreenHeader` and others), replace the per-screen styling. Navigation is restructured in `RootNavigator.tsx` with link aliases, so old URLs and push links keep working. The two huge screens are split into modules as they are redesigned: `FeedScreen.tsx` (2.8k lines) and `RecordScreen.tsx` (3.5k lines). Only two backend additions are planned: rank movement for challenges (Phase 5), and nothing else unless a phase plan says so.

**Tech Stack:** Expo React Native + react-native-web PWA, React Navigation 7, `@expo-google-fonts`, Supabase, Node assertion tests in `scripts/`, Playwright screenshot harness (new, dev-only).

---

## 1. Goals And How We'll Know

| Goal | Measure |
| --- | --- |
| Easier to navigate | Every feature is at most 2 taps from a tab. Nothing is hidden behind a sub-segment, as Challenges currently are inside Legends. Every screen has the same header and back behavior. |
| Intuitive logging | With a session live, logging another drink takes 1 tap (repeat last) or 2 (pick). Starting a night takes at most 3 taps from anywhere. |
| More engaging | The app gives a reason to open it every day: who's out now, your rank moving, your streak, the Sunday recap. Watch the weekly SQL from the retention analysis: people posting per week, and the share with push enabled. |
| Distinctly Beerva | Every screen passes the checklist in § 3, and a screenshot of any screen could not belong to another app. |

**Non-goals:** no backend rewrite, and no feature removed unless § 5 says where it went. The Beerva logo, the Righteous wordmark and the flame avatars stay.

---

## 2. Direction: The Bar Tab

Beerva's world is the pub at night: dark wood, brass taps, a warm glow and the bar tab you settle at the end. Every screen is built from that material.

### Palette (to confirm with a contrast check in Phase 0)

| Token | Value | Use |
| --- | --- | --- |
| `room` | `#15110E` | App background (warm near-black, replacing navy `#0D121A`) |
| `table` | `#211B17` | Cards and sheets. No border, a step lighter than the room |
| `tableRaised` | `#2B241F` | Pressed states, the tab bar, modals |
| `hairline` | `rgba(245,236,224,0.08)` | The only divider |
| `text` | `#F5ECE0` | Warm white. Never pure `#FFF` |
| `textMuted` | `#B3A595` | Secondary text (≥ 4.5:1 on `room`) |
| `textSubtle` | `#7D7064` | Timestamps only (large or non-essential) |
| `brass` | `#F0A93A` | The single accent: primary action, "you" highlights. Close to today's `#F7B53A` for brand continuity |
| `brassInk` | `#1B130B` | Text on brass |
| `paper` | `#F1E7D6` | Receipt surface (tabs, totals, recap) |
| `paperInk` / `paperMuted` | `#2A2119` / `#7A6A58` | Text on paper |
| `hops` / `danger` | `#8FBF5A` / `#E8614F` | Success and destructive actions |

### Type

- **Display:** *Big Shoulders Display* (pub-sign condensed), with *Barlow Condensed* as the fallback if the older Expo package (0.2.3) misbehaves. Used for screen titles, big numbers, receipt totals and ranks. Both cover æ ø å.
- **Body:** Inter, unchanged.
- **Numbers** in lists and receipts use `fontVariant: ['tabular-nums']` so columns line up.
- **Wordmark:** Righteous, for the logo only.
- **Rules:** sentence case everywhere. No uppercase or letter-spaced labels under 15px. The 19 existing uppercase label styles go.

### Surfaces (three, and only three)

1. **Room:** the background.
2. **Table:** content cards. No border, radius 14, one containment layer, and never a card inside a card.
3. **Receipt:** cream paper with dashed rules, a torn or zig-zag top edge, and lined-up rows with a total line. Reserved for "the tab": a session's drinks, a night's total, the weekly recap, your challenge standing. It's the signature, so it appears sparingly and always means "your numbers".

### Icons, accent, motion, voice

- **Icons:** Lucide plus the Beerva beer mark only. No emoji in UI chrome (today 🔥 🍺 🍻 appear in stat tiles and labels). Emoji stay allowed in user content and push text. The flame stays as the animated avatar ring and is drawn, not an emoji.
- **Accent:** brass marks the primary action on a screen and things that are *yours*: your rank row, your streak, your live timer. Numbers are warm white, not gold.
- **Motion** has a purpose:
  - a "clink" scale plus haptic on cheers
  - a slow pulse on the live timer
  - the receipt "printing" in on the recap (translate and opacity, ≤ 250 ms)
  - everything off under reduced motion
- **Voice:** short and warm with a wink. No "Unlock…!" and no exclamation spam. Danish words are fine where they're the real word ("genstande" in Danish copy).

---

## 3. Distinctiveness Checklist (adapted from Hallmark)

Every phase's screenshots are reviewed against this list before merging:

1. No uppercase or tracked labels under 15px.
2. No middle-dot meta strings (`A · B · C`) and no arrows glued to link text (`See your week →`). Use layout, not punctuation.
3. No emoji standing in for icons, and one icon family.
4. No grid of identical icon-number-label tiles. Show stats as a receipt, a sentence or a single hero number with context.
5. No card inside a card. Nothing separated the same way everywhere: vary between room, table and receipt.
6. Brass covers at most about 5% of any screen.
7. No pure black or white. Every neutral is warm-tinted.
8. Display font for headings and numbers, Inter for reading.
9. Contrast: body text ≥ 4.5:1, large text, icons and focus rings ≥ 3:1. Visible focus on web. Hit targets ≥ 44 px.
10. Reduced motion respected. No bounce easing on UI state.
11. No drawn illustrations in empty states (today's `EmptyIllustration` halo SVGs). An empty state shows real next steps or real content from mates.
12. No celebratory toast for something already visible.

---

## 4. Navigation

### Tabs

| Tab | Contains | Notes |
| --- | --- | --- |
| **Home** | Feed, "Out now" strip, Sunday recap card, active challenge card, notifications bell | Replaces Feed. The bell shows an unread count |
| **Compete** | Challenges first (active, upcoming, past), then Pub Legends | Replaces Legends. Challenges are no longer hidden in a segment |
| **Log** (centre) | Start a night, or the live session | The tab icon becomes a live timer ("1:24") with a brass pulse while a session is active |
| **Mates** | Find and follow, who's out now (full list), suggestions, invite link | Replaces People |
| **Me** | Your tab (receipt of this week), weekly streak, recap, trophies, nights in a row; gear for Settings | Replaces Profile |

**New stack screen: Settings.** It holds push on/off, weekend reminders and recap, account, sign out, and the admin tools entry. These leave the profile body.

### Where everything goes

| Today | After |
| --- | --- |
| Feed tab | Home |
| Live mates button and sheet (feed header) | "Out now" strip at the top of Home; full list in Mates |
| Bell (feed header only) | Home header, with an unread badge on the bell |
| Active challenge banner (feed) | Card on Home; full list in Compete |
| Legends tab → Challenges segment | Compete (top section) |
| Legends tab → Pub Legends segment | Compete (below challenges) |
| People tab | Mates |
| Record tab | Log |
| Profile stats panel, trophies | Me |
| "See your week" link on profile | Me ("This week" receipt) and a Home card from Sunday 18:00 to Tuesday |
| Push toggle, weekend reminders toggle, admin link, sign out | Settings (gear on Me) |
| Fake beer easter egg (long-press the wordmark) | Unchanged |
| Post detail, user profile, pub legend detail, challenge detail, notifications, hangover rating, chug verification, edit session, weekly recap | Same screens, restyled in their phase |

### Links stay working

- Tab routes are renamed in code (`Home`, `Compete`, `Log`, `Mates`, `Me`). The old web paths (`/people`, `/legends`, `/record`, `/profile`) stay as React Navigation `alias` entries.
- Push links (`?post=`, `?challenge=`, `?hangover=`, `?recap=`, `?tab=record`, `?notifications=1`) keep working unchanged. `?tab=record` opens Log.
- The contract tests that pin tab names and geometry are updated on purpose in Phase 2, with the old and new values listed in that phase's plan: `floatingBottomNav`, `nativePwaParity`, `navigationBack` and `feedHeader`.

---

## 5. Screens

**Home**
- **Header:** the Righteous wordmark (easter egg intact) and a bell with its count.
- **"Out now" strip:** avatars of mates with a live session; tap one for their live photos (existing preview). Hidden when nobody is out.
- **Contextual cards**, at most one at a time, in this priority:
  - recap (Sunday 18:00 to Tuesday)
  - streak at risk (Thursday to Sunday, if not out this week)
  - active challenge (your rank and movement)
- **Feed.**

**Post card** (session and crawl share one layout)
- The place comes first: the pub name in the display face, the author, time and "🔥 N nights in a row" as a quiet line.
- A photo, if there is one. Without a photo, a strong typographic place block (and on your own posts, an "Add a photo" nudge) instead of an empty-looking card.
- Drinks: a one-line summary. "More stats" opens a mini receipt (drinks, units, ABV) instead of rows of pills.
- Actions: cheers (with the clink), comment, and "Seen by" on your own posts.

**Post detail and notifications**
- Same card on top, then comments.
- Notifications grouped as Today, This week and Earlier, with actions inline (rate hangover, see your week, log a night, accept invite).

**Compete**
- **Challenges:** cards showing your rank, a movement arrow since Monday, your total and nights out. Joined challenges first, open-to-join next, then past ones.
- **Challenge detail:** the leaderboard as a tab sheet:
  - rank, name, nights out and units in tabular columns
  - #1 marked with a brass tap handle
  - your row highlighted
  - local/global toggle kept
- **Pub Legends:** your pubs, friends' pubs and the top regulars, restyled. The detail screen keeps its data.

**Log**
- **Idle:**
  - one big "Start a night" with nearby pubs, recent pubs and pub roulette
  - a crawl toggle
  - nothing else
- **Live** (replaces the long Record form):
  - a big timer and the pub name
  - the running tab as a receipt: drinks so far, live units total
  - quick-add buttons for your last three drinks (1 tap) and "Other…" (the existing `BeerDraftForm`)
  - photo, buddies, chug and the next crawl stop as secondary actions
  - "End night" in brass
- **Publish:**
  - a summary receipt
  - caption with mentions
  - photo nudge and visibility, then post
  - trophies unlocked shown once, after posting
- The 3.5k-line `RecordScreen.tsx` is split into `log/` modules (`LogIdle`, `LogLive`, `LogPublish`, `useActiveSession`) while being redesigned. Behaviour stays covered by the existing record and chug tests.

**Mates**
- Search on top.
- "Out now" (full list).
- Suggestions: people your mates follow, then pub regulars you've crossed paths with.
- Your followers and following.
- An invite link via the native share sheet (the PWA URL).

**Me**
- **Header:** avatar with flame and weekly badge, the name, and the weekly streak line with its "keep it" hint.
- **"This week" receipt:** your nights, units and seen-by, opening the full recap.
- **Highlights:** best session, nights in a row and unique pubs as one sentence-style block, not four tiles.
- **Trophy cabinet** as coasters (round, printed look). Locked ones are blank coasters with the requirement.
- **Gear for Settings.**

**Weekly recap**
- A full receipt: header with the week, one line per night (day, pub, units), a total, then seen-by, cheers, streak, challenge standing and "Who was out".
- The week arrows stay.
- Easy to screenshot and share.

**Auth and profile setup:** restyled to the new tokens only.

---

## 6. Engagement Built Into The Redesign

| Feature | Data | Phase |
| --- | --- | --- |
| "Out now" strip on Home | Existing `get_live_mate_sessions` | 3 |
| Contextual card (recap, streak at risk, challenge) | Existing `get_weekly_recap`, `get_weekly_streaks`, challenge summaries | 3 |
| Live timer on the Log tab | Existing active session | 2 |
| One-tap repeat of recent drinks | Existing session beers (client) | 4 |
| Rank movement "↑2 since Monday" | **New** RPC `get_challenge_rank_movement(challenge_id)`: the leaderboard computed with an `as_of` cutoff at this week's start, diffed against now. Verified on Postgres like the earlier RPCs | 5 |
| Mates suggestions | **New** RPC `get_mate_suggestions()`: friends-of-friends plus shared pubs, excluding people already followed | 6 |
| Invite link | Native share sheet, no backend | 6 |

---

## 7. Phases

Every phase ships to master on its own: tests green, screenshots reviewed against § 3, and the Android APK built at the end of phases 2, 4 and 7.

| Phase | Scope | Done when |
| --- | --- | --- |
| **0. Mockups and sign-off** | Static mockups of Home, Log (live), Compete, challenge leaderboard, Me and the recap in the bar-tab material, at phone size. Font chosen (Big Shoulders vs Barlow Condensed) and palette contrast checked | You approve the mockups. Their numbers become the token values |
| **1. Foundation** | Tokens (`src/theme/` rewritten to § 2), display font loaded in `App.tsx`, primitives (`Receipt`, `ReceiptRow`, `StatLine`, `ScreenHeader`, `Button` variants, `Chip`, `Coaster`), icon policy. A Playwright screenshot harness with fixture data (`scripts/qa/`, dev-only, reusing the mocked-Supabase approach from this session) | Old screens still render on the new tokens with no regressions. The harness produces before and after shots of 12 screens |
| **2. Navigation** | New tabs and names, aliases for old paths, the Compete shell (existing Challenges and Pub Legends lists moved in), the Settings screen (toggles and admin moved), the live-timer Log tab, the unread badge, and contract tests updated on purpose | Every row in § 4 "Where everything goes" holds. All push links and old URLs open the right screen |
| **3. Home** | Header, "Out now" strip, contextual card, new post card for sessions and crawls, post detail, grouped notifications. Split `FeedScreen.tsx` into `home/` modules | § 5 Home is met. Feed, cheers, comments, seen-by and pagination tests pass |
| **4. Log** | Idle, live and publish flows. Quick-add. Split `RecordScreen.tsx` into `log/` modules | A drink takes 1 to 2 taps while live. All record, chug, crawl, photo and buddy tests pass |
| **5. Compete** | Challenge list and detail as the tab sheet, the rank-movement RPC, Pub Legends restyled | Movement is correct on Postgres (new check), and the leaderboard passes § 3 |
| **6. Me and Mates** | Me with the "This week" receipt and trophy coasters, Settings polish, the recap as a full receipt, Mates with suggestions and invites, user profile restyled | § 5 Me, Mates and recap are met |
| **7. Polish and QA** | Empty states without drawn illustrations, motion pass, accessibility pass (contrast, focus, targets, screen-reader labels), a full § 3 screenshot audit at 360 and 390 px, the Android APK, and the user announcement post | Every screen passes § 3 with no open item |

---

## 8. Testing Strategy

- **Existing Node tests stay the safety net.** Tests that pin the old look are rewritten in the phase that changes it, with the old assertion and the new one listed in the phase plan, and never deleted silently:
  - `appThemeTokens`, `appThemeScreens`, `floatingBottomNav`, `nativePwaParity`
  - `feedCardRedesign`, `feedHeader`, `profileStatsPanel`, `streakFlame`
- **Each phase adds contract tests for its new primitives and screens,** following the source-assertion style used across `scripts/`.
- **Screenshot harness (Phase 1):** every phase attaches before and after shots at 360×780 and 390×844, light on data and heavy on data (the long names, 30w badges and empty states that broke layouts before).
- **New RPCs** are checked on a real Postgres engine (PGlite), with the same approach as the streak and recap checks.

---

## 9. Risks

| Risk | Mitigation |
| --- | --- |
| Two giant screens (Feed 2.8k lines, Record 3.5k) make edits risky | Split them into modules in the phase that redesigns them, behaviour-first, with existing tests passing before any visual change |
| Old Android app versions see new push types but old screens | Ship the APK at phases 2, 4 and 7. Push links already fall back to the notifications list |
| Font flash on the PWA | `App.tsx` already waits for fonts before rendering. Add the display font to the same `useFonts` call |
| Cream receipt overused, which breaks the signature | Receipt is reserved for "your numbers" (§ 2), checked in the § 3 review |
| Navigation rename breaks bookmarked URLs | `alias` paths plus a test that opens each old path |
| Scope creep | Anything not in § 5 or § 6 goes on a "later" list in the phase plan, not into the phase |

---

## 10. Next Step

Phase 0: build the six mockups and approve the direction, font and palette. Then write the detailed Phase 1 plan from the approved values.

---

## 11. Progress log

**Phase 3 (Home), built on the redesign branch**
- "Out now" strip replaces the header live button. A face opens that mate's live photos; "See all" opens the existing live mates list.
- One context card above the feed, picked by `pickHomeContextCard` (`src/lib/homeContext.ts`): last week's recap from Sunday 18:00 to the end of Tuesday, then "keep your N-week streak" from Thursday if you haven't been out, then your joined challenge. The recap and streak cards can be hidden; opening the recap hides it too. Hidden cards are remembered per user and per week on the device.
- Post cards (session and crawl) lead with the place in the display face. The author, time and "nights in a row" sit underneath as a byline. A crawl reads "Kroen to Ølbaren", with a "via" line for the stops in between.
- "More stats" is a paper receipt (`src/components/Receipt.tsx`): drink lines, then drinks, true pints, units, ABV and chug. Crawl receipts list each stop with its drinks and note. Drinking buddies and suspicious-drink badges are kept.
- Your own posts get an "Add a photo" nudge for 48 hours if they have no photo. It opens the post editor.
- Notifications are grouped as Today, This week and Earlier. The inline actions are unchanged.
- Post detail reuses the same cards, so it picked up the new layout without separate changes.
- Deferred: splitting `FeedScreen.tsx` into `home/` modules. About 26 source tests read that file, so the split gets its own behaviour-only change. New pieces went into their own files instead.

**Phase 4 (Log), built on the redesign branch**
- Idle: "Start a night" with the pub search, nearby pubs, your recent pubs (from your last posted nights), a "Make it a pub crawl" switch, and pub roulette. With the switch on, the night starts as a crawl, and mates get one crawl notification instead of two.
- Live: the pub in the display face and a big timer ("1:24 hours out"). "Another round?" offers your last three different drinks as one-tap buttons; "Other drink" opens the full drink form. Only drinks the catalogue knows are offered, so the ABV is right; suspicious and pending drinks are never repeated.
- The running tab is a paper receipt with the plus, minus and remove controls, and live drinks, true pints, units and ABV totals.
- Photo, caption, buddies and chug are secondary actions under the tab. On a crawl, "Move to next bar" sits there too, and each stop's caption stays visible during the night.
- "End night" (brass) opens a review step: the tab with time out, caption, photos or an "Add a photo" nudge, buddies, then "Post your night" or "Post the crawl". "Back to the night" returns without losing anything. Trophies still show once on Home after posting.
- Pop-ups that repeated what the screen already showed ("Session started", "Posted", "Crawl Finished", "Pub Crawl Started") are gone. Errors still alert.
- New modules: `src/screens/log/` (LiveNightHeader, QuickAddDrinks, NightTab, PubChipRow), `src/lib/logNight.ts` (pure rules, tested), `src/lib/logHistoryApi.ts` and `src/lib/useLogHistory.ts`. `RecordScreen.tsx` keeps the state and every handler (start, drinks, chug, photos, crawl, publish). Moving those into a `useActiveSession` hook is deferred, for the same reason as the Feed split: about 20 source tests read that file.
- Not built: post visibility in the publish step. The app has no per-post visibility setting today, and adding one needs a backend decision.

**Phase 5 (Compete), built on the redesign branch**
- New migration `20261201120000_add_challenge_standings.sql`:
  - `get_challenge_leaderboard_as_of` mirrors the live leaderboard with a cutoff: only drinks before the cutoff count, and only people who had joined by then are ranked.
  - `get_challenge_standings()` returns, per joined challenge, your rank among mates now and at Monday 06:00 Copenhagen, the movement, and your nights out.
  - Neither function is security definer, and both are refused to anon. The original leaderboard function is untouched.
  - Verified on PGlite with the real functions from the migrations (`scripts/sql/challengeStandings.check.mjs`). With no cutoff the as-of board equals today's leaderboard exactly, and the checks cover late joiners, invalidated and unposted drinks, a challenge that started midweek, and the 06:00 Monday boundary.
- The Challenges list is grouped as Your challenges, Open to join, Coming up and Finished. Your cards show a big rank, "of N mates", your total, nights out and "↑ 1 since Monday". Open cards have Join; finished ones say how you ended.
- The challenge detail shows your standing as one block (rank, total, nights, movement) instead of three stat pills. The leaderboard is a single table with # / Mate / Nights / Units columns, a brass tap handle for first place and your row highlighted. Movement shows on the local board only, because it is computed among mates. The local/global toggle, the 20-second live refresh and joining are unchanged.
- Pub Legends rows show the rank in the display face (tap handle for first), the pub name, one sentence ("14 posts by 5 drinkers") instead of stat pills, and "King of the pub: mads, with 6.2 true pints in one night".
- If the standings RPC isn't deployed yet, Compete still works and just shows no movement.

**Phase 6a (Me and the recap), built on the redesign branch**
- New migration `20261201130000_weekly_recap_nights.sql` recreates `get_weekly_recap` with one change, a `nights` list: one line per 06:00-06:00 night with the pubs in visit order and that night's units. It was generated from the original function text, so the diff is only the additions. Every earlier recap check passes against the new function on PGlite, plus new ones: night lines add up to the week total, pubs are merged per night case-insensitively, and quiet weeks give an empty list (`scripts/sql/weeklyRecapNights.check.mjs`).
- The recap is one receipt: a line per night (day, pubs, units), then nights, drinks and units, then posts, seen by, cheers, comments, pubs and top pub, then weekly streak, best run and challenge standing (tappable). "Who was out" sits below it, and the week arrows stay.
- Me: the "This week" receipt (nights, units, seen by) opens the recap and replaces the "See your week →" link. Highlights are three sentences (best night, longest run, different pubs) instead of emoji tiles. "All time" is a ledger of true pints, units and average ABV instead of four tiles. Every number still opens its details.
- The trophy cabinet shows beer mats: earned ones printed on paper, locked ones blank with the requirement underneath. "Recent nights" no longer uses a "·" meta line.
- UserProfile shares the stats panel, so it gets Highlights, All time and the mats too.

**Phase 6b (Mates and profiles), built on the redesign branch**
- New migration `20261201140000_add_mate_suggestions.sql`:
  - `get_mate_suggestions` suggests people the mates you follow also follow first, ranked by how many of them, then people who posted from your pubs in the last 180 days.
  - It never suggests you, people you follow, or people who already follow you. It runs with the caller's rights over data every signed-in user can already read, and anon is refused.
  - Verified on PGlite (`scripts/sql/mateSuggestions.check.mjs`).
- Mates: search on top, then an "Invite a mate" card. Invites use the share sheet; browsers without one copy the link, and as a last resort the link is shown. Cancelling the share sheet does nothing. Below that:
  - Out now
  - Suggested for you, with the reason ("Followed by 2 of your mates", "Also drinks at Kroen")
  - Follows you, with Follow back
  - Following (N), marking mutual follows as Mates
  - More people (the existing browse list)
  - A search shows only results. Follow buttons are soft brass so a full screen stays within the brass budget.
- Other people's profiles share the Me stats panel and drop the "·" meta line.

**Phase 7 (polish and QA), built on the redesign branch**
- Empty states: the drawn halo illustrations are gone. Every empty screen says what's missing and offers the next step (Find mates, Log a night, Try again, Invite a mate, See Pub Legends).
- Motion:
  - One `useReducedMotion` hook drives the decorative motion: the shared `PulseDot` (Out now, live timer), the recap receipt printing in (240 ms), the skeleton shimmer and the trophy celebration loops. All of it stops under reduced motion.
  - There is no bounce easing on UI state.
  - The pull-to-refresh spinner and the fake beer easter egg keep their motion, as a loading indicator and an opt-in toy.
- Accessibility:
  - Every focusable element has a name, including back buttons, the avatar edit badge and notification avatars.
  - Keyboard focus on web is a 2 px brass ring; it used to be a near-black outline that was effectively invisible.
  - Icon and button controls are at least 44 x 44. Small visual circles (post edit and delete, the steppers on the tab and in the editor, the avatar badge) sit inside 44 px touch areas. Text-only links are at least 24 px (WCAG 2.5.8).
  - The roulette "777" badge is large text now, so it passes 3:1.
- Audit:
  - `scripts/qa/auditScreens.js` (`npm run qa:audit`) checks 13 screen states (including a live night and its review) at 360 and 390 px: unnamed controls, tap targets, text contrast, small uppercase or tracked labels, middle dots and glued arrows, and the brass share. It passes in strict mode.
  - Two documented exceptions: Log's idle screen is 5.3-5.7% brass because of the full-width primary "Start the night" button, and the suspicious-drink badge keeps its detective emoji, a deliberate and tested choice.
- Copy: the post flame and the invite alert no longer use emoji; the flame is a drawn icon. Comment counts are in sentence case.
- The user announcement is in `docs/announcements/2026-12-bar-tab-redesign.md`.
- Not done here: the Android APK. EAS builds need the Expo account, which this environment does not have. Run `npm run build:android:apk` locally.
