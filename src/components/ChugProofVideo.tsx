import React, { useImperativeHandle, useRef } from 'react';
import { Platform } from 'react-native';

import { CHUG_MANUAL_PLAYBACK_RATE, getVideoPlaybackTimestampMs } from '../lib/chugManualTiming';
import { resolveVideoDurationMs } from '../lib/chugMediaPipe';

export type ChugProofVideoHandle = {
  getCurrentTimeMs: () => number | null;
  seekTo: (timeMs: number) => void;
};

type ChugProofVideoProps = {
  uri: string;
  onDurationMs?: (durationMs: number) => void;
  onTimeMs?: (timeMs: number) => void;
};

// Safari shows a black box until it has decoded a frame. Asking for a time
// just after zero makes it load and paint the first frame without playing.
export const getChugProofVideoSource = (uri: string) => (uri.includes('#') ? uri : `${uri}#t=0.001`);

// The proof video never starts by itself: browsers block unmuted autoplay,
// and the verifier should choose when to watch.
export const ChugProofVideo = React.forwardRef<ChugProofVideoHandle, ChugProofVideoProps>(
  ({ uri, onDurationMs, onTimeMs }, ref) => {
    const videoRef = useRef<HTMLVideoElement | null>(null);

    useImperativeHandle(ref, () => ({
      getCurrentTimeMs: () => getVideoPlaybackTimestampMs(videoRef.current?.currentTime),
      seekTo: (timeMs: number) => {
        const video = videoRef.current;
        if (!video) return;
        video.pause();
        video.currentTime = Math.max(0, timeMs) / 1000;
      },
    }), []);

    const handleLoadedMetadata = async () => {
      const video = videoRef.current;
      if (!video) return;
      video.defaultPlaybackRate = CHUG_MANUAL_PLAYBACK_RATE;
      video.playbackRate = CHUG_MANUAL_PLAYBACK_RATE;
      // Recordings made in the browser often report an Infinity duration
      // until the player has seen their end.
      const lengthUnknown = !Number.isFinite(video.duration);
      const durationMs = await resolveVideoDurationMs(video);
      if (lengthUnknown) video.currentTime = 0;
      if (durationMs > 0) onDurationMs?.(durationMs);
    };

    const handleTimeUpdate = () => {
      const timeMs = getVideoPlaybackTimestampMs(videoRef.current?.currentTime);
      if (timeMs !== null) onTimeMs?.(timeMs);
    };

    if (Platform.OS !== 'web') return null;
    return React.createElement('video', {
      ref: videoRef,
      src: getChugProofVideoSource(uri),
      controls: true,
      playsInline: true,
      preload: 'auto',
      onLoadedMetadata: handleLoadedMetadata,
      onTimeUpdate: handleTimeUpdate,
      onSeeked: handleTimeUpdate,
      style: {
        width: '100%',
        maxHeight: 360,
        borderRadius: 8,
        backgroundColor: '#000',
      },
    });
  }
);

ChugProofVideo.displayName = 'ChugProofVideo';
