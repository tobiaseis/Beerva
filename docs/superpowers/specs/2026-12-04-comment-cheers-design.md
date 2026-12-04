# Cheers on Comments

## Context

People can cheer posts (nights and pub crawls) but not the comments under them. A good comment gets no reaction except another comment. People want to cheer a comment, and the comment's owner should be told.

Comments live in two tables, `session_comments` and `pub_crawl_comments`. Full comment lists appear in two places: the feed's comment sheet (`FeedScreen`) and the post page (`PostDetailScreen`).

## Scope

- **In scope:**
  - cheering comments on nights and pub crawls, in both full comment lists
  - a notification for the comment's owner, with at most one push per comment
- **Out of scope:**
  - the two comment lines under each feed card. They stay as they are, without cheers.
  - a list of who cheered a comment. The owner sees names in Notifications.
  - post cheers, which keep their current behaviour and code

## Behaviour

- **The button:**
  - In both comment lists, a small 🍺 "Cheers" button sits next to each comment's time.
  - With no cheers it reads "Cheers"; once there are cheers it shows the count, e.g. "🍺 3".
  - Once you have cheered, it is amber.
- **Cheering:**
  - Tap to cheer, tap again to take it back.
  - The count and colour change at once, with a light haptic.
  - If saving fails, the button switches back and a dialog that also works on web says "Could not update cheers".
- **Your own comments:** the count shows as plain text when it is above 0 ("🍺 3"), and nothing shows at 0. It is never tappable.
- **Notifications:**
  - Every cheer adds an entry for the comment's owner: *mads cheered your comment: "Skål til alle…"*. Tapping it opens the post.
  - The excerpt is the comment's first 60 characters with whitespace collapsed, plus "…" when cut.
- **Push:**
  - Only the first cheer a comment ever receives sends a push: title "Cheers on your comment", body *mads cheered your comment: "Skål til alle…"*. It opens the post.
  - Later cheers on that comment only appear in Notifications.
  - The comment remembers that its push was sent, so cheering, taking it back and cheering again does not push again, whoever does it.
- **Taking a cheer back** removes its notification.
- **Deleting a comment** removes its cheers and their notifications.

## Architecture

### Database: one migration

- **Tables:**
  - `session_comment_cheers (comment_id → session_comments on delete cascade, user_id → auth.users on delete cascade, created_at)`
  - `pub_crawl_comment_cheers (comment_id → pub_crawl_comments on delete cascade, user_id → auth.users on delete cascade, created_at)`
  - Each has primary key `(comment_id, user_id)` and an index on `user_id`.
- **Row-level security:** both tables are readable by signed-in users and have no write policies. All writes go through the function below.
- **Push marker:** `session_comments` and `pub_crawl_comments` each gain a nullable `cheer_push_sent_at timestamptz`.
- **Notification type:** `notifications_type_check` gains `comment_cheer`. The list keeps every older type, including `wrapped` from the Wrapped launch migration that runs before this one.
- **`toggle_comment_cheer(comment_kind text, target_comment_id uuid) returns jsonb`** (security definer). The id is named `target_comment_id` so it cannot be confused with the cheer tables' `comment_id` column:
  - `comment_kind` is `'session'` or `'pub_crawl'`. Anything else raises "Unknown comment kind".
  - It raises:
    - "Not logged in" without a user
    - "Comment not found" when the comment does not exist, or its post is neither published nor the caller's own
    - "You can't cheer your own comment" on your own comment
  - **If the caller has already cheered:** it deletes the cheer.
  - **Otherwise:**
    - It inserts the cheer.
    - It inserts a `comment_cheer` notification with `user_id` = the comment's author, `actor_id` = the caller, and `reference_id` = the post id.
    - The notification's metadata is `{ target_type, comment_id, comment_excerpt, push }`. The function sets `target_type` itself, because `set_notification_metadata` only resolves it for `cheer` and `comment`.
    - `push` is true only when `cheer_push_sent_at` is null, in which case it is set to `now()` in the same transaction.
  - It returns `{ cheered, cheers_count }`.
- **`get_comment_cheers(comment_kind text, comment_ids uuid[])`** returns `(comment_id, cheers_count, has_cheered)` for each id with at least one cheer. Ids without cheers are left out, and the app treats them as 0. It is security definer and only counts comments the caller can see.
- **Delete trigger:** an `after delete` trigger on both cheer tables deletes the matching `comment_cheer` notification (same actor, `metadata->>'comment_id'`). It runs for un-cheering and for the cascade when a comment or its post is deleted. Its function is security definer, because the person deleting a comment cannot otherwise delete other people's notifications.

### Shared copy

`supabase/functions/_shared/commentCheerCopy.ts` is used by both the app and `send-push`:

- `getCommentCheerAction(metadata)` returns `cheered your comment: "…"`, or `cheered your comment.` without an excerpt. The Notifications list shows it after the name.
- `buildCommentCheerCopy(actorName, metadata)` returns `{ title, body }` for the push.

The excerpt is cut once, by `toggle_comment_cheer`, and stored in the notification. The copy shows the stored excerpt as it is.

### Push sender

`supabase/functions/send-push/index.ts`:

- returns `{ sent: 0, reason: 'push disabled' }` for a `comment_cheer` notification whose stored `metadata.push` is not `true`. It already re-reads the notification from the database, so the stored flag decides.
- builds the title and body with `buildCommentCheerCopy`
- links to `/?post=<reference_id>&post_type=<target_type>`, the same link post cheers use

### App

- **`src/lib/commentCheersApi.ts`:**
  - `fetchCommentCheers(kind, ids)` returns a `Map<commentId, { count, cheered }>`, and an empty map on failure.
  - `toggleCommentCheer(kind, id)` calls the toggle function.
- **`src/lib/commentCheers.ts`** holds pure state helpers:
  - `applyCommentCheerToggle(map, id)` makes the instant change.
  - `setCommentCheerResult(map, id, result)` applies the server's answer.
- **`src/lib/useCommentCheers.ts`:**
  - `useCommentCheers(kind, commentIds)` loads the counts when the ids change and holds the map.
  - Its `toggle(id)` changes the button at once, calls the server, and rolls back with the dialog on failure.
  - While one toggle for a comment is in flight, further taps on that comment are ignored.
- **`src/components/CommentCheersButton.tsx`:**
  - Props: `state` (`{ count, cheered }`), `isOwn`, `authorName`, `onPress`.
  - It is at least 44 px tall to tap.
  - On your own comment it renders as plain text, not a button.
- **Comment lists:** `FeedScreen`'s comment sheet and `PostDetailScreen` render `CommentCheersButton` next to the time, using `useCommentCheers`. Both comment kinds are handled.
- **Notifications:**
  - `NotificationsScreen` gets the Beer icon for `comment_cheer` and opens the post like `cheer` does. It words the entry with `getCommentCheerAction`, like the Friday nudge and the recap, so `notificationMessages.ts` stays free of imports (four older tests load it on its own).
  - `notificationMessages` and the type unions gain `comment_cheer`.
  - Native push taps already route `?post=` links.

## Accessibility

- **Labels:** the button is announced as "Cheer mads's comment", or "Take back cheers on mads's comment" once cheered.
- **State:** `aria-pressed` reflects whether you have cheered. It is set directly, because react-native-web 0.21 does not map `accessibilityState` for it.
- **Count:** when there are cheers, the count is part of the label: "Cheer mads's comment, 3 cheers", or "1 cheer" for one.

## Testing

- **SQL, `scripts/sql/commentCheers.check.mjs` (PGlite):**
  - cheer and un-cheer both comment kinds
  - your own comment is refused
  - comments on unpublished posts are refused
  - an unknown kind is refused
  - the excerpt: collapsed whitespace, the cut after 60 characters with "…", and no cut at exactly 60
  - only the first cheer on a comment has `push: true`, also after an un-cheer and a re-cheer
  - un-cheering removes the notification
  - deleting a comment removes its cheers and their notifications
  - `get_comment_cheers` returns counts and "cheered by me"
- **Unit, `scripts/commentCheers.test.js`:**
  - the push and Notifications words, with and without an excerpt
  - the button's labels: "Cheer mads's comment, 3 cheers" and "Take back cheers…"
  - the instant toggle and the server-result helpers
- **Source checks:**
  - `send-push` skips the push when the flag is off and uses the shared copy
  - both comment lists render `CommentCheersButton`
  - `NotificationsScreen` handles `comment_cheer`
- **Browser, `scripts/qa/checkNavigation.js`:**
  1. Open a post with a mate's comment and your own.
  2. Tap "Cheer sofie's comment" (2 cheers): it shows 3 and `aria-pressed` is true.
  3. Tap it again: the count goes back.
  4. Your own comment, with no cheers, has no cheer button.
  5. The same flow works in the feed's comment sheet.
- **Audit:** the strict audit stays at 0 findings on the post page.

## Rollout

- `npx supabase db push` applies the migration.
- `npx supabase functions deploy send-push`
- Rebuild the Android APK with `npm run build:android:apk`.
