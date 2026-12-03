import React, { forwardRef } from 'react';
import { PixelRatio, Platform, StyleSheet, View } from 'react-native';

import type { Wrapped } from '../../lib/wrapped';
import { SHARE_IMAGE } from '../../lib/wrappedShareImage';
import { CardShell, PushDown } from './CardShell';
import { ShareCardContent } from './cards';
import { WrappedCardProvider } from './WrappedCardContext';
import { Small } from './WrappedText';

type SharePosterProps = {
  wrapped: Wrapped;
  // Called once the personality picture has loaded: safe to capture.
  onReady: () => void;
};

// The share card as the image people post: 1080 px wide in device pixels, no
// player controls, no share button. Drawn behind the player while sharing.
export const SharePoster = forwardRef<View, SharePosterProps>(({ wrapped, onReady }, ref) => {
  const width = Platform.OS === 'web' ? SHARE_IMAGE.width : SHARE_IMAGE.width / PixelRatio.get();
  const height = (width * SHARE_IMAGE.height) / SHARE_IMAGE.width;
  return (
    <View ref={ref} collapsable={false} pointerEvents="none" style={[styles.poster, { width, height }]}>
      <WrappedCardProvider width={width} reduceMotion>
        <CardShell kind="share" topInset={0}>
          <ShareCardContent wrapped={wrapped} onImageLoad={onReady} />
          <PushDown>
            <Small>Beerva Wrapped 2026</Small>
          </PushDown>
        </CardShell>
      </WrappedCardProvider>
    </View>
  );
});

SharePoster.displayName = 'SharePoster';

const styles = StyleSheet.create({
  poster: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
});
