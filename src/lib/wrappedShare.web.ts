import type { RefObject } from 'react';
import type { View } from 'react-native';
import html2canvas from 'html2canvas';

import { SHARE_FILE_NAME, SHARE_IMAGE, WrappedShareResult } from './wrappedShareImage';

const toPngBlob = (canvas: HTMLCanvasElement) => new Promise<Blob>((resolve, reject) => {
  canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The image could not be made.'))), 'image/png');
});

// Web: draws the poster (a DOM node in react-native-web) into a 1080 x 1920
// PNG, then opens the share sheet with the file where the browser has one
// (phones), otherwise downloads it.
export const shareWrappedImage = async (poster: RefObject<View | null>): Promise<WrappedShareResult> => {
  const element = poster.current as unknown as HTMLElement | null;
  if (!element) throw new Error('The share card is not on screen.');

  let canvas = await html2canvas(element, { backgroundColor: null, scale: 1, useCORS: true, logging: false });
  if (canvas.width !== SHARE_IMAGE.width || canvas.height !== SHARE_IMAGE.height) {
    const sized = document.createElement('canvas');
    sized.width = SHARE_IMAGE.width;
    sized.height = SHARE_IMAGE.height;
    sized.getContext('2d')?.drawImage(canvas, 0, 0, sized.width, sized.height);
    canvas = sized;
  }
  const blob = await toPngBlob(canvas);
  const file = new File([blob], SHARE_FILE_NAME, { type: 'image/png' });

  const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
  if (typeof nav.share === 'function' && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: 'My 2026 on Beerva' });
      return 'shared';
    } catch (error) {
      if ((error as Error)?.name === 'AbortError') return 'cancelled';
      throw error;
    }
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = SHARE_FILE_NAME;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'downloaded';
};
