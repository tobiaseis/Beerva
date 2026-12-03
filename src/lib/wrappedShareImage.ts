// The share image: a 9:16 story, the size Instagram and Snapchat expect.
// Shared by the Android and web share code and the poster.
export const SHARE_IMAGE = { width: 1080, height: 1920 } as const;
export const SHARE_FILE_NAME = 'beerva-wrapped-2026.png';

export type WrappedShareResult = 'shared' | 'downloaded' | 'cancelled';
