import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';

import { useReducedMotion } from '../lib/useReducedMotion';
import { colors } from '../theme/colors';

type PulseDotProps = {
  color?: string;
  size?: number;
};

// A small "live" dot with a slow ring pulse. Still when the person asks for
// less motion.
export const PulseDot = ({ color = colors.danger, size = 8 }: PulseDotProps) => {
  const pulse = useRef(new Animated.Value(0)).current;
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    pulse.setValue(0);
    if (reduceMotion) return undefined;
    const loop = Animated.loop(
      Animated.timing(pulse, {
        toValue: 1,
        duration: 1600,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      })
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, reduceMotion]);

  const ringScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 2.4] });
  const ringOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] });
  const dot = { width: size, height: size, borderRadius: size / 2, backgroundColor: color };

  return (
    <View style={[styles.wrap, { width: size + 2, height: size + 2 }]} importantForAccessibility="no-hide-descendants">
      {reduceMotion ? null : (
        <Animated.View
          pointerEvents="none"
          style={[styles.ring, dot, { opacity: ringOpacity, transform: [{ scale: ringScale }] }]}
        />
      )}
      <View style={dot} />
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  ring: {
    position: 'absolute',
  },
});
