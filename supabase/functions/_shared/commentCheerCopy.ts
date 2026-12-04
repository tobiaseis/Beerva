// Words for a cheer on a comment, shared by the push sender (send-push) and
// the app's Notifications list. toggle_comment_cheer cuts the excerpt when it
// creates the notification, so it is shown here as it is.

export type CommentCheerMetadata = {
  comment_excerpt?: string | null;
};

export const COMMENT_CHEER_TITLE = 'Cheers on your comment';

// 'cheered your comment: "Skål til alle…"', or 'cheered your comment.'
// without an excerpt. Notifications shows it after the person's name.
export const getCommentCheerAction = (metadata?: CommentCheerMetadata | null) => {
  const excerpt = typeof metadata?.comment_excerpt === 'string' ? metadata.comment_excerpt.trim() : '';
  return excerpt ? `cheered your comment: "${excerpt}"` : 'cheered your comment.';
};

export const buildCommentCheerCopy = (actorName: string, metadata?: CommentCheerMetadata | null) => ({
  title: COMMENT_CHEER_TITLE,
  body: `${actorName} ${getCommentCheerAction(metadata)}`,
});
