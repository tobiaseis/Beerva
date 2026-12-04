import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { fontFamily } from '../../theme/typography';

// A crimped bottle-cap outline in a 100 x 100 box: 21 teeth around a circle.
export const buildCapPath = (teeth = 21, steps = 252) => {
  const points: string[] = [];
  for (let step = 0; step < steps; step += 1) {
    const angle = (step / steps) * Math.PI * 2;
    const radius = 46 + 2.6 * Math.cos(angle * teeth);
    points.push(`${(50 + radius * Math.sin(angle)).toFixed(1)} ${(50 - radius * Math.cos(angle)).toFixed(1)}`);
  }
  return `M${points.join('L')}Z`;
};

const CAP_PATH = buildCapPath();

type BottleCapProps = {
  label: string;
  // A unit under a number ("litres" under "63.8"), in smaller type.
  sub?: string;
  size: number;
  ground: string;
  ink: string;
  rotate?: number;
};

// The label's size: 19% of the cap, smaller when its longest word would not
// fit across the inner ring (allowing 0.62 em per letter, wider than Big
// Shoulders' widest).
export const getCapFontSize = (label: string, size: number) => {
  const longest = Math.max(1, ...label.split(/\s+/).map((word) => word.length));
  return Math.max(11, Math.min(size * 0.19, (size * 0.66) / (longest * 0.62)));
};

// A sticker badge: one or two words, or a number, on a tilted bottle cap.
export const BottleCap = ({ label, sub, size, ground, ink, rotate = 8 }: BottleCapProps) => {
  const fontSize = getCapFontSize(label, size);
  const subSize = Math.max(11, fontSize * 0.6);
  return (
    <View style={[styles.cap, { width: size, height: size, transform: [{ rotate: `${rotate}deg` }] }]}>
      <Svg width={size} height={size} viewBox="0 0 100 100" style={StyleSheet.absoluteFill}>
        <Path d={CAP_PATH} fill={ground} />
        <Circle cx={50} cy={50} r={39} fill="none" stroke={ink} strokeOpacity={0.35} strokeWidth={1.4} />
      </Svg>
      <Text
        style={[styles.label, { color: ink, fontSize, lineHeight: fontSize * 1.02, paddingHorizontal: size * 0.15 }]}
        numberOfLines={2}
      >
        {label}
      </Text>
      {sub ? (
        <Text style={[styles.label, { color: ink, fontSize: subSize, lineHeight: subSize * 1.1 }]} numberOfLines={1}>
          {sub}
        </Text>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  cap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontFamily: fontFamily.displayBlack,
    fontWeight: '400',
    textAlign: 'center',
  },
});
