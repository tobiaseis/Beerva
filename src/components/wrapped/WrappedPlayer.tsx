import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, View } from 'react-native';
import { Pause, Play, X } from 'lucide-react-native';

import { getWrappedCards, Wrapped, WrappedCardKind } from '../../lib/wrapped';
import { CARD_COMPONENTS, IntroCard } from './cards';
import { USE_NATIVE_DRIVER } from './motion';
import { WrappedCardProvider } from './WrappedCardContext';
import { CARD_GROUNDS, getCardSizes, wrappedColors } from './wrappedTheme';

// Each card stays 7 seconds unless the person taps on.
export const CARD_MS = 7000;
const HOLD_MS = 250;

// A round button for the player's top row, in the current card's text colour.
export const PlayerButton = ({ label, color, onPress, children }: {
  label: string;
  color: string;
  onPress: () => void;
  children: React.ReactNode;
}) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={label}
    onPress={onPress}
    hitSlop={4}
    style={({ pressed }) => [styles.button, { borderColor: color, opacity: pressed ? 0.6 : 1 }]}
  >
    {children}
  </Pressable>
);

const ProgressBar = ({ state, progress, color }: {
  state: 'done' | 'current' | 'todo';
  progress: Animated.Value;
  color: string;
}) => (
  <View style={styles.track}>
    <View style={[styles.rail, { backgroundColor: color }]} />
    {state === 'todo' ? null : (
      <Animated.View
        style={[
          styles.fill,
          { backgroundColor: color, transform: [{ scaleX: state === 'done' ? 1 : progress }] },
        ]}
      />
    )}
  </View>
);

type WrappedPlayerProps = {
  // Null while the year loads: the intro card waits with "Pouring your year".
  wrapped: Wrapped | null;
  width: number;
  height: number;
  reduceMotion: boolean;
  onClose: () => void;
  // Extra buttons laid over the bottom of a card (Plan 3's share button).
  renderCardActions?: (kind: WrappedCardKind) => React.ReactNode;
};

// The story player: progress bars, tap left to go back and right to go on,
// hold to pause, a pause button and a close button. Under reduced motion the
// cards wait for a tap.
export const WrappedPlayer = ({ wrapped, width, height, reduceMotion, onClose, renderCardActions }: WrappedPlayerProps) => {
  const cards = useMemo<WrappedCardKind[]>(() => (wrapped ? getWrappedCards(wrapped) : ['intro']), [wrapped]);
  const [index, setIndex] = useState(0);
  const [restart, setRestart] = useState(0);
  const [paused, setPaused] = useState(false);
  const [held, setHeld] = useState(false);
  const progress = useRef(new Animated.Value(0)).current;
  const elapsed = useRef(0);

  const current = Math.min(index, cards.length - 1);
  const kind = cards[current];
  const isLast = current === cards.length - 1;
  const autoAdvance = Boolean(wrapped) && !reduceMotion;
  const running = autoAdvance && !paused && !held;
  const ink = wrappedColors[CARD_GROUNDS[kind].ink];
  const sizes = getCardSizes(width);

  const goNext = useCallback(() => {
    setIndex((value) => Math.min(value + 1, cards.length - 1));
  }, [cards.length]);

  const goBack = useCallback(() => {
    if (current === 0) setRestart((value) => value + 1);
    else setIndex(current - 1);
  }, [current]);

  const goNextRef = useRef(goNext);
  goNextRef.current = goNext;

  // A new card (or the first card again) starts with an empty bar. Without
  // auto-advance the current bar is shown full.
  useEffect(() => {
    elapsed.current = 0;
    progress.setValue(autoAdvance ? 0 : 1);
  }, [autoAdvance, current, progress, restart]);

  // Runs the current card's bar; pausing keeps the time already spent.
  useEffect(() => {
    if (!running) return undefined;
    const startedAt = Date.now();
    const from = elapsed.current;
    progress.setValue(from / CARD_MS);
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: Math.max(0, CARD_MS - from),
      easing: Easing.linear,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    animation.start(({ finished }) => {
      if (finished) goNextRef.current();
    });
    return () => {
      animation.stop();
      elapsed.current = Math.min(CARD_MS, from + Date.now() - startedAt);
      progress.setValue(elapsed.current / CARD_MS);
    };
  }, [current, progress, restart, running]);

  // Web keyboard: arrows move, space pauses, Escape closes.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'ArrowRight') goNext();
      else if (event.key === 'ArrowLeft') goBack();
      else if (event.key === 'Escape') onClose();
      else if (event.key === ' ' && autoAdvance) {
        event.preventDefault();
        setPaused((value) => !value);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [autoAdvance, goBack, goNext, onClose]);

  const Card = CARD_COMPONENTS[kind];
  const actions = wrapped && renderCardActions ? renderCardActions(kind) : null;

  return (
    <WrappedCardProvider width={width} reduceMotion={reduceMotion}>
      <View style={[styles.frame, { width, height }]}>
        {wrapped ? <Card key={kind} wrapped={wrapped} /> : <IntroCard key="intro" loading />}

        <View style={styles.zones}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Previous card"
            onPress={goBack}
            onLongPress={() => setHeld(true)}
            onPressOut={() => setHeld(false)}
            delayLongPress={HOLD_MS}
            style={styles.backZone}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Next card"
            accessibilityState={{ disabled: isLast }}
            onPress={goNext}
            onLongPress={() => setHeld(true)}
            onPressOut={() => setHeld(false)}
            delayLongPress={HOLD_MS}
            style={styles.nextZone}
          />
        </View>

        <View style={styles.controls} pointerEvents="box-none">
          <View style={styles.bars} pointerEvents="none">
            {cards.map((card, cardIndex) => (
              <ProgressBar
                key={card}
                progress={progress}
                color={ink}
                state={cardIndex < current ? 'done' : cardIndex === current ? 'current' : 'todo'}
              />
            ))}
          </View>
          <View style={styles.buttons} pointerEvents="box-none">
            {autoAdvance ? (
              <PlayerButton label={paused ? 'Play' : 'Pause'} color={ink} onPress={() => setPaused((value) => !value)}>
                {paused ? <Play color={ink} size={18} fill={ink} /> : <Pause color={ink} size={18} fill={ink} />}
              </PlayerButton>
            ) : null}
            <PlayerButton label="Close Wrapped" color={ink} onPress={onClose}>
              <X color={ink} size={20} strokeWidth={2.5} />
            </PlayerButton>
          </View>
        </View>

        {actions ? (
          <View style={[styles.actions, { paddingHorizontal: sizes.pad, paddingBottom: sizes.pad * 0.6 }]} pointerEvents="box-none">
            {actions}
          </View>
        ) : null}
      </View>
    </WrappedCardProvider>
  );
};

const styles = StyleSheet.create({
  frame: {
    overflow: 'hidden',
    borderRadius: Platform.OS === 'web' ? 18 : 0,
  },
  zones: {
    ...StyleSheet.absoluteFillObject,
    flexDirection: 'row',
  },
  backZone: {
    flex: 1,
  },
  nextZone: {
    flex: 2,
  },
  controls: {
    position: 'absolute',
    top: 10,
    left: 10,
    right: 10,
    gap: 6,
  },
  bars: {
    flexDirection: 'row',
    gap: 3,
  },
  track: {
    flex: 1,
    height: 3,
    borderRadius: 2,
    overflow: 'hidden',
  },
  rail: {
    ...StyleSheet.absoluteFillObject,
    opacity: 0.3,
  },
  fill: {
    ...StyleSheet.absoluteFillObject,
    transformOrigin: 'left',
  },
  buttons: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  button: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actions: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
});
