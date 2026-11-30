import React, { useState } from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Beer, ChevronDown, ChevronUp, MessageCircle, Route } from 'lucide-react-native';

import { PubCrawl, PubCrawlStop, calculatePubCrawlSummary } from '../lib/pubCrawls';
import { getBeerLine } from '../lib/sessionBeers';
import { colors } from '../theme/colors';
import { feedCardColors, feedCardMetrics, getCompactFeedActionCount } from '../theme/feedCard';
import { radius, shadows } from '../theme/layout';
import { fontFamily, typography } from '../theme/typography';
import { CachedImage } from './CachedImage';
import { IgnoredDrinkBadge } from './IgnoredDrinkBadge';
import { Receipt, ReceiptHeading, ReceiptLine, ReceiptRow, ReceiptRule } from './Receipt';
import { formatCrawlTally, getCrawlPlaceTitle, getCrawlVia } from '../lib/postPlace';
import { MentionText } from './MentionText';
import { PubCrawlMediaCarousel } from './PubCrawlMediaCarousel';
import { Surface } from './Surface';
import { StreakAvatar } from './StreakAvatar';
import { PostViewsSummary } from './PostViewsSummary';
import type { PostViewTarget } from '../lib/postViews';

const beervaLogo = require('../../assets/beerva-header-logo.png');
const cheersLogoSource = beervaLogo;

type Props = {
  crawl: PubCrawl;
  currentUserId: string | null;
  isCheering?: boolean;
  onToggleCheer: (crawl: PubCrawl) => void;
  onOpenComments: (crawl: PubCrawl) => void;
  onOpenCheers: (crawl: PubCrawl) => void;
  onOpenViewers?: (target: PostViewTarget) => void;
  onOpenProfile: (userId: string) => void;
  onImagePress?: (url: string) => void;
};

type CheersLogoProps = {
  muted?: boolean;
};

const getTimeAgo = (dateString: string | null) => {
  if (!dateString) return 'Just now';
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

const formatStatNumber = (value: number) => (
  Number.isInteger(value) ? String(value) : value.toFixed(1)
);

const getStopDrinkCount = (stop: PubCrawlStop) => (
  stop.beers.reduce((sum, beer) => sum + Math.max(1, beer.quantity || 1), 0)
);

const getCheersLabel = (count: number) => `${count} ${count === 1 ? 'Cheer' : 'Cheers'}`;
const getCommentsLabel = (count: number) => `${count} ${count === 1 ? 'comment' : 'comments'}`;

const CheersLogo = React.memo(({ muted = false }: CheersLogoProps) => {
  const [imageFailed, setImageFailed] = useState(false);

  if (imageFailed) {
    return (
      <View style={[styles.cheersLogoFallback, styles.cheersLogo, muted ? styles.cheersLogoMuted : null]}>
        <Beer color={colors.primary} size={16} />
      </View>
    );
  }

  return (
    <Image
      source={cheersLogoSource}
      style={[styles.cheersLogo, muted ? styles.cheersLogoMuted : null]}
      onError={() => setImageFailed(true)}
    />
  );
});

export const PubCrawlFeedCard = ({
  crawl,
  currentUserId,
  isCheering = false,
  onToggleCheer,
  onOpenComments,
  onOpenCheers,
  onOpenViewers,
  onOpenProfile,
  onImagePress,
}: Props) => {
  const [statsExpanded, setStatsExpanded] = useState(false);
  const summary = calculatePubCrawlSummary(crawl.stops);
  const username = crawl.username || 'Unknown';
  const isOwnPost = crawl.userId === currentUserId;
  const viewsCount = crawl.viewsCount ?? 0;
  const showViews = isOwnPost && viewsCount > 0 && Boolean(onOpenViewers);
  const hasCheered = currentUserId ? crawl.cheerProfiles.some((profile) => profile.id === currentUserId) : false;
  const latestComments = crawl.comments.slice(-2);
  const cheerNames = crawl.cheerProfiles
    .slice(0, 3)
    .map((profile) => profile.username || 'Someone')
    .join(', ');
  const cheerPeople = `${crawl.cheersCount} ${crawl.cheersCount === 1 ? 'person' : 'people'}`;
  const cheerSummary = cheerNames
    ? `Cheers from ${cheerNames}${crawl.cheersCount > 3 ? ` +${crawl.cheersCount - 3}` : ''}`
    : `Cheers from ${cheerPeople}`;
  const stopNames = crawl.stops.map((stop) => stop.pubName);
  const placeTitle = getCrawlPlaceTitle(stopNames);
  const placeVia = getCrawlVia(stopNames);
  const drinkSummary = formatCrawlTally(summary);

  return (
    <Surface padded={false} style={styles.card}>
      <View style={styles.cardHeader}>
        <TouchableOpacity
          style={styles.avatarLink}
          onPress={() => onOpenProfile(crawl.userId)}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel={`Open ${username}'s profile`}
        >
          <StreakAvatar
            uri={crawl.avatarUrl}
            fallbackUri={`https://i.pravatar.cc/150?u=${crawl.userId}`}
            size={38}
            style={styles.avatar}
            recyclingKey={`avatar-${crawl.userId}-${crawl.avatarUrl || 'fallback'}`}
            accessibilityLabel={`${username}'s avatar`}
            streak={crawl.authorCurrentStreak || 0}
            weeklyStreak={crawl.authorWeeklyStreak || 0}
          />
        </TouchableOpacity>
        <View style={styles.headerText}>
          <Text style={styles.placeTitle} numberOfLines={2}>{placeTitle}</Text>
          {placeVia ? <Text style={styles.placeVia} numberOfLines={1}>{placeVia}</Text> : null}
          <TouchableOpacity
            style={styles.bylineRow}
            onPress={() => onOpenProfile(crawl.userId)}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel={`${username}, ${getTimeAgo(crawl.publishedAt || crawl.createdAt)}`}
          >
            <Text style={styles.userName} numberOfLines={1}>{username}</Text>
            <Text style={styles.timeText} numberOfLines={1}>{getTimeAgo(crawl.publishedAt || crawl.createdAt)}</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.crawlBadge}>
          <Route color={colors.primary} size={12} />
          <Text style={styles.crawlBadgeText}>Pub crawl</Text>
        </View>
      </View>

      <View style={styles.imagePressable}>
        <PubCrawlMediaCarousel crawl={crawl} onImagePress={onImagePress} />
      </View>

      <View style={styles.cardContent}>
        <View style={styles.sessionSummary}>
          <View style={styles.summaryRow}>
            <Image source={beervaLogo} style={styles.inlineLogoSmall} />
            <Text style={styles.summaryDrinkText} numberOfLines={2}>{drinkSummary}</Text>
          </View>
        </View>

        <TouchableOpacity
          style={styles.statsToggle}
          onPress={() => setStatsExpanded((previous) => !previous)}
          activeOpacity={0.74}
          accessibilityRole="button"
          accessibilityLabel={statsExpanded ? 'Hide pub crawl stats' : 'Show more pub crawl stats'}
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
              {crawl.stops.map((stop) => {
                const stopDrinkCount = getStopDrinkCount(stop);
                const beerBreakdownRows = stop.beers.map((beer, index) => ({
                  key: beer.id || `${stop.id}-${beer.beerName}-${beer.volume}-${index}`,
                  line: getBeerLine({
                    beer_name: beer.beerName,
                    volume: beer.volume,
                    quantity: beer.quantity,
                  }),
                  excludedFromStats: beer.excludedFromStats,
                }));

                return (
                  <View key={stop.id} style={styles.stopSection}>
                    <ReceiptHeading
                      title={stop.pubName}
                      trailing={`${stopDrinkCount} ${stopDrinkCount === 1 ? 'drink' : 'drinks'}`}
                      badge={(
                        <View style={styles.stopNumber}>
                          <Text style={styles.stopNumberText}>{stop.stopOrder}</Text>
                        </View>
                      )}
                    />

                    {stop.comment ? (
                      <MentionText
                        text={stop.comment}
                        mentions={stop.mentions || []}
                        style={styles.stopComment}
                        mentionStyle={styles.stopCommentMention}
                        numberOfLines={2}
                        onMentionPress={onOpenProfile}
                      />
                    ) : null}

                    {beerBreakdownRows.map((beer) => (
                      <ReceiptLine key={beer.key} text={beer.line}>
                        <IgnoredDrinkBadge excludedFromStats={beer.excludedFromStats} />
                      </ReceiptLine>
                    ))}
                  </View>
                );
              })}
              <ReceiptRule />
              <ReceiptRow label="Bars" value={summary.barCount} />
              <ReceiptRow label="Drinks" value={summary.drinkCount} />
              <ReceiptRow label="True pints" value={formatStatNumber(summary.truePints)} />
              <ReceiptRow label="Units" value={formatStatNumber(summary.units)} />
              {summary.averageAbv !== null ? (
                <ReceiptRow label="Avg ABV" value={`${formatStatNumber(summary.averageAbv)}%`} />
              ) : null}
            </Receipt>
          </View>
        ) : null}

        {crawl.hangoverScore !== null ? (
          <View style={styles.hangoverBadge}>
            <Text style={styles.hangoverBadgeLabel}>Hangover</Text>
            <Text style={styles.hangoverBadgeValue}>{crawl.hangoverScore}/10</Text>
          </View>
        ) : null}
      </View>

      <View style={styles.cardFooter}>
        <View style={styles.actionWrapper}>
          <TouchableOpacity
            style={[
              styles.actionBtn,
              hasCheered ? styles.actionBtnActive : null,
              isOwnPost ? styles.actionBtnDisabled : null,
            ]}
            onPress={() => onToggleCheer(crawl)}
            disabled={isOwnPost || isCheering || !currentUserId}
            activeOpacity={0.72}
            accessibilityRole="button"
            accessibilityLabel={`Give cheers to ${username}`}
            accessibilityState={{ disabled: isOwnPost || isCheering || !currentUserId, selected: hasCheered }}
          >
            <CheersLogo muted={!hasCheered} />
            <Text style={[styles.actionText, hasCheered ? styles.actionTextActive : null]}>
              {getCompactFeedActionCount(crawl.cheersCount)}
            </Text>
          </TouchableOpacity>
        </View>
        <TouchableOpacity
          style={styles.actionBtn}
          onPress={() => onOpenComments(crawl)}
          disabled={!currentUserId}
          activeOpacity={0.72}
          accessibilityRole="button"
          accessibilityLabel={`Open comments for ${username}'s pub crawl`}
        >
          <MessageCircle color={colors.textMuted} size={19} />
          <Text style={styles.actionText}>{getCompactFeedActionCount(crawl.commentsCount)}</Text>
        </TouchableOpacity>
      </View>

      {crawl.cheersCount > 0 || crawl.commentsCount > 0 || showViews ? (
        <View style={styles.engagementPanel}>
          {crawl.cheersCount > 0 ? (
            <TouchableOpacity
              style={styles.cheerSummaryRow}
              onPress={() => onOpenCheers(crawl)}
              activeOpacity={0.72}
              accessibilityRole="button"
              accessibilityLabel={`View ${getCheersLabel(crawl.cheersCount).toLowerCase()}`}
            >
              {crawl.cheerProfiles.length > 0 ? (
                <View style={styles.cheerAvatarStack}>
                  {crawl.cheerProfiles.slice(0, 3).map((profile, index) => (
                    <CachedImage
                      key={profile.id}
                      uri={profile.avatarUrl}
                      fallbackUri={`https://i.pravatar.cc/150?u=${profile.id}`}
                      style={[styles.cheerAvatar, index > 0 ? styles.cheerAvatarOverlap : null]}
                      recyclingKey={`crawl-cheer-${crawl.id}-${profile.id}-${profile.avatarUrl || 'fallback'}`}
                      accessibilityLabel={`${profile.username || 'Someone'} gave cheers`}
                    />
                  ))}
                </View>
              ) : (
                <View style={styles.cheerAvatarStack}>
                  <CheersLogo />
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
              onPress={() => onOpenViewers?.({ targetType: 'pub_crawl', targetId: crawl.id })}
            />
          ) : null}

          {latestComments.length > 0 ? (
            <View style={styles.commentPreviewList}>
              {latestComments.map((comment) => (
                <TouchableOpacity
                  key={comment.id}
                  style={styles.commentPreviewRow}
                  accessibilityRole="button"
                  onPress={() => onOpenComments(crawl)}
                  activeOpacity={0.72}
                >
                  <Text style={styles.commentPreviewText} numberOfLines={2}>
                    <Text style={styles.commentPreviewName}>{comment.profile?.username || 'Someone'} </Text>
                    {comment.body}
                  </Text>
                </TouchableOpacity>
              ))}
              <TouchableOpacity style={styles.viewCommentsTouch} onPress={() => onOpenComments(crawl)} activeOpacity={0.72} accessibilityRole="button">
                <Text style={styles.viewCommentsText}>
                  {crawl.commentsCount > latestComments.length
                    ? `View all ${getCommentsLabel(crawl.commentsCount).toLowerCase()}`
                    : getCommentsLabel(crawl.commentsCount)}
                </Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </View>
      ) : null}
    </Surface>
  );
};

const styles = StyleSheet.create({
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
  placeTitle: {
    fontFamily: fontFamily.display,
    fontWeight: '400',
    fontSize: 26,
    lineHeight: 28,
    color: colors.text,
  },
  placeVia: {
    ...typography.caption,
    fontSize: 13,
    lineHeight: 18,
    marginTop: 1,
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
  crawlBadge: {
    minHeight: 24,
    marginTop: 3,
    paddingHorizontal: 8,
    flexDirection: 'row',
    gap: 4,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  crawlBadgeText: {
    ...typography.caption,
    color: colors.primary,
    fontSize: 11,
    fontWeight: '900',
  },
  imagePressable: {
    marginHorizontal: 0,
    borderRadius: feedCardMetrics.mediaRadius,
    overflow: 'hidden',
    backgroundColor: colors.cardMuted,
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
  cardContent: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 4,
    gap: 6,
  },
  sessionSummary: {
    gap: 2,
    paddingVertical: 0,
  },
  summaryRow: {
    minHeight: 30,
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
    gap: 8,
  },
  summaryDrinkText: {
    ...typography.body,
    color: colors.text,
    flex: 1,
    minWidth: 0,
    lineHeight: 22,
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
    gap: 8,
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
  stopSection: {
    gap: 4,
  },
  stopNumber: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.paperInk,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stopNumberText: {
    color: colors.paper,
    fontFamily: fontFamily.bodySemiBold,
    fontSize: 12,
    lineHeight: 16,
    fontVariant: ['tabular-nums'],
  },
  stopComment: {
    color: colors.paperMuted,
    fontFamily: fontFamily.body,
    fontSize: 13,
    lineHeight: 18,
  },
  stopCommentMention: {
    color: colors.paperInk,
    fontWeight: '700',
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
});
