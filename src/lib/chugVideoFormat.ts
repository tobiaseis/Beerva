// Pure helpers for chug proof video files. No React Native imports, so the
// tests can load this file directly.

// The chug_videos bucket rejects anything bigger (migration 20260604120000).
export const CHUG_VIDEO_MAX_BYTES = 50 * 1024 * 1024;

// 'video/webm;codecs=vp9' -> 'video/webm'. Storage checks the bucket's allowed
// types against the whole string, so codec parameters must be dropped.
export const getBaseVideoMimeType = (type?: string | null) => (
  (type || '').split(';')[0].trim().toLowerCase()
);

export const getChugVideoExtension = (mimeType?: string | null, uri = '') => {
  const subtype = getBaseVideoMimeType(mimeType).split('/')[1];
  if (subtype) return subtype === 'quicktime' ? 'mov' : subtype;
  const fileName = uri.split('?')[0].split('/').pop() || '';
  const uriExtension = fileName.includes('.') ? fileName.split('.').pop()?.toLowerCase() : null;
  return uriExtension && uriExtension.length <= 5 ? uriExtension : 'mp4';
};

export const getChugVideoContentType = (mimeType?: string | null, uri = '') => {
  const baseType = getBaseVideoMimeType(mimeType);
  if (baseType) return baseType;
  const extension = getChugVideoExtension(null, uri);
  if (extension === 'webm') return 'video/webm';
  if (extension === 'mov') return 'video/quicktime';
  return 'video/mp4';
};

export const getChugVideoSizeError = (bytes?: number | null) => {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= CHUG_VIDEO_MAX_BYTES) return null;
  const megabytes = Math.ceil(bytes / (1024 * 1024));
  return `That video is ${megabytes} MB and the limit is 50 MB. Record a shorter clip.`;
};
