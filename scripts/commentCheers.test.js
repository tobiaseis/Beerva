// Cheers on comments: the words in pushes and in Notifications, the button's
// labels, the instant toggle, and that every piece is wired in.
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

const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const copy = require(path.join(root, 'supabase/functions/_shared/commentCheerCopy.ts'));
const cheers = require(path.join(root, 'src/lib/commentCheers.ts'));

// 1. Words. The database cuts the excerpt; the words show it as it is.
assert.equal(copy.getCommentCheerAction({ comment_excerpt: 'Skål til alle…' }), 'cheered your comment: "Skål til alle…"');
assert.equal(copy.getCommentCheerAction({ comment_excerpt: '   ' }), 'cheered your comment.');
assert.equal(copy.getCommentCheerAction(null), 'cheered your comment.');
assert.deepEqual(
  copy.buildCommentCheerCopy('mads', { comment_excerpt: 'Save me a seat!' }),
  { title: 'Cheers on your comment', body: 'mads cheered your comment: "Save me a seat!"' }
);
assert.deepEqual(copy.buildCommentCheerCopy('mads', undefined), { title: 'Cheers on your comment', body: 'mads cheered your comment.' });
console.log('ok  push and Notifications words, with and without an excerpt');

// 2. Rows from the server.
const map = cheers.mapCommentCheerRows([
  { comment_id: 'a', cheers_count: 2, has_cheered: false },
  { comment_id: 'b', cheers_count: '1', has_cheered: true },
  { comment_id: null, cheers_count: 4, has_cheered: true },
]);
assert.equal(map.size, 2, 'a row without an id is skipped');
assert.deepEqual(cheers.getCommentCheerState(map, 'a'), { count: 2, cheered: false });
assert.deepEqual(cheers.getCommentCheerState(map, 'b'), { count: 1, cheered: true });
assert.deepEqual(cheers.getCommentCheerState(map, 'missing'), { count: 0, cheered: false });
assert.equal(cheers.mapCommentCheerRows(null).size, 0);
assert.deepEqual(cheers.mapCommentCheerResult({ cheered: true, cheers_count: 3 }), { cheered: true, cheersCount: 3 });
assert.deepEqual(cheers.mapCommentCheerResult(null), { cheered: false, cheersCount: 0 });
console.log('ok  counts from the server, with missing comments read as 0');

// 3. The instant toggle, and the server's answer.
const cheered = cheers.applyCommentCheerToggle(map, 'a');
assert.deepEqual(cheers.getCommentCheerState(cheered, 'a'), { count: 3, cheered: true });
assert.deepEqual(cheers.getCommentCheerState(map, 'a'), { count: 2, cheered: false }, 'the old map is untouched');
assert.deepEqual(
  cheers.getCommentCheerState(cheers.applyCommentCheerToggle(cheered, 'a'), 'a'),
  { count: 2, cheered: false },
  'toggling twice undoes it, which is how a failed save rolls back'
);
assert.deepEqual(cheers.getCommentCheerState(cheers.applyCommentCheerToggle(map, 'new'), 'new'), { count: 1, cheered: true });
const settled = cheers.setCommentCheerResult(cheered, 'a', { cheered: true, cheersCount: 5 });
assert.deepEqual(cheers.getCommentCheerState(settled, 'a'), { count: 5, cheered: true }, "the server's count wins");
console.log('ok  the instant toggle, its undo, and the server answer');

// 4. The button's labels.
assert.equal(cheers.getCommentCheerLabel('mads', { count: 0, cheered: false }), "Cheer mads's comment");
assert.equal(cheers.getCommentCheerLabel('mads', { count: 3, cheered: false }), "Cheer mads's comment, 3 cheers");
assert.equal(cheers.getCommentCheerLabel('mads', { count: 1, cheered: true }), "Take back cheers on mads's comment, 1 cheer");
assert.equal(cheers.formatCommentCheerCount(2), '2 cheers');
console.log('ok  button labels say what a tap does and how many cheers there are');

// 5. The push sender pushes only when the database says so, with the shared
// words and a link to the post. Notifications shows and opens it.
const sendPush = read('supabase/functions/send-push/index.ts');
assert.match(sendPush, /import \{ buildCommentCheerCopy, CommentCheerMetadata \} from '\.\.\/_shared\/commentCheerCopy\.ts';/);
assert.match(sendPush, /\| 'comment_cheer'/);
assert.match(sendPush, /record\.type === 'comment_cheer' && record\.metadata\?\.push !== true/);
assert.match(sendPush, /record\.type === 'comment_cheer'\) \{\s*const cheerCopy = buildCommentCheerCopy\(actorName, record\.metadata as CommentCheerMetadata \| undefined\);/);
assert.match(sendPush, /record\.type === 'mention' \|\| record\.type === 'comment_cheer'\) && record\.reference_id/);

// The screen words it with the shared copy, like the Friday nudge and the
// recap, so notificationMessages.ts stays free of imports.
const notificationsScreen = read('src/screens/NotificationsScreen.tsx');
assert.match(notificationsScreen, /import \{ getCommentCheerAction \} from '\.\.\/\.\.\/supabase\/functions\/_shared\/commentCheerCopy';/);
assert.match(notificationsScreen, /\{item\.type === 'comment_cheer' \? ` \$\{getCommentCheerAction\(item\.metadata\)\}` : getNotificationMessage\(item\)\}/);
assert.match(notificationsScreen, /\| 'comment_cheer';\ntype InviteStatus/);
assert.match(notificationsScreen, /item\.type === 'cheer' \|\| item\.type === 'comment_cheer'\) return <Beer/);
assert.match(notificationsScreen, /item\.type === 'mention' \|\| item\.type === 'comment_cheer' \|\| opensBuddyPost/);
console.log('ok  one push per comment, shared words, and Notifications opens the post');

// 6. The app calls the two functions with the names the database uses, rolls
// a failed tap back, and the button says what it does.
const api = read('src/lib/commentCheersApi.ts');
assert.match(api, /supabase\.rpc\('get_comment_cheers', \{ comment_kind: kind, comment_ids: commentIds \}\)/);
assert.match(api, /supabase\.rpc\('toggle_comment_cheer', \{ comment_kind: kind, target_comment_id: commentId \}\)/);
const hook = read('src/lib/useCommentCheers.ts');
assert.match(hook, /setCheers\(\(current\) => applyCommentCheerToggle\(current, commentId\)\);[\s\S]*catch[\s\S]*setCheers\(\(current\) => applyCommentCheerToggle\(current, commentId\)\);[\s\S]*showAlert\('Could not update cheers'/);
const button = read('src/components/CommentCheersButton.tsx');
assert.match(button, /accessibilityLabel=\{getCommentCheerLabel\(authorName, state\)\}/);
assert.match(button, /aria-pressed=\{state\.cheered\}/);
assert.match(button, /minHeight: 44/);
console.log('ok  the API names, the rollback and the button wiring');

// 7. Both full comment lists show the button: the post page and the feed's
// comment sheet. The feed cards' two-comment previews do not.
const postDetail = read('src/screens/PostDetailScreen.tsx');
assert.match(postDetail, /useCommentCheers\(\s*crawl \? 'pub_crawl' : 'session',/);
assert.match(postDetail, /<CommentCheersButton\s+state=\{getCommentCheers\(item\.id\)\}\s+isOwn=\{userId === currentUserId\}/);
assert.match(postDetail, /extraData=\{getCommentCheers\}/);
const feed = read('src/screens/FeedScreen.tsx');
assert.match(feed, /useCommentCheers\(\s*commentingSession && isPubCrawlPost\(commentingSession\) \? 'pub_crawl' : 'session',/);
assert.match(feed, /<CommentCheersButton\s+state=\{getCommentCheers\(item\.id\)\}\s+isOwn=\{item\.user_id === currentUserId\}/);
assert.equal((feed.match(/<CommentCheersButton/g) || []).length, 1, 'only the comment sheet, not the card previews');
console.log('ok  the post page and the feed comment sheet show cheer buttons');

console.log('\ncomment cheers checks passed');
