import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { ArrowLeft, Beer, CalendarDays, MapPin, Swords, UserCheck, UserPlus } from 'lucide-react-native';

import { CachedImage } from '../components/CachedImage';
import { IgnoredDrinkBadge } from '../components/IgnoredDrinkBadge';
import { StreakAvatar } from '../components/StreakAvatar';
import { WeeklyStreakBadge } from '../components/WeeklyStreakBadge';
import { useWeeklyStreak } from '../lib/useWeeklyStreak';
import { ProfileStatsPanel } from '../components/ProfileStatsPanel';
import { fetchChallengeAwards } from '../lib/challengeAwardsApi';
import { emptyStats, getVolumeMl, ProfileSessionStatsRow, Stats, TopPubVisit, TrophyDefinition } from '../lib/profileStats';
import { fetchPintTimeline, fetchProfileStats, fetchTopPubVisits, PintTimelinePoint } from '../lib/profileStatsApi';
import { getBeerLine, getSessionBeerSummary, SessionBeer } from '../lib/sessionBeers';
import { supabase } from '../lib/supabase';
import { showAlert } from '../lib/dialogs';
import { openMaps } from '../lib/maps';
import { colors } from '../theme/colors';
import { radius, shadows, spacing } from '../theme/layout';
import { usePwaParityInsets } from '../theme/usePwaParityInsets';
import { typography } from '../theme/typography';

const INVITE_MESSAGES = [
  '{name} has been beer-summoned. Hope they\'re thirsty.',
  'Beer signal activated! {name} has been alerted to the call of the pint.',
  '{name} has been summoned to the bar. May the foam be with you both.',
  'The brewski bat-signal is lit! {name} better answer.',
  '{name} has been pinged. If they ghost you, drink theirs too.',
  'Taproom signal sent. {name} is officially on notice.',
  '{name} is being paged from the tap. Stay hydrated (with hops).',
];

const INVITE_FAILURE_MESSAGES = [
  'Beer signal jammed. The bartender will retry the call.',
  'Cosmic foam interference. Pour another and try again.',
  'The taproom signal fizzled. Try again.',
];

const getInviteFailureMessage = (error: any) => {
  const code = String(error?.code || '');
  const message = String(error?.message || '');
  const lowerMessage = message.toLowerCase();

  if (
    code === '42P01'
    || code === 'PGRST205'
    || code === 'PGRST202'
    || lowerMessage.includes('create_drinking_invite')
    || (lowerMessage.includes('drinking_invites') && lowerMessage.includes('schema cache'))
    || lowerMessage.includes('relation "public.drinking_invites" does not exist')
  ) {
    return 'Invite responses are not live in Supabase yet. Run supabase db push, then redeploy the app.';
  }

  if (code === '42501' || lowerMessage.includes('row-level security')) {
    return 'Invites only work between mutual mates. Follow each other, refresh the profile, then try again.';
  }

  if (message) return message;

  return INVITE_FAILURE_MESSAGES[Math.floor(Math.random() * INVITE_FAILURE_MESSAGES.length)];
};

type UserProfile = {
  id: string;
  username: string | null;
  avatar_url: string | null;
  updated_at?: string | null;
};

type PublicSession = ProfileSessionStatsRow & {
  id: string;
  pub_name: string | null;
  beer_name: string | null;
  volume: string | null;
  quantity: number | null;
  comment: string | null;
  image_url: string | null;
  status?: string | null;
  published_at?: string | null;
  session_beers: SessionBeer[];
  created_at: string | null;
};

type FollowCounts = {
  followers: number;
  following: number;
};

const getDrinkLabel = (session: PublicSession) => {
  if (session.session_beers?.length > 0) {
    return getSessionBeerSummary(session.session_beers);
  }

  const volume = session.volume || 'Pint';
  const quantity = session.quantity || 1;

  const drink = quantity > 1 ? `${quantity} x ${volume}` : volume;
  return `${drink} of ${session.beer_name || 'Beer'}`;
};

const isIgnoredBeer = (beer: Pick<SessionBeer, 'excluded_from_stats'>) => beer.excluded_from_stats === true;

const getTimeAgo = (dateString?: string | null) => {
  if (!dateString) return 'Recently';

  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.max(0, Math.round(diffMs / 60000));
  if (diffMins < 60) return `${diffMins} mins ago`;
  const diffHours = Math.round(diffMins / 60);
  if (diffHours < 24) return `${diffHours} hours ago`;
  return `${Math.round(diffHours / 24)} days ago`;
};

const formatPints = (session: PublicSession) => {
  const beers = session.session_beers?.length > 0
    ? session.session_beers.filter((beer) => !isIgnoredBeer(beer))
    : [{
        volume: session.volume,
        quantity: session.quantity,
      }];

  const pints = beers.reduce((sum, beer) => {
    const volumeMl = getVolumeMl(beer.volume);
    const quantity = beer.quantity || 1;
    return sum + (volumeMl * quantity / 568);
  }, 0);

  return Math.round(pints * 10) / 10;
};

export const UserProfileScreen = ({ navigation, route }: any) => {
  const { screenTopBarPaddingTop } = usePwaParityInsets();
  const profileId = route?.params?.userId as string | undefined;
  const weeklyStreak = useWeeklyStreak(profileId ?? null);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [stats, setStats] = useState<Stats>(emptyStats);
  const [pintTimeline, setPintTimeline] = useState<PintTimelinePoint[]>([]);
  const [topPubVisits, setTopPubVisits] = useState<TopPubVisit[]>([]);
  const [challengeAwards, setChallengeAwards] = useState<TrophyDefinition[]>([]);
  const [sessions, setSessions] = useState<PublicSession[]>([]);
  const [sessionCount, setSessionCount] = useState(0);
  const [followCounts, setFollowCounts] = useState<FollowCounts>({ followers: 0, following: 0 });
  const [isFollowing, setIsFollowing] = useState(false);
  const [isMutual, setIsMutual] = useState(false);
  const [followLoading, setFollowLoading] = useState(false);
  const [inviteLoading, setInviteLoading] = useState(false);
  const [loading, setLoading] = useState(true);

  const fetchUserProfile = useCallback(async () => {
    if (!profileId) return;

    try {
      setLoading(true);
      const { data: { user } } = await supabase.auth.getUser();
      setCurrentUserId(user?.id || null);

      const [
        profileResult,
        sessionsResult,
        profileStats,
        timeline,
        awards,
        topPubs,
        followersResult,
        followingResult,
      ] = await Promise.all([
        supabase
          .from('profiles')
          .select('id, username, avatar_url, updated_at')
          .eq('id', profileId)
          .maybeSingle(),
        supabase
          .from('sessions')
          .select('id, pub_id, pub_name, beer_name, volume, quantity, abv, comment, image_url, status, published_at, created_at', { count: 'exact' })
          .eq('user_id', profileId)
          .eq('status', 'published')
          .eq('hide_from_feed', false)
          .order('published_at', { ascending: false, nullsFirst: false })
          .limit(5),
        fetchProfileStats(profileId),
        fetchPintTimeline(profileId),
        fetchChallengeAwards(profileId),
        fetchTopPubVisits(profileId),
        supabase
          .from('follows')
          .select('*', { count: 'exact', head: true })
          .eq('following_id', profileId),
        supabase
          .from('follows')
          .select('*', { count: 'exact', head: true })
          .eq('follower_id', profileId),
      ]);

      if (profileResult.error) throw profileResult.error;
      if (sessionsResult.error) throw sessionsResult.error;

      const baseSessions = (sessionsResult.data || []) as PublicSession[];
      const sessionIds = baseSessions.map((session) => session.id);
      const beersBySession = new Map<string, SessionBeer[]>();

      if (sessionIds.length > 0) {
        const { data: beerRows, error: beersError } = await supabase
          .from('session_beers')
          .select('id, session_id, beer_name, volume, quantity, abv, note, consumed_at, created_at, excluded_from_stats, excluded_from_stats_at, excluded_from_stats_reason')
          .in('session_id', sessionIds)
          .order('consumed_at', { ascending: true });

        if (beersError) {
          console.error('Profile session beers fetch error:', beersError);
        } else {
          ((beerRows || []) as SessionBeer[]).forEach((beer) => {
            if (!beer.session_id) return;
            const existing = beersBySession.get(beer.session_id) || [];
            existing.push(beer);
            beersBySession.set(beer.session_id, existing);
          });
        }
      }

      const sessionsWithBeers = baseSessions.map((session) => ({
        ...session,
        session_beers: beersBySession.get(session.id) || (
          session.beer_name
            ? [{
                session_id: session.id,
                beer_name: session.beer_name,
                volume: session.volume,
                quantity: session.quantity,
                abv: session.abv ?? null,
                consumed_at: session.created_at,
              }]
            : []
        ),
      }));

      setProfile(profileResult.data as UserProfile | null);
      setSessions(sessionsWithBeers);
      setSessionCount(sessionsResult.count || sessionsResult.data?.length || 0);
      setStats(profileStats);
      setPintTimeline(timeline);
      setTopPubVisits(topPubs);
      setChallengeAwards(awards);
      setFollowCounts({
        followers: followersResult.count || 0,
        following: followingResult.count || 0,
      });

      if (user && user.id !== profileId) {
        const { data: followData, error: followError } = await supabase
          .from('follows')
          .select('follower_id')
          .eq('follower_id', user.id)
          .eq('following_id', profileId)
          .maybeSingle();

        if (followError) throw followError;
        setIsFollowing(Boolean(followData));

        if (followData) {
          const { data: mutualData } = await supabase
            .from('follows')
            .select('follower_id')
            .eq('follower_id', profileId)
            .eq('following_id', user.id)
            .maybeSingle();
            
          setIsMutual(Boolean(mutualData));
        } else {
          setIsMutual(false);
        }
      } else {
        setIsFollowing(false);
        setIsMutual(false);
      }
    } catch (error) {
      console.error('User profile fetch error:', error);
    } finally {
      setLoading(false);
    }
  }, [profileId]);

  useFocusEffect(
    useCallback(() => {
      fetchUserProfile();
    }, [fetchUserProfile])
  );

  const toggleFollow = async () => {
    if (!currentUserId || !profileId || currentUserId === profileId || followLoading) return;

    const previousFollowing = isFollowing;

    setFollowLoading(true);
    setIsFollowing(!previousFollowing);
    setFollowCounts((previous) => ({
      ...previous,
      followers: Math.max(0, previous.followers + (previousFollowing ? -1 : 1)),
    }));

    try {
      if (previousFollowing) {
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
    } catch (error: any) {
      setIsFollowing(previousFollowing);
      setFollowCounts((previous) => ({
        ...previous,
        followers: Math.max(0, previous.followers + (previousFollowing ? 1 : -1)),
      }));
      Alert.alert('Could not update follow', error?.message || 'Please try again.');
    } finally {
      setFollowLoading(false);
    }
  };

  const inviteToDrink = async () => {
    if (!currentUserId || !profileId || inviteLoading) return;

    setInviteLoading(true);
    try {
      const { error } = await supabase.rpc('create_drinking_invite', {
        target_user_id: profileId,
      });

      if (error) throw error;
      setInviteLoading(false);

      const name = profile?.username || 'They';
      const template = INVITE_MESSAGES[Math.floor(Math.random() * INVITE_MESSAGES.length)];
      showAlert('Cheers incoming', template.replace('{name}', name));
    } catch (e: any) {
      console.error('Error sending invite', e);
      setInviteLoading(false);
      showAlert('Invite stuck in the keg', getInviteFailureMessage(e));
    }
  };

  if (loading) {
    return (
      <View style={styles.loader}>
        <ActivityIndicator color={colors.primary} size="large" />
      </View>
    );
  }

  if (!profile) {
    return (
      <View style={styles.container}>
        <View style={[styles.topBar, { paddingTop: screenTopBarPaddingTop }]}>
          <TouchableOpacity style={styles.backButton} onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Go back">
            <ArrowLeft color={colors.text} size={22} />
          </TouchableOpacity>
        </View>
        <View style={styles.emptyState}>
          <Text style={typography.h2}>User not found</Text>
          <Text style={styles.emptyText}>This profile may no longer exist.</Text>
        </View>
      </View>
    );
  }

  const isOwnProfile = currentUserId === profile.id;
  const joinDate = profile.updated_at
    ? new Date(profile.updated_at).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
    : 'Recently';
  const recentSessions = sessions;

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic"
    >
      <View style={[styles.topBar, { paddingTop: screenTopBarPaddingTop }]}>
        <TouchableOpacity style={styles.backButton} onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Go back">
          <ArrowLeft color={colors.text} size={22} />
        </TouchableOpacity>
        <Text style={styles.screenTitle}>{profile.username || 'Beer Lover'}</Text>
        <View style={styles.backButtonPlaceholder} />
      </View>

      <View style={styles.header}>
        <View style={styles.avatarContainer}>
          <StreakAvatar
            uri={profile.avatar_url}
            fallbackUri={`https://i.pravatar.cc/150?u=${profile.id}`}
            size={104}
            style={styles.avatar}
            recyclingKey={`profile-${profile.id}-${profile.avatar_url || 'fallback'}`}
            accessibilityLabel={`${profile.username || 'Beer Lover'}'s avatar`}
            streak={stats.currentStreak}
            weeklyStreak={weeklyStreak.weeklyStreak}
            showCount
          />
        </View>
        <Text style={typography.h1}>{profile.username || 'Beer Lover'}</Text>
        <Text style={typography.bodyMuted}>Joined {joinDate}</Text>
        <WeeklyStreakBadge
          weeks={weeklyStreak.weeklyStreak}
          activeThisWeek={weeklyStreak.activeThisWeek}
        />

        <View style={styles.followStats}>
          <View style={styles.followStat} accessible accessibilityLabel={`${followCounts.followers} followers`}>
            <Text style={styles.followStatText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82}>
              <Text style={styles.followStatValue}>{followCounts.followers}</Text>
              <Text style={styles.followStatLabel}> Followers</Text>
            </Text>
          </View>
          <View style={styles.followDivider} />
          <View style={styles.followStat} accessible accessibilityLabel={`${followCounts.following} following`}>
            <Text style={styles.followStatText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82}>
              <Text style={styles.followStatValue}>{followCounts.following}</Text>
              <Text style={styles.followStatLabel}> Following</Text>
            </Text>
          </View>
        </View>

        {isOwnProfile ? (
          <View style={styles.selfBadge}>
            <Text style={styles.selfBadgeText}>This is you</Text>
          </View>
        ) : (
          <View style={styles.actionButtons}>
            <TouchableOpacity
              style={[styles.followButton, isFollowing ? styles.followingButton : null]}
              onPress={toggleFollow}
              disabled={followLoading}
              activeOpacity={0.75}
            >
              {isFollowing ? (
                <UserCheck color={colors.background} size={18} />
              ) : (
                <UserPlus color={colors.background} size={18} />
              )}
              <Text style={styles.followButtonText}>{isFollowing ? 'Following' : 'Follow'}</Text>
            </TouchableOpacity>
            
            {isMutual && (
              <>
                <TouchableOpacity
                  style={styles.inviteButton}
                  onPress={inviteToDrink}
                  disabled={inviteLoading}
                  activeOpacity={0.75}
                >
                  {inviteLoading ? (
                    <ActivityIndicator color={colors.background} size="small" />
                  ) : (
                    <Beer color={colors.background} size={18} />
                  )}
                  <Text style={styles.inviteButtonText}>{inviteLoading ? 'Sending' : 'Invite to drink'}</Text>
                </TouchableOpacity>
                {/* Two taps to a challenge: this, then Send. */}
                <TouchableOpacity
                  style={styles.challengeButton}
                  onPress={() => navigation.navigate('NewMateChallenge', { mateId: profileId })}
                  activeOpacity={0.75}
                  accessibilityRole="button"
                  accessibilityLabel={`Challenge ${profile?.username || 'this mate'}`}
                >
                  <Swords color={colors.onPrimary} size={18} />
                  <Text style={styles.challengeButtonText}>Challenge</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        )}
      </View>

      <ProfileStatsPanel stats={stats} pintTimeline={pintTimeline} topPubVisits={topPubVisits} challengeAwards={challengeAwards} />

      <View style={styles.recentSection}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Recent nights</Text>
          <Text style={styles.sectionMeta}>{sessionCount}</Text>
        </View>

        {recentSessions.length === 0 ? (
          <View style={styles.recentEmpty}>
            <Beer color={colors.textMuted} size={28} />
            <Text style={styles.emptyText}>No sessions yet.</Text>
          </View>
        ) : (
          recentSessions.map((session) => (
            <View key={session.id} style={styles.sessionRow}>
              {session.image_url ? (
                <CachedImage
                  uri={session.image_url}
                  style={styles.sessionImage}
                  recyclingKey={`profile-session-${session.id}-${session.image_url}`}
                  accessibilityLabel={`${profile.username || 'Beer Lover'}'s beer session photo`}
                />
              ) : (
                <View style={styles.sessionIcon}>
                  <Beer color={colors.primary} size={20} />
                </View>
              )}
              <View style={styles.sessionText}>
                <View style={styles.sessionTitleRow}>
                  <Text style={styles.sessionTitle} numberOfLines={1}>{getDrinkLabel(session)}</Text>
                  {session.session_beers.length === 1 ? (
                    <IgnoredDrinkBadge excludedFromStats={session.session_beers[0].excluded_from_stats} />
                  ) : null}
                </View>
                {session.session_beers.length > 1 ? (
                  <View style={styles.sessionBreakdown}>
                    {session.session_beers.map((beer) => (
                      <View key={beer.id || `${beer.beer_name}-${beer.volume}`} style={styles.sessionBreakdownRow}>
                        <Text style={styles.sessionBreakdownText} numberOfLines={1}>
                          {getBeerLine(beer)}
                        </Text>
                        <IgnoredDrinkBadge excludedFromStats={beer.excluded_from_stats} />
                      </View>
                    ))}
                  </View>
                ) : null}
                <TouchableOpacity
                  style={styles.sessionMetaRow}
                  onPress={() => session.pub_name && openMaps(session.pub_name)}
                  activeOpacity={0.7}
                  accessibilityRole="link"
                  accessibilityLabel={`Open ${session.pub_name || 'pub'} in Maps`}
                >
                  <MapPin color={colors.textMuted} size={13} />
                  <Text style={styles.sessionMetaText}>{session.pub_name || 'Unknown pub'}</Text>
                </TouchableOpacity>
                <View style={styles.sessionMetaRow}>
                  <CalendarDays color={colors.textMuted} size={13} />
                  <Text style={styles.sessionMetaText}>{getTimeAgo(session.created_at)}</Text>
                  <Text style={styles.sessionMetaText}>{formatPints(session)} true pints</Text>
                </View>
              </View>
            </View>
          ))
        )}
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    paddingBottom: 24,
  },
  loader: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
  topBar: {
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSoft,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  backButtonPlaceholder: {
    width: 44,
    height: 44,
  },
  screenTitle: {
    ...typography.h3,
    fontSize: 18,
  },
  header: {
    alignItems: 'center',
    paddingTop: 22,
    paddingBottom: 22,
    paddingHorizontal: 16,
  },
  avatarContainer: {
    position: 'relative',
    marginBottom: 16,
  },
  avatar: {
    width: 104,
    height: 104,
    borderRadius: 52,
    borderWidth: 3,
    borderColor: colors.primaryBorder,
  },
  followStats: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    marginTop: 14,
    marginBottom: 12,
  },
  followStat: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    paddingVertical: 4,
    paddingHorizontal: 4,
    borderRadius: radius.pill,
  },
  followStatText: {
    ...typography.caption,
    color: colors.textMuted,
    lineHeight: 20,
  },
  followStatValue: {
    color: colors.text,
    fontFamily: typography.h3.fontFamily,
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  followStatLabel: {
    color: colors.textMuted,
    fontSize: 14,
    lineHeight: 20,
  },
  followDivider: {
    width: 1,
    height: 16,
    backgroundColor: colors.borderSoft,
  },
  followButton: {
    minHeight: 44,
    borderRadius: radius.pill,
    paddingHorizontal: 18,
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  followingButton: {
    backgroundColor: colors.primaryDark,
  },
  followButtonText: {
    color: colors.background,
    fontSize: 16,
    fontWeight: '800',
  },
  actionButtons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 10,
    marginTop: 4,
  },
  inviteButton: {
    minHeight: 44,
    borderRadius: radius.pill,
    paddingHorizontal: 18,
    backgroundColor: '#10b981', // Emerald for distinct invite action
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  inviteButtonText: {
    color: colors.background,
    fontSize: 16,
    fontWeight: '800',
  },
  challengeButton: {
    minHeight: 44,
    borderRadius: radius.pill,
    paddingHorizontal: 18,
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  challengeButtonText: {
    color: colors.onPrimary,
    fontSize: 16,
    fontWeight: '800',
  },
  selfBadge: {
    minHeight: 36,
    borderRadius: 18,
    paddingHorizontal: 14,
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  selfBadgeText: {
    color: colors.textMuted,
    fontWeight: '700',
  },
  recentSection: {
    paddingHorizontal: 16,
    paddingTop: 4,
    gap: spacing.md,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: {
    ...typography.h3,
  },
  sectionMeta: {
    ...typography.caption,
    color: colors.primary,
    fontWeight: '700',
  },
  sessionRow: {
    flexDirection: 'row',
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    padding: 12,
    gap: 12,
    ...shadows.card,
  },
  sessionImage: {
    width: 58,
    height: 58,
    borderRadius: radius.md,
    backgroundColor: colors.background,
  },
  sessionIcon: {
    width: 58,
    height: 58,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  sessionText: {
    flex: 1,
    minWidth: 0,
  },
  sessionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
    gap: 6,
  },
  sessionTitle: {
    ...typography.body,
    flex: 1,
    minWidth: 0,
    fontWeight: '700',
  },
  sessionBreakdown: {
    marginTop: 3,
    gap: 3,
  },
  sessionBreakdownRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
    gap: 6,
  },
  sessionBreakdownText: {
    ...typography.caption,
    color: colors.textMuted,
    flex: 1,
    minWidth: 0,
  },
  sessionMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 5,
  },
  sessionMetaText: {
    ...typography.caption,
    flex: 1,
  },
  recentEmpty: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    padding: 24,
    gap: 10,
  },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 8,
  },
  emptyText: {
    ...typography.bodyMuted,
    textAlign: 'center',
  },
});
