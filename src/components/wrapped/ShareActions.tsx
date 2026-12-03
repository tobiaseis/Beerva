import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Share2 } from 'lucide-react-native';

import { fontFamily } from '../../theme/typography';
import { wrappedColors } from './wrappedTheme';

export type ShareState = 'idle' | 'preparing' | 'error';

// The share card's button, laid over the bottom of the card by the player.
export const ShareActions = ({ state, onShare }: { state: ShareState; onShare: () => void }) => {
  const busy = state === 'preparing';
  return (
    <View style={styles.wrap}>
      {state === 'error' ? (
        <Text style={styles.error} accessibilityRole="alert">Couldn't share the image. Try again.</Text>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Share your Wrapped"
        accessibilityState={{ busy, disabled: busy }}
        disabled={busy}
        onPress={onShare}
        style={({ pressed }) => [styles.button, { opacity: pressed || busy ? 0.75 : 1 }]}
      >
        {busy ? <ActivityIndicator color={wrappedColors.ink} /> : <Share2 color={wrappedColors.ink} size={18} strokeWidth={2.4} />}
        <Text style={styles.label}>{busy ? 'Making your image' : 'Share your Wrapped'}</Text>
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    gap: 8,
  },
  button: {
    height: 48,
    borderRadius: 24,
    backgroundColor: wrappedColors.foam,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  label: {
    color: wrappedColors.ink,
    fontFamily: fontFamily.bodyBold,
    fontWeight: '700',
    fontSize: 16,
    lineHeight: 20,
  },
  error: {
    color: wrappedColors.foam,
    fontFamily: fontFamily.bodySemiBold,
    fontWeight: '600',
    fontSize: 14,
    lineHeight: 19,
    textAlign: 'center',
  },
});
