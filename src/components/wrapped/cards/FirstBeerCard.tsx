import React from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';

import { getFirstBeerLine, getFirstBeerTimes, roundToFive, roundToHour } from '../../../lib/wrapped';
import { CardShell, PushDown, WrappedCardProps } from '../CardShell';
import { Enter, useEntrance } from '../motion';
import { useWrappedCard } from '../WrappedCardContext';
import { Body, Giant, Lead } from '../WrappedText';
import { fitGiant, wrappedColors } from '../wrappedTheme';

const ARC_RADIUS = 74;
const ARC_LENGTH = 2 * Math.PI * ARC_RADIUS;

// Minutes after 06:00 to an angle on a 12-hour face, 0 at twelve o'clock.
const hourAngle = (minutesAfterSix: number) => ((((minutesAfterSix + 360) / 60) % 12) * 30 + 360) % 360;
const minuteAngle = (minutesAfterSix: number) => ((minutesAfterSix % 60) + 60) % 60 * 6;

const Hand = ({ size, length, thickness, from, to, delay }: {
  size: number;
  length: number;
  thickness: number;
  from: number;
  to: number;
  delay: number;
}) => {
  const spin = useEntrance(delay, 1100);
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: [`${from}deg`, `${to}deg`] });
  return (
    <Animated.View
      style={[
        styles.hand,
        {
          left: size / 2 - thickness / 2,
          top: size / 2 - length,
          width: thickness,
          height: length,
          borderRadius: thickness / 2,
          transform: [{ rotate }],
        },
      ]}
    />
  );
};

// Card 10. The usual first-drink time on a clock, with the middle half of
// nights as an arc.
export const FirstBeerCard = ({ wrapped }: WrappedCardProps) => {
  const { width, sizes } = useWrappedCard();
  const firstBeer = wrapped.firstBeer;
  if (!firstBeer) return null;
  const times = getFirstBeerTimes(firstBeer);
  const usual = roundToFive(firstBeer.medianMinutes);
  const arcStart = hourAngle(roundToHour(firstBeer.p25Minutes));
  const arcSweep = Math.min(360, Math.max(6, (roundToHour(firstBeer.p75Minutes) - roundToHour(firstBeer.p25Minutes)) / 2));
  const size = width * 0.56;
  const scale = size / 200;
  const hourTo = hourAngle(usual);
  const minuteTo = minuteAngle(usual);
  return (
    <CardShell kind="firstBeer">
      <Enter>
        <Lead>Your first beer usually lands at</Lead>
      </Enter>
      <Enter motion="pop" delay={120}>
        <Giant style={{ fontSize: fitGiant(sizes, times.usual) }}>{times.usual}</Giant>
      </Enter>
      <View style={[styles.clock, { width: size, height: size }]} accessibilityRole="image" accessibilityLabel={`Clock showing ${times.usual}, with ${times.from} to ${times.to} highlighted`}>
        <Svg width={size} height={size} viewBox="0 0 200 200">
          <Circle cx={100} cy={100} r={92} fill="none" stroke={wrappedColors.foam} strokeOpacity={0.35} strokeWidth={3} />
          <Circle
            cx={100}
            cy={100}
            r={ARC_RADIUS}
            fill="none"
            stroke={wrappedColors.lager}
            strokeWidth={22}
            strokeDasharray={`${(ARC_LENGTH * arcSweep) / 360} ${ARC_LENGTH}`}
            rotation={arcStart - 90}
            originX={100}
            originY={100}
          />
          {Array.from({ length: 12 }, (_, hour) => (
            <Line
              key={hour}
              x1={100}
              y1={10}
              x2={100}
              y2={hour % 3 === 0 ? 20 : 17}
              stroke={wrappedColors.foam}
              strokeWidth={3}
              strokeLinecap="round"
              rotation={hour * 30}
              originX={100}
              originY={100}
            />
          ))}
          <Circle cx={100} cy={100} r={7} fill={wrappedColors.lager} />
        </Svg>
        <Hand size={size} length={46 * scale} thickness={8 * scale} from={hourTo - 90} to={hourTo} delay={400} />
        <Hand size={size} length={70 * scale} thickness={4.5 * scale} from={minuteTo - 1080} to={minuteTo} delay={400} />
      </View>
      <PushDown>
        <Enter delay={1500}>
          <Body>{getFirstBeerLine(firstBeer)}</Body>
        </Enter>
      </PushDown>
    </CardShell>
  );
};

const styles = StyleSheet.create({
  clock: {
    alignSelf: 'center',
  },
  hand: {
    position: 'absolute',
    backgroundColor: wrappedColors.foam,
    transformOrigin: 'bottom',
  },
});
