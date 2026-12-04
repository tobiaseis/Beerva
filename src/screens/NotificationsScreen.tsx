import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Image, Platform, RefreshControl, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { ArrowLeft, Beer, CalendarCheck, Check, Coffee, MapPin, Megaphone, MessageCircle, PartyPopper, Timer, UserPlus, XCircle } from 'lucide-react-native';

import { CachedImage } from '../components/CachedImage';
import { EmptyState } from '../components/EmptyState';
import {
  getNotificationMessage,
  getOfficialNotificationBody,
  getOfficialNotificationTitle,
  NotificationMetadata,
} from '../lib/notificationMessages';
import { useNotifications } from '../lib/notificationsContext';
import { buildFridayNudgeCopy, buildWeeklyRecapCopy, buildWrappedLaunchCopy } from '../../supabase/functions/_shared/engagementCopy';
import { getCommentCheerAction } from '../../supabase/functions/_shared/commentCheerCopy';
import { getNotificationPostTarget, PostTarget } from '../lib/postTargets';
import { groupNotificationRows, NotificationGroupRow } from '../lib/notificationGroups';
import { MateChallengeNotificationCard } from '../components/compete/MateChallengeNotificationCard';
import type { MateChallengeMemberStatus } from '../lib/mateChallenges';
import { fetchMyMateChallengeStatuses, respondToMateChallenge } from '../lib/mateChallengesApi';
import { declineSessionBuddy } from '../lib/sessionBuddies';
import { supabase } from '../lib/supabase';
import { colors } from '../theme/colors';
import { radius, shadows, spacing } from '../theme/layout';
import { usePwaParityInsets } from '../theme/usePwaParityInsets';
import { typography } from '../theme/typography';

const beervaLogo = require('../../assets/beerva-header-logo.png');

type NotificationType =
  | 'cheer'
  | 'invite'
  | 'session_started'
  | 'comment'
  | 'mention'
  | 'invite_response'
  | 'pub_crawl_started'
  | 'hangover_check'
  | 'follow'
  | 'chug_verification'
  | 'drinking_buddy_added'
  | 'official_post'
  | 'beverage_submission'
  | 'friday_nudge'
  | 'weekly_recap'
  | 'wrapped'
  | 'mate_challenge_invite'
  | 'mate_challenge_response'
  | 'mate_challenge_cancelled'
  | 'mate_challenge_result'
  | 'comment_cheer';
type InviteStatus = 'pending' | 'accepted' | 'declined';

type ProfilePreview = {
  username: string | null;
  avatar_url: string | null;
};

type SessionPreview = {
  pub_name: string | null;
  status?: string | null;
};

type SessionBuddyNotification = {
  id: string;
  session_id: string;
  buddy_user_id: string;
  status: 'active' | 'removed' | 'declined';
};

type DrinkingInvite = {
  id: string;
  sender_id: string;
  recipient_id: string;
  status: InviteStatus;
  created_at: string;
  responded_at: string | null;
};

type NotificationRow = {
  id: string;
  actor_id: string | null;
  type: NotificationType;
  reference_id: string | null;
  metadata: NotificationMetadata | null;
  read: boolean;
  created_at: string;
  profiles: ProfilePreview | null;
  session: SessionPreview | null;
  invite: DrinkingInvite | null;
  buddy: SessionBuddyNotification | null;
};

type NotificationBaseRow = Omit<NotificationRow, 'profiles' | 'session' | 'invite' | 'buddy'>;

const getTimeAgo = (dateString: string) => {
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.max(0, Math.round(diffMs / 60000));
  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins} ${diffMins === 1 ? 'min' : 'mins'} ago`;
  const diffHours = Math.round(diffMins / 60);
  if (diffHours < 24) return `${diffHours} ${diffHours === 1 ? 'hour' : 'hours'} ago`;
  const diffDays = Math.round(diffHours / 24);
  return `${diffDays} ${diffDays === 1 ? 'day' : 'days'} ago`;
};

const getInviteStatusText = (status: InviteStatus) => {
  if (status === 'accepted') return "You're going";
  if (status === 'declined') return "You can't make it";
  return 'Waiting for your reply';
};

export const NotificationsScreen = ({ navigation }: any) => {
  const { screenTopBarPaddingTop } = usePwaParityInsets();
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [respondingInviteIds, setRespondingInviteIds] = useState<Set<string>>(() => new Set());
  const [mateStatuses, setMateStatuses] = useState<Map<string, MateChallengeMemberStatus>>(() => new Map());
  const [decliningBuddyIds, setDecliningBuddyIds] = useState<Set<string>>(() => new Set());
  const { markAllRead } = useNotifications();

  const fetchNotifications = useCallback(async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        setCurrentUserId(null);
        setNotifications([]);
        return;
      }

      setCurrentUserId(user.id);

      const { data, error } = await supabase
        .from('notifications')
        .select('id, actor_id, type, reference_id, metadata, read, created_at')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(50);

      if (error) throw error;

      const baseRows = (data || []) as NotificationBaseRow[];
      const actorIds = Array.from(new Set(
        baseRows.map((notification) => notification.actor_id).filter(Boolean) as string[]
      ));
      const sessionIds = Array.from(new Set(
        baseRows
          .filter((n) => (
            n.type === 'session_started'
            || (n.type === 'hangover_check' && n.metadata?.target_type !== 'pub_crawl')
            || n.type === 'drinking_buddy_added'
          ))
          .map((n) => n.type === 'drinking_buddy_added' ? n.metadata?.session_id : n.reference_id)
          .filter(Boolean) as string[]
      ));
      const crawlIds = Array.from(new Set(
        baseRows
          .filter((n) => (n.type === 'pub_crawl_started' || (n.type === 'hangover_check' && n.metadata?.target_type === 'pub_crawl')) && n.reference_id)
          .map((n) => n.reference_id as string)
      ));
      const inviteIds = Array.from(new Set(
        baseRows
          .filter((n) => (n.type === 'invite' || n.type === 'invite_response') && n.reference_id)
          .map((n) => n.reference_id as string)
      ));
      const buddyIds = Array.from(new Set(
        baseRows
          .filter((n) => n.type === 'drinking_buddy_added' && n.reference_id)
          .map((n) => n.reference_id as string)
      ));

      const [profilesResult, sessionsResult, crawlsResult, invitesResult, buddiesResult] = await Promise.all([
        actorIds.length > 0
          ? supabase.from('profiles').select('id, username, avatar_url').in('id', actorIds)
          : Promise.resolve({ data: [], error: null }),
        sessionIds.length > 0
          ? supabase.from('sessions').select('id, pub_name, status').in('id', sessionIds)
          : Promise.resolve({ data: [], error: null }),
        crawlIds.length > 0
          ? supabase.from('sessions').select('pub_crawl_id, pub_name').in('pub_crawl_id', crawlIds).eq('crawl_stop_order', 1)
          : Promise.resolve({ data: [], error: null }),
        inviteIds.length > 0
          ? supabase.from('drinking_invites').select('id, sender_id, recipient_id, status, created_at, responded_at').in('id', inviteIds)
          : Promise.resolve({ data: [], error: null }),
        buddyIds.length > 0
          ? supabase.from('session_buddies').select('id, session_id, buddy_user_id, status').in('id', buddyIds)
          : Promise.resolve({ data: [], error: null }),
      ]);

      const profilesById = new Map<string, ProfilePreview>();
      if (profilesResult.error) {
        console.error('Notification profiles fetch error', profilesResult.error);
      } else {
        (profilesResult.data || []).forEach((profile: any) => {
          profilesById.set(profile.id, { username: profile.username, avatar_url: profile.avatar_url });
        });
      }

      const sessionsById = new Map<string, SessionPreview>();
      if (sessionsResult.error) {
        console.error('Notification sessions fetch error', sessionsResult.error);
      } else {
        (sessionsResult.data || []).forEach((session: any) => {
          sessionsById.set(session.id, { pub_name: session.pub_name, status: session.status });
        });
      }

      if (crawlsResult.error) {
        console.error('Notification crawls fetch error', crawlsResult.error);
      } else {
        (crawlsResult.data || []).forEach((session: any) => {
          sessionsById.set(session.pub_crawl_id, { pub_name: session.pub_name });
        });
      }

      const invitesById = new Map<string, DrinkingInvite>();
      if (invitesResult.error) {
        console.error('Notification invites fetch error', invitesResult.error);
      } else {
        ((invitesResult.data || []) as DrinkingInvite[]).forEach((invite) => {
          invitesById.set(invite.id, invite);
        });
      }

      const buddiesById = new Map<string, SessionBuddyNotification>();
      if (buddiesResult.error) {
        console.error('Notification buddies fetch error', buddiesResult.error);
      } else {
        ((buddiesResult.data || []) as SessionBuddyNotification[]).forEach((buddy) => {
          buddiesById.set(buddy.id, buddy);
        });
      }

      const rows: NotificationRow[] = baseRows.map((notification) => {
        const notificationSessionId = notification.type === 'drinking_buddy_added'
          ? notification.metadata?.session_id
          : notification.reference_id;

        return {
          ...notification,
          profiles: notification.actor_id ? profilesById.get(notification.actor_id) || null : null,
          session: notificationSessionId ? sessionsById.get(notificationSessionId) || null : null,
          invite: notification.reference_id ? invitesById.get(notification.reference_id) || null : null,
          buddy: notification.reference_id ? buddiesById.get(notification.reference_id) || null : null,
        };
      });

      setNotifications(rows);

      // Your answer to each challenge invite, so the list knows whether to
      // offer Game on. Never fails: no answers means no buttons.
      const mateInviteIds = rows
        .filter((row) => row.type === 'mate_challenge_invite' && row.reference_id)
        .map((row) => row.reference_id as string);
      fetchMyMateChallengeStatuses(user.id, mateInviteIds).then(setMateStatuses);

      const unreadIds = rows.filter((notification) => !notification.read).map((notification) => notification.id);
      if (unreadIds.length > 0) {
        markAllRead();
        supabase
          .from('notifications')
          .update({ read: true })
          .in('id', unreadIds)
          .then(({ error: updateError }) => {
            if (updateError) console.error('Error marking notifications as read', updateError);
          });
      }
    } catch (error) {
      console.error('Fetch notifications error', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [markAllRead]);

  useFocusEffect(
    useCallback(() => {
      fetchNotifications();
    }, [fetchNotifications])
  );

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    fetchNotifications();
  }, [fetchNotifications]);

  const openProfile = useCallback((userId: string) => {
    navigation.navigate('UserProfile', { userId });
  }, [navigation]);

  const openPost = useCallback((target: PostTarget) => {
    navigation.navigate('PostDetail', {
      targetType: target.targetType,
      targetId: target.targetId,
      sessionId: target.targetType === 'session' ? target.targetId : undefined,
    });
  }, [navigation]);

  const openHangoverRating = useCallback((item: NotificationRow) => {
    if (!item.reference_id) return;
    navigation.navigate('HangoverRating', {
      targetType: item.metadata?.target_type === 'pub_crawl' ? 'pub_crawl' : 'session',
      targetId: item.reference_id,
      notificationId: item.id,
    });
  }, [navigation]);

  const openChugVerification = useCallback((item: NotificationRow) => {
    if (!item.reference_id) return;
    navigation.navigate('ChugVerification', {
      attemptId: item.reference_id,
      notificationId: item.id,
    });
  }, [navigation]);

  const openAdminSubmissions = useCallback(() => {
    navigation.navigate('AdminTools', { initialSegment: 'submissions' });
  }, [navigation]);

  const openRecap = useCallback((weekStart?: string | null) => {
    navigation.navigate('WeeklyRecap', weekStart ? { weekStart } : undefined);
  }, [navigation]);

  const openWrapped = useCallback((notificationId: string) => {
    navigation.navigate('Wrapped', { notificationId });
  }, [navigation]);

  const openRecord = useCallback(() => {
    navigation.navigate('MainTabs', { screen: 'Record' });
  }, [navigation]);

  const openMateChallenge = useCallback((challengeId: string) => {
    navigation.navigate('MateChallenge', { challengeId });
  }, [navigation]);

  const respondToMateInvite = useCallback(async (challengeId: string, response: 'in' | 'declined') => {
    await respondToMateChallenge(challengeId, response);
    setMateStatuses((previous) => new Map(previous).set(challengeId, response));
  }, []);

  const openOfficialChallenge = useCallback((item: NotificationRow) => {
    const challengeSlug = item.metadata?.challenge_slug?.trim();
    if (!challengeSlug) return;
    navigation.navigate('ChallengeDetail', { challengeSlug });
  }, [navigation]);

  const respondToInvite = useCallback(async (item: NotificationRow, status: Exclude<InviteStatus, 'pending'>) => {
    const inviteId = item.invite?.id || item.reference_id;
    if (!currentUserId || !inviteId || item.invite?.status !== 'pending') return;

    setRespondingInviteIds((previous) => new Set(previous).add(inviteId));
    try {
      const { data: updatedInvite, error } = await supabase.rpc('respond_to_drinking_invite', {
        target_invite_id: inviteId,
        response_status: status,
      });

      if (error) throw error;
      if (!updatedInvite) throw new Error('This invite has already been answered.');

      const invite = updatedInvite as DrinkingInvite;
      setNotifications((previous) => previous.map((notification) => (
        notification.reference_id === invite.id
          ? { ...notification, invite }
          : notification
      )));

    } catch (error: any) {
      Alert.alert('Could not answer invite', error?.message || 'Please try again.');
    } finally {
      setRespondingInviteIds((previous) => {
        const next = new Set(previous);
        next.delete(inviteId);
        return next;
      });
    }
  }, [currentUserId]);

  const declineBuddy = useCallback(async (item: NotificationRow) => {
    const buddyId = item.buddy?.id || item.reference_id;
    if (!currentUserId || !buddyId || item.buddy?.status !== 'active') return;

    setDecliningBuddyIds((previous) => new Set(previous).add(buddyId));
    try {
      await declineSessionBuddy(buddyId);
      setNotifications((previous) => previous.map((notification) => (
        notification.reference_id === buddyId
          ? {
              ...notification,
              buddy: notification.buddy
                ? { ...notification.buddy, status: 'declined' }
                : notification.buddy,
            }
          : notification
      )));
    } catch (error: any) {
      Alert.alert('Could not update buddy tag', error?.message || 'Please try again.');
    } finally {
      setDecliningBuddyIds((previous) => {
        const next = new Set(previous);
        next.delete(buddyId);
        return next;
      });
    }
  }, [currentUserId]);

  const renderIcon = (item: NotificationRow) => {
    if (item.type === 'cheer' || item.type === 'comment_cheer') return <Beer color={colors.primary} size={24} />;
    if (item.type === 'hangover_check') return <Coffee color={colors.primary} size={24} />;
    if (item.type === 'comment') return <MessageCircle color={colors.primary} size={24} />;
    if (item.type === 'mention') return <MessageCircle color={colors.primary} size={24} />;
    if (item.type === 'follow') return <UserPlus color={colors.primary} size={24} />;
    if (item.type === 'drinking_buddy_added') return <UserPlus color={colors.primary} size={24} />;
    if (item.type === 'chug_verification') return <Timer color={colors.primary} size={24} />;
    if (item.type === 'beverage_submission') return <Beer color={colors.primary} size={24} />;
    if (item.type === 'session_started') return <MapPin color={colors.primary} size={24} />;
    if (item.type === 'invite_response' && item.invite?.status === 'accepted') {
      return <Check color={colors.success} size={24} />;
    }
    if (item.type === 'invite_response' && item.invite?.status === 'declined') {
      return <XCircle color={colors.danger} size={24} />;
    }
    return <PartyPopper color={colors.primary} size={24} />;
  };

  const renderItem = useCallback(({ item }: { item: NotificationRow }) => {
    if (item.type === 'official_post') {
      const challengeSlug = item.metadata?.challenge_slug?.trim();
      return (
        <View style={[styles.card, !item.read && styles.unreadCard]}>
          <View style={styles.avatarContainer}>
            <View style={styles.officialAvatar}>
              <Image source={beervaLogo} style={styles.officialLogo} />
            </View>
          </View>
          <View style={styles.content}>
            <Text style={styles.username}>Official Beerva</Text>
            <Text style={styles.message}>{getOfficialNotificationTitle(item)}</Text>
            <Text style={styles.officialNotificationBody}>{getOfficialNotificationBody(item)}</Text>
            <Text style={styles.time}>{getTimeAgo(item.created_at)}</Text>
            {challengeSlug ? (
              <TouchableOpacity style={styles.hangoverActionButton} onPress={() => openOfficialChallenge(item)}>
                <Text style={styles.hangoverActionText}>View challenge</Text>
              </TouchableOpacity>
            ) : null}
          </View>
          <View style={styles.iconContainer}>
            <Megaphone color={colors.primary} size={22} />
          </View>
        </View>
      );
    }

    if (item.type.startsWith('mate_challenge_')) {
      return (
        <MateChallengeNotificationCard
          item={item}
          status={item.reference_id ? mateStatuses.get(item.reference_id) || null : null}
          timeAgo={getTimeAgo(item.created_at)}
          onOpen={openMateChallenge}
          onRespond={respondToMateInvite}
        />
      );
    }

    if (item.type === 'weekly_recap') {
      const recapCopy = buildWeeklyRecapCopy(item.metadata);
      return (
        <View style={[styles.card, !item.read && styles.unreadCard]}>
          <View style={styles.avatarContainer}>
            <View style={styles.officialAvatar}>
              <Image source={beervaLogo} style={styles.officialLogo} />
            </View>
          </View>
          <View style={styles.content}>
            <Text style={styles.username}>{recapCopy.title}</Text>
            <Text style={styles.officialNotificationBody}>{recapCopy.body}</Text>
            <Text style={styles.time}>{getTimeAgo(item.created_at)}</Text>
            <TouchableOpacity
              style={styles.hangoverActionButton}
              onPress={() => openRecap(item.metadata?.week_start)}
              activeOpacity={0.76}
              accessibilityRole="button"
              accessibilityLabel="See your week"
            >
              <CalendarCheck color={colors.background} size={16} />
              <Text style={styles.hangoverActionText}>See your week</Text>
            </TouchableOpacity>
          </View>
        </View>
      );
    }

    if (item.type === 'wrapped') {
      const wrappedCopy = buildWrappedLaunchCopy();
      return (
        <View style={[styles.card, !item.read && styles.unreadCard]}>
          <View style={styles.avatarContainer}>
            <View style={styles.officialAvatar}>
              <Image source={beervaLogo} style={styles.officialLogo} />
            </View>
          </View>
          <View style={styles.content}>
            <Text style={styles.username}>{wrappedCopy.title}</Text>
            <Text style={styles.officialNotificationBody}>{wrappedCopy.body}</Text>
            <Text style={styles.time}>{getTimeAgo(item.created_at)}</Text>
            <TouchableOpacity
              style={styles.hangoverActionButton}
              onPress={() => openWrapped(item.id)}
              activeOpacity={0.76}
              accessibilityRole="button"
              accessibilityLabel="Open your Wrapped"
            >
              <PartyPopper color={colors.background} size={16} />
              <Text style={styles.hangoverActionText}>Open your Wrapped</Text>
            </TouchableOpacity>
          </View>
        </View>
      );
    }

    if (item.type === 'friday_nudge') {
      const nudgeCopy = buildFridayNudgeCopy(item.metadata);
      return (
        <View style={[styles.card, !item.read && styles.unreadCard]}>
          <View style={styles.avatarContainer}>
            <View style={styles.officialAvatar}>
              <Image source={beervaLogo} style={styles.officialLogo} />
            </View>
          </View>
          <View style={styles.content}>
            <Text style={styles.username}>{nudgeCopy.title}</Text>
            <Text style={styles.officialNotificationBody}>{nudgeCopy.body}</Text>
            <Text style={styles.time}>{getTimeAgo(item.created_at)}</Text>
            <TouchableOpacity
              style={styles.hangoverActionButton}
              onPress={openRecord}
              activeOpacity={0.76}
              accessibilityRole="button"
              accessibilityLabel="Log a night out"
            >
              <Beer color={colors.background} size={16} />
              <Text style={styles.hangoverActionText}>Log a night</Text>
            </TouchableOpacity>
          </View>
        </View>
      );
    }

    const canRespond = item.type === 'invite'
      && item.invite?.status === 'pending'
      && item.invite.recipient_id === currentUserId;
    const responding = Boolean(item.invite?.id && respondingInviteIds.has(item.invite.id));
    const answeredInvite = item.type === 'invite' && item.invite?.status !== 'pending' ? item.invite : null;
    const canDeclineBuddy = item.type === 'drinking_buddy_added'
      && item.buddy?.status === 'active'
      && item.buddy.buddy_user_id === currentUserId;
    const decliningBuddy = Boolean(item.buddy?.id && decliningBuddyIds.has(item.buddy.id));
    const opensBuddyPost = item.type === 'drinking_buddy_added'
      && item.session?.status === 'published';
    const postTarget = (item.type === 'cheer' || item.type === 'comment' || item.type === 'mention' || item.type === 'comment_cheer' || opensBuddyPost)
      ? getNotificationPostTarget(item)
      : null;
    const opensPost = Boolean(postTarget);
    const opensChugVerification = item.type === 'chug_verification' && Boolean(item.reference_id);
    const opensAdminSubmissions = item.type === 'beverage_submission';
    const ContentWrapper: any = opensPost || opensChugVerification || opensAdminSubmissions ? TouchableOpacity : View;
    const contentWrapperProps = opensAdminSubmissions
      ? {
          onPress: () => openAdminSubmissions(),
          activeOpacity: 0.75,
          accessibilityRole: 'button',
          accessibilityLabel: 'Open beverage submissions',
        }
      : opensChugVerification
      ? {
          onPress: () => openChugVerification(item),
          activeOpacity: 0.75,
          accessibilityRole: 'button',
          accessibilityLabel: 'Open chug verification',
        }
      : opensPost
      ? {
          onPress: () => postTarget && openPost(postTarget),
          activeOpacity: 0.75,
          accessibilityRole: 'button',
          accessibilityLabel: postTarget?.targetType === 'pub_crawl' ? 'Open this pub crawl' : 'Open this post',
        }
      : {};

    return (
      <View style={[styles.card, !item.read && styles.unreadCard]}>
        {item.actor_id ? (
          <TouchableOpacity
            onPress={() => openProfile(item.actor_id as string)}
            style={styles.avatarContainer}
            accessibilityRole="button"
            accessibilityLabel={`Open ${item.profiles?.username || 'their'}'s profile`}
          >
            <CachedImage
              uri={item.profiles?.avatar_url}
              fallbackUri={`https://i.pravatar.cc/150?u=${item.actor_id}`}
              style={styles.avatar}
              recyclingKey={`notification-${item.actor_id}-${item.profiles?.avatar_url || 'fallback'}`}
              accessibilityLabel={`${item.profiles?.username || 'Someone'}'s avatar`}
            />
          </TouchableOpacity>
        ) : null}
        <ContentWrapper style={styles.content} {...contentWrapperProps}>
          <Text style={styles.message}>
            <Text style={styles.username}>{item.profiles?.username || 'Someone'}</Text>
            {item.type === 'comment_cheer' ? ` ${getCommentCheerAction(item.metadata)}` : getNotificationMessage(item)}
          </Text>
          <Text style={styles.time}>{getTimeAgo(item.created_at)}</Text>

          {canRespond ? (
            <View style={styles.inviteActions}>
              <TouchableOpacity
                style={[styles.inviteActionButton, styles.acceptButton]}
                onPress={() => respondToInvite(item, 'accepted')}
                disabled={responding}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityState={{ disabled: responding }}
              >
                {responding ? <ActivityIndicator color={colors.background} size="small" /> : <Check color={colors.background} size={16} />}
                <Text style={styles.inviteActionText}>I'll be there</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.inviteActionButton, styles.declineButton]}
                onPress={() => respondToInvite(item, 'declined')}
                disabled={responding}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityState={{ disabled: responding }}
              >
                <XCircle color={colors.text} size={16} />
                <Text style={[styles.inviteActionText, styles.declineActionText]}>Yeah, nah, I can't</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {answeredInvite ? (
            <Text style={[
              styles.inviteStatusText,
              answeredInvite.status === 'accepted' ? styles.acceptedStatusText : styles.declinedStatusText,
            ]}>
              {getInviteStatusText(answeredInvite.status)}
            </Text>
          ) : null}

          {canDeclineBuddy ? (
            <TouchableOpacity
              style={[styles.declineBuddyButton, decliningBuddy ? styles.inviteActionButtonDisabled : null]}
              onPress={() => declineBuddy(item)}
              disabled={decliningBuddy}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityState={{ disabled: decliningBuddy }}
            >
              {decliningBuddy ? <ActivityIndicator color={colors.text} size="small" /> : <XCircle color={colors.text} size={16} />}
              <Text style={styles.declineBuddyText}>Not with me</Text>
            </TouchableOpacity>
          ) : null}

          {item.type === 'drinking_buddy_added' && item.buddy?.status === 'declined' ? (
            <Text style={styles.inviteStatusText}>Removed from this session</Text>
          ) : null}

          {item.type === 'invite' && item.reference_id && !item.invite ? (
            <Text style={styles.unavailableText}>This invite is no longer available.</Text>
          ) : null}

          {item.type === 'hangover_check' && item.reference_id ? (
            <TouchableOpacity
              style={styles.hangoverActionButton}
              onPress={() => openHangoverRating(item)}
              activeOpacity={0.76}
              accessibilityRole="button"
              accessibilityLabel="Rate hangover"
            >
              <Coffee color={colors.background} size={16} />
              <Text style={styles.hangoverActionText}>Rate hangover</Text>
            </TouchableOpacity>
          ) : null}
        </ContentWrapper>
        <View style={styles.iconContainer}>
          {renderIcon(item)}
        </View>
      </View>
    );
  }, [currentUserId, declineBuddy, decliningBuddyIds, mateStatuses, openAdminSubmissions, openChugVerification, openHangoverRating, openMateChallenge, openOfficialChallenge, openPost, openProfile, openRecap, openRecord, respondToInvite, respondToMateInvite, respondingInviteIds]);

  // Today, This week and Earlier, as header rows between the notifications.
  const listRows = useMemo(() => groupNotificationRows(notifications, new Date()), [notifications]);

  const renderListRow = useCallback(({ item: row, index }: { item: NotificationGroupRow<NotificationRow>; index: number }) => {
    if (row.kind === 'header') {
      return (
        <Text style={[styles.groupHeader, index === 0 ? styles.groupHeaderFirst : null]} accessibilityRole="header">
          {row.title}
        </Text>
      );
    }
    return renderItem({ item: row.notification });
  }, [renderItem]);

  return (
    <View style={styles.container}>
      <View style={[styles.topBar, { paddingTop: screenTopBarPaddingTop }]}>
        <TouchableOpacity style={styles.backButton} onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Go back">
          <ArrowLeft color={colors.text} size={22} />
        </TouchableOpacity>
        <Text style={styles.screenTitle}>Notifications</Text>
        <View style={styles.backButtonPlaceholder} />
      </View>

      {loading ? (
        <View style={styles.loader}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : (
        <FlatList
          data={listRows}
          keyExtractor={(row) => row.key}
          renderItem={renderListRow}
          extraData={{ respondingInviteIds, decliningBuddyIds }}
          initialNumToRender={12}
          maxToRenderPerBatch={12}
          windowSize={7}
          removeClippedSubviews={Platform.OS !== 'web'}
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={[styles.listContent, listRows.length === 0 ? styles.emptyContent : null]}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
          ListEmptyComponent={
            <EmptyState
              title="No notifications"
              text="When someone follows you, cheers your night or comments on it, you'll see it here."
              actions={[{ label: 'Find mates', onPress: () => navigation.navigate('MainTabs', { screen: 'People' }), primary: true }]}
            />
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
  loader: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  listContent: {
    padding: 16,
    gap: spacing.md,
  },
  emptyContent: {
    flexGrow: 1,
  },
  groupHeader: {
    ...typography.h2,
    fontSize: 22,
    lineHeight: 26,
    marginTop: 10,
    marginBottom: -4,
  },
  groupHeaderFirst: {
    marginTop: 0,
  },
  card: {
    flexDirection: 'row',
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    padding: 16,
    alignItems: 'center',
    ...shadows.card,
  },
  unreadCard: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primaryBorder,
  },
  avatarContainer: {
    marginRight: 14,
  },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 2,
    borderColor: colors.primary,
  },
  officialAvatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 2,
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  officialLogo: {
    width: 30,
    height: 30,
    resizeMode: 'contain',
  },
  content: {
    flex: 1,
    justifyContent: 'center',
    minWidth: 0,
  },
  username: {
    fontWeight: '800',
    color: colors.text,
  },
  message: {
    ...typography.body,
    fontSize: 15,
  },
  time: {
    ...typography.caption,
    marginTop: 4,
  },
  officialNotificationBody: {
    ...typography.caption,
    color: colors.text,
    marginTop: 4,
    lineHeight: 18,
  },
  inviteActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
  },
  inviteActionButton: {
    minHeight: 44,
    minWidth: 126,
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  acceptButton: {
    backgroundColor: colors.success,
  },
  declineButton: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  inviteActionText: {
    color: colors.background,
    fontSize: 13,
    fontWeight: '800',
  },
  inviteActionButtonDisabled: {
    opacity: 0.62,
  },
  declineActionText: {
    color: colors.text,
  },
  inviteStatusText: {
    ...typography.caption,
    marginTop: 8,
    fontWeight: '800',
  },
  acceptedStatusText: {
    color: colors.success,
  },
  declinedStatusText: {
    color: colors.textMuted,
  },
  unavailableText: {
    ...typography.caption,
    marginTop: 8,
    color: colors.textMuted,
  },
  declineBuddyButton: {
    alignSelf: 'flex-start',
    minHeight: 44,
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  declineBuddyText: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '900',
  },
  hangoverActionButton: {
    alignSelf: 'flex-start',
    minHeight: 44,
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: colors.primary,
  },
  hangoverActionText: {
    color: colors.background,
    fontSize: 13,
    fontWeight: '900',
  },
  iconContainer: {
    marginLeft: 12,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
