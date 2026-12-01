# Mate Challenges Design

## Context

Beerva has official challenges: admins create them in Admin tools, anyone can join, scoring is alcohol units or true pints from posted nights, and a finalizer picks the winner, can award a trophy and posts a Beerva feed post. Every signed-in user can read every challenge.

People want to challenge their mates directly: "most units tonight", "this weekend", "this week" or over chosen dates. A mate challenge belongs to the person who made it. Only that person invites others, and nobody joins one by themselves. The creator chooses whether mates can watch it.

The feature should be very easy, intuitive and fun: two taps to challenge a mate, banter built in, and a moment for the winner.

## Goals

- Challenge one or more mutual mates in two taps from their profile.
- Score live: standings move as drinks are added to a live night.
- Keep private challenges private by construction, enforced by the database.
- Invite-only: only the creator invites, nobody joins by themselves.
- End with a result everyone hears about, a win on the winner's Me page and, for visible challenges, a feed post.
- Leave official challenges, their functions and their screens untouched.

## Non-Goals

- No joining by request, and no open mate challenges.
- No other scoring than alcohol units; no target challenges ("reach 20 units").
- No "you've been overtaken" pushes.
- No chat or comments on a challenge.
- No changes to official challenges, Admin tools or the challenge finalizer edge function. The `send-push` edge function does change: it words each push by type.

## Rules

### Creating

- **Who:** 1 to 9 mutual mates, people who follow you and whom you follow back. At most 10 people per challenge, the creator included.
- **How long.** All windows are in Europe/Copenhagen time, and a day runs from 06:00 to 06:00, as for streaks and the weekly recap.

| Length | Starts | Ends |
| --- | --- | --- |
| Tonight | now | the next 06:00 (created at 02:00, it ends at 06:00 that morning) |
| This weekend | now, or Friday 06:00 if created Monday 06:00 to Friday 06:00 | Monday 06:00 |
| This week | now | the next Monday 06:00 |
| Custom dates | 06:00 on the start day, or now if the start day is today | 06:00 the day after the end day |

- Custom dates: the start day is today or within the next 30 days, the end day is on or after the start day, and the window is at most 31 days.
- **Name:** optional, at most 40 characters. Without one, the challenge is named after its length: "Tonight", "This weekend", "This week", or the dates for custom.
- **Stakes:** optional, at most 80 characters. The creator can tap a chip ("Loser buys the next round", "Loser buys breakfast", "Winner picks the next bar", "Loser does a chug") or write their own.
- **Visible to mates:** off by default.
- **Spam limit:** a person can have at most 10 challenges they created that are neither cancelled nor ended.

### Invites and membership

- The creator is in from the start. Invitees are "invited" until they answer "Game on" (in) or "Not tonight" (declined).
- Only the creator invites, at any time before the end, up to the 10-person cap. Being mutual mates is checked at invite time; unfollowing later does not remove anyone.
- A declined mate can be invited again.
- Pending invites lapse at the end.
- A member other than the creator can leave before the end. They can only come back if the creator invites them again.
- The creator cannot leave but can cancel before the end. Everyone who is in is told.

### Scoring

- Alcohol units, using the formula official challenges use (`beerva_challenge_progress_value` with `alcohol_units`).
- Drinks count from nights that are live or posted (`sessions.status in ('active', 'published')`). A cancelled night drops out. Drinks flagged as suspicious (`excluded_from_stats`) never count.
- A drink counts when its drink time (`consumed_at`, else the night's start, else the night's creation) is inside the window.
- Everyone who is in is scored over the whole window, however late they accepted.
- Equal units share a place. A tie at the top means joint winners.

### Who can see it

- **Private:** only the people on it (invited, in, declined or left).
- **Visible:** also anyone who follows at least one person who is in. They can watch, but never join; there is nothing to tap.

### Ending

- At the end time, the page shows "Finished" with the final standings straight away.
- Within 15 minutes, a scheduled job settles it:
  - records each member's final place and units
  - sends everyone who was in a result notification: who won, their own place and the stakes line
  - counts a mate-challenge win for each winner
  - posts the result to the Home feed of the members' followers, for visible challenges only
- If nobody but the creator was in at the end, it ends quietly: no winner, no win counted, no feed post. The creator gets one notification saying nobody took them up on it.
- Results are frozen once settled. Later edits to a night do not change them.

## Experience

### Easy

- **Two taps:** a mate's profile has a "Challenge" button next to "Invite to drink" (mutual mates only). It opens the form with that mate picked and Tonight selected, so "Send challenge" is the second tap.
- **One-screen form:**
  - Who: mutual mates as selectable rows, the same list the drinking buddies picker uses.
  - How long: chips for Tonight, This weekend, This week and Custom; custom shows a start and end day.
  - Below the fold: name, stakes chips with free text, and the visibility switch: "Your mates can watch the standings. Only you can invite."
  - A line above the button states the window in words ("Ends 06:00 tomorrow").
- **Compete:** a "Challenge a mate" button starts the same form with nobody picked.
- **Act where you see it:** "Game on" and "Not tonight" work from the notification, the Compete card and the challenge page, with no extra confirm step.
- **Errors name the fix:** "mads isn't following you back yet, so you can't challenge them", "Challenges hold up to 10 people", "This challenge has ended".

### Fun

- Short, cheeky copy:
  - invite: "mads challenged you: Tonight. Loser buys the next round."
  - rematch invite: "Rematch! tobi wants revenge."
  - result: "Challenge over: you finished 2nd. mads won. Loser buys the first round."
- Gaps in drinks, not decimals: "0.8 units behind mads, about half a pint". The equivalent is a pint (568 ml) of 4.6% pilsner, about 1.7 units. Scoring stays in units. The gap in pints is rounded as follows:
  - under 0.25: "a sip"
  - 0.25 to under 0.75: "about half a pint"
  - 0.75 to under 1.5: "about a pint"
  - 1.5 and up: "about N pints", N rounded to the nearest whole pint
- **Rematch:** one tap on a finished challenge. Same people and same length, starting now. Anyone who was in can start one, and they become its creator.
- **Winner's moment:** the final receipt prints in (240 ms, none with reduced motion) with a brass "Winner" stamp beside the winner and the stakes line under them. No confetti: it stays in the bar-tab style.

### Intuitive

- Every card says three things: your place, the gap and the time left ("2nd, half a pint behind mads, 3h left").
- Live night: if you are in a running challenge, the Log tab's live header shows one line ("Tonight: 2nd, half a pint behind mads"), and tapping it opens the challenge.

### Screens

- **Compete, "Mate challenges" group** above the official challenges:
  - invitations, each with "Game on" and "Not tonight"
  - your running and upcoming challenges
  - your last few finished ones
- **Compete, "Your mates' challenges" group:** visible challenges you can watch. Read-only cards.
- **Challenge page** (`MateChallenge`, at `/compete/mate/:id`): a tab sheet with the name, window and stakes, and standings showing place, face, units and the gap to the person above. Invited people who haven't answered are greyed at the bottom, marked "Invited". Actions depend on who you are:
  - creator: "Invite more" and "Cancel challenge"
  - member: "Leave"
  - invitee: "Game on" and "Not tonight"
  - watcher: none
  - finished: "Rematch" for anyone who was in
- **Me:** "Mate challenges won" joins the coasters in the trophy cabinet.
- **Home feed:** a result card for visible challenges, showing the winner, the top three, the stakes line and the length.

### Notifications

All of these are pushed through the existing webhook. They are direct messages to you, so they are not tied to the engagement push setting.

| Type | To | Text |
| --- | --- | --- |
| `mate_challenge_invite` | invitee | "mads challenged you: Tonight. Loser buys the next round." |
| `mate_challenge_response` | creator | "mads is in" / "mads can't make it" |
| `mate_challenge_cancelled` | everyone who was in | "mads called off Tonight" |
| `mate_challenge_result` | everyone who was in | "Challenge over: you finished 2nd. mads won." When nobody else was in, only the creator gets: "Nobody took you up on Tonight. Rematch?" |

Every one of them opens the challenge page.

## Architecture

Mate challenges get their own tables and functions. They share only the units formula and the UI building blocks. Official challenges are not touched.

### Tables

`mate_challenges`:

| Column | Notes |
| --- | --- |
| `id` | uuid, primary key |
| `created_by` | references `auth.users`, on delete cascade |
| `title` | text, never null: the name the creator gave, or the default name ("Tonight", "10 Dec to 12 Dec") worked out at creation; at most 40 characters |
| `stakes` | text, null or at most 80 characters |
| `length_kind` | `tonight`, `weekend`, `week` or `custom` |
| `visibility` | `private` or `mates` |
| `starts_at`, `ends_at` | timestamptz; `starts_at < ends_at`, at most 31 days apart |
| `created_at`, `cancelled_at`, `settled_at` | timestamptz |
| `rematch_of` | references `mate_challenges`, null |

`mate_challenge_members`:

| Column | Notes |
| --- | --- |
| `challenge_id`, `user_id` | primary key; `user_id` on delete cascade |
| `status` | `invited`, `in`, `declined` or `left` |
| `invited_at`, `responded_at` | timestamptz |
| `final_rank`, `final_units` | set when settled |

### Row-level security

- **Select on both tables:**
  - the viewer has a member row on the challenge, or
  - the challenge is `mates` and the viewer follows a member whose status is `in`.
- **No insert, update or delete policies.** Every change goes through the functions below.

### Functions

| Function | Who may call | Does |
| --- | --- | --- |
| `create_mate_challenge(invitee_ids, length_kind, start_day, end_day, title, stakes, visibility)` | signed-in user | validates mutual mates, the caps and the dates; computes the window in Copenhagen time; inserts the challenge, the creator as `in` and the invitees as `invited`; sends invites; returns the id |
| `invite_to_mate_challenge(challenge_id, user_ids)` | creator, before the end | mutual mates, cap of 10; re-invites declined or left members |
| `respond_to_mate_challenge(challenge_id, response)` | an invitee whose status is `invited`, before the end | sets `in` or `declined`; notifies the creator |
| `leave_mate_challenge(challenge_id)` | a member who is `in`, not the creator, before the end | sets `left` |
| `cancel_mate_challenge(challenge_id)` | creator, before the end | sets `cancelled_at`; notifies everyone who is in |
| `rematch_mate_challenge(challenge_id)` | anyone who was `in` when it ended | creates a new challenge with the same length kind (custom keeps its length in days, starting today) and invites everyone else who was in |
| `get_mate_challenges()` | signed-in user | everything Compete needs: invitations, your challenges with place, leader, gap and time left, and watchable visible challenges |
| `get_mate_challenge(challenge_id)` | anyone who can see it | the challenge, the viewer's role, and the standings (place, user, name, avatar, units, status) |
| `get_mate_challenge_feed(page_offset, page_size)` | signed-in user | settled visible challenges for the Home feed, newest first, paged by offset like the other feed sources |
| `get_mate_challenge_wins(user_id)` | signed-in user | the number of challenges that user won |
| `settle_due_mate_challenges(batch_size)` | cron (service) only | settles ended, uncancelled, unsettled challenges, idempotently |

- **Elevated rights:** `get_mate_challenges`, `get_mate_challenge` and `settle_due_mate_challenges` run with definer rights, because the app may not read other people's live nights. Each one checks visibility itself and returns units and places only, never drinks.
- **Grants:** every function is revoked from public and anon. Only `settle_due_mate_challenges` is granted to service_role; all the others are granted to authenticated.

### Settling

A new pg_cron job, `beerva-settle-mate-challenges`, runs every 15 minutes and calls `settle_due_mate_challenges` directly in SQL. It does not use the edge function. For each challenge, settling:

1. Locks the row and checks `settled_at` is still null.
2. Computes the standings.
3. Writes `final_rank` and `final_units` for everyone who is in.
4. Sets `settled_at`.
5. Inserts the result notifications.

Running it twice does nothing the second time. The feed and win counts read the settled rows.

### Notifications

The four new types are added to `notifications_type_check`, with `reference_id` set to the challenge id. The push webhook already sends every notification row. The `send-push` edge function words each push by type, so it gains the four types and a link to the challenge page (`/?mate_challenge=<id>`). It takes its wording from `supabase/functions/_shared/mateChallengeCopy.ts`, which the app's notifications list also uses, and it must be redeployed.

### App

New pure helpers, unit-tested without Supabase:

- `src/lib/mateChallenges.ts`:
  - row mapping
  - the gap in drinks ("about half a pint")
  - card text ("2nd, half a pint behind mads, 3h left")
  - the window in words
  - grouping for Compete

New data and screens:

- `src/lib/mateChallengesApi.ts`: the RPC calls. Each returns empty data and logs on failure, so Compete still loads if the migration is not deployed yet.
- `src/screens/MateChallengeScreen.tsx`: the challenge page.
- `src/screens/NewMateChallengeScreen.tsx`: the form, a screen that slides up from the bottom (route `NewMateChallenge`, link `/challenge-a-mate`), also used for "Invite more".
- `src/components/compete/MateChallengeCard.tsx`: the Compete card.
- `src/components/compete/MateChallengeNotificationCard.tsx`, `MateChallengeLiveLine.tsx` and `MateChallengeResultCard.tsx`: the notification row, the Log line and the Home result.

Changes to existing screens and modules:

- Compete (`PubLegendsScreen`) gains the two groups and the "Challenge a mate" button.
- `UserProfileScreen` gains the "Challenge" button.
- The Log live header gains the one-line standing.
- `ProfileStatsPanel` gains the wins coaster.
- Home merges the result cards the way official posts are merged.
- `RootNavigator` gains the `MateChallenge` route and its link path.
- `notificationMessages` and the notification routing gain the new types.

## Error Handling

- Every function raises a clear message that the app shows as is:
  - "You can only challenge mutual mates"
  - "Challenges hold up to 10 people"
  - "You already have 10 challenges going"
  - "This challenge has ended"
  - "Only the person who made this challenge can invite"
- Mutual mates are named in the message where it helps ("mads isn't following you back yet").
- Lists keep the last good data on a failed refresh and offer a retry.
- A missing function (migration not deployed) hides the mate challenge groups instead of breaking Compete.
- A challenge page you can no longer see (private, or you were never on it) shows "This challenge is private" with a way back.

## Testing

- **Postgres (PGlite), `scripts/sql/mateChallenges.check.mjs`:**
  - only mutual mates can be invited; the 10-person and 10-challenge caps hold
  - only the creator invites; a direct insert or update is refused
  - a private challenge is invisible to outsiders; a visible one is readable by followers of an accepted member and refused to everyone else
  - nobody can join by themselves
  - windows for each length at 20:00, at 02:00 and across both daylight saving changes
  - live nights count, cancelled nights and flagged drinks don't, and drink time decides
  - ties share a place; nobody accepting ends quietly; settling twice changes nothing
  - rematch copies the people and the length
- **Unit tests, `scripts/mateChallenges.test.js`:**
  - the gap in drinks, card text, window wording and grouping
  - source checks: the new notification types are routed, and no screen writes to the new tables directly
- **Browser click-through, added to `scripts/qa/checkNavigation.js`:**
  - challenge a mate from their profile in two taps
  - "Game on" from Compete
  - live standings and the Log header line
  - a visible challenge can be watched with no buttons; a private one never shows for others
  - the finished receipt with the Winner stamp, and Rematch
  - the notifications open the page
- **Strict screen audit:** the form, the challenge page (live, finished, watcher) and the Compete groups.

## Rollout

1. Deploy the migration with `npx supabase db push`. It creates the tables, policies, functions, notification types and the cron job.
2. Deploy the push sender: `npx supabase functions deploy send-push`.
3. Deploy the web app and build the Android APK.
4. Older app versions keep working, because nothing they use changes.
