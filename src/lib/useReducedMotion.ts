import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

// True when the person has asked their device (or browser, via
// prefers-reduced-motion) for less motion. Decorative animation stops then;
// state changes still happen, just without the movement.
export const useReducedMotion = () => {
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (active) setReduceMotion(Boolean(enabled));
      })
      .catch(() => {});
    const subscription = AccessibilityInfo.addEventListener?.('reduceMotionChanged', setReduceMotion);
    return () => {
      active = false;
      subscription?.remove?.();
    };
  }, []);

  return reduceMotion;
};
