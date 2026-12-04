// The cheers for one open comment list: loaded whenever its comments change,
// and toggled at once on a tap, rolled back with a dialog if the save fails.
import { useCallback, useEffect, useRef, useState } from 'react';

import {
  applyCommentCheerToggle,
  CommentCheersMap,
  CommentCheerState,
  CommentKind,
  getCommentCheerState,
  setCommentCheerResult,
} from './commentCheers';
import { fetchCommentCheers, toggleCommentCheer } from './commentCheersApi';
import { showAlert } from './dialogs';
import { hapticLight } from './haptics';

const NO_CHEERS: CommentCheersMap = new Map();

export const useCommentCheers = (kind: CommentKind, commentIds: string[]) => {
  const [cheers, setCheers] = useState<CommentCheersMap>(NO_CHEERS);
  // Comments with a save in flight; more taps on them wait for it.
  const pending = useRef(new Set<string>());
  const idsKey = commentIds.join(',');

  useEffect(() => {
    if (!idsKey) {
      setCheers(NO_CHEERS);
      return undefined;
    }
    let cancelled = false;
    fetchCommentCheers(kind, idsKey.split(',')).then((next) => {
      if (!cancelled) setCheers(next);
    });
    return () => {
      cancelled = true;
    };
  }, [idsKey, kind]);

  const toggle = useCallback(async (commentId: string) => {
    if (pending.current.has(commentId)) return;
    pending.current.add(commentId);
    setCheers((current) => applyCommentCheerToggle(current, commentId));
    hapticLight();
    try {
      const result = await toggleCommentCheer(kind, commentId);
      setCheers((current) => setCommentCheerResult(current, commentId, result));
    } catch (error) {
      setCheers((current) => applyCommentCheerToggle(current, commentId));
      showAlert('Could not update cheers', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      pending.current.delete(commentId);
    }
  }, [kind]);

  const getCheers = useCallback(
    (commentId: string): CommentCheerState => getCommentCheerState(cheers, commentId),
    [cheers]
  );

  return { getCheers, toggle };
};
