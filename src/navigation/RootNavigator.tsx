import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import {
  createNavigationContainerRef,
  DefaultTheme,
  NavigationContainer,
  type LinkingOptions,
  type NavigatorScreenParams,
  type Theme,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { PlusCircle, Timer, Trophy, User, Users } from 'lucide-react-native';
import { View, ActivityIndicator, Platform, Image, useWindowDimensions } from 'react-native';
import { Session } from '@supabase/supabase-js';

import { supabase } from '../lib/supabase';
import { readStoredSession } from '../lib/authSession';
import { getErrorMessage, withTimeout } from '../lib/timeouts';
import { FeedScreen } from '../screens/FeedScreen';
import { RecordScreen } from '../screens/RecordScreen';
import { ProfileScreen } from '../screens/ProfileScreen';
import { PeopleScreen } from '../screens/PeopleScreen';
import { UserProfileScreen } from '../screens/UserProfileScreen';
import { PubLegendsScreen } from '../screens/PubLegendsScreen';
import { PubLegendDetailScreen } from '../screens/PubLegendDetailScreen';
import { ChallengeDetailScreen } from '../screens/ChallengeDetailScreen';
import { AuthScreen } from '../screens/AuthScreen';
import { ProfileSetupScreen } from '../screens/ProfileSetupScreen';
import { NotificationsScreen } from '../screens/NotificationsScreen';
import { PostDetailScreen } from '../screens/PostDetailScreen';
import { WeeklyRecapScreen } from '../screens/WeeklyRecapScreen';
import { WrappedScreen } from '../screens/WrappedScreen';
import { MateChallengeScreen } from '../screens/MateChallengeScreen';
import { NewMateChallengeScreen } from '../screens/NewMateChallengeScreen';
import { getRecapLaunchParamsFromSearch, RecapLaunchParams } from '../lib/recapLaunchParams';
import { getWrappedLaunchParamsFromSearch, WrappedLaunchParams } from '../lib/wrappedLaunchParams';
import { getMateChallengeLaunchParamsFromSearch, MateChallengeLaunchParams } from '../lib/mateChallengeLaunchParams';
import { EditSessionScreen } from '../screens/EditSessionScreen';
import { HangoverRatingScreen } from '../screens/HangoverRatingScreen';
import { ChugVerificationScreen } from '../screens/ChugVerificationScreen';
import { FakeBeerScreen } from '../screens/FakeBeerScreen';
import { AdminToolsScreen } from '../screens/AdminToolsScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { useActiveSessionClock } from '../lib/useActiveSessionClock';
import { AndroidFloatingTabBar } from './AndroidFloatingTabBar';
import { PushReminderPrompt } from '../components/PushReminderPrompt';
import { colors } from '../theme/colors';
import { floatingTabBarMetrics, radius, shadows } from '../theme/layout';
import { NotificationsProvider, useNotifications } from '../lib/notificationsContext';
import { ChallengeLaunchParams, getChallengeLaunchParamsFromSearch } from '../lib/challengeLaunchParams';
import { getPostLaunchParamsFromSearch, PostLaunchParams } from '../lib/postTargets';
import {
  consumeInitialNativeNotificationTarget,
  NativeNotificationTarget,
  subscribeToNativeNotificationTargets,
} from '../lib/nativeNotificationRouting';
import { syncCurrentTimezone } from '../lib/timezone';
import { BeverageCatalogProvider } from '../lib/beverageCatalogContext';
import { useNativePushLifecycle } from '../lib/useNativePushLifecycle';

const beervaLogo = require('../../assets/beerva-header-logo.png');

type MainTabParamList = {
  Feed: undefined;
  People: undefined;
  Record: undefined;
  Legends: undefined;
  Profile: { showPushReminderHint?: boolean } | undefined;
};

type HangoverLaunchParams = {
  targetType: 'session' | 'pub_crawl';
  targetId: string;
  notificationId?: string | null;
};

type ChugVerificationLaunchParams = {
  attemptId: string;
  notificationId?: string | null;
};

type RootStackParamList = {
  MainTabs: NavigatorScreenParams<MainTabParamList> | undefined;
  UserProfile: { userId: string };
  PubLegendDetail: { pubKey: string; pubId?: string | null; pubName?: string };
  ChallengeDetail: { challengeSlug: string };
  Notifications: undefined;
  PostDetail: {
    targetType?: 'session' | 'pub_crawl';
    targetId?: string;
    sessionId?: string;
    notificationId?: string | null;
  };
  EditSession: { sessionId: string };
  HangoverRating: HangoverLaunchParams;
  ChugVerification: ChugVerificationLaunchParams;
  FakeBeer: undefined;
  AdminTools: { initialSegment?: 'submissions' } | undefined;
  Settings: { showPushReminderHint?: boolean } | undefined;
  WeeklyRecap: { weekStart?: string; notificationId?: string | null } | undefined;
  Wrapped: { notificationId?: string | null } | undefined;
  MateChallenge: { challengeId: string };
  NewMateChallenge: { mateId?: string; challengeId?: string } | undefined;
};

const Tab = createBottomTabNavigator<MainTabParamList>();
const Stack = createNativeStackNavigator<RootStackParamList>();
const navigationRef = createNavigationContainerRef<RootStackParamList>();
const AUTH_BOOTSTRAP_TIMEOUT_MS = 12000;
const PROFILE_CHECK_TIMEOUT_MS = 12000;
const floatingTabBarBackground = colors.surfaceRaised;

const hasCachedUsername = (activeSession: Session | null) => (
  Boolean(activeSession?.user?.user_metadata?.username)
);

const navigationTheme: Theme = {
  ...DefaultTheme,
  dark: true,
  colors: {
    ...DefaultTheme.colors,
    primary: colors.primary,
    background: colors.background,
    card: colors.background,
    text: colors.text,
    border: colors.borderSoft,
    notification: colors.primary,
  },
};

const linking: LinkingOptions<RootStackParamList> = {
  enabled: Platform.OS === 'web' || Platform.OS === 'android',
  prefixes: Platform.OS === 'web' ? [] : ['beerva://'],
  config: {
    initialRouteName: 'MainTabs',
    screens: {
      MainTabs: {
        path: '',
        initialRouteName: 'Feed',
        screens: {
          Feed: '',
          // Home · Compete · Log · Mates · Me. Internal route names stay the
          // same; the old paths keep working as aliases.
          People: { path: 'mates', alias: ['people'] },
          Record: { path: 'log', alias: ['record'] },
          Legends: { path: 'compete', alias: ['legends'] },
          Profile: { path: 'me', alias: ['profile'] },
        },
      },
      UserProfile: 'users/:userId',
      PubLegendDetail: 'pub-legends/:pubKey',
      ChallengeDetail: 'challenges/:challengeSlug',
      Notifications: 'notifications',
      PostDetail: 'posts/:targetType/:targetId',
      EditSession: 'sessions/:sessionId/edit',
      HangoverRating: 'hangover/:targetType/:targetId',
      ChugVerification: 'chug-verification/:attemptId',
      FakeBeer: 'fake-beer',
      AdminTools: 'admin',
      Settings: 'settings',
      WeeklyRecap: 'recap/:weekStart?',
      Wrapped: 'wrapped',
      MateChallenge: 'compete/mate/:challengeId',
      NewMateChallenge: 'challenge-a-mate',
    },
  },
};

const shouldOpenNotificationsFromUrl = () => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('notifications') === '1';
};

const shouldOpenRecordFromUrl = () => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('tab') === 'record';
};

const getHangoverLaunchParamsFromUrl = (): HangoverLaunchParams | null => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  // Handles /?hangover=1&target_type=session&target_id=...
  const params = new URLSearchParams(window.location.search);
  if (params.get('hangover') !== '1') return null;

  const rawTargetType = params.get('target_type') || params.get('target');
  const targetType = rawTargetType === 'pub_crawl' || rawTargetType === 'session'
    ? rawTargetType
    : null;
  const targetId = params.get('target_id') || params.get('id');

  if (!targetType || !targetId) return null;

  return {
    targetType,
    targetId,
    notificationId: params.get('notificationId'),
  };
};

const getPostLaunchParamsFromUrl = (): PostLaunchParams | null => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  return getPostLaunchParamsFromSearch(window.location.search);
};

const getChallengeLaunchParamsFromUrl = (): ChallengeLaunchParams | null => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  return getChallengeLaunchParamsFromSearch(window.location.search);
};

const getChugVerificationLaunchParamsFromUrl = (): ChugVerificationLaunchParams | null => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  if (params.get('chug_verification') !== '1') return null;
  const attemptId = params.get('attempt_id') || params.get('id');
  if (!attemptId) return null;
  return {
    attemptId,
    notificationId: params.get('notificationId'),
  };
};

const clearPostLaunchParams = () => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  url.searchParams.delete('post');
  url.searchParams.delete('post_type');
  url.searchParams.delete('target_type');
  url.searchParams.delete('notificationId');
  window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
};

const clearNotificationLaunchParams = () => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  url.searchParams.delete('notifications');
  url.searchParams.delete('notificationId');
  window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
};

const getRecapLaunchParamsFromUrl = (): RecapLaunchParams | null => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  return getRecapLaunchParamsFromSearch(window.location.search);
};

const clearRecapLaunchParams = () => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  url.searchParams.delete('recap');
  url.searchParams.delete('notificationId');
  window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
};

const getWrappedLaunchParamsFromUrl = (): WrappedLaunchParams | null => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  return getWrappedLaunchParamsFromSearch(window.location.search);
};

const clearWrappedLaunchParams = () => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  url.searchParams.delete('wrapped');
  url.searchParams.delete('notificationId');
  window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
};

const getMateChallengeLaunchParamsFromUrl = (): MateChallengeLaunchParams | null => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  return getMateChallengeLaunchParamsFromSearch(window.location.search);
};

const clearMateChallengeLaunchParams = () => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  url.searchParams.delete('mate_challenge');
  url.searchParams.delete('notificationId');
  window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
};

const clearChallengeLaunchParams = () => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  url.searchParams.delete('challenge');
  url.searchParams.delete('notificationId');
  window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
};

const markNotificationRead = (notificationId?: string | null) => {
  if (!notificationId) return;
  supabase
    .from('notifications')
    .update({ read: true })
    .eq('id', notificationId)
    .then(({ error }) => {
      if (error) console.warn('Could not mark push-opened notification read', error);
    });
};

const clearRecordLaunchParams = () => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  url.searchParams.delete('tab');
  window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
};

const clearHangoverLaunchParams = () => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  url.searchParams.delete('hangover');
  url.searchParams.delete('target_type');
  url.searchParams.delete('target');
  url.searchParams.delete('target_id');
  url.searchParams.delete('id');
  url.searchParams.delete('notificationId');
  window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
};

const clearChugVerificationLaunchParams = () => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  url.searchParams.delete('chug_verification');
  url.searchParams.delete('attempt_id');
  url.searchParams.delete('id');
  url.searchParams.delete('notificationId');
  window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
};

const MainTabs = () => {
  const { unreadCount } = useNotifications();
  const liveClock = useActiveSessionClock();
  const { width: viewportWidth } = useWindowDimensions();
  const floatingTabBarWidth = Math.min(Math.max(viewportWidth - 32, 0), 520);
  const floatingTabBarStyle = {
    position: 'absolute' as const,
    backgroundColor: floatingTabBarBackground,
    height: floatingTabBarMetrics.webHeight,
    // Room for icon + label inside the 60px pill.
    paddingTop: 4,
    paddingBottom: 4,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderTopWidth: 1,
    borderColor: 'rgba(179, 165, 149, 0.18)',
    borderTopColor: 'rgba(179, 165, 149, 0.18)',
    ...shadows.raised,
  };

  return (
  <Tab.Navigator
    backBehavior="history"
    tabBar={Platform.OS === 'android' ? (props) => <AndroidFloatingTabBar {...props} /> : undefined}
    screenOptions={{
      headerShown: false,
      sceneStyle: { backgroundColor: colors.background },
      animation: 'fade',
      tabBarStyle: Platform.OS === 'web'
        ? {
            ...floatingTabBarStyle,
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: floatingTabBarMetrics.webBottom,
            width: floatingTabBarWidth,
            marginHorizontal: 'auto',
            backgroundColor: floatingTabBarBackground,
            height: floatingTabBarMetrics.webHeight,
            borderRadius: radius.pill,
          }
        : {
            display: 'none',
          },
      tabBarLabelStyle: {
        fontSize: 11,
        lineHeight: 14,
        fontWeight: '600',
        marginTop: 1,
        fontFamily: 'Inter_600SemiBold',
      },
      // Keep the icon at its own height so the label below is never squeezed.
      tabBarIconStyle: {
        flexGrow: 0,
        height: 26,
      },
      tabBarItemStyle: {
        paddingVertical: 0,
        marginHorizontal: 2,
        borderRadius: radius.pill,
      },
      tabBarActiveTintColor: colors.primary,
      tabBarInactiveTintColor: colors.textMuted,
    }}
  >
    <Tab.Screen
      name="Feed"
      component={FeedScreen}
      options={{
        tabBarLabel: 'Home',
        tabBarAccessibilityLabel: 'Home',
        tabBarIcon: ({ focused, size }) => (
          <Image
            source={beervaLogo}
            style={{
              width: size,
              height: size,
              resizeMode: 'contain',
              opacity: focused ? 1 : 0.55,
            }}
          />
        ),
        tabBarBadge: unreadCount > 0 ? (unreadCount > 9 ? '9+' : unreadCount) : undefined,
        tabBarBadgeStyle: {
          backgroundColor: colors.danger,
          color: colors.background,
          fontSize: 10,
          fontWeight: '800',
          minWidth: 18,
          height: 18,
          lineHeight: 18,
          borderRadius: 9,
          paddingHorizontal: 4,
        },
      }}
    />
    <Tab.Screen
      name="Legends"
      component={PubLegendsScreen}
      options={{
        tabBarLabel: 'Compete',
        tabBarAccessibilityLabel: 'Compete: challenges and pub legends',
        tabBarIcon: ({ color, size }) => <Trophy color={color} size={size} />
      }}
    />
    <Tab.Screen
      name="Record"
      component={RecordScreen}
      options={{
        tabBarLabel: liveClock.label ?? 'Log',
        tabBarAccessibilityLabel: liveClock.accessibilityLabel,
        tabBarIcon: ({ color, size }) => (
          liveClock.live
            ? <Timer color={colors.primary} size={size} />
            : <PlusCircle color={color} size={size} />
        ),
      }}
    />
    <Tab.Screen
      name="People"
      component={PeopleScreen}
      options={{
        tabBarLabel: 'Mates',
        tabBarAccessibilityLabel: 'Mates',
        tabBarIcon: ({ color, size }) => <Users color={color} size={size} />
      }}
    />
    <Tab.Screen
      name="Profile"
      component={ProfileScreen}
      options={{
        tabBarLabel: 'Me',
        tabBarAccessibilityLabel: 'Me: your profile',
        tabBarIcon: ({ color, size }) => <User color={color} size={size} />
      }}
    />
  </Tab.Navigator>
  );
};

export const RootNavigator = () => {
  // On web the saved session is known at once, so a signed-in user goes
  // straight to the app while supabase-js refreshes an expired token in the
  // background, instead of watching a spinner until that refresh answers.
  const [storedSession] = useState(() => (Platform.OS === 'web' ? readStoredSession() : null));
  const [session, setSession] = useState<Session | null>(storedSession);
  const [loading, setLoading] = useState(!storedSession);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileCheckedUserId, setProfileCheckedUserId] = useState<string | null>(null);
  const [needsProfileSetup, setNeedsProfileSetup] = useState(false);
  const [navigationReady, setNavigationReady] = useState(false);
  const [pendingNativeNotificationTarget, setPendingNativeNotificationTarget] =
    useState<NativeNotificationTarget | null>(null);
  const profileCheckedUserIdRef = useRef<string | null>(null);
  const profileCheckRequestIdRef = useRef(0);
  const pendingNotificationsOpenRef = useRef(shouldOpenNotificationsFromUrl());
  const pendingRecordOpenRef = useRef(shouldOpenRecordFromUrl());
  const pendingHangoverOpenRef = useRef<HangoverLaunchParams | null>(getHangoverLaunchParamsFromUrl());
  const pendingPostOpenRef = useRef<PostLaunchParams | null>(getPostLaunchParamsFromUrl());
  const pendingChallengeOpenRef = useRef<ChallengeLaunchParams | null>(getChallengeLaunchParamsFromUrl());
  const pendingChugVerificationOpenRef = useRef<ChugVerificationLaunchParams | null>(getChugVerificationLaunchParamsFromUrl());
  const pendingRecapOpenRef = useRef<RecapLaunchParams | null>(getRecapLaunchParamsFromUrl());
  const pendingWrappedOpenRef = useRef<WrappedLaunchParams | null>(getWrappedLaunchParamsFromUrl());
  const pendingMateChallengeOpenRef = useRef<MateChallengeLaunchParams | null>(getMateChallengeLaunchParamsFromUrl());
  const sessionUserId = session?.user?.id ?? null;
  useNativePushLifecycle(sessionUserId);
  const sessionHasCachedUsername = hasCachedUsername(session);

  const openPushReminderProfileHint = useCallback(() => {
    if (!navigationRef.isReady()) return;

    navigationRef.navigate('Settings', { showPushReminderHint: true });
  }, []);

  const handleNativeNotificationTarget = useCallback((target: NativeNotificationTarget) => {
    if (!navigationRef.isReady()) return false;

    if (target.kind === 'hangover') {
      navigationRef.navigate('HangoverRating', {
        targetType: target.targetType,
        targetId: target.targetId,
        notificationId: target.notificationId,
      });
      return true;
    }

    if (target.kind === 'post') {
      navigationRef.navigate('PostDetail', {
        targetType: target.targetType,
        targetId: target.targetId,
        notificationId: target.notificationId,
        sessionId: target.targetType === 'session' ? target.targetId : undefined,
      });
      return true;
    }

    if (target.kind === 'chugVerification') {
      navigationRef.navigate('ChugVerification', {
        attemptId: target.attemptId,
        notificationId: target.notificationId,
      });
      return true;
    }

    if (target.kind === 'challenge') {
      navigationRef.navigate('ChallengeDetail', { challengeSlug: target.challengeSlug });
      markNotificationRead(target.notificationId);
      return true;
    }

    if (target.kind === 'adminTools') {
      navigationRef.navigate('AdminTools', {
        initialSegment: target.initialSegment,
      });
      markNotificationRead(target.notificationId);
      return true;
    }

    if (target.kind === 'wrapped') {
      navigationRef.navigate('Wrapped', { notificationId: target.notificationId });
      markNotificationRead(target.notificationId);
      return true;
    }

    if (target.kind === 'recap') {
      navigationRef.navigate('WeeklyRecap', {
        weekStart: target.weekStart,
        notificationId: target.notificationId,
      });
      markNotificationRead(target.notificationId);
      return true;
    }

    if (target.kind === 'mateChallenge') {
      navigationRef.navigate('MateChallenge', { challengeId: target.challengeId });
      markNotificationRead(target.notificationId);
      return true;
    }

    if (target.kind === 'record') {
      navigationRef.navigate('MainTabs', { screen: 'Record' });
      return true;
    }

    navigationRef.navigate('Notifications');
    markNotificationRead(target.notificationId);
    return true;
  }, []);

  const checkProfileSetup = useCallback(async (activeSession: Session | null, showLoading = false) => {
    const requestId = profileCheckRequestIdRef.current + 1;
    profileCheckRequestIdRef.current = requestId;

    if (!activeSession?.user) {
      setNeedsProfileSetup(false);
      setProfileCheckedUserId(null);
      profileCheckedUserIdRef.current = null;
      setProfileLoading(false);
      return;
    }

    const userId = activeSession.user.id;
    const fallbackNeedsProfileSetup = !hasCachedUsername(activeSession);
    const isFirstCheckForUser = profileCheckedUserIdRef.current !== userId;

    if (isFirstCheckForUser && !fallbackNeedsProfileSetup) {
      setNeedsProfileSetup(false);
      profileCheckedUserIdRef.current = userId;
      setProfileCheckedUserId(userId);
    } else if (isFirstCheckForUser || showLoading) {
      setProfileLoading(true);
    }

    try {
      const { data, error } = await withTimeout(
        supabase
          .from('profiles')
          .select('username')
          .eq('id', userId)
          .maybeSingle(),
        PROFILE_CHECK_TIMEOUT_MS,
        'Profile check is taking too long. Please try again.'
      );

      if (profileCheckRequestIdRef.current !== requestId) return;

      if (error) {
        console.error('Profile setup check error:', error);
        // If the database query failed (e.g. timeout or connection drop),
        // we shouldn't force the user to the setup screen. It creates the illusion
        // of being signed out. Default to false so they can see the feed's network error.
        setNeedsProfileSetup(false);
      } else {
        setNeedsProfileSetup(!data?.username);
      }
      
      profileCheckedUserIdRef.current = userId;
      setProfileCheckedUserId(userId);
    } catch (error) {
      if (profileCheckRequestIdRef.current !== requestId) return;

      console.error('Profile setup check error:', getErrorMessage(error, 'Unknown profile check error'));
      // On network timeout, assume they don't need setup to avoid aggressive redirect.
      setNeedsProfileSetup(false);
      profileCheckedUserIdRef.current = userId;
      setProfileCheckedUserId(userId);
    } finally {
      if (profileCheckRequestIdRef.current === requestId) {
        setProfileLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    let active = true;

    // When a token refresh fails on the network, supabase-js reports no session
    // but keeps it saved; it only clears storage (and says SIGNED_OUT) when the
    // session is really over. So "no session" while one is still saved is a
    // network problem, not a sign-out, and must not show the login screen.
    const applySession = (next: Session | null) => {
      if (!next && Platform.OS === 'web' && readStoredSession()) return;
      setSession(next);
    };

    withTimeout(
      supabase.auth.getSession(),
      AUTH_BOOTSTRAP_TIMEOUT_MS,
      'Session check is taking too long.'
    )
      .then(({ data: { session } }) => {
        if (!active) return;
        applySession(session);
      })
      .catch((error) => {
        if (!active) return;
        console.error('Supabase session error:', getErrorMessage(error, 'Unknown session error'));
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        setSession(null);
      } else {
        applySession(session);
      }
      setLoading(false);
    });

    return () => {
      active = false;
      profileCheckRequestIdRef.current += 1;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    checkProfileSetup(session);
  }, [checkProfileSetup, sessionUserId, sessionHasCachedUsername]);

  useEffect(() => {
    if (!sessionUserId) return;
    syncCurrentTimezone().catch((error) => {
      console.warn('Could not sync profile timezone:', error);
    });
  }, [sessionUserId]);

  useEffect(() => {
    if (Platform.OS === 'web') return undefined;

    let active = true;

    consumeInitialNativeNotificationTarget()
      .then((target) => {
        if (!active || !target) return;
        setPendingNativeNotificationTarget(target);
      })
      .catch((error) => {
        console.warn('Could not read initial native notification response', error);
      });

    const subscription = subscribeToNativeNotificationTargets((target) => {
      setPendingNativeNotificationTarget(target);
    });

    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  const waitingForProfileCheck = Boolean(
    sessionUserId
    && profileCheckedUserId !== sessionUserId
    && !sessionHasCachedUsername
  );

  useEffect(() => {
    if (
      !navigationReady
      || waitingForProfileCheck
      || loading
      || profileLoading
      || needsProfileSetup
      || !sessionUserId
      || !navigationRef.isReady()
    ) {
      return;
    }

    if (
      pendingNativeNotificationTarget
      && handleNativeNotificationTarget(pendingNativeNotificationTarget)
    ) {
      setPendingNativeNotificationTarget(null);
      return;
    }

    const pendingHangoverOpen = pendingHangoverOpenRef.current;
    if (pendingHangoverOpen) {
      pendingHangoverOpenRef.current = null;
      navigationRef.navigate('HangoverRating', pendingHangoverOpen);
      clearHangoverLaunchParams();
      return;
    }

    const pendingPostOpen = pendingPostOpenRef.current;
    if (pendingPostOpen) {
      pendingPostOpenRef.current = null;
      navigationRef.navigate('PostDetail', {
        targetType: pendingPostOpen.targetType,
        targetId: pendingPostOpen.targetId,
        notificationId: pendingPostOpen.notificationId,
        sessionId: pendingPostOpen.targetType === 'session' ? pendingPostOpen.targetId : undefined,
      });
      clearPostLaunchParams();
      return;
    }

    const pendingChugVerificationOpen = pendingChugVerificationOpenRef.current;
    if (pendingChugVerificationOpen) {
      pendingChugVerificationOpenRef.current = null;
      navigationRef.navigate('ChugVerification', pendingChugVerificationOpen);
      clearChugVerificationLaunchParams();
      return;
    }

    const pendingWrappedOpen = pendingWrappedOpenRef.current;
    if (pendingWrappedOpen) {
      pendingWrappedOpenRef.current = null;
      navigationRef.navigate('Wrapped', { notificationId: pendingWrappedOpen.notificationId });
      markNotificationRead(pendingWrappedOpen.notificationId);
      clearWrappedLaunchParams();
      return;
    }

    const pendingRecapOpen = pendingRecapOpenRef.current;
    if (pendingRecapOpen) {
      pendingRecapOpenRef.current = null;
      navigationRef.navigate('WeeklyRecap', {
        weekStart: pendingRecapOpen.weekStart,
        notificationId: pendingRecapOpen.notificationId,
      });
      markNotificationRead(pendingRecapOpen.notificationId);
      clearRecapLaunchParams();
      return;
    }

    const pendingMateChallengeOpen = pendingMateChallengeOpenRef.current;
    if (pendingMateChallengeOpen) {
      pendingMateChallengeOpenRef.current = null;
      navigationRef.navigate('MateChallenge', { challengeId: pendingMateChallengeOpen.challengeId });
      markNotificationRead(pendingMateChallengeOpen.notificationId);
      clearMateChallengeLaunchParams();
      return;
    }

    const pendingChallengeOpen = pendingChallengeOpenRef.current;
    if (pendingChallengeOpen) {
      pendingChallengeOpenRef.current = null;
      navigationRef.navigate('ChallengeDetail', { challengeSlug: pendingChallengeOpen.challengeSlug });
      markNotificationRead(pendingChallengeOpen.notificationId);
      clearChallengeLaunchParams();
      return;
    }

    if (pendingNotificationsOpenRef.current) {
      pendingNotificationsOpenRef.current = false;
      navigationRef.navigate('Notifications');
      clearNotificationLaunchParams();
      return;
    }

    if (!pendingRecordOpenRef.current) return;

    pendingRecordOpenRef.current = false;
    navigationRef.navigate('MainTabs', { screen: 'Record' });
    clearRecordLaunchParams();
  }, [
    handleNativeNotificationTarget,
    loading,
    navigationReady,
    needsProfileSetup,
    pendingNativeNotificationTarget,
    profileLoading,
    sessionUserId,
    waitingForProfileCheck,
  ]);

  if (loading || profileLoading || waitingForProfileCheck) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.background }}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <NavigationContainer ref={navigationRef} linking={linking} onReady={() => setNavigationReady(true)} theme={navigationTheme}>
      {session && session.user ? (
        needsProfileSetup ? (
          <ProfileSetupScreen onComplete={() => checkProfileSetup(session, true)} />
        ) : (
          <BeverageCatalogProvider>
            <NotificationsProvider>
              <>
                <Stack.Navigator
                  screenOptions={{
                    headerShown: false,
                    contentStyle: { backgroundColor: colors.background },
                    animation: 'slide_from_right',
                    gestureEnabled: true,
                  }}
                >
                  <Stack.Screen name="MainTabs" component={MainTabs} />
                  <Stack.Screen name="UserProfile" component={UserProfileScreen} />
                  <Stack.Screen name="PubLegendDetail" component={PubLegendDetailScreen} />
                  <Stack.Screen name="ChallengeDetail" component={ChallengeDetailScreen} />
                  <Stack.Screen name="Notifications" component={NotificationsScreen} />
                  <Stack.Screen name="PostDetail" component={PostDetailScreen} />
                  <Stack.Screen name="EditSession" component={EditSessionScreen} />
                  <Stack.Screen name="HangoverRating" component={HangoverRatingScreen} />
                  <Stack.Screen name="ChugVerification" component={ChugVerificationScreen} />
                  <Stack.Screen name="FakeBeer" component={FakeBeerScreen} options={{ animation: 'none' }} />
                  <Stack.Screen name="AdminTools" component={AdminToolsScreen} />
                  <Stack.Screen name="Settings" component={SettingsScreen} />
                  <Stack.Screen name="WeeklyRecap" component={WeeklyRecapScreen} />
                  <Stack.Screen name="Wrapped" component={WrappedScreen} options={{ animation: 'fade', contentStyle: { backgroundColor: '#1E1712' } }} />
                  <Stack.Screen name="MateChallenge" component={MateChallengeScreen} />
                  <Stack.Screen name="NewMateChallenge" component={NewMateChallengeScreen} options={{ animation: 'slide_from_bottom' }} />
                </Stack.Navigator>
                <PushReminderPrompt onShowProfileHint={openPushReminderProfileHint} />
              </>
            </NotificationsProvider>
          </BeverageCatalogProvider>
        )
      ) : (
        <AuthScreen />
      )}
    </NavigationContainer>
  );
};
