import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { colors } from '../theme/colors';
import { radius } from '../theme/layout';
import { fontFamily, typography } from '../theme/typography';

export type EmptyStateAction = {
  label: string;
  onPress: () => void;
  primary?: boolean;
};

type EmptyStateProps = {
  title: string;
  text: string;
  actions?: EmptyStateAction[];
};

// An empty screen says what's missing and offers the next step. No drawn
// illustrations: the actions are the point.
export const EmptyState = ({ title, text, actions = [] }: EmptyStateProps) => (
  <View style={styles.wrap}>
    <Text style={styles.title} accessibilityRole="header">{title}</Text>
    <Text style={styles.text}>{text}</Text>
    {actions.length > 0 ? (
      <View style={styles.actions}>
        {actions.map((action) => (
          <TouchableOpacity
            key={action.label}
            style={[styles.action, action.primary ? styles.actionPrimary : null]}
            onPress={action.onPress}
            activeOpacity={0.78}
            accessibilityRole="button"
          >
            <Text style={[styles.actionText, action.primary ? styles.actionTextPrimary : null]}>{action.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
    ) : null}
  </View>
);

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    paddingVertical: 40,
    gap: 10,
  },
  title: {
    ...typography.h2,
    textAlign: 'center',
  },
  text: {
    ...typography.bodyMuted,
    textAlign: 'center',
    maxWidth: 340,
  },
  actions: {
    marginTop: 8,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 10,
  },
  action: {
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionPrimary: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  actionText: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
  },
  actionTextPrimary: {
    color: colors.onPrimary,
  },
});
