import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Platform, RefreshControl, Share, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Search, Send, UserCheck, UserPlus } from 'lucide-react-native';

import { CachedImage } from '../components/CachedImage';
import { showAlert } from '../lib/dialogs';
import { supabase } from '../lib/supabase';
import { colors } from '../theme/colors';
import { radius, spacing } from '../theme/layout';
import { usePwaParityInsets } from '../theme/usePwaParityInsets';
import { fontFamily, typography } from '../theme/typography';
import { SkeletonPersonRow } from '../components/Skeleton';
import { EmptyIllustration } from '../components/EmptyIllustration';
import { useFocused } from '../lib/useFocused';
import { useLiveMateSessions } from '../lib/useLiveMateSessions';
import { formatLiveStartedLabel, getLiveMateDisplayName, getLiveMatePubName, LiveMateSession } from '../lib/liveMateSessions';
import { buildInviteMessage, buildMateSections, describeSuggestion, getSiteUrl, MateProfile, MateSuggestion } from '../lib/mates';
import { fetchFollowerIds, fetchMateSuggestions, fetchProfilesByIds } from '../lib/matesApi';

type UserProfileRow = MateProfile & {
  updated_at?: string | null;
};

type FollowRow = {
  following_id: string;
};

type MatesRow =
  | { kind: 'header'; key: string; title: string }
  | { kind: 'invite'; key: string }
  | { kind: 'live'; key: string; session: LiveMateSession }
  | { kind: 'person'; key: string; profile: MateProfile; subtitle?: string; followBack?: boolean };

const useDebouncedValue = <T,>(value: T, delayMs: number) => {
  const [debouncedValue, setDebouncedValue] = useState(value);

  useEffect(() => {
    const timeout = setTimeout(() => setDebouncedValue(value), delayMs);
    return () => clearTimeout(timeout);
  }, [delayMs, value]);

  return debouncedValue;
};

// Opens the share sheet with a link to Beerva. On browsers without a share
// sheet the link is copied, and failing that shown, so it can always be sent.
const shareInvite = async () => {
  const message = buildInviteMessage(getSiteUrl(process.env.EXPO_PUBLIC_SITE_URL));
  try {
    await Share.share({ message });
    return;
  } catch (error: any) {
    // Closing the share sheet is not a failure: do nothing.
    if (error?.name === 'AbortError') return;
    console.warn('Share sheet unavailable:', error);
  }
  const clipboard = Platform.OS === 'web' && typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
  if (clipboard?.writeText) {
    try {
      await clipboard.writeText(message);
      showAlert('Invite copied', 'Paste it to your mates wherever you chat.');
      return;
    } catch (error) {
      console.warn('Clipboard unavailable:', error);
    }
  }
  showAlert('Invite your mates', message);
};

// "At Kroen for 1h 24m", or "Just got to Kroen" in the first minute.
const describeLiveMate = (session: LiveMateSession) => {
  const pub = getLiveMatePubName(session);
  const elapsed = formatLiveStartedLabel(session.startedAt);
  return elapsed === 'Just started' ? `Just got to ${pub}` : `At ${pub} for ${elapsed}`;
};

export const PeopleScreen = ({ navigation }: any) => {
  const { screenTopBarPaddingTop, tabContentPaddingBottom } = usePwaParityInsets();
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const searchFocus = useFocused();
  const [people, setPeople] = useState<UserProfileRow[]>([]);
  const [followingIds, setFollowingIds] = useState<Set<string>>(() => new Set());
  const [followerIds, setFollowerIds] = useState<Set<string>>(() => new Set());
  const [mateProfiles, setMateProfiles] = useState<MateProfile[]>([]);
  const [suggestions, setSuggestions] = useState<MateSuggestion[]>([]);
  const [pendingFollowIds, setPendingFollowIds] = useState<Set<string>>(() => new Set());
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const { sessions: liveMateSessions, refresh: refreshLiveMateSessions } = useLiveMateSessions();
  const fetchRequestId = useRef(0);
  const hasLoadedOnce = useRef(false);
  const debouncedQuery = useDebouncedValue(query.trim(), 250);

  const fetchPeople = useCallback(async () => {
    const requestId = fetchRequestId.current + 1;
    fetchRequestId.current = requestId;

    try {
      if (!hasLoadedOnce.current) {
        setLoading(true);
      }

      const { data: { user } } = await supabase.auth.getUser();
      if (requestId !== fetchRequestId.current) return;

      if (!user) {
        setPeople([]);
        return;
      }

      setCurrentUserId(user.id);

      let profileRequest = supabase
        .from('profiles')
        .select('id, username, avatar_url, updated_at')
        .neq('id', user.id)
        .order('username', { ascending: true })
        .limit(40);

      if (debouncedQuery) {
        profileRequest = profileRequest.ilike('username', `%${debouncedQuery}%`);
      }

      const [profilesResult, followsResult, nextFollowerIds, nextSuggestions] = await Promise.all([
        profileRequest,
        supabase
          .from('follows')
          .select('following_id')
          .eq('follower_id', user.id),
        debouncedQuery ? Promise.resolve<Set<string> | null>(null) : fetchFollowerIds(user.id),
        debouncedQuery ? Promise.resolve<MateSuggestion[] | null>(null) : fetchMateSuggestions(),
      ]);

      if (profilesResult.error) throw profilesResult.error;
      if (requestId !== fetchRequestId.current) return;

      if (followsResult.error) {
        console.error('Follows fetch error:', followsResult.error);
      }

      const nextFollowingIds = new Set(((followsResult.data || []) as FollowRow[]).map((follow) => follow.following_id));
      setPeople((profilesResult.data || []) as UserProfileRow[]);
      setFollowingIds(nextFollowingIds);

      if (nextFollowerIds && nextSuggestions) {
        // Your follows and followers may not be in the 40-name browse list,
        // so load their profiles too.
        const mateIds = Array.from(new Set([...nextFollowingIds, ...nextFollowerIds])).filter((id) => id !== user.id);
        const profiles = await fetchProfilesByIds(mateIds);
        if (requestId !== fetchRequestId.current) return;
        setFollowerIds(nextFollowerIds);
        setSuggestions(nextSuggestions);
        setMateProfiles(profiles);
      }
    } catch (error) {
      console.error('People fetch error:', error);
      if (!hasLoadedOnce.current) {
        setPeople([]);
      }
    } finally {
      if (requestId === fetchRequestId.current) {
        hasLoadedOnce.current = true;
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [debouncedQuery]);

  useEffect(() => {
    fetchPeople();
  }, [fetchPeople]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    fetchPeople();
    refreshLiveMateSessions();
  }, [fetchPeople, refreshLiveMateSessions]);

  const openProfile = useCallback((userId: string) => {
    navigation.getParent()?.navigate('UserProfile', { userId });
  }, [navigation]);

  const toggleFollow = useCallback(async (profileId: string) => {
    if (!currentUserId || pendingFollowIds.has(profileId)) return;

    const wasFollowing = followingIds.has(profileId);

    setPendingFollowIds((previous) => {
      const next = new Set(previous);
      next.add(profileId);
      return next;
    });

    setFollowingIds((previous) => {
      const next = new Set(previous);
      if (wasFollowing) {
        next.delete(profileId);
      } else {
        next.add(profileId);
      }
      return next;
    });

    try {
      if (wasFollowing) {
        const { error } = await supabase
          .from('follows')
          .delete()
          .eq('follower_id', currentUserId)
          .eq('following_id', profileId);

        if (error) throw error;
      } else {
        const { error } = await supabase
          .from('follows')
          .insert({
            follower_id: currentUserId,
            following_id: profileId,
          });

        if (error && error.code !== '23505') throw error;
      }
    } catch (error) {
      console.error('Follow toggle error:', error);
      setFollowingIds((previous) => {
        const next = new Set(previous);
        if (wasFollowing) {
          next.add(profileId);
        } else {
          next.delete(profileId);
        }
        return next;
      });
    } finally {
      setPendingFollowIds((previous) => {
        const next = new Set(previous);
        next.delete(profileId);
        return next;
      });
    }
  }, [currentUserId, followingIds, pendingFollowIds]);

  // Without a search: invite, who's out, suggestions, your mates, then
  // everyone else. With a search: just the results.
  const rows = useMemo<MatesRow[]>(() => {
    const personRow = (profile: MateProfile, subtitle?: string, followBack = false): MatesRow => (
      { kind: 'person', key: `person-${profile.id}-${subtitle || ''}`, profile, subtitle, followBack }
    );

    if (debouncedQuery) {
      return people.map((profile) => personRow(profile));
    }

    // Suggestions have their own section, and you are never your own mate.
    const hiddenIds = new Set(suggestions.map((suggestion) => suggestion.userId));
    if (currentUserId) hiddenIds.add(currentUserId);
    const sections = buildMateSections({
      profiles: [...mateProfiles, ...people].filter((profile) => profile.id !== currentUserId),
      followingIds,
      followerIds,
      hiddenIds,
    });
    const next: MatesRow[] = [{ kind: 'invite', key: 'invite' }];

    if (liveMateSessions.length > 0) {
      next.push({ kind: 'header', key: 'h-out', title: 'Out now' });
      liveMateSessions.forEach((session) => next.push({ kind: 'live', key: `live-${session.id}`, session }));
    }
    if (suggestions.length > 0) {
      next.push({ kind: 'header', key: 'h-suggested', title: 'Suggested for you' });
      suggestions.forEach((suggestion) => next.push(personRow(
        { id: suggestion.userId, username: suggestion.username, avatar_url: suggestion.avatarUrl },
        describeSuggestion(suggestion)
      )));
    }
    if (sections.followsYou.length > 0) {
      next.push({ kind: 'header', key: 'h-follows-you', title: 'Follows you' });
      sections.followsYou.forEach((profile) => next.push(personRow(profile, 'Follows you', true)));
    }
    if (sections.following.length > 0) {
      next.push({ kind: 'header', key: 'h-following', title: `Following (${sections.following.length})` });
      sections.following.forEach((profile) => next.push(personRow(profile, followerIds.has(profile.id) ? 'Mates' : undefined)));
    }
    if (sections.others.length > 0) {
      next.push({ kind: 'header', key: 'h-more', title: 'More people' });
      sections.others.forEach((profile) => next.push(personRow(profile)));
    }
    return next;
  }, [currentUserId, debouncedQuery, followerIds, followingIds, liveMateSessions, mateProfiles, people, suggestions]);

  const renderRow = useCallback(({ item }: { item: MatesRow }) => {
    if (item.kind === 'header') {
      return <Text style={styles.sectionTitle} accessibilityRole="header">{item.title}</Text>;
    }

    if (item.kind === 'invite') {
      return (
        <TouchableOpacity
          style={styles.inviteCard}
          onPress={shareInvite}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Invite a mate to Beerva"
        >
          <View style={styles.inviteIcon}>
            <Send color={colors.primary} size={18} />
          </View>
          <View style={styles.personText}>
            <Text style={styles.username}>Invite a mate</Text>
            <Text style={styles.metaText}>Send them a link. Beerva is better with your crew.</Text>
          </View>
        </TouchableOpacity>
      );
    }

    if (item.kind === 'live') {
      const name = getLiveMateDisplayName(item.session);
      return (
        <TouchableOpacity
          style={styles.personRow}
          onPress={() => openProfile(item.session.userId)}
          activeOpacity={0.76}
          accessibilityRole="button"
          accessibilityLabel={`${name} is out at ${getLiveMatePubName(item.session)}. Open their profile`}
        >
          <View style={styles.liveRing}>
            <CachedImage
              uri={item.session.avatarUrl}
              fallbackUri={`https://i.pravatar.cc/150?u=${item.session.userId}`}
              style={styles.liveAvatar}
              recyclingKey={`mates-live-${item.session.userId}-${item.session.avatarUrl || 'fallback'}`}
              accessibilityLabel={`${name}'s avatar`}
            />
          </View>
          <View style={styles.personText}>
            <Text style={styles.username} numberOfLines={1}>{name}</Text>
            <Text style={styles.metaText} numberOfLines={1}>
              {describeLiveMate(item.session)}
            </Text>
          </View>
        </TouchableOpacity>
      );
    }

    const { profile } = item;
    const isFollowing = followingIds.has(profile.id);
    const isPending = pendingFollowIds.has(profile.id);
    const name = profile.username || 'Beer Lover';
    const followLabel = isFollowing ? 'Following' : item.followBack ? 'Follow back' : 'Follow';

    return (
      <View style={styles.personRow}>
        <TouchableOpacity
          style={styles.personIdentity}
          onPress={() => openProfile(profile.id)}
          activeOpacity={0.72}
          accessibilityRole="button"
          accessibilityLabel={`Open ${name}'s profile`}
        >
          <CachedImage
            uri={profile.avatar_url}
            fallbackUri={`https://i.pravatar.cc/150?u=${profile.id}`}
            style={styles.avatar}
            recyclingKey={`person-${profile.id}-${profile.avatar_url || 'fallback'}`}
            accessibilityLabel={`${name}'s avatar`}
          />
          <View style={styles.personText}>
            <Text style={styles.username} numberOfLines={1}>{name}</Text>
            {item.subtitle ? <Text style={styles.metaText} numberOfLines={1}>{item.subtitle}</Text> : null}
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.followButton, isFollowing ? styles.followingButton : null]}
          onPress={() => toggleFollow(profile.id)}
          disabled={isPending}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel={isFollowing ? `Unfollow ${name}` : `${followLabel} ${name}`}
          accessibilityState={{ disabled: isPending, selected: isFollowing }}
        >
          {isFollowing ? (
            <UserCheck color={colors.text} size={16} />
          ) : (
            <UserPlus color={colors.primary} size={16} />
          )}
          <Text style={[styles.followButtonText, isFollowing ? styles.followingButtonText : null]}>{followLabel}</Text>
        </TouchableOpacity>
      </View>
    );
  }, [followingIds, openProfile, pendingFollowIds, toggleFollow]);

  const emptyText = debouncedQuery
    ? `No users found for "${debouncedQuery}"`
    : 'Search for friends and follow them to build your feed.';

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: screenTopBarPaddingTop }]}>
        <Text style={styles.title}>Mates</Text>
        <View style={[styles.searchBox, searchFocus.focused ? styles.searchBoxFocused : null]}>
          <Search color={colors.textMuted} size={18} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search users"
            placeholderTextColor={colors.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
            style={styles.searchInput}
            onFocus={searchFocus.onFocus}
            onBlur={searchFocus.onBlur}
            accessibilityLabel="Search users"
          />
        </View>
      </View>

      {loading && !refreshing ? (
        <View style={styles.listContent}>
          <SkeletonPersonRow />
          <SkeletonPersonRow />
          <SkeletonPersonRow />
          <SkeletonPersonRow />
          <SkeletonPersonRow />
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(item) => item.key}
          renderItem={renderRow}
          extraData={{ followingIds, pendingFollowIds }}
          initialNumToRender={12}
          maxToRenderPerBatch={10}
          windowSize={7}
          removeClippedSubviews={Platform.OS !== 'web'}
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: tabContentPaddingBottom },
            rows.length === 0 ? styles.emptyContent : null,
          ]}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />
          }
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <EmptyIllustration kind="search" size={170} />
              <Text style={styles.emptyText}>{emptyText}</Text>
            </View>
          }
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    paddingHorizontal: 16,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSoft,
    backgroundColor: colors.background,
    gap: 12,
  },
  title: {
    ...typography.h1,
  },
  searchBox: {
    minHeight: 46,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
  },
  searchBoxFocused: {
    borderColor: colors.primary,
  },
  searchInput: {
    flex: 1,
    color: colors.text,
    fontSize: 16,
    paddingVertical: 10,
    marginLeft: 10,
  },
  listContent: {
    padding: 14,
    gap: spacing.sm,
  },
  emptyContent: {
    flexGrow: 1,
  },
  sectionTitle: {
    ...typography.h2,
    fontSize: 22,
    lineHeight: 26,
    marginTop: 8,
  },
  inviteCard: {
    borderRadius: radius.xl,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.primaryBorder,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  inviteIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  personRow: {
    backgroundColor: colors.card,
    borderRadius: radius.xl,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  personIdentity: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
    gap: 12,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
  },
  liveRing: {
    width: 50,
    height: 50,
    borderRadius: 25,
    borderWidth: 2,
    borderColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  liveAvatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
  },
  personText: {
    flex: 1,
    minWidth: 0,
  },
  username: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
    lineHeight: 21,
  },
  metaText: {
    ...typography.caption,
    fontSize: 13,
    lineHeight: 18,
    marginTop: 1,
  },
  followButton: {
    minHeight: 40,
    borderRadius: radius.pill,
    paddingHorizontal: 14,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  followingButton: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: colors.border,
  },
  followButtonText: {
    color: colors.primary,
    fontFamily: fontFamily.bodySemiBold,
    fontSize: 14,
  },
  followingButtonText: {
    color: colors.text,
  },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 30,
    gap: 12,
  },
  emptyText: {
    ...typography.bodyMuted,
    textAlign: 'center',
    lineHeight: 22,
  },
});
