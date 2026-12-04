// The Supabase calls for cheers on comments. Changes go through
// toggle_comment_cheer, which checks the rules, creates or removes the
// notification and words its errors for people, so those are shown as they are.
import {
  CommentCheerResult,
  CommentCheerRow,
  CommentCheersMap,
  CommentKind,
  mapCommentCheerResult,
  mapCommentCheerRows,
} from './commentCheers';
import { supabase } from './supabase';
import { withTimeout } from './timeouts';

const COMMENT_CHEERS_TIMEOUT_MS = 10000;

const toMessage = (error: unknown, fallback: string) => {
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === 'string' && message.trim() ? message : fallback;
};

// Empty when the counts cannot be loaded (offline, or the migration is not
// deployed yet). The buttons then read "Cheers" until the next load.
export const fetchCommentCheers = async (kind: CommentKind, commentIds: string[]): Promise<CommentCheersMap> => {
  if (commentIds.length === 0) return new Map();
  try {
    const { data, error } = await withTimeout(
      supabase.rpc('get_comment_cheers', { comment_kind: kind, comment_ids: commentIds }),
      COMMENT_CHEERS_TIMEOUT_MS,
      'Comment cheers are taking too long.'
    );
    if (error) throw error;
    return mapCommentCheerRows(data as CommentCheerRow[] | null);
  } catch (error) {
    console.warn('Could not load comment cheers:', toMessage(error, 'unknown error'));
    return new Map();
  }
};

export const toggleCommentCheer = async (kind: CommentKind, commentId: string): Promise<CommentCheerResult> => {
  const { data, error } = await withTimeout(
    supabase.rpc('toggle_comment_cheer', { comment_kind: kind, target_comment_id: commentId }),
    COMMENT_CHEERS_TIMEOUT_MS,
    'Beerva is taking too long. Try again.'
  );
  if (error) throw new Error(toMessage(error, 'Please try again.'));
  return mapCommentCheerResult(data);
};
