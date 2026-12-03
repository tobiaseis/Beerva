import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, StyleProp, ViewStyle } from 'react-native';

import { useWrappedCard } from './WrappedCardContext';

// Wrapped's motion: a slight overshoot, transform and opacity only, on the
// native driver where there is one. Reduced motion shows the end state.
export const OVERSHOOT = Easing.bezier(0.34, 1.56, 0.64, 1);
export const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const ENTER_MS = 700;
const COUNT_MS = 1100;

// 0 to 1 once, after a delay. Starts at 1 under reduced motion.
export const useEntrance = (delay = 0, duration = ENTER_MS, easing = OVERSHOOT) => {
  const { reduceMotion } = useWrappedCard();
  const progress = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;

  useEffect(() => {
    if (reduceMotion) {
      progress.setValue(1);
      return undefined;
    }
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration,
      delay,
      easing,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    animation.start();
    return () => animation.stop();
  }, [delay, duration, easing, progress, reduceMotion]);

  return progress;
};

type EnterProps = {
  children: React.ReactNode;
  delay?: number;
  motion?: 'rise' | 'pop' | 'slide';
  style?: StyleProp<ViewStyle>;
};

// An element arriving: rising, popping in or sliding in, staggered by delay.
export const Enter = ({ children, delay = 0, motion = 'rise', style }: EnterProps) => {
  const progress = useEntrance(delay);
  const opacity = progress.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 1, 1], extrapolate: 'clamp' });
  const transform = motion === 'pop'
    ? [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }]
    : motion === 'slide'
      ? [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [-28, 0] }) }]
      : [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) }];

  return <Animated.View style={[style, { opacity, transform }]}>{children}</Animated.View>;
};

// One count-up per card: 0 to value over 1.1 s, easing out. Under reduced
// motion the final value shows straight away.
export const useCountUp = (value: number, delay = 150) => {
  const { reduceMotion } = useWrappedCard();
  const [shown, setShown] = useState(reduceMotion ? value : 0);

  useEffect(() => {
    if (reduceMotion) {
      setShown(value);
      return undefined;
    }
    let frame = 0;
    let startedAt: number | null = null;
    const tick = (time: number) => {
      if (startedAt === null) startedAt = time;
      const t = Math.min(1, (time - startedAt) / COUNT_MS);
      setShown(t >= 1 ? value : value * (1 - (1 - t) ** 3));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    setShown(0);
    const timeout = setTimeout(() => {
      frame = requestAnimationFrame(tick);
    }, delay);
    return () => {
      clearTimeout(timeout);
      cancelAnimationFrame(frame);
    };
  }, [delay, reduceMotion, value]);

  return shown;
};
