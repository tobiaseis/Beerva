import type { RefObject } from 'react';
import type { View } from 'react-native';
import * as Sharing from 'expo-sharing';
import { captureRef } from 'react-native-view-shot';

import { SHARE_IMAGE, WrappedShareResult } from './wrappedShareImage';

// Android: captures the poster view as a 1080 x 1920 PNG and opens the share
// sheet. The web build uses wrappedShare.web.ts instead.
export const shareWrappedImage = async (poster: RefObject<View | null>): Promise<WrappedShareResult> => {
  const uri = await captureRef(poster, { format: 'png', quality: 1, result: 'tmpfile', ...SHARE_IMAGE });
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device.');
  await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: 'Share your Wrapped', UTI: 'public.png' });
  return 'shared';
};
