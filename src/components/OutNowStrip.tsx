import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { ChevronRight } from 'lucide-react-native';

import { colors } from '../theme/colors';
import { radius, spacing } from '../theme/layout';
import { fontFamily, typography } from '../theme/typography';
import { CachedImage } from './CachedImage';
import {
  formatLiveMateCount,
  getLiveMateDisplayName,
  getLiveMatePubName,
  LiveMateSession,
} from '../lib/liveMateSessions';

type OutNowStripProps = {
  sessions: LiveMateSession[];
  onPreviewSession: (session: LiveMateSession) => void;
  onSeeAll: () => void;
};

const AVATAR_SIZE = 52;

// A quiet pulse beside "Out now". Static when the user asks for less motion.
const LiveDot = () => {
  const pulse = useRef(new Animated.Value(0)).current;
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

  return (
    <View style={styles.liveDotWrap}>
      {reduceMotion ? null : (
        <Animated.View
          pointerEvents="none"
          style={[styles.liveDotRing, { opacity: ringOpacity, transform: [{ scale: ringScale }] }]}
        />
      )}
      <View style={styles.liveDot} />
    </View>
  );
};

// Mates with a live session, at the top of Home. Tap a face for their live
// photos; "See all" opens the full list with pints and start times.
export const OutNowStrip = ({ sessions, onPreviewSession, onSeeAll }: OutNowStripProps) => {
  if (sessions.length === 0) return null;

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <LiveDot />
          <Text style={styles.title}>Out now</Text>
          <Text style={styles.count}>{formatLiveMateCount(sessions.length)}</Text>
        </View>
        <TouchableOpacity
          style={styles.seeAll}
          onPress={onSeeAll}
          activeOpacity={0.72}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel={`Open live mates, ${formatLiveMateCount(sessions.length)}`}
        >
          <Text style={styles.seeAllText}>See all</Text>
          <ChevronRight color={colors.textMuted} size={15} />
        </TouchableOpacity>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.people}
      >
        {sessions.map((session) => {
          const displayName = getLiveMateDisplayName(session);
          const pubName = getLiveMatePubName(session);
          return (
            <TouchableOpacity
              key={session.id}
              style={styles.person}
              onPress={() => onPreviewSession(session)}
              activeOpacity={0.78}
              accessibilityRole="button"
              accessibilityLabel={`${displayName} is out at ${pubName}. See their live photos`}
            >
              <View style={styles.avatarRing}>
                <CachedImage
                  uri={session.avatarUrl}
                  fallbackUri={`https://i.pravatar.cc/150?u=${session.userId}`}
                  recyclingKey={`out-now-${session.userId}-${session.avatarUrl || 'fallback'}`}
                  style={styles.avatar}
                  accessibilityLabel={`${displayName}'s avatar`}
                />
              </View>
              <Text style={styles.name} numberOfLines={1}>{displayName}</Text>
              <Text style={styles.pub} numberOfLines={1}>{pubName}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingTop: 12,
    paddingBottom: 10,
    borderRadius: radius.xl,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    gap: 10,
  },
  header: {
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    flexShrink: 1,
  },
  title: {
    ...typography.h2,
    fontSize: 22,
    lineHeight: 26,
  },
  count: {
    ...typography.caption,
    fontSize: 13,
  },
  liveDotWrap: {
    width: 10,
    height: 10,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.danger,
  },
  liveDotRing: {
    position: 'absolute',
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.danger,
  },
  seeAll: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    minHeight: 32,
  },
  seeAllText: {
    ...typography.caption,
    fontFamily: fontFamily.bodySemiBold,
    color: colors.textMuted,
  },
  people: {
    paddingHorizontal: 14,
    gap: 14,
  },
  person: {
    width: 68,
    alignItems: 'center',
  },
  avatarRing: {
    width: AVATAR_SIZE + 6,
    height: AVATAR_SIZE + 6,
    borderRadius: (AVATAR_SIZE + 6) / 2,
    borderWidth: 2,
    borderColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  avatar: {
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
    borderRadius: AVATAR_SIZE / 2,
  },
  name: {
    ...typography.tiny,
    color: colors.text,
    fontSize: 13,
    lineHeight: 17,
    maxWidth: 68,
  },
  pub: {
    ...typography.caption,
    fontSize: 12,
    lineHeight: 16,
    maxWidth: 68,
  },
});
