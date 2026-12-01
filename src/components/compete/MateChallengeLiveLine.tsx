import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { ChevronRight, Swords } from 'lucide-react-native';

import { describeLiveLine, pickLiveMateChallenge } from '../../lib/mateChallenges';
import { fetchMateChallenges } from '../../lib/mateChallengesApi';
import { colors } from '../../theme/colors';
import { radius } from '../../theme/layout';
import { fontFamily, typography } from '../../theme/typography';

const REFRESH_MS = 60000;

// During a night out: "Tonight: 2nd, about half a pint behind mads". Reloads
// when you add a drink (refreshKey changes) and every minute while Log is
// open. Shows nothing when you are in no running challenge.
export const MateChallengeLiveLine = ({ refreshKey }: { refreshKey?: string | number }) => {
  const navigation = useNavigation<any>();
  const [line, setLine] = useState<{ challengeId: string; text: string } | null>(null);
  const mountedRef = useRef(false);

  const load = useCallback(async () => {
    try {
      const challenges = await fetchMateChallenges();
      const live = pickLiveMateChallenge(challenges || [], new Date());
      setLine(live ? { challengeId: live.id, text: describeLiveLine(live) } : null);
    } catch (error) {
      // Keep the last line: a dropped request should not blink it away.
      console.warn('Live challenge line unavailable:', error);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
      const timer = setInterval(load, REFRESH_MS);
      return () => clearInterval(timer);
    }, [load])
  );

  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    load();
  }, [load, refreshKey]);

  if (!line) return null;

  return (
    <Pressable
      style={({ pressed }) => [styles.line, pressed ? styles.pressed : null]}
      onPress={() => navigation.navigate('MateChallenge', { challengeId: line.challengeId })}
      accessibilityRole="button"
      accessibilityLabel={`${line.text}. Open the challenge`}
    >
      <Swords color={colors.primary} size={18} />
      <Text style={styles.text} numberOfLines={2}>{line.text}</Text>
      <ChevronRight color={colors.textMuted} size={18} />
    </Pressable>
  );
};

const styles = StyleSheet.create({
  line: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.card,
  },
  pressed: {
    opacity: 0.86,
  },
  text: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
    flex: 1,
  },
});
