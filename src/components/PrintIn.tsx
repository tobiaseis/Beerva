import React, { useEffect, useRef } from 'react';
import { Animated, Easing } from 'react-native';

import { useReducedMotion } from '../lib/useReducedMotion';

type PrintInProps = {
  // Replays the animation when this changes (for example, the week shown).
  printKey: string;
  children: React.ReactNode;
};

const DURATION_MS = 240;

// A receipt "printing": slides down a little and fades in, once per key.
// Under reduced motion it simply appears.
export const PrintIn = ({ printKey, children }: PrintInProps) => {
  const progress = useRef(new Animated.Value(0)).current;
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (reduceMotion) {
      progress.setValue(1);
      return;
    }
    progress.setValue(0);
    Animated.timing(progress, {
      toValue: 1,
      duration: DURATION_MS,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [printKey, progress, reduceMotion]);

  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [-14, 0] });

  return (
    <Animated.View style={{ opacity: progress, transform: [{ translateY }] }}>
      {children}
    </Animated.View>
  );
};
