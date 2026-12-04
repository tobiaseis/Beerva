// The cheer button next to a comment's time: a beer and the count, amber once
// you have cheered. On your own comment it is only the count, and nothing at 0.
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Beer } from 'lucide-react-native';

import { CommentCheerState, formatCommentCheerCount, getCommentCheerLabel } from '../lib/commentCheers';
import { colors } from '../theme/colors';
import { typography } from '../theme/typography';

type CommentCheersButtonProps = {
  state: CommentCheerState;
  isOwn: boolean;
  authorName: string;
  onPress: () => void;
};

export const CommentCheersButton = ({ state, isOwn, authorName, onPress }: CommentCheersButtonProps) => {
  if (isOwn) {
    if (state.count === 0) return null;
    return (
      <View style={styles.ownCount} accessible accessibilityLabel={formatCommentCheerCount(state.count)}>
        <Beer color={colors.textMuted} size={14} />
        <Text style={styles.text}>{state.count}</Text>
      </View>
    );
  }

  return (
    <TouchableOpacity
      style={styles.button}
      onPress={onPress}
      activeOpacity={0.72}
      accessibilityRole="button"
      accessibilityLabel={getCommentCheerLabel(authorName, state)}
      accessibilityState={{ selected: state.cheered }}
      // react-native-web 0.21 does not turn accessibilityState into
      // aria-pressed, so the web gets it directly.
      aria-pressed={state.cheered}
    >
      <Beer color={state.cheered ? colors.primary : colors.textMuted} size={14} />
      <Text style={[styles.text, state.cheered ? styles.textActive : null]}>
        {state.count > 0 ? state.count : 'Cheers'}
      </Text>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  button: {
    minHeight: 44,
    minWidth: 44,
    // A 44 px tap area; the negative margins keep the comment as short as before.
    marginVertical: -12,
    marginRight: -8,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  ownCount: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  text: {
    ...typography.caption,
    fontWeight: '700',
  },
  textActive: {
    color: colors.primary,
  },
});
