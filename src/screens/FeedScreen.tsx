import React, { useState, useCallback, useEffect, useRef } from 'react';
import { View, Text, StyleSheet, FlatList, Image, ActivityIndicator, RefreshControl, TouchableOpacity, Pressable, Alert, Platform, Animated, Modal, KeyboardAvoidingView, ScrollView } from 'react-native';
import { colors } from '../theme/colors';
import { fontFamily, typography } from '../theme/typography';
import { Beer, ChevronDown, ChevronUp, Edit3, Flame, ImagePlus, Trash2, Bell, AlertTriangle, RefreshCw, MessageCircle, Send, X } from 'lucide-react-native';
import { supabase } from '../lib/supabase';
import { FeedComment, FeedItem, FeedSession, ProfilePreview } from '../lib/feedTypes';
import { fetchFeedPage } from '../lib/feedApi';
import { appendFeedPage } from '../lib/feedPagination';
import { confirmDestructive } from '../lib/dialogs';
import { useFocusEffect, useIsFocused, useNavigation, useScrollToTop } from '@react-navigation/native';
import { CachedImage } from '../components/CachedImage';
import { StreakAvatar } from '../components/StreakAvatar';
import { MentionComposer } from '../components/MentionComposer';
import { MentionText } from '../components/MentionText';
import { CommentCheersButton } from '../components/CommentCheersButton';
import { deletePublicImageUrl } from '../lib/imageUpload';
import { Surface } from '../components/Surface';
import { SkeletonFeedCard } from '../components/Skeleton';
import { feedCardColors, feedCardMetrics, getCompactFeedActionCount } from '../theme/feedCard';
import { radius, shadows } from '../theme/layout';
import { usePwaParityInsets } from '../theme/usePwaParityInsets';
import { hapticLight, hapticMedium, hapticWarning } from '../lib/haptics';
import { useNotifications } from '../lib/notificationsContext';
import { EmptyState } from '../components/EmptyState';
import { FeedList } from '../components/FeedList';
import { usePostViewTracking } from '../lib/usePostViewTracking';
import { useCommentCheers } from '../lib/useCommentCheers';
import { formatNightsInARow, shouldShowNightsInARow } from '../lib/weeklyStreaks';
import { PostViewsSummary } from '../components/PostViewsSummary';
import { PostViewersModal } from '../components/PostViewersModal';
import type { PostViewTarget } from '../lib/postViews';
import { IgnoredDrinkBadge } from '../components/IgnoredDrinkBadge';
import { Receipt, ReceiptLine, ReceiptRow, ReceiptRule } from '../components/Receipt';
import { isWithinPhotoNudgeWindow } from '../lib/postPlace';
import { getBeerLine, getSessionBeerSummary, SessionBeer } from '../lib/sessionBeers';
import {
  formatChugDuration,
  getChugStatSubtitle,
  getVisibleChugStat,
} from '../lib/chugAttempts';
import { getVolumeMl, TrophyDefinition } from '../lib/profileStats';
import { AllTrophiesUnlockedModal, TrophyUnlockModal } from '../components/TrophyUnlockModal';
import { ImageViewerModal } from '../components/ImageViewerModal';
import { openMaps } from '../lib/maps';
import { getErrorMessage } from '../lib/timeouts';
import { PubCrawlFeedCard } from '../components/PubCrawlFeedCard';
import { PubCrawl, PubCrawlComment } from '../lib/pubCrawls';
import { togglePubCrawlCheers, addPubCrawlComment } from '../lib/pubCrawlsApi';
import { calculateAlcoholUnits } from '../lib/alcoholUnits';
import { MentionCandidate } from '../lib/mentions';
import { notifyContentMentionsSafely } from '../lib/mentionNotifications';
import { ChallengeSummary, formatChallengeProgress } from '../lib/challenges';
import { fetchJoinedActiveChallengeSummary, joinChallenge } from '../lib/challengesApi';
import { fetchOfficialPostLinkedChallengeSummaries } from '../lib/officialFeedPostsApi';
import { OfficialFeedPostCard } from '../components/OfficialFeedPostCard';
import { MateChallengeResultCard } from '../components/compete/MateChallengeResultCard';
import { FakeBeerUnlockOverlay } from '../components/FakeBeerUnlockOverlay';
import { OutNowStrip } from '../components/OutNowStrip';
import { HomeContextCard } from '../components/HomeContextCard';
import { useHomeContextCard } from '../lib/useHomeContextCard';
import { formatChallengeCardLine, getStreakNudgeCopy } from '../lib/homeContext';
import { LiveMateSessionsSheet } from '../components/LiveMateSessionsSheet';
import { LiveSessionPhotoPreviewModal } from '../components/LiveSessionPhotoPreviewModal';
import { requestWebMotionPermission } from '../lib/webMotionPermission';
import { useLiveMateSessions } from '../lib/useLiveMateSessions';
import { fetchLiveSessionPhotos } from '../lib/liveMateSessions';
import type { LiveMateSession } from '../lib/liveMateSessions';
import {
  formatDrinkingBuddyNames,
} from '../lib/sessionBuddies';
import {
  getAllSessionPhotoUrls,
  getVisibleSessionPhotoUrls,
  SessionPhoto,
} from '../lib/sessionPhotos';

const beervaLogo = require('../../assets/beerva-header-logo.png');
const cheersLogoSource = beervaLogo;

type SessionCheer = {
  session_id: string;
  user_id: string;
  created_at?: string | null;
};

const isPubCrawlPost = (item: FeedSession | PubCrawl): item is PubCrawl => (
  'userId' in item && 'stops' in item
);

const PULL_REFRESH_THRESHOLD = 65;
const PULL_MAX_DISTANCE = 110;
const FEED_PAGE_SIZE = 20;
const FEED_REQUEST_TIMEOUT_MS = 15000;
const FAKE_BEER_LONG_PRESS_MS = 2000;

type PullIndicatorProps = {
  pullDistance: number;
  refreshing: boolean;
};

const PullIndicator = ({ pullDistance, refreshing }: PullIndicatorProps) => {
  const spin = useRef(new Animated.Value(0)).current;
  const loopRef = useRef<Animated.CompositeAnimation | null>(null);

  useEffect(() => {
    if (refreshing) {
      spin.setValue(0);
      loopRef.current = Animated.loop(
        Animated.timing(spin, { toValue: 1, duration: 900, useNativeDriver: true }),
      );
      loopRef.current.start();
    } else {
      loopRef.current?.stop();
      loopRef.current = null;
    }
    return () => {
      loopRef.current?.stop();
    };
  }, [refreshing, spin]);

  const progress = Math.min(pullDistance / PULL_REFRESH_THRESHOLD, 1);
  const dragRotation = `${progress * 270}deg`;
  const spinRotation = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const rotate = refreshing ? spinRotation : dragRotation;
  const opacity = refreshing ? 1 : Math.max(0.35, progress);

  return (
    <View style={[styles.pullIndicator, { height: refreshing ? 56 : pullDistance }]}>
      <Animated.Image
        source={beervaLogo}
        style={[styles.pullLogo, { opacity, transform: [{ rotate }] }]}
      />
    </View>
  );
};

const getDrinkLabel = (item: FeedSession) => {
  if (item.session_beers.length > 0) {
    return getSessionBeerSummary(item.session_beers);
  }

  const volume = item.volume || 'Pint';
  const quantity = item.quantity || 1;
  const drink = quantity > 1 ? `${quantity} x ${volume}` : volume;
  return `${drink} of ${item.beer_name}`;
};

const isIgnoredBeer = (beer: Pick<SessionBeer, 'excluded_from_stats'>) => beer.excluded_from_stats === true;

const getCountedSessionBeers = (item: FeedSession) => {
  if (item.session_beers.length > 0) {
    return item.session_beers.filter((beer) => !isIgnoredBeer(beer));
  }

  return [{ volume: item.volume, quantity: item.quantity, abv: item.abv ?? null }];
};

const getSessionBeerCount = (item: FeedSession) => {
  if (item.session_beers.length > 0) {
    return getCountedSessionBeers(item).reduce((sum, beer) => sum + (beer.quantity || 1), 0);
  }

  return item.quantity || 1;
};

const getSessionTruePints = (item: FeedSession) => {
  const beers = getCountedSessionBeers(item);

  const pints = beers.reduce((sum, beer) => {
    const volumeMl = getVolumeMl(beer.volume);
    const quantity = beer.quantity || 1;
    return sum + (volumeMl * quantity / 568);
  }, 0);

  return Math.round(pints * 10) / 10;
};

const getSessionUnits = (item: FeedSession) => {
  if (typeof item.units === 'number' && Number.isFinite(item.units)) {
    return item.units;
  }

  const beers = getCountedSessionBeers(item);

  return calculateAlcoholUnits(beers);
};

const getSessionAverageAbv = (item: FeedSession) => {
  const beers = getCountedSessionBeers(item);

  let weightedTotal = 0;
  let volumeTotal = 0;

  beers.forEach((beer) => {
    if (typeof beer.abv !== 'number') return;
    const volumeMl = getVolumeMl(beer.volume);
    const quantity = beer.quantity || 1;
    const countedVolume = volumeMl * quantity;
    weightedTotal += beer.abv * countedVolume;
    volumeTotal += countedVolume;
  });

  if (volumeTotal === 0) return null;
  return Math.round((weightedTotal / volumeTotal) * 10) / 10;
};

const formatStatNumber = (value: number) => (
  Number.isInteger(value) ? String(value) : value.toFixed(1)
);

const getCheersLabel = (count: number) => {
  return `${count} ${count === 1 ? 'Cheer' : 'Cheers'}`;
};

const getCommentsLabel = (count: number) => {
  return `${count} ${count === 1 ? 'comment' : 'comments'}`;
};

type CheersLogoProps = {
  size: 'small' | 'action';
  muted?: boolean;
};

const CheersLogo = React.memo(({ size, muted = false }: CheersLogoProps) => {
  const [imageFailed, setImageFailed] = React.useState(false);
  const logoStyle = size === 'action' ? styles.cheersLogo : styles.cheersLogoSmall;
  const fallbackIconSize = size === 'action' ? 16 : 13;

  if (imageFailed) {
    return (
      <View style={[styles.cheersLogoFallback, logoStyle, muted ? styles.cheersLogoMuted : null]}>
        <Beer color={colors.primary} size={fallbackIconSize} />
      </View>
    );
  }

  return (
    <Image
      source={cheersLogoSource}
      style={[logoStyle, muted ? styles.cheersLogoMuted : null]}
      onError={() => setImageFailed(true)}
    />
  );
});

const getTimeAgo = (dateString: string) => {
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.round(diffMs / 60000);
  if (diffMins < 1) return 'Just now';
  if (diffMins === 1) return '1 min ago';
  if (diffMins < 60) return `${diffMins} mins ago`;
  const diffHours = Math.round(diffMins / 60);
  if (diffHours === 1) return '1 hour ago';
  if (diffHours < 24) return `${diffHours} hours ago`;
  const diffDays = Math.round(diffHours / 24);
  if (diffDays === 1) return '1 day ago';
  return `${diffDays} days ago`;
};

type FeedSessionCardProps = {
  item: FeedSession;
  currentUserId: string | null;
  isCheering: boolean;
  onDeleteSession: (session: FeedSession) => void;
  onEditSession: (session: FeedSession) => void;
  onOpenCheers: (session: FeedSession) => void;
  onOpenViewers?: (target: PostViewTarget) => void;
  onOpenComments: (session: FeedSession) => void;
  onOpenProfile: (userId: string) => void;
  onImagePress: (url: string) => void;
  onToggleCheers: (session: FeedSession) => void;
};

export const FeedSessionCard = React.memo(({
  item,
  currentUserId,
  isCheering,
  onDeleteSession,
  onEditSession,
  onOpenCheers,
  onOpenViewers,
  onOpenComments,
  onOpenProfile,
  onImagePress,
  onToggleCheers,
}: FeedSessionCardProps) => {
  const isOwnPost = item.user_id === currentUserId;
  const viewsCount = item.views_count ?? 0;
  const showViews = isOwnPost && viewsCount > 0 && Boolean(onOpenViewers);
  const username = item.profiles?.username || 'Unknown';
  const latestComments = item.comments.slice(-2);
  const cheerNames = item.cheer_profiles
    .slice(0, 3)
    .map((profile) => profile.username || 'Someone')
    .join(', ');
  const cheerPeople = `${item.cheers_count} ${item.cheers_count === 1 ? 'person' : 'people'}`;
  const cheerSummary = cheerNames
    ? `Cheers from ${cheerNames}${item.cheers_count > 3 ? ` +${item.cheers_count - 3}` : ''}`
    : `Cheers from ${cheerPeople}`;
  const beerCount = getSessionBeerCount(item);
  const truePints = getSessionTruePints(item);
  const units = getSessionUnits(item);
  const averageAbv = getSessionAverageAbv(item);
  const beerBreakdownRows = item.session_beers.map((beer, index) => ({
    key: beer.id || beer.clientId || `${beer.beer_name}-${beer.volume}-${index}`,
    line: getBeerLine(beer),
    excludedFromStats: isIgnoredBeer(beer),
  }));
  const hasIgnoredDrinks = item.session_beers.some(isIgnoredBeer);
  const visibleChugStat = getVisibleChugStat(item.session_chug_attempts || []);
  const drinkingBuddyNames = formatDrinkingBuddyNames(item.drinking_buddies || []);
  const [statsExpanded, setStatsExpanded] = React.useState(false);
  const cheersScale = React.useRef(new Animated.Value(1)).current;
  const overlayOpacity = React.useRef(new Animated.Value(0)).current;
  const overlayScale = React.useRef(new Animated.Value(0.6)).current;
  const lastTapRef = React.useRef(0);
  const pendingImageOpenRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const [mediaWidth, setMediaWidth] = React.useState(0);
  const [activePhotoIndex, setActivePhotoIndex] = React.useState(0);
  const sessionPhotoUrls = React.useMemo(
    () => getVisibleSessionPhotoUrls(item.session_photos, item.image_url),
    [item.image_url, item.session_photos]
  );
  const sessionPhotoSignature = sessionPhotoUrls.join('|');
  // Own posts without a photo get a nudge while the night is still fresh.
  const showPhotoNudge = isOwnPost && sessionPhotoUrls.length === 0 && isWithinPhotoNudgeWindow(item.created_at, new Date());

  React.useEffect(() => () => {
    if (pendingImageOpenRef.current) {
      clearTimeout(pendingImageOpenRef.current);
    }
  }, []);

  React.useEffect(() => {
    setActivePhotoIndex(0);
  }, [sessionPhotoSignature]);

  const playOverlay = React.useCallback(() => {
    overlayOpacity.setValue(0);
    overlayScale.setValue(0.6);
    Animated.parallel([
      Animated.sequence([
        Animated.timing(overlayOpacity, { toValue: 1, duration: 120, useNativeDriver: true }),
        Animated.delay(280),
        Animated.timing(overlayOpacity, { toValue: 0, duration: 220, useNativeDriver: true }),
      ]),
      Animated.spring(overlayScale, { toValue: 1.15, tension: 200, friction: 6, useNativeDriver: true }),
    ]).start();
  }, [overlayOpacity, overlayScale]);

  const triggerCheers = React.useCallback(() => {
    hapticMedium();
    Animated.sequence([
      Animated.spring(cheersScale, { toValue: 1.18, tension: 300, friction: 6, useNativeDriver: true }),
      Animated.spring(cheersScale, { toValue: 1, tension: 200, friction: 8, useNativeDriver: true }),
    ]).start();
    onToggleCheers(item);
  }, [cheersScale, item, onToggleCheers]);

  const handleCheersPress = triggerCheers;

  const toggleStats = React.useCallback(() => {
    hapticLight();
    setStatsExpanded((previous) => !previous);
  }, []);

  const handleImagePress = React.useCallback((imageUrl: string) => {
    if (!imageUrl) return;

    const now = Date.now();
    if (now - lastTapRef.current < 280) {
      lastTapRef.current = 0;
      if (pendingImageOpenRef.current) {
        clearTimeout(pendingImageOpenRef.current);
        pendingImageOpenRef.current = null;
      }
      if (isOwnPost || !currentUserId || item.has_cheered) {
        playOverlay();
        return;
      }
      playOverlay();
      triggerCheers();
    } else {
      lastTapRef.current = now;
      if (pendingImageOpenRef.current) {
        clearTimeout(pendingImageOpenRef.current);
      }
      pendingImageOpenRef.current = setTimeout(() => {
        pendingImageOpenRef.current = null;
        lastTapRef.current = 0;
        onImagePress(imageUrl);
      }, 280);
    }
  }, [currentUserId, isOwnPost, item.has_cheered, onImagePress, playOverlay, triggerCheers]);

  const handlePhotoScroll = React.useCallback((event: any) => {
    if (!mediaWidth) return;
    const offsetX = event.nativeEvent.contentOffset.x;
    const nextIndex = Math.round(offsetX / mediaWidth);
    const clampedIndex = Math.max(0, Math.min(nextIndex, sessionPhotoUrls.length - 1));
    setActivePhotoIndex((currentIndex) => currentIndex === clampedIndex ? currentIndex : clampedIndex);
  }, [mediaWidth, sessionPhotoUrls.length]);

  return (
    <Surface padded={false} style={styles.card}>
      <View style={styles.cardHeader}>
        <TouchableOpacity
          style={styles.avatarLink}
          onPress={() => onOpenProfile(item.user_id)}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel={`Open ${username}'s profile`}
        >
          <StreakAvatar
            uri={item.profiles?.avatar_url}
            fallbackUri={`https://i.pravatar.cc/150?u=${item.user_id}`}
            size={38}
            style={styles.avatar}
            recyclingKey={`avatar-${item.user_id}-${item.profiles?.avatar_url || 'fallback'}`}
            accessibilityLabel={`${username}'s avatar`}
            streak={item.author_current_streak || 0}
            weeklyStreak={item.author_weekly_streak || 0}
          />
        </TouchableOpacity>
        <View style={styles.headerText}>
          <TouchableOpacity
            style={styles.placeLink}
            onPress={() => openMaps(item.pub_name)}
            activeOpacity={0.7}
            accessibilityRole="link"
            accessibilityLabel={`Open ${item.pub_name} in Maps`}
          >
            <Text style={styles.placeTitle} numberOfLines={2}>{item.pub_name}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.bylineRow}
            onPress={() => onOpenProfile(item.user_id)}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel={`${username}, ${getTimeAgo(item.created_at)}`}
          >
            <Text style={styles.userName} numberOfLines={1}>{username}</Text>
            <Text style={styles.timeText} numberOfLines={1}>{getTimeAgo(item.created_at)}</Text>
          </TouchableOpacity>
          {shouldShowNightsInARow(item.nights_in_a_row) ? (
            <View style={styles.nightsInARowRow}>
              <Flame color={colors.primary} size={14} />
              <Text style={styles.nightsInARowText} numberOfLines={1}>
                {formatNightsInARow(item.nights_in_a_row as number)}
              </Text>
            </View>
          ) : null}
        </View>
        {isOwnPost ? (
          <View style={styles.ownerActions}>
            {/* 44 px to tap, a small circle to see. */}
            <TouchableOpacity
              style={styles.ownerActionTouch}
              onPress={() => onEditSession(item)}
              accessibilityRole="button"
              accessibilityLabel="Edit post"
            >
              <View style={styles.editButton}>
                <Edit3 color={colors.primary} size={17} />
              </View>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.ownerActionTouch}
              onPress={() => onDeleteSession(item)}
              accessibilityRole="button"
              accessibilityLabel="Delete post"
            >
              <View style={styles.deleteButton}>
                <Trash2 color={colors.danger} size={18} />
              </View>
            </TouchableOpacity>
          </View>
        ) : null}
      </View>

      {item.comment ? (
        <View style={styles.commentTop}>
          <MentionText
            text={item.comment}
            mentions={item.mentions || []}
            style={styles.commentText}
            onMentionPress={onOpenProfile}
          />
        </View>
      ) : null}

      {sessionPhotoUrls.length > 0 ? (
        <View style={styles.imagePressable}>
          <View
            style={styles.imageWrap}
            onLayout={(event) => setMediaWidth(event.nativeEvent.layout.width)}
          >
            <ScrollView
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              onScroll={handlePhotoScroll}
              onMomentumScrollEnd={handlePhotoScroll}
              scrollEventThrottle={16}
              snapToInterval={mediaWidth || undefined}
              decelerationRate="fast"
              style={styles.sessionPhotoScroller}
            >
              {sessionPhotoUrls.map((imageUrl, index) => (
                <Pressable
                  key={`${item.id}-${imageUrl}`}
                  onPress={() => handleImagePress(imageUrl)}
                  style={({ pressed }) => [
                    styles.sessionPhotoSlide,
                    { width: mediaWidth || 1 },
                    pressed ? styles.imagePressed : null,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${username}'s session photo ${index + 1}`}
                  accessibilityHint="Tap to view the full image. Press twice quickly to give cheers."
                >
                  <CachedImage
                    uri={imageUrl}
                    style={styles.feedImage}
                    recyclingKey={`session-${item.id}-${index}-${imageUrl}`}
                    accessibilityLabel={`${username}'s beer session photo ${index + 1}`}
                  />
                </Pressable>
              ))}
            </ScrollView>
            <Animated.View
              pointerEvents="none"
              style={[
                styles.cheerOverlay,
                { opacity: overlayOpacity, transform: [{ scale: overlayScale }] },
              ]}
            >
              <Image source={beervaLogo} style={styles.cheerOverlayLogo} />
            </Animated.View>
            {sessionPhotoUrls.length > 1 ? (
              <View pointerEvents="none" style={styles.photoIndicatorContainer}>
                {sessionPhotoUrls.map((imageUrl, index) => (
                  <View
                    key={`dot-${item.id}-${imageUrl}`}
                    style={[
                      styles.photoDot,
                      index === activePhotoIndex ? styles.photoDotActive : null,
                    ]}
                  />
                ))}
              </View>
            ) : null}
          </View>
        </View>
      ) : showPhotoNudge ? (
        <TouchableOpacity
          style={styles.addPhotoNudge}
          onPress={() => onEditSession(item)}
          activeOpacity={0.78}
          accessibilityRole="button"
          accessibilityLabel="Add a photo to this post"
        >
          <View style={styles.addPhotoIcon}>
            <ImagePlus color={colors.primary} size={18} />
          </View>
          <View style={styles.addPhotoCopy}>
            <Text style={styles.addPhotoTitle}>Add a photo</Text>
            <Text style={styles.addPhotoHint}>Show your mates what the night looked like.</Text>
          </View>
        </TouchableOpacity>
      ) : null}

      <View style={styles.cardContent}>

        <View style={styles.sessionSummary}>
          <View style={styles.summaryRow}>
            <Image source={beervaLogo} style={styles.inlineLogoSmall} />
            <View style={styles.summaryDrinkContent}>
              <Text style={styles.summaryDrinkText} numberOfLines={2}>{getDrinkLabel(item)}</Text>
            </View>
          </View>
        </View>

        <TouchableOpacity
          style={styles.statsToggle}
          onPress={toggleStats}
          activeOpacity={0.74}
          accessibilityRole="button"
          accessibilityLabel={statsExpanded ? 'Hide session stats' : 'Show more session stats'}
          accessibilityState={{ expanded: statsExpanded }}
        >
          <Text style={styles.statsToggleText}>{statsExpanded ? 'Hide stats' : 'More stats'}</Text>
          {statsExpanded ? (
            <ChevronUp color={colors.primary} size={16} />
          ) : (
            <ChevronDown color={colors.primary} size={16} />
          )}
        </TouchableOpacity>

        {statsExpanded ? (
          <View style={styles.statsPanel}>
            <Receipt>
              {beerBreakdownRows.length > 0 && (item.session_beers.length > 1 || hasIgnoredDrinks) ? (
                <>
                  {beerBreakdownRows.map((row) => (
                    <ReceiptLine key={row.key} text={row.line}>
                      <IgnoredDrinkBadge excludedFromStats={row.excludedFromStats} />
                    </ReceiptLine>
                  ))}
                  <ReceiptRule />
                </>
              ) : null}
              <ReceiptRow label="Drinks" value={beerCount} />
              <ReceiptRow label="True pints" value={formatStatNumber(truePints)} />
              <ReceiptRow label="Units" value={formatStatNumber(units)} />
              {averageAbv !== null ? (
                <ReceiptRow label="Avg ABV" value={`${formatStatNumber(averageAbv)}%`} />
              ) : null}
              {visibleChugStat ? (
                visibleChugStat.kind === 'timed' ? (
                  <ReceiptRow
                    label="Fastest chug"
                    value={formatChugDuration(visibleChugStat.attempt.durationMs)}
                    hint={getChugStatSubtitle(visibleChugStat.attempt)}
                  />
                ) : (
                  <ReceiptRow
                    label="Chug verification"
                    variant="text"
                    value={visibleChugStat.kind === 'pending_manual'
                      ? 'Pending manual timing'
                      : 'Chugging verification expired'}
                  />
                )
              ) : null}
            </Receipt>
            {drinkingBuddyNames ? (
              <Text style={styles.buddyStatsText}>
                Drinking buddies: {drinkingBuddyNames}
              </Text>
            ) : null}
          </View>
        ) : null}

        {item.edited_at ? (
          <Text style={styles.editedText}>Edited</Text>
        ) : null}

        {typeof item.hangover_score === 'number' ? (
          <View style={styles.hangoverBadge}>
            <Text style={styles.hangoverBadgeLabel}>Hangover</Text>
            <Text style={styles.hangoverBadgeValue}>{item.hangover_score}/10</Text>
          </View>
        ) : null}
      </View>

      <View style={styles.cardFooter}>
        <Animated.View style={[styles.actionWrapper, { transform: [{ scale: cheersScale }] }]}>
          <TouchableOpacity
            style={[
              styles.actionBtn,
              item.has_cheered ? styles.actionBtnActive : null,
              isOwnPost ? styles.actionBtnDisabled : null,
            ]}
            onPress={handleCheersPress}
            disabled={isOwnPost || isCheering || !currentUserId}
            activeOpacity={0.72}
            accessibilityRole="button"
            accessibilityLabel={`Give cheers to ${username}`}
            accessibilityState={{ disabled: isOwnPost || isCheering || !currentUserId, selected: item.has_cheered }}
          >
            <CheersLogo size="action" muted={!item.has_cheered} />
            <Text style={[styles.actionText, item.has_cheered ? styles.actionTextActive : null]}>
              {getCompactFeedActionCount(item.cheers_count)}
            </Text>
          </TouchableOpacity>
        </Animated.View>
        <TouchableOpacity
          style={styles.actionBtn}
          onPress={() => onOpenComments(item)}
          disabled={!currentUserId}
          activeOpacity={0.72}
          accessibilityRole="button"
          accessibilityLabel={`Open comments for ${username}'s session`}
        >
          <MessageCircle color={colors.textMuted} size={19} />
          <Text style={styles.actionText}>{getCompactFeedActionCount(item.comments_count)}</Text>
        </TouchableOpacity>
      </View>

      {item.cheers_count > 0 || item.comments_count > 0 || showViews ? (
        <View style={styles.engagementPanel}>
          {item.cheers_count > 0 ? (
            <TouchableOpacity
              style={styles.cheerSummaryRow}
              onPress={() => onOpenCheers(item)}
              activeOpacity={0.72}
              accessibilityRole="button"
              accessibilityLabel={`View ${getCheersLabel(item.cheers_count).toLowerCase()}`}
            >
              {item.cheer_profiles.length > 0 ? (
                <View style={styles.cheerAvatarStack}>
                  {item.cheer_profiles.slice(0, 3).map((profile, index) => (
                    <CachedImage
                      key={profile.id}
                      uri={profile.avatar_url}
                      fallbackUri={`https://i.pravatar.cc/150?u=${profile.id}`}
                      style={[styles.cheerAvatar, index > 0 ? styles.cheerAvatarOverlap : null]}
                      recyclingKey={`cheer-${item.id}-${profile.id}-${profile.avatar_url || 'fallback'}`}
                      accessibilityLabel={`${profile.username || 'Someone'} gave cheers`}
                    />
                  ))}
                </View>
              ) : (
                <View style={styles.cheerAvatarStack}>
                  <CheersLogo size="small" />
                </View>
              )}
              <Text style={styles.cheerSummaryText} numberOfLines={1}>
                {cheerSummary}
              </Text>
            </TouchableOpacity>
          ) : null}

          {showViews ? (
            <PostViewsSummary
              count={viewsCount}
              onPress={() => onOpenViewers?.({ targetType: 'session', targetId: item.id })}
            />
          ) : null}

          {latestComments.length > 0 ? (
            <View style={styles.commentPreviewList}>
              {latestComments.map((comment) => (
                <TouchableOpacity
                  key={comment.id}
                  style={styles.commentPreviewRow}
                  accessibilityRole="button"
                  onPress={() => onOpenComments(item)}
                  activeOpacity={0.72}
                >
                  <Text style={styles.commentPreviewText} numberOfLines={2}>
                    <Text style={styles.commentPreviewName}>{comment.profiles?.username || 'Someone'} </Text>
                    {comment.body}
                  </Text>
                </TouchableOpacity>
              ))}
              <TouchableOpacity style={styles.viewCommentsTouch} onPress={() => onOpenComments(item)} activeOpacity={0.72} accessibilityRole="button">
                <Text style={styles.viewCommentsText}>
                  {item.comments_count > latestComments.length
                    ? `View all ${getCommentsLabel(item.comments_count).toLowerCase()}`
                    : getCommentsLabel(item.comments_count)}
                </Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </View>
      ) : null}
    </Surface>
  );
});

export const FeedScreen = ({ route }: any) => {
  const navigation = useNavigation<any>();
  const { feedHeaderPaddingTop, tabContentPaddingBottom } = usePwaParityInsets();
  const [sessions, setSessions] = useState<FeedItem[]>([]);
  const [unlockedTrophies, setUnlockedTrophies] = useState<TrophyDefinition[]>([]);
  const [allTrophiesPrizeVisible, setAllTrophiesPrizeVisible] = useState(false);
  const newlyUnlockedTrophies = route?.params?.newlyUnlockedTrophies;
  const allTrophiesUnlocked = route?.params?.allTrophiesUnlocked;

  useEffect(() => {
    const clearedParams: { newlyUnlockedTrophies?: undefined; allTrophiesUnlocked?: undefined } = {};
    let shouldClearParams = false;

    if (newlyUnlockedTrophies?.length > 0) {
      setUnlockedTrophies(newlyUnlockedTrophies);
      clearedParams.newlyUnlockedTrophies = undefined;
      shouldClearParams = true;
    }

    if (allTrophiesUnlocked === true) {
      setAllTrophiesPrizeVisible(true);
      clearedParams.allTrophiesUnlocked = undefined;
      shouldClearParams = true;
    }

    if (shouldClearParams) {
      navigation.setParams(clearedParams);
    }
  }, [newlyUnlockedTrophies, allTrophiesUnlocked, navigation]);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [followedUserCount, setFollowedUserCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [cheeringSessionIds, setCheeringSessionIds] = useState<Set<string>>(() => new Set());
  const [commentingSession, setCommentingSession] = useState<FeedSession | PubCrawl | null>(null);
  const [cheersSession, setCheersSession] = useState<FeedSession | PubCrawl | null>(null);
  const [viewersTarget, setViewersTarget] = useState<PostViewTarget | null>(null);
  const [commentDraft, setCommentDraft] = useState('');
  const [commentMentions, setCommentMentions] = useState<MentionCandidate[]>([]);
  const [viewingImageUrl, setViewingImageUrl] = useState<string | null>(null);
  const [submittingComment, setSubmittingComment] = useState(false);
  // Cheers on the comments in the open comment sheet.
  const { getCheers: getCommentCheers, toggle: toggleCommentCheer } = useCommentCheers(
    commentingSession && isPubCrawlPost(commentingSession) ? 'pub_crawl' : 'session',
    ((commentingSession?.comments || []) as Array<{ id: string }>).map((comment) => comment.id)
  );
  const [activeChallengeSummary, setActiveChallengeSummary] = useState<ChallengeSummary | null>(null);
  const [officialPostChallengesById, setOfficialPostChallengesById] = useState<Map<string, ChallengeSummary>>(() => new Map());
  const { unreadCount } = useNotifications();
  const [pullDistance, setPullDistance] = useState(0);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [fakeBeerUnlocking, setFakeBeerUnlocking] = useState(false);
  const [liveMateSheetVisible, setLiveMateSheetVisible] = useState(false);
  const { sessions: liveMateSessions, refresh: refreshLiveMateSessions } = useLiveMateSessions();
  const [livePhotoPreviewVisible, setLivePhotoPreviewVisible] = useState(false);
  const [selectedLiveMateSession, setSelectedLiveMateSession] = useState<LiveMateSession | null>(null);
  const [livePhotoPreviewPhotos, setLivePhotoPreviewPhotos] = useState<SessionPhoto[]>([]);
  const [livePhotoPreviewLoading, setLivePhotoPreviewLoading] = useState(false);
  const [livePhotoPreviewError, setLivePhotoPreviewError] = useState<string | null>(null);
  const { card: homeCard, dismiss: dismissHomeCard } = useHomeContextCard({
    userId: currentUserId,
    hasActiveChallenge: Boolean(activeChallengeSummary),
  });
  const sessionsRef = useRef<FeedItem[]>([]);
  const loadedSessionCountRef = useRef(0);
  const loadedCrawlCountRef = useRef(0);
  const loadedOfficialPostCountRef = useRef(0);
  const loadedMateChallengeCountRef = useRef(0);
  const hasMoreRef = useRef(true);
  const loadingMoreRef = useRef(false);
  const refreshingRef = useRef(false);
  const latestRequestIdRef = useRef(0);
  const livePhotoPreviewRequestIdRef = useRef(0);
  const cheeringSessionIdsRef = useRef<Set<string>>(new Set());
  const scrollOffsetY = useRef(0);
  const touchStartY = useRef(0);
  const isPulling = useRef(false);
  const flatListRef = useRef<FlatList>(null);
  const isFeedFocused = useIsFocused();
  const { viewabilityConfig, onViewableItemsChanged } = usePostViewTracking({ currentUserId, isActive: isFeedFocused });

  useScrollToTop(flatListRef);

  useEffect(() => {
    sessionsRef.current = sessions;
  }, [sessions]);

  useEffect(() => {
    hasMoreRef.current = hasMore;
  }, [hasMore]);

  useEffect(() => {
    cheeringSessionIdsRef.current = cheeringSessionIds;
  }, [cheeringSessionIds]);

  const selectedLiveMateSessionStillLive = Boolean(
    selectedLiveMateSession
    && liveMateSessions.some((session) => session.sessionId === selectedLiveMateSession.sessionId)
  );

  // The latest numbers for the mate being previewed, so pints stay current
  // if they add a drink while the preview is open.
  const previewedLiveMateSession = (selectedLiveMateSession
    && liveMateSessions.find((session) => session.sessionId === selectedLiveMateSession.sessionId))
    || selectedLiveMateSession;

  const selectedLiveMateSessionUnavailable = Boolean(
    selectedLiveMateSession
    && liveMateSessions.length > 0
    && !selectedLiveMateSessionStillLive
  );

  const loadLiveSessionPhotos = useCallback(async (session: LiveMateSession) => {
    const requestId = livePhotoPreviewRequestIdRef.current + 1;
    livePhotoPreviewRequestIdRef.current = requestId;

    setLivePhotoPreviewLoading(true);
    setLivePhotoPreviewError(null);
    setLivePhotoPreviewPhotos([]);

    try {
      const photos = await fetchLiveSessionPhotos(session.sessionId);
      if (livePhotoPreviewRequestIdRef.current !== requestId) return;
      setLivePhotoPreviewPhotos(photos);
    } catch (error: any) {
      if (livePhotoPreviewRequestIdRef.current !== requestId) return;
      setLivePhotoPreviewError(getErrorMessage(error, 'Please try again.'));
    } finally {
      if (livePhotoPreviewRequestIdRef.current === requestId) {
        setLivePhotoPreviewLoading(false);
      }
    }
  }, []);

  const openLiveSessionPreview = useCallback((session: LiveMateSession) => {
    setSelectedLiveMateSession(session);
    setLivePhotoPreviewVisible(true);
    loadLiveSessionPhotos(session);
  }, [loadLiveSessionPhotos]);

  const closeLiveSessionPreview = useCallback(() => {
    livePhotoPreviewRequestIdRef.current += 1;
    setLivePhotoPreviewVisible(false);
    setSelectedLiveMateSession(null);
    setLivePhotoPreviewPhotos([]);
    setLivePhotoPreviewLoading(false);
    setLivePhotoPreviewError(null);
  }, []);

  const retryLiveSessionPreview = useCallback(() => {
    if (!selectedLiveMateSession || selectedLiveMateSessionUnavailable) return;
    loadLiveSessionPhotos(selectedLiveMateSession);
  }, [loadLiveSessionPhotos, selectedLiveMateSession, selectedLiveMateSessionUnavailable]);

  useEffect(() => {
    if (liveMateSessions.length === 0) {
      setLiveMateSheetVisible(false);
      closeLiveSessionPreview();
    }
  }, [closeLiveSessionPreview, liveMateSessions.length]);

  useEffect(() => {
    if (!selectedLiveMateSession || selectedLiveMateSessionStillLive) return;

    livePhotoPreviewRequestIdRef.current += 1;
    setLivePhotoPreviewLoading(false);
    setLivePhotoPreviewError(null);
    setLivePhotoPreviewPhotos([]);
  }, [selectedLiveMateSession, selectedLiveMateSessionStillLive]);

  const fetchSessions = useCallback(async ({ reset = false }: { reset?: boolean } = {}) => {
    if (!reset && (loadingMoreRef.current || refreshingRef.current || !hasMoreRef.current)) {
      return;
    }

    const sessionOffset = reset ? 0 : loadedSessionCountRef.current;
    const crawlOffset = reset ? 0 : loadedCrawlCountRef.current;
    const officialOffset = reset ? 0 : loadedOfficialPostCountRef.current;
    const mateOffset = reset ? 0 : loadedMateChallengeCountRef.current;
    const requestId = latestRequestIdRef.current + 1;
    latestRequestIdRef.current = requestId;
    const isLatestRequest = () => requestId === latestRequestIdRef.current;

    if (reset) {
      refreshingRef.current = true;
      loadingMoreRef.current = false;
      setLoadingMore(false);
      setLoading(sessionsRef.current.length === 0);
      setFetchError(null);
    } else {
      loadingMoreRef.current = true;
      setLoadingMore(true);
    }

    try {
      const result = await fetchFeedPage({
        sessionOffset,
        crawlOffset,
        officialOffset,
        mateOffset,
        pageSize: FEED_PAGE_SIZE,
        timeoutMs: FEED_REQUEST_TIMEOUT_MS,
      });

      if (!isLatestRequest()) return;

      setCurrentUserId(result.currentUserId);
      setFollowedUserCount(result.followedUserCount);
      loadedSessionCountRef.current = sessionOffset + result.loadedSessionCount;
      loadedCrawlCountRef.current = crawlOffset + result.loadedCrawlCount;
      loadedOfficialPostCountRef.current = officialOffset + result.loadedOfficialPostCount;
      loadedMateChallengeCountRef.current = mateOffset + result.loadedMateChallengeCount;
      setHasMore(result.hasMore);
      hasMoreRef.current = result.hasMore;

      setOfficialPostChallengesById((previous) => {
        const next = reset ? new Map<string, ChallengeSummary>() : new Map(previous);
        result.officialPostChallengesById.forEach((challenge, id) => next.set(id, challenge));
        return next;
      });

      setSessions((previous) => {
        // Append-only: never re-sort items the user has already scrolled past.
        // Sources paginate independently, so a global re-sort would relocate
        // already-shown sparse-source items and glitch the scroll. appendFeedPage
        // de-dupes and appends only the new page.
        const nextSessions = reset ? result.items : appendFeedPage(previous, result.items);
        sessionsRef.current = nextSessions;
        return nextSessions;
      });
    } catch (error: any) {
      const message = getErrorMessage(error, 'Could not load feed.');
      console.error('Feed fetch error:', message);
      if (isLatestRequest()) {
        setFetchError(message);
      }
    } finally {
      if (reset) {
        if (isLatestRequest()) {
          refreshingRef.current = false;
          setRefreshing(false);
        }
      } else {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      }

      if (isLatestRequest()) {
        setLoading(false);
      }
    }
  }, []);

  const fetchActiveChallengeSummary = useCallback(async () => {
    try {
      const summary = await fetchJoinedActiveChallengeSummary();
      setActiveChallengeSummary(summary);
    } catch (error) {
      console.error('Active challenge summary fetch error:', error);
      setActiveChallengeSummary(null);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      fetchSessions({ reset: true });
      fetchActiveChallengeSummary();
    }, [fetchActiveChallengeSummary, fetchSessions])
  );

  useFocusEffect(
    useCallback(() => {
      refreshLiveMateSessions();
    }, [refreshLiveMateSessions])
  );

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const previous = document.body.style.overscrollBehaviorY;
    document.body.style.overscrollBehaviorY = 'contain';
    return () => {
      document.body.style.overscrollBehaviorY = previous;
    };
  }, []);

  const handleScroll = (e: any) => {
    scrollOffsetY.current = e.nativeEvent.contentOffset.y;
  };

  const handleTouchStart = (e: any) => {
    if (Platform.OS !== 'web' || refreshing) return;
    if (scrollOffsetY.current > 0) {
      isPulling.current = false;
      return;
    }
    const touch = e.nativeEvent.touches?.[0];
    if (!touch) return;
    touchStartY.current = touch.pageY;
    isPulling.current = true;
  };

  const reachedThresholdRef = useRef(false);
  const handleTouchMove = (e: any) => {
    if (Platform.OS !== 'web' || !isPulling.current || refreshing) return;
    if (scrollOffsetY.current > 0) {
      isPulling.current = false;
      reachedThresholdRef.current = false;
      setPullDistance(0);
      return;
    }
    const touch = e.nativeEvent.touches?.[0];
    if (!touch) return;
    const delta = touch.pageY - touchStartY.current;
    if (delta > 0) {
      const next = Math.min(delta * 0.55, PULL_MAX_DISTANCE);
      if (next >= PULL_REFRESH_THRESHOLD && !reachedThresholdRef.current) {
        reachedThresholdRef.current = true;
        hapticLight();
      } else if (next < PULL_REFRESH_THRESHOLD) {
        reachedThresholdRef.current = false;
      }
      setPullDistance(next);
    } else {
      reachedThresholdRef.current = false;
      setPullDistance(0);
    }
  };

  const handleTouchEnd = () => {
    if (Platform.OS !== 'web' || !isPulling.current) return;
    isPulling.current = false;
    reachedThresholdRef.current = false;
    if (pullDistance >= PULL_REFRESH_THRESHOLD && !refreshing) {
      setRefreshing(true);
      fetchSessions({ reset: true });
      fetchActiveChallengeSummary();
    }
    setPullDistance(0);
  };

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    fetchSessions({ reset: true });
    fetchActiveChallengeSummary();
  }, [fetchActiveChallengeSummary, fetchSessions]);

  const loadMoreSessions = useCallback(() => {
    fetchSessions({ reset: false });
  }, [fetchSessions]);

  const openProfile = useCallback((userId: string) => {
    if (userId === currentUserId) {
      navigation.navigate('Profile');
      return;
    }

    const parentNavigation = navigation.getParent?.();
    (parentNavigation || navigation).navigate('UserProfile', { userId });
  }, [currentUserId, navigation]);

  const handleJoinOfficialPostChallenge = useCallback(async (challenge: ChallengeSummary) => {
    await joinChallenge(challenge.id);

    const loadedOfficialPosts = sessionsRef.current
      .filter((item): item is Extract<FeedItem, { type: 'official_post' }> => item.type === 'official_post')
      .map((item) => item.post);

    const [summaries, activeSummary] = await Promise.all([
      fetchOfficialPostLinkedChallengeSummaries(loadedOfficialPosts),
      fetchJoinedActiveChallengeSummary(),
    ]);
    setOfficialPostChallengesById(summaries);
    setActiveChallengeSummary(activeSummary);
  }, []);

  const editSession = useCallback((session: FeedSession) => {
    navigation.navigate('EditSession', { sessionId: session.id });
  }, [navigation]);

  const openPeople = useCallback(() => {
    navigation.navigate('People');
  }, [navigation]);

  const openComments = useCallback((session: FeedSession | PubCrawl) => {
    setCommentingSession(session);
    setCommentDraft('');
    setCommentMentions([]);
  }, []);

  const closeComments = useCallback(() => {
    setCommentingSession(null);
    setCommentDraft('');
    setCommentMentions([]);
    setSubmittingComment(false);
  }, []);

  const openCheers = useCallback((session: FeedSession | PubCrawl) => {
    setCheersSession(session);
  }, []);

  const closeCheers = useCallback(() => {
    setCheersSession(null);
  }, []);

  const openViewers = useCallback((target: PostViewTarget) => {
    setViewersTarget(target);
  }, []);

  const closeViewers = useCallback(() => {
    setViewersTarget(null);
  }, []);

  const openViewerProfile = useCallback((userId: string) => {
    setViewersTarget(null);
    openProfile(userId);
  }, [openProfile]);

  const submitComment = useCallback(async () => {
    const cleanComment = commentDraft.trim();
    if (!currentUserId || !commentingSession || !cleanComment || submittingComment) return;

    setSubmittingComment(true);
    try {
      const { data: profileData, error: profileError } = await supabase
        .from('profiles')
        .select('id, username, avatar_url')
        .eq('id', currentUserId)
        .maybeSingle();

      if (profileError) {
        console.error('Comment profile fetch error:', profileError);
      }

      const currentProfile: ProfilePreview | null = profileData
        ? {
            id: profileData.id,
            username: profileData.username,
            avatar_url: profileData.avatar_url,
          }
        : null;

      if (isPubCrawlPost(commentingSession)) {
        const data = await addPubCrawlComment(commentingSession.id, cleanComment);
        const nextComment: PubCrawlComment = {
          id: data.id,
          crawlId: data.pub_crawl_id,
          userId: data.user_id,
          body: data.body,
          createdAt: data.created_at,
          updatedAt: data.updated_at,
          mentions: [],
          profile: currentProfile
            ? {
                id: currentProfile.id,
                username: currentProfile.username || null,
                avatarUrl: currentProfile.avatar_url || null,
              }
            : null,
        };

        setSessions((previous) => {
          const nextSessions = previous.map((feedItem) => {
            if (feedItem.type !== 'pub_crawl' || feedItem.id !== commentingSession.id) return feedItem;
            return {
              ...feedItem,
              crawl: {
                ...feedItem.crawl,
                comments: [...feedItem.crawl.comments, nextComment],
                commentsCount: feedItem.crawl.commentsCount + 1,
              },
            };
          });
          sessionsRef.current = nextSessions;
          return nextSessions;
        });

        setCommentingSession((current) => {
          if (!current || !isPubCrawlPost(current) || current.id !== commentingSession.id) return current;
          return {
            ...current,
            comments: [...current.comments, nextComment],
            commentsCount: current.commentsCount + 1,
          };
        });

        setCommentDraft('');
        setCommentMentions([]);
        hapticLight();

        notifyContentMentionsSafely({
          targetType: 'pub_crawl',
          targetId: commentingSession.id,
          surface: 'comment',
          sourceId: data.id,
          text: cleanComment,
          mentions: commentMentions,
        });

        if (commentingSession.userId !== currentUserId) {
          const { error: notifError } = await supabase.from('notifications').insert({
            user_id: commentingSession.userId,
            actor_id: currentUserId,
            type: 'comment',
            reference_id: commentingSession.id,
            metadata: { target_type: 'pub_crawl' },
          });
          if (notifError) console.error('Comment notification insert error:', notifError);
        }
        return;
      }

      const { data, error } = await supabase
        .from('session_comments')
        .insert({
          session_id: commentingSession.id,
          user_id: currentUserId,
          body: cleanComment,
        })
        .select('id, session_id, user_id, body, created_at, updated_at')
        .single();

      if (error) throw error;

      const nextComment: FeedComment = {
        ...(data as Omit<FeedComment, 'profiles'>),
        profiles: currentProfile,
        mentions: [],
      };

      setSessions((previous) => {
        const nextSessions = previous.map((feedItem) => {
          if (feedItem.type !== 'session' || feedItem.id !== commentingSession.id) return feedItem;
          return {
            ...feedItem,
            session: {
              ...feedItem.session,
              comments: [...feedItem.session.comments, nextComment],
              comments_count: feedItem.session.comments_count + 1,
            }
          };
        });
        sessionsRef.current = nextSessions;
        return nextSessions;
      });

      setCommentingSession((current) => {
        if (!current || ('crawlId' in nextComment)) return current;
        if (current.id !== commentingSession.id) return current;
        return {
          ...current,
          comments: [...(current as FeedSession).comments, nextComment],
          comments_count: (current as FeedSession).comments_count + 1,
        } as FeedSession;
      });
      setCommentDraft('');
      setCommentMentions([]);
      hapticLight();

      notifyContentMentionsSafely({
        targetType: 'session',
        targetId: commentingSession.id,
        surface: 'comment',
        sourceId: data.id,
        text: cleanComment,
        mentions: commentMentions,
      });

      if ('user_id' in commentingSession && commentingSession.user_id !== currentUserId) {
        const { error: notifError } = await supabase.from('notifications').insert({
          user_id: commentingSession.user_id,
          actor_id: currentUserId,
          type: 'comment',
          reference_id: commentingSession.id,
          metadata: { target_type: 'session' },
        });
        if (notifError) console.error('Comment notification insert error:', notifError);
      }
    } catch (error: any) {
      console.error('Submit comment error:', error);
      Alert.alert('Could not post comment', error?.message || 'Please try again.');
    } finally {
      setSubmittingComment(false);
    }
  }, [commentDraft, commentMentions, commentingSession, currentUserId, submittingComment]);

  const toggleCheers = useCallback(async (item: FeedSession) => {
    if (!currentUserId || item.user_id === currentUserId || cheeringSessionIdsRef.current.has(item.id)) {
      return;
    }

    const nextHasCheered = !item.has_cheered;
    const previousHasCheered = item.has_cheered;
    const previousCheersCount = item.cheers_count;
    const previousCheerProfiles = item.cheer_profiles;

    const pendingCheers = new Set(cheeringSessionIdsRef.current);
    pendingCheers.add(item.id);
    cheeringSessionIdsRef.current = pendingCheers;
    setCheeringSessionIds(pendingCheers);

    setSessions((previous) => {
      const nextSessions = previous.map((feedItem) => {
        if (feedItem.type !== 'session' || feedItem.id !== item.id) return feedItem;

        return {
          ...feedItem,
          session: {
            ...feedItem.session,
            has_cheered: nextHasCheered,
            cheers_count: Math.max(0, previousCheersCount + (nextHasCheered ? 1 : -1)),
            cheer_profiles: nextHasCheered
              ? feedItem.session.cheer_profiles
              : feedItem.session.cheer_profiles.filter((profile: any) => profile.id !== currentUserId),
          }
        };
      });
      sessionsRef.current = nextSessions;
      return nextSessions;
    });

    try {
      if (nextHasCheered) {
        const { error } = await supabase
          .from('session_cheers')
          .insert({
            session_id: item.id,
            user_id: currentUserId,
          });

        if (error && error.code !== '23505') throw error;

        const { data: profileData, error: profileError } = await supabase
          .from('profiles')
          .select('id, username, avatar_url')
          .eq('id', currentUserId)
          .maybeSingle();

        if (profileError) {
          console.error('Cheer profile fetch error:', profileError);
        } else if (profileData) {
          const cheerProfile: ProfilePreview = {
            id: profileData.id,
            username: profileData.username,
            avatar_url: profileData.avatar_url,
          };
          setSessions((previous) => {
            const nextSessions = previous.map((feedItem) => {
              if (feedItem.type !== 'session' || feedItem.id !== item.id) return feedItem;
              if (feedItem.session.cheer_profiles.some((profile: any) => profile.id === cheerProfile.id)) return feedItem;
              return {
                ...feedItem,
                session: {
                  ...feedItem.session,
                  cheer_profiles: [...feedItem.session.cheer_profiles, cheerProfile],
                }
              };
            });
            sessionsRef.current = nextSessions;
            return nextSessions;
          });
          setCheersSession((current) => {
            if (!current || !('cheer_profiles' in current)) return current;
            if (current.id !== item.id || current.cheer_profiles.some((profile: any) => profile.id === cheerProfile.id)) return current;
            return {
              ...current,
              cheer_profiles: [...current.cheer_profiles, cheerProfile],
            } as FeedSession;
          });
        }

        const { error: notifError } = await supabase.from('notifications').insert({
          user_id: item.user_id,
          actor_id: currentUserId,
          type: 'cheer',
          reference_id: item.id,
          metadata: { target_type: 'session' },
        });
        if (notifError) console.error('Cheer notification insert error:', notifError);
      } else {
        const { error } = await supabase
          .from('session_cheers')
          .delete()
          .eq('session_id', item.id)
          .eq('user_id', currentUserId);

        if (error) throw error;

        await supabase.from('notifications')
          .delete()
          .eq('user_id', item.user_id)
          .eq('actor_id', currentUserId)
          .eq('type', 'cheer')
          .eq('reference_id', item.id);

        setCheersSession((current) => {
          if (!current || !('cheer_profiles' in current)) return current;
          if (current.id !== item.id) return current;
          return {
            ...current,
            cheer_profiles: current.cheer_profiles.filter((profile: any) => profile.id !== currentUserId),
          } as FeedSession;
        });
      }
    } catch (error: any) {
      setSessions((previous) => {
        const nextSessions = previous.map((feedItem) => {
          if (feedItem.type !== 'session' || feedItem.id !== item.id) return feedItem;
          return {
            ...feedItem,
            session: {
              ...feedItem.session,
              has_cheered: previousHasCheered,
              cheers_count: previousCheersCount,
              cheer_profiles: previousCheerProfiles,
            }
          };
        });
        sessionsRef.current = nextSessions;
        return nextSessions;
      });
      setCheersSession((current) => {
        if (!current || !('cheer_profiles' in current)) return current;
        if (current.id !== item.id) return current;
        return {
          ...current,
          cheer_profiles: previousCheerProfiles,
        } as FeedSession;
      });
      Alert.alert('Could not update cheers', error?.message || 'Please try again.');
    } finally {
      const nextPendingCheers = new Set(cheeringSessionIdsRef.current);
      nextPendingCheers.delete(item.id);
      cheeringSessionIdsRef.current = nextPendingCheers;
      setCheeringSessionIds(nextPendingCheers);
    }
  }, [currentUserId]);

  const deleteSession = useCallback((session: FeedSession) => {
    if (!currentUserId) return;

    hapticWarning();
    confirmDestructive('Delete Post', 'Remove this beer session from your feed?', 'Delete', async () => {
      const { error } = await supabase
        .from('sessions')
        .delete()
        .eq('id', session.id)
        .eq('user_id', currentUserId);

      if (error) {
        Alert.alert('Error', error.message);
        return;
      }

      setSessions((previous) => {
        const nextSessions = previous.filter((feedSession) => feedSession.id !== session.id);
        sessionsRef.current = nextSessions;
        return nextSessions;
      });
      loadedSessionCountRef.current = Math.max(0, loadedSessionCountRef.current - 1);

      getAllSessionPhotoUrls(session.session_photos, session.image_url).forEach((imageUrl) => {
        deletePublicImageUrl('session_images', imageUrl);
      });
    });
  }, [currentUserId]);

  // One card at a time above the feed: your Wrapped, your week, a streak at
  // risk, or the challenge you're in (see pickHomeContextCard for the order).
  const renderHomeContextCard = useCallback(() => {
    if (!homeCard) return null;

    if (homeCard.kind === 'wrapped') {
      return (
        <HomeContextCard
          kind="wrapped"
          title="Your 2026 Wrapped is here"
          body="Your year in pints, pubs and hangovers. Tap to play."
          accessibilityLabel="Open your 2026 Wrapped"
          onPress={() => {
            dismissHomeCard(homeCard.key);
            navigation.navigate('Wrapped');
          }}
          onDismiss={() => dismissHomeCard(homeCard.key)}
        />
      );
    }

    if (homeCard.kind === 'recap') {
      return (
        <HomeContextCard
          kind="recap"
          title="Your week is ready"
          body="Nights out, units, and which mates were out with you."
          accessibilityLabel="See your week"
          onPress={() => {
            dismissHomeCard(homeCard.key);
            navigation.navigate('WeeklyRecap', { weekStart: homeCard.weekStart });
          }}
          onDismiss={() => dismissHomeCard(homeCard.key)}
        />
      );
    }

    if (homeCard.kind === 'streak') {
      const copy = getStreakNudgeCopy(homeCard.weeks, homeCard.weekday);
      return (
        <HomeContextCard
          kind="streak"
          title={copy.title}
          body={copy.body}
          accessibilityLabel={`${copy.title}. Log a night`}
          onPress={() => navigation.navigate('Record')}
          onDismiss={() => dismissHomeCard(homeCard.key)}
        />
      );
    }

    if (!activeChallengeSummary) return null;

    return (
      <HomeContextCard
        kind="challenge"
        title={activeChallengeSummary.title}
        body={formatChallengeCardLine(
          activeChallengeSummary.currentUserRank,
          formatChallengeProgress(activeChallengeSummary.currentUserProgress, activeChallengeSummary.targetValue, activeChallengeSummary.challengeType, activeChallengeSummary.metricType)
        )}
        accessibilityLabel={`${activeChallengeSummary.title} challenge progress`}
        onPress={() => navigation.navigate('ChallengeDetail', { challengeSlug: activeChallengeSummary.slug })}
      />
    );
  }, [activeChallengeSummary, dismissHomeCard, homeCard, navigation]);

  const renderFeedHeader = useCallback(() => {
    const pullIndicator = Platform.OS === 'web' && (pullDistance || refreshing)
      ? <PullIndicator pullDistance={pullDistance} refreshing={refreshing} />
      : null;
    const contextCard = renderHomeContextCard();
    const hasLiveMates = liveMateSessions.length > 0;

    if (!pullIndicator && !contextCard && !hasLiveMates) return null;

    return (
      <View style={styles.feedHeaderExtras}>
        {pullIndicator}
        <OutNowStrip
          sessions={liveMateSessions}
          onPreviewSession={openLiveSessionPreview}
          onSeeAll={() => setLiveMateSheetVisible(true)}
        />
        {contextCard}
      </View>
    );
  }, [liveMateSessions, openLiveSessionPreview, pullDistance, refreshing, renderHomeContextCard]);

  const renderEmptyFeed = useCallback(() => (
    followedUserCount === 0 ? (
      <EmptyState
        title="Build your beer crew"
        text="Follow your mates to see their nights here alongside your own."
        actions={[{ label: 'Find mates', onPress: openPeople, primary: true }]}
      />
    ) : (
      <EmptyState
        title="Quiet feed"
        text="No one you follow has posted a night yet. Be the first."
        actions={[
          { label: 'Log a night', onPress: () => navigation.navigate('Record'), primary: true },
          { label: 'Find mates', onPress: openPeople },
        ]}
      />
    )
  ), [followedUserCount, navigation, openPeople]);

  const renderFeedFooter = useCallback(() => {
    if (!loadingMore) return null;

    return (
      <View style={styles.footerLoader}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }, [loadingMore]);

  const toggleCrawlCheers = useCallback(async (crawl: PubCrawl) => {
    if (!currentUserId || crawl.userId === currentUserId || cheeringSessionIdsRef.current.has(crawl.id)) {
      return;
    }

    const pendingCheers = new Set(cheeringSessionIdsRef.current);
    pendingCheers.add(crawl.id);
    cheeringSessionIdsRef.current = pendingCheers;
    setCheeringSessionIds(pendingCheers);

    try {
      const isNowCheered = await togglePubCrawlCheers(crawl, currentUserId);
      let cheerProfile: { id: string; username: string | null; avatarUrl: string | null } = {
        id: currentUserId,
        username: null,
        avatarUrl: null,
      };

      if (isNowCheered) {
        const { data: profileData, error: profileError } = await supabase
          .from('profiles')
          .select('id, username, avatar_url')
          .eq('id', currentUserId)
          .maybeSingle();

        if (profileError) {
          console.error('Pub crawl cheer profile fetch error:', profileError);
        } else if (profileData) {
          cheerProfile = {
            id: profileData.id,
            username: profileData.username || null,
            avatarUrl: profileData.avatar_url || null,
          };
        }
      }

      setSessions((previous) => {
        const nextSessions = previous.map((feedItem) => {
          if (feedItem.type !== 'pub_crawl' || feedItem.id !== crawl.id) return feedItem;
          const alreadyCheered = feedItem.crawl.cheerProfiles.some((profile) => profile.id === currentUserId);
          const cheerProfiles = isNowCheered
            ? (
                alreadyCheered
                  ? feedItem.crawl.cheerProfiles
                  : [...feedItem.crawl.cheerProfiles, cheerProfile]
              )
            : feedItem.crawl.cheerProfiles.filter((profile) => profile.id !== currentUserId);

          return {
            ...feedItem,
            crawl: {
              ...feedItem.crawl,
              cheersCount: Math.max(0, feedItem.crawl.cheersCount + (isNowCheered ? (alreadyCheered ? 0 : 1) : (alreadyCheered ? -1 : 0))),
              cheerProfiles,
            }
          };
        });
        sessionsRef.current = nextSessions;
        return nextSessions;
      });

      setCheersSession((current) => {
        if (!current || !isPubCrawlPost(current) || current.id !== crawl.id) return current;
        const alreadyCheered = current.cheerProfiles.some((profile) => profile.id === currentUserId);
        return {
          ...current,
          cheersCount: Math.max(0, current.cheersCount + (isNowCheered ? (alreadyCheered ? 0 : 1) : (alreadyCheered ? -1 : 0))),
          cheerProfiles: isNowCheered
            ? (
                alreadyCheered
                  ? current.cheerProfiles
                  : [...current.cheerProfiles, cheerProfile]
              )
            : current.cheerProfiles.filter((profile) => profile.id !== currentUserId),
        };
      });
    } catch (e: any) {
      Alert.alert('Could not update cheers', e?.message || 'Please try again.');
    } finally {
      const nextPendingCheers = new Set(cheeringSessionIdsRef.current);
      nextPendingCheers.delete(crawl.id);
      cheeringSessionIdsRef.current = nextPendingCheers;
      setCheeringSessionIds(nextPendingCheers);
    }
  }, [currentUserId]);

  const prepareFakeBeerMotion = useCallback(() => {
    void requestWebMotionPermission();
  }, []);

  const startFakeBeerUnlock = useCallback(() => {
    if (fakeBeerUnlocking) return;
    void requestWebMotionPermission();
    hapticMedium();
    setFakeBeerUnlocking(true);
  }, [fakeBeerUnlocking]);

  const openFakeBeer = useCallback(() => {
    setFakeBeerUnlocking(false);
    navigation.navigate('FakeBeer');
  }, [navigation]);

  const renderSession = useCallback(({ item }: { item: FeedItem }) => {
    if (item.type === 'mate_challenge') {
      return (
        <MateChallengeResultCard
          result={item.result}
          onOpen={(challengeId) => navigation.navigate('MateChallenge', { challengeId })}
        />
      );
    }

    if (item.type === 'official_post') {
      return (
        <OfficialFeedPostCard
          post={item.post}
          linkedChallenge={item.post.linkedChallengeId ? officialPostChallengesById.get(item.post.linkedChallengeId) : null}
          onJoinChallenge={handleJoinOfficialPostChallenge}
          onOpenChallenge={(challengeSlug) => navigation.navigate('ChallengeDetail', { challengeSlug })}
          onOpenProfile={openProfile}
          onImagePress={setViewingImageUrl}
        />
      );
    }

    if (item.type === 'pub_crawl') {
      return (
        <PubCrawlFeedCard
          crawl={item.crawl}
          currentUserId={currentUserId}
          isCheering={cheeringSessionIds.has(item.id)}
          onToggleCheer={toggleCrawlCheers}
          onOpenComments={openComments}
          onOpenCheers={openCheers}
          onOpenViewers={openViewers}
          onOpenProfile={openProfile}
          onImagePress={setViewingImageUrl}
        />
      );
    }

    return (
      <FeedSessionCard
        item={item.session}
        currentUserId={currentUserId}
        isCheering={cheeringSessionIds.has(item.id)}
        onDeleteSession={deleteSession}
        onEditSession={editSession}
        onOpenCheers={openCheers}
        onOpenViewers={openViewers}
        onOpenComments={openComments as any}
        onOpenProfile={openProfile}
        onImagePress={setViewingImageUrl}
        onToggleCheers={toggleCheers}
      />
    );
  }, [
    cheeringSessionIds,
    currentUserId,
    deleteSession,
    editSession,
    handleJoinOfficialPostChallenge,
    navigation,
    officialPostChallengesById,
    openCheers,
    openComments,
    openProfile,
    openViewers,
    toggleCheers,
    toggleCrawlCheers,
  ]);

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: feedHeaderPaddingTop }]}>
        <View style={styles.logoContainer}>
          <Image source={beervaLogo} style={styles.logoImage} />
          <TouchableOpacity
            style={styles.logoTextTrigger}
            onPressIn={prepareFakeBeerMotion}
            onLongPress={startFakeBeerUnlock}
            delayLongPress={FAKE_BEER_LONG_PRESS_MS}
            activeOpacity={0.7}
            hitSlop={{ top: 10, right: 10, bottom: 10, left: 6 }}
            accessibilityRole="button"
            accessibilityLabel="Open fake beer"
          >
            <Text style={styles.logoText}>Beerva</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.headerActions}>
          <TouchableOpacity
            style={styles.bellButton}
            onPress={() => navigation.navigate('Notifications')}
            accessibilityRole="button"
            accessibilityLabel="Open notifications"
          >
            <Bell color={colors.text} size={24} />
            {unreadCount > 0 && (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{unreadCount > 9 ? '9+' : unreadCount}</Text>
              </View>
            )}
          </TouchableOpacity>
        </View>
      </View>

      <LiveMateSessionsSheet
        visible={liveMateSheetVisible}
        sessions={liveMateSessions}
        onPreviewSession={openLiveSessionPreview}
        onClose={() => setLiveMateSheetVisible(false)}
      />

      <LiveSessionPhotoPreviewModal
        visible={livePhotoPreviewVisible}
        session={previewedLiveMateSession}
        photos={livePhotoPreviewPhotos}
        loading={livePhotoPreviewLoading}
        error={livePhotoPreviewError}
        unavailable={selectedLiveMateSessionUnavailable}
        onRetry={retryLiveSessionPreview}
        onClose={closeLiveSessionPreview}
      />

      {fetchError && !loading ? (
        <View style={styles.errorBanner}>
          <AlertTriangle color={colors.danger} size={18} />
          <Text style={styles.errorText} numberOfLines={2}>
            {sessions.length > 0 ? 'Couldn’t refresh feed.' : 'Couldn’t load feed.'}
          </Text>
          <TouchableOpacity
            style={styles.retryButton}
            onPress={() => {
              setFetchError(null);
              setRefreshing(true);
              fetchSessions({ reset: true });
            }}
            activeOpacity={0.75}
          >
            <RefreshCw color={colors.background} size={14} />
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {loading ? (
        <View style={styles.scrollContent}>
          <SkeletonFeedCard />
          <SkeletonFeedCard />
          <SkeletonFeedCard />
        </View>
      ) : (
        <FeedList
          ref={flatListRef}
          data={sessions}
          keyExtractor={(item) => item.id}
          renderItem={renderSession}
          getItemType={(item) => item.type}
          extraData={cheeringSessionIds}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: tabContentPaddingBottom },
            sessions.length === 0 ? styles.emptyContent : null,
          ]}
          initialNumToRender={6}
          maxToRenderPerBatch={6}
          windowSize={7}
          updateCellsBatchingPeriod={60}
          removeClippedSubviews={Platform.OS !== 'web'}
          contentInsetAdjustmentBehavior="automatic"
          onScroll={handleScroll}
          scrollEventThrottle={16}
          viewabilityConfig={viewabilityConfig}
          onViewableItemsChanged={onViewableItemsChanged}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
          refreshControl={
            Platform.OS !== 'web'
              ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />
              : undefined
          }
          onEndReached={loadMoreSessions}
          onEndReachedThreshold={0.45}
          ListHeaderComponent={renderFeedHeader}
          ListEmptyComponent={renderEmptyFeed}
          ListFooterComponent={renderFeedFooter}
        />
      )}

      {unlockedTrophies.length > 0 && (
        <TrophyUnlockModal
          trophy={unlockedTrophies[0]}
          onClose={() => setUnlockedTrophies((prev) => prev.slice(1))}
        />
      )}

      <AllTrophiesUnlockedModal
        visible={allTrophiesPrizeVisible && unlockedTrophies.length === 0}
        onClose={() => setAllTrophiesPrizeVisible(false)}
      />

      <ImageViewerModal
        visible={Boolean(viewingImageUrl)}
        imageUrl={viewingImageUrl}
        onClose={() => setViewingImageUrl(null)}
      />

      <PostViewersModal
        target={viewersTarget}
        onClose={closeViewers}
        onOpenProfile={openViewerProfile}
      />

      {(() => {
        const normalizedCheers = cheersSession 
          ? ('cheerProfiles' in cheersSession 
              ? (cheersSession.cheerProfiles as any[]).map(p => ({ id: p.id, username: p.username, avatar_url: p.avatarUrl } as ProfilePreview)) 
              : cheersSession.cheer_profiles) 
          : [];
        return (
          <Modal
            visible={Boolean(cheersSession)}
            transparent
            animationType="fade"
            onRequestClose={closeCheers}
          >
            <View style={styles.modalBackdrop}>
              <View style={styles.modalSheet}>
                <View style={styles.modalHeader}>
                  <Text style={styles.modalTitle}>Cheers</Text>
                  <TouchableOpacity style={styles.modalCloseButton} onPress={closeCheers}>
                    <X color={colors.text} size={21} />
                  </TouchableOpacity>
                </View>
                <FlatList
                  data={normalizedCheers as any}
                  keyExtractor={(item: any) => item.id}
                  style={styles.modalList}
                  contentContainerStyle={[
                    styles.modalListContent,
                    !normalizedCheers.length ? styles.modalEmptyContent : null,
                  ]}
                  renderItem={({ item }: { item: any }) => (
                    <TouchableOpacity
                      style={styles.personRow}
                      onPress={() => {
                        closeCheers();
                        openProfile(item.id);
                      }}
                      activeOpacity={0.75}
                    >
                      <CachedImage
                        uri={item.avatar_url}
                        fallbackUri={`https://i.pravatar.cc/150?u=${item.id}`}
                        style={styles.personAvatar}
                        recyclingKey={`cheer-${item.id}-${item.avatar_url || 'fallback'}`}
                        accessibilityLabel={`${item.username || 'Someone'}'s avatar`}
                      />
                      <View style={styles.personText}>
                        <Text style={styles.personName}>{item.username || 'Someone'}</Text>
                        <Text style={styles.personMeta}>Gave cheers</Text>
                      </View>
                    </TouchableOpacity>
                  )}
                  ListEmptyComponent={
                    <View style={styles.modalEmptyState}>
                      <Image source={beervaLogo} style={styles.modalEmptyLogo} />
                      <Text style={styles.modalEmptyText}>No cheers yet.</Text>
                    </View>
                  }
                />
              </View>
            </View>
          </Modal>
        );
      })()}

      {(() => {
        const normalizedComments = commentingSession 
          ? (isPubCrawlPost(commentingSession)
              ? (commentingSession.comments as any[]).map(c => ({ id: c.id, user_id: c.userId, body: c.body, created_at: c.createdAt, profiles: c.profile ? { id: c.profile.id, username: c.profile.username, avatar_url: c.profile.avatarUrl } : null, mentions: c.mentions || [] } as FeedComment))
              : commentingSession.comments) 
          : [];
        return (
          <Modal
            visible={Boolean(commentingSession)}
            transparent
            animationType="fade"
            onRequestClose={closeComments}
          >
            <KeyboardAvoidingView
              style={styles.modalBackdrop}
              behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            >
              <View style={styles.modalSheet}>
                <View style={styles.modalHeader}>
                  <Text style={styles.modalTitle}>Comments</Text>
                  <TouchableOpacity style={styles.modalCloseButton} onPress={closeComments}>
                    <X color={colors.text} size={21} />
                  </TouchableOpacity>
                </View>
                <FlatList
                  data={normalizedComments as any}
                  keyExtractor={(item: any) => item.id}
                  style={styles.modalList}
                  contentContainerStyle={[
                    styles.modalListContent,
                    !normalizedComments.length ? styles.modalEmptyContent : null,
                  ]}
                  renderItem={({ item }: { item: any }) => (
                    <View style={styles.commentRow}>
                      <TouchableOpacity
                        onPress={() => {
                          closeComments();
                          openProfile(item.user_id);
                        }}
                        activeOpacity={0.75}
                        accessibilityRole="button"
                        accessibilityLabel={`Open ${item.profiles?.username || 'Someone'}'s profile`}
                      >
                        <CachedImage
                          uri={item.profiles?.avatar_url}
                          fallbackUri={`https://i.pravatar.cc/150?u=${item.user_id}`}
                          style={styles.commentAvatar}
                          recyclingKey={`comment-${item.id}-${item.profiles?.avatar_url || 'fallback'}`}
                          accessibilityLabel={`${item.profiles?.username || 'Someone'}'s avatar`}
                        />
                      </TouchableOpacity>
                      <View style={styles.commentBubble}>
                        <Text style={styles.commentBubbleName}>{item.profiles?.username || 'Someone'}</Text>
                        <MentionText
                          text={item.body}
                          mentions={item.mentions || []}
                          style={styles.commentBubbleText}
                          onMentionPress={(userId) => {
                            closeComments();
                            openProfile(userId);
                          }}
                        />
                        <View style={styles.commentFooter}>
                          <Text style={styles.commentTime}>{getTimeAgo(item.created_at)}</Text>
                          <CommentCheersButton
                            state={getCommentCheers(item.id)}
                            isOwn={item.user_id === currentUserId}
                            authorName={item.profiles?.username || 'Someone'}
                            onPress={() => toggleCommentCheer(item.id)}
                          />
                        </View>
                      </View>
                    </View>
                  )}
                  ListEmptyComponent={
                    <View style={styles.modalEmptyState}>
                      <MessageCircle color={colors.textMuted} size={28} />
                      <Text style={styles.modalEmptyText}>No comments yet.</Text>
                    </View>
                  }
                />
                <View style={styles.commentComposer}>
                  <MentionComposer
                    value={commentDraft}
                    onChangeText={setCommentDraft}
                    mentions={commentMentions}
                    onMentionsChange={setCommentMentions}
                    currentUserId={currentUserId}
                    containerStyle={styles.commentComposerInputContainer}
                    inputStyle={styles.commentComposerInput}
                    placeholder="Add a comment..."
                    placeholderTextColor={colors.textMuted}
                    maxLength={500}
                    multiline
                  />
                  <TouchableOpacity
                    style={[
                      styles.commentSendButton,
                      (!commentDraft.trim() || submittingComment) ? styles.commentSendButtonDisabled : null,
                    ]}
                    onPress={submitComment}
                    disabled={!commentDraft.trim() || submittingComment}
                    activeOpacity={0.75}
                    accessibilityRole="button"
                    accessibilityLabel="Post comment"
                  >
                    {submittingComment ? (
                      <ActivityIndicator color={colors.background} size="small" />
                    ) : (
                      <Send color={colors.background} size={18} />
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            </KeyboardAvoidingView>
          </Modal>
        );
      })()}

      <FakeBeerUnlockOverlay visible={fakeBeerUnlocking} onFilled={openFakeBeer} />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  loader: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  header: {
    paddingHorizontal: 20,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSoft,
    backgroundColor: colors.background,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  bellButton: {
    padding: 8,
    position: 'relative',
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: 4,
    right: 4,
    backgroundColor: colors.danger,
    borderRadius: 10,
    minWidth: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: colors.background,
  },
  badgeText: {
    color: colors.background,
    fontSize: 10,
    fontWeight: '800',
    paddingHorizontal: 3,
  },
  logoContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    minWidth: 0,
  },
  logoTextTrigger: {
    minHeight: 44,
    justifyContent: 'center',
  },
  logoImage: {
    width: 44,
    height: 42,
    marginRight: 12,
    resizeMode: 'contain',
  },
  logoText: {
    fontFamily: 'Righteous_400Regular',
    fontSize: 28,
    color: colors.primary,
  },
  scrollContent: {
    padding: 10,
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
  },
  emptyContent: {
    flexGrow: 1,
  },
  feedHeaderExtras: {
    gap: 10,
    marginBottom: 12,
  },
  pullIndicator: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    marginBottom: 6,
  },
  pullText: {
    ...typography.bodyMuted,
    fontWeight: '700',
    color: colors.primary,
  },
  pullLogo: {
    width: 36,
    height: 34,
    resizeMode: 'contain',
  },
  footerLoader: {
    paddingVertical: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    borderRadius: feedCardMetrics.cardRadius,
    marginBottom: 16,
    overflow: 'hidden',
    backgroundColor: feedCardColors.card,
    borderColor: feedCardColors.border,
    ...shadows.card,
    boxShadow: '0 10px 26px rgba(10, 7, 5, 0.18)',
  },
  cardHeader: {
    flexDirection: 'row',
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 10,
    alignItems: 'flex-start',
    gap: 10,
  },
  avatarLink: {
    paddingTop: 2,
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: feedCardColors.border,
  },
  headerText: {
    flex: 1,
    minWidth: 0,
  },
  placeLink: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
  },
  placeTitle: {
    fontFamily: fontFamily.display,
    fontWeight: '400',
    fontSize: 26,
    lineHeight: 28,
    color: colors.text,
  },
  bylineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    maxWidth: '100%',
    gap: 8,
    marginTop: 3,
    minHeight: 24,
  },
  ownerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: -6,
  },
  ownerActionTouch: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editButton: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  deleteButton: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.dangerSoft,
  },
  userName: {
    ...typography.caption,
    fontFamily: fontFamily.bodySemiBold,
    color: colors.text,
    flexShrink: 1,
  },
  timeText: {
    ...typography.caption,
    fontSize: 13,
  },
  nightsInARowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  nightsInARowText: {
    ...typography.caption,
    fontFamily: fontFamily.bodySemiBold,
    color: colors.primary,
  },
  imagePressable: {
    marginHorizontal: 0,
    borderRadius: feedCardMetrics.mediaRadius,
    overflow: 'hidden',
    backgroundColor: colors.cardMuted,
  },
  imagePressed: {
    opacity: 0.94,
  },
  imageWrap: {
    position: 'relative',
    aspectRatio: 4 / 5,
    maxHeight: 540,
  },
  sessionPhotoScroller: {
    width: '100%',
    height: '100%',
  },
  sessionPhotoSlide: {
    height: '100%',
    backgroundColor: colors.cardMuted,
  },
  feedImage: {
    width: '100%',
    height: '100%',
    backgroundColor: colors.cardMuted,
  },
  cheerOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cheerOverlayLogo: {
    width: 110,
    height: 104,
    resizeMode: 'contain',
  },
  photoIndicatorContainer: {
    position: 'absolute',
    bottom: 12,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  photoDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(248, 250, 252, 0.48)',
  },
  photoDotActive: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.primary,
  },
  inlineLogoSmall: {
    width: 18,
    height: 18,
    resizeMode: 'contain',
  },
  cheersLogo: {
    width: 20,
    height: 20,
    resizeMode: 'contain',
  },
  cheersLogoMuted: {
    opacity: 0.55,
  },
  cheersLogoFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  cheersLogoSmall: {
    width: 16,
    height: 16,
    resizeMode: 'contain',
  },
  cardContent: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 4,
    gap: 6,
  },
  summaryRow: {
    minHeight: 30,
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
    gap: 8,
  },
  sessionSummary: {
    gap: 2,
    paddingVertical: 0,
  },
  addPhotoNudge: {
    marginHorizontal: 14,
    marginBottom: 4,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.primaryBorder,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  addPhotoIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: feedCardColors.metadataIconBackground,
  },
  addPhotoCopy: {
    flex: 1,
    minWidth: 0,
  },
  addPhotoTitle: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
    color: colors.primary,
    lineHeight: 21,
  },
  addPhotoHint: {
    ...typography.caption,
    fontSize: 13,
    lineHeight: 18,
  },
  summaryDrinkText: {
    ...typography.body,
    color: colors.text,
    minWidth: 0,
    lineHeight: 22,
  },
  summaryDrinkContent: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
    gap: 2,
  },
  buddyStatsText: {
    ...typography.caption,
    color: colors.text,
    fontWeight: '800',
    lineHeight: 18,
  },
  editedText: {
    ...typography.caption,
    color: colors.textMuted,
  },
  statsToggle: {
    minHeight: 44,
    alignSelf: 'flex-start',
    borderRadius: radius.pill,
    paddingRight: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    marginVertical: -10,
  },
  statsToggleText: {
    ...typography.caption,
    color: colors.primary,
    fontSize: 12,
    fontWeight: '900',
  },
  statsPanel: {
    gap: 10,
    paddingTop: 4,
    paddingBottom: 4,
  },
  hangoverBadge: {
    alignSelf: 'flex-end',
    minWidth: 80,
    minHeight: 42,
    borderRadius: radius.md,
    paddingHorizontal: 10,
    paddingVertical: 7,
    alignItems: 'flex-end',
    justifyContent: 'center',
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: 'rgba(232, 97, 79, 0.32)',
  },
  hangoverBadgeLabel: {
    ...typography.tiny,
    color: colors.textMuted,
    fontWeight: '900',
  },
  hangoverBadgeValue: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '900',
    marginTop: 1,
    fontVariant: ['tabular-nums'],
  },
  commentTop: {
    paddingHorizontal: 14,
    paddingTop: 2,
    paddingBottom: 10,
  },
  commentText: {
    ...typography.body,
    color: colors.text,
    fontSize: 15,
    lineHeight: 22,
  },
  engagementPanel: {
    paddingHorizontal: 14,
    paddingTop: 0,
    paddingBottom: 14,
    gap: 7,
  },
  cheerSummaryRow: {
    minHeight: 24,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cheerAvatarStack: {
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 20,
  },
  cheerAvatar: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: feedCardColors.card,
    backgroundColor: colors.cardMuted,
  },
  cheerAvatarOverlap: {
    marginLeft: -7,
  },
  cheerSummaryText: {
    ...typography.caption,
    color: colors.text,
    flex: 1,
    fontWeight: '800',
  },
  commentPreviewList: {
    gap: 4,
  },
  commentPreviewRow: {
    minHeight: 24,
    justifyContent: 'center',
  },
  commentPreviewText: {
    ...typography.caption,
    color: colors.text,
    lineHeight: 18,
  },
  commentPreviewName: {
    color: colors.text,
    fontWeight: '800',
  },
  viewCommentsTouch: {
    minHeight: 24,
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  viewCommentsText: {
    ...typography.caption,
    color: colors.textMuted,
    fontWeight: '700',
  },
  cardFooter: {
    paddingHorizontal: 14,
    paddingTop: 6,
    paddingBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 20,
  },
  actionWrapper: {
    alignSelf: 'flex-start',
  },
  actionBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: 2,
    borderRadius: radius.pill,
    gap: 6,
    minWidth: 44,
  },
  actionBtnActive: {
    backgroundColor: feedCardColors.actionActiveBackground,
  },
  actionBtnDisabled: {
    opacity: 0.62,
  },
  actionText: {
    ...typography.bodyMuted,
    marginLeft: 0,
    fontSize: 15,
    fontWeight: '800',
  },
  actionTextActive: {
    color: colors.primary,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 14,
    marginTop: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: radius.lg,
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: 'rgba(232, 97, 79, 0.32)',
  },
  errorText: {
    ...typography.caption,
    color: colors.text,
    flex: 1,
    fontWeight: '600',
  },
  retryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    minHeight: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },
  retryText: {
    color: colors.background,
    fontWeight: '800',
    fontSize: 13,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'flex-end',
    padding: 16,
  },
  modalSheet: {
    width: '100%',
    maxHeight: '82%',
    backgroundColor: colors.card,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    overflow: 'hidden',
    ...shadows.raised,
  },
  modalHeader: {
    minHeight: 58,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSoft,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalTitle: {
    ...typography.h3,
    fontSize: 18,
  },
  modalCloseButton: {
    width: 44,
    height: 44,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  modalList: {
    maxHeight: 420,
  },
  modalListContent: {
    padding: 16,
    gap: 12,
  },
  modalEmptyContent: {
    minHeight: 170,
    justifyContent: 'center',
  },
  modalEmptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  modalEmptyLogo: {
    width: 34,
    height: 32,
    resizeMode: 'contain',
    opacity: 0.72,
  },
  modalEmptyText: {
    ...typography.bodyMuted,
    textAlign: 'center',
  },
  personRow: {
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  personAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  personText: {
    flex: 1,
    minWidth: 0,
  },
  personName: {
    ...typography.body,
    color: colors.text,
    fontWeight: '800',
  },
  personMeta: {
    ...typography.caption,
    marginTop: 2,
  },
  commentRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  commentAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  commentBubble: {
    flex: 1,
    minWidth: 0,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  commentBubbleName: {
    ...typography.caption,
    color: colors.primary,
    fontWeight: '800',
  },
  commentBubbleText: {
    ...typography.body,
    color: colors.text,
    marginTop: 3,
    lineHeight: 21,
  },
  commentFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 6,
    minHeight: 20,
  },
  commentTime: {
    ...typography.caption,
  },
  commentComposer: {
    borderTopWidth: 1,
    borderTopColor: colors.borderSoft,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 10,
    backgroundColor: colors.card,
  },
  commentComposerInputContainer: {
    flex: 1,
  },
  commentComposerInput: {
    ...typography.body,
    flex: 1,
    minHeight: 42,
    maxHeight: 118,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: colors.text,
  },
  commentSendButton: {
    width: 44,
    height: 44,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
  },
  commentSendButtonDisabled: {
    opacity: 0.55,
  },
});
