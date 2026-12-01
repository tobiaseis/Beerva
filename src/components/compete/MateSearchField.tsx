import React, { useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Search, X } from 'lucide-react-native';

import { CachedImage } from '../CachedImage';
import { rankMateSuggestions, SearchableMate } from '../../lib/mateSearch';
import { colors } from '../../theme/colors';
import { radius } from '../../theme/layout';
import { fontFamily, typography } from '../../theme/typography';

type MateSearchFieldProps = {
  mates: SearchableMate[];
  selectedIds: string[];
  onAdd: (mateId: string) => void;
  onRemove: (mateId: string) => void;
  outNowIds?: Set<string>;
  recentIds?: string[];
  full?: boolean;
  autoFocus?: boolean;
};

const nameOf = (mate: SearchableMate) => mate.username || 'Beer Lover';

// Picked mates as chips, one search bar, and suggestions right under it:
// smart picks before you type, matches as you type. Enter adds the first.
export const MateSearchField = ({
  mates,
  selectedIds,
  onAdd,
  onRemove,
  outNowIds,
  recentIds,
  full = false,
  autoFocus = false,
}: MateSearchFieldProps) => {
  const [query, setQuery] = useState('');
  const inputRef = useRef<TextInput>(null);
  const byId = useMemo(() => new Map(mates.map((mate) => [mate.id, mate])), [mates]);
  const selectedMates = selectedIds
    .map((id) => byId.get(id))
    .filter((mate): mate is SearchableMate => Boolean(mate));
  const suggestions = full
    ? []
    : rankMateSuggestions({ mates, query, excludeIds: new Set(selectedIds), outNowIds, recentIds });
  const typed = query.trim();

  const add = (mateId: string) => {
    onAdd(mateId);
    setQuery('');
    inputRef.current?.focus();
  };

  return (
    <View style={styles.container}>
      {selectedMates.length > 0 ? (
        <View style={styles.chips}>
          {selectedMates.map((mate) => (
            <Pressable
              key={mate.id}
              style={({ pressed }) => [styles.chip, pressed ? styles.pressed : null]}
              onPress={() => onRemove(mate.id)}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${nameOf(mate)}`}
            >
              <CachedImage
                uri={mate.avatarUrl}
                fallbackUri={`https://i.pravatar.cc/150?u=${mate.id}`}
                style={styles.chipAvatar}
                recyclingKey={`mate-chip-${mate.id}-${mate.avatarUrl || 'fallback'}`}
                accessibilityLabel={`${nameOf(mate)}'s avatar`}
              />
              <Text style={styles.chipName} numberOfLines={1}>{nameOf(mate)}</Text>
              <X color={colors.textMuted} size={16} />
            </Pressable>
          ))}
        </View>
      ) : null}

      <View style={[styles.searchBox, full ? styles.searchBoxDisabled : null]}>
        <Search color={colors.textMuted} size={18} />
        <TextInput
          ref={inputRef}
          value={query}
          onChangeText={setQuery}
          editable={!full}
          autoFocus={autoFocus}
          placeholder="Search your mates"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="done"
          blurOnSubmit={false}
          onSubmitEditing={() => {
            if (suggestions[0]) add(suggestions[0].mate.id);
          }}
          style={styles.input}
          accessibilityLabel="Search your mates"
        />
      </View>

      {full ? (
        <Text style={styles.hint} accessibilityLiveRegion="polite">Challenges hold up to 10 people.</Text>
      ) : suggestions.length > 0 ? (
        <View style={styles.suggestions}>
          {suggestions.map(({ mate, outNow }) => (
            <Pressable
              key={mate.id}
              style={({ pressed }) => [styles.suggestion, pressed ? styles.pressed : null]}
              onPress={() => add(mate.id)}
              accessibilityRole="button"
              accessibilityLabel={`Add ${nameOf(mate)}${outNow ? ', out now' : ''}`}
            >
              <CachedImage
                uri={mate.avatarUrl}
                fallbackUri={`https://i.pravatar.cc/150?u=${mate.id}`}
                style={styles.suggestionAvatar}
                recyclingKey={`mate-suggestion-${mate.id}-${mate.avatarUrl || 'fallback'}`}
                accessibilityLabel={`${nameOf(mate)}'s avatar`}
              />
              <Text style={styles.suggestionName} numberOfLines={1}>{nameOf(mate)}</Text>
              {outNow ? <Text style={styles.outNow}>Out now</Text> : null}
            </Pressable>
          ))}
        </View>
      ) : typed ? (
        <Text style={styles.hint} accessibilityLiveRegion="polite">
          No mate called "{typed}". You can only challenge mates who follow you back.
        </Text>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    gap: 10,
  },
  pressed: {
    opacity: 0.86,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 6,
    paddingRight: 12,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    backgroundColor: colors.primarySoft,
    maxWidth: '100%',
  },
  chipAvatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
  },
  chipName: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
    flexShrink: 1,
  },
  searchBox: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    backgroundColor: colors.surface,
  },
  searchBoxDisabled: {
    opacity: 0.5,
  },
  input: {
    flex: 1,
    minHeight: 44,
    color: colors.text,
    fontSize: 16,
  },
  suggestions: {
    borderRadius: radius.lg,
    backgroundColor: colors.card,
    paddingVertical: 4,
  },
  suggestion: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
  },
  suggestionAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
  },
  suggestionName: {
    ...typography.body,
    flex: 1,
  },
  outNow: {
    ...typography.caption,
    fontFamily: fontFamily.bodySemiBold,
    color: colors.danger,
  },
  hint: {
    ...typography.caption,
  },
});
