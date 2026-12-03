import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { CalendarCheck, ChevronRight, Flame, PartyPopper, Trophy, X } from 'lucide-react-native';

import { colors } from '../theme/colors';
import { radius } from '../theme/layout';
import { fontFamily, typography } from '../theme/typography';

export type HomeContextCardKind = 'wrapped' | 'recap' | 'streak' | 'challenge';

type HomeContextCardProps = {
  kind: HomeContextCardKind;
  title: string;
  body: string;
  accessibilityLabel: string;
  onPress: () => void;
  onDismiss?: () => void;
};

const ICONS = {
  wrapped: PartyPopper,
  recap: CalendarCheck,
  streak: Flame,
  challenge: Trophy,
};

// The single card above the feed: your Wrapped, your week, a streak at risk,
// or the challenge you're in. Home shows at most one, picked by pickHomeContextCard.
export const HomeContextCard = ({ kind, title, body, accessibilityLabel, onPress, onDismiss }: HomeContextCardProps) => {
  const Icon = ICONS[kind];

  return (
    <View style={styles.card}>
      <TouchableOpacity
        style={styles.main}
        onPress={onPress}
        activeOpacity={0.78}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
      >
        <View style={styles.iconBadge}>
          <Icon color={colors.primary} size={18} />
        </View>
        <View style={styles.copy}>
          <Text style={styles.title} numberOfLines={1}>{title}</Text>
          <Text style={styles.body} numberOfLines={2}>{body}</Text>
        </View>
        {onDismiss ? null : <ChevronRight color={colors.textMuted} size={18} />}
      </TouchableOpacity>
      {onDismiss ? (
        <TouchableOpacity
          style={styles.dismiss}
          onPress={onDismiss}
          activeOpacity={0.72}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel={`Hide ${title.toLowerCase()}`}
        >
          <X color={colors.textMuted} size={16} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.xl,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  main: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingLeft: 14,
    paddingRight: 12,
  },
  iconBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  copy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  title: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
    fontWeight: '600',
    lineHeight: 21,
  },
  body: {
    ...typography.caption,
    fontSize: 13,
    lineHeight: 18,
  },
  dismiss: {
    width: 44,
    height: 44,
    marginRight: 8,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
