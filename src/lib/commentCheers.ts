// Cheers on comments: the state an open comment list holds, and the words the
// cheer button says. Pure, so it is tested without React or Supabase.

export type CommentKind = 'session' | 'pub_crawl';

export type CommentCheerState = {
  count: number;
  cheered: boolean;
};

export type CommentCheersMap = ReadonlyMap<string, CommentCheerState>;

export type CommentCheerRow = {
  comment_id: string | null;
  cheers_count: number | string | null;
  has_cheered: boolean | null;
};

export type CommentCheerResult = {
  cheered: boolean;
  cheersCount: number;
};

export const NO_COMMENT_CHEERS: CommentCheerState = { count: 0, cheered: false };

const toCount = (value: unknown) => {
  const count = Number(value);
  return Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
};

// get_comment_cheers leaves out comments without cheers; they read as 0.
export const mapCommentCheerRows = (rows: CommentCheerRow[] | null | undefined): CommentCheersMap => {
  const map = new Map<string, CommentCheerState>();
  (rows || []).forEach((row) => {
    if (!row?.comment_id) return;
    map.set(row.comment_id, { count: toCount(row.cheers_count), cheered: row.has_cheered === true });
  });
  return map;
};

// toggle_comment_cheer answers { cheered, cheers_count }.
export const mapCommentCheerResult = (value: unknown): CommentCheerResult => {
  const row = (value || {}) as { cheered?: unknown; cheers_count?: unknown };
  return { cheered: row.cheered === true, cheersCount: toCount(row.cheers_count) };
};

export const getCommentCheerState = (map: CommentCheersMap, commentId: string): CommentCheerState => (
  map.get(commentId) || NO_COMMENT_CHEERS
);

// The instant change when someone taps: flip "cheered" and move the count by
// one. Applying it twice gives back what was there, which is how a failed
// save is rolled back.
export const applyCommentCheerToggle = (map: CommentCheersMap, commentId: string): CommentCheersMap => {
  const current = getCommentCheerState(map, commentId);
  const next = new Map(map);
  next.set(commentId, {
    cheered: !current.cheered,
    count: Math.max(0, current.count + (current.cheered ? -1 : 1)),
  });
  return next;
};

// The server's answer wins: it counts everyone's cheers, not just ours.
export const setCommentCheerResult = (
  map: CommentCheersMap,
  commentId: string,
  result: CommentCheerResult
): CommentCheersMap => {
  const next = new Map(map);
  next.set(commentId, { cheered: result.cheered, count: result.cheersCount });
  return next;
};

export const formatCommentCheerCount = (count: number) => `${count} ${count === 1 ? 'cheer' : 'cheers'}`;

// "Cheer mads's comment, 3 cheers", or "Take back cheers on mads's comment,
// 1 cheer" once you have cheered.
export const getCommentCheerLabel = (authorName: string, state: CommentCheerState) => {
  const action = state.cheered
    ? `Take back cheers on ${authorName}'s comment`
    : `Cheer ${authorName}'s comment`;
  return state.count > 0 ? `${action}, ${formatCommentCheerCount(state.count)}` : action;
};
