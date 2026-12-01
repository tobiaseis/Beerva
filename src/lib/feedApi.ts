import { supabase } from './supabase';
import { getCurrentUser } from './authSession';
import { fetchSessionFeedDetails, SessionFeedDetail } from './sessionFeedDetails';
import { sortFeedItemsByPublishedAt } from './feedPagination';
import { withTimeout } from './timeouts';
import { fetchPublishedPubCrawlsForFeedPage } from './pubCrawlsApi';
import { fetchContentMentionsForSources } from './mentions';
import { fetchOfficialFeedPostsForFeedPage, fetchOfficialPostLinkedChallengeSummaries } from './officialFeedPostsApi';
import { fetchMateChallengeFeedPage } from './mateChallengesApi';
import { fetchSessionBuddySummaries, SessionBuddy } from './sessionBuddies';
import { mapChugAttemptRow, SessionChugAttempt, SessionChugAttemptRow } from './chugAttempts';
import { FeedItem } from './feedTypes';
import { ChallengeSummary } from './challenges';
import { fetchSessionNightRuns, fetchWeeklyStreaks, WeeklyStreak } from './weeklyStreaks';
import { fetchMyPostViewCounts, getPostViewKey, PostViewTarget } from './postViews';

type FollowRow = {
  following_id: string;
};

export type FetchFeedPageArgs = {
  sessionOffset: number;
  crawlOffset: number;
  officialOffset: number;
  mateOffset?: number;
  pageSize: number;
  timeoutMs: number;
};

export type FetchFeedPageResult = {
  items: FeedItem[];
  currentUserId: string | null;
  followedUserCount: number;
  hasMore: boolean;
  loadedSessionCount: number;
  loadedCrawlCount: number;
  loadedOfficialPostCount: number;
  loadedMateChallengeCount: number;
  officialPostChallengesById: Map<string, ChallengeSummary>;
};

const emptyFeedPage = (currentUserId: string | null = null): FetchFeedPageResult => ({
  items: [],
  currentUserId,
  followedUserCount: 0,
  hasMore: false,
  loadedSessionCount: 0,
  loadedCrawlCount: 0,
  loadedOfficialPostCount: 0,
  loadedMateChallengeCount: 0,
  officialPostChallengesById: new Map<string, ChallengeSummary>(),
});

export const fetchFeedPage = async (args: FetchFeedPageArgs): Promise<FetchFeedPageResult> => (
  fetchFeedPageViaClientHydration(args)
);

const fetchFeedPageViaClientHydration = async ({
  sessionOffset,
  crawlOffset,
  officialOffset,
  mateOffset = 0,
  pageSize,
  timeoutMs,
}: FetchFeedPageArgs): Promise<FetchFeedPageResult> => {
  const user = await getCurrentUser();
  const currentUserId = user?.id || null;

  if (!user) {
    return emptyFeedPage(currentUserId);
  }

  const { data: followsData, error: followsError } = await withTimeout(
    supabase
      .from('follows')
      .select('following_id')
      .eq('follower_id', user.id),
    timeoutMs,
    'Feed follows are taking too long.'
  );

  if (followsError) {
    console.error('Feed follows fetch error:', followsError);
  }

  const followingIds = ((followsData || []) as FollowRow[]).map((follow) => follow.following_id);
  const feedUserIds = Array.from(new Set([user.id, ...followingIds]));

  const [sessionsResult, crawlsResult, officialPostsResult, mateResultsResult] = await withTimeout(
    Promise.all([
      supabase
        .from('sessions')
        .select(`
          id,
          user_id,
          pub_id,
          pub_name,
          beer_name,
          volume,
          quantity,
          abv,
          comment,
          image_url,
          status,
          started_at,
          ended_at,
          published_at,
          edited_at,
          hangover_score,
          created_at,
          hide_from_feed
        `)
        .in('user_id', feedUserIds)
        .eq('status', 'published')
        .eq('hide_from_feed', false)
        .order('published_at', { ascending: false, nullsFirst: false })
        .range(sessionOffset, sessionOffset + pageSize),
      fetchPublishedPubCrawlsForFeedPage(feedUserIds, pageSize, crawlOffset),
      fetchOfficialFeedPostsForFeedPage(pageSize, officialOffset),
      // One extra, like the others, to know whether more follow. Never throws.
      fetchMateChallengeFeedPage(pageSize + 1, mateOffset),
    ]),
    timeoutMs,
    'Feed items are taking too long.'
  );

  if (sessionsResult.error) throw sessionsResult.error;

  const rawRows = (sessionsResult.data || []) as any[];
  const hasMore = rawRows.length > pageSize
    || crawlsResult.hasMore
    || officialPostsResult.length > pageSize
    || mateResultsResult.length > pageSize;
  const sessionRows = rawRows.slice(0, pageSize);
  const crawls = crawlsResult.crawls;
  const officialPosts = officialPostsResult.slice(0, pageSize);
  const mateResults = mateResultsResult.slice(0, pageSize);
  const sessionIds = sessionRows.map((session) => session.id);

  const authorIds = Array.from(new Set([
    ...sessionRows.map((session) => session.user_id as string),
    ...crawls.map((crawl) => crawl.userId),
  ].filter(Boolean)));

  const [detailsBySession, chugsResult, buddiesBySession, officialPostChallengeSummaries, nightRunsBySession, weeklyStreaksByUser] = await withTimeout(
    Promise.all([
      sessionIds.length > 0
        ? fetchSessionFeedDetails(sessionIds)
        : Promise.resolve(new Map<string, SessionFeedDetail>()),
      sessionIds.length > 0
        ? supabase.rpc('get_session_chug_attempt_summaries', { session_ids: sessionIds })
        : Promise.resolve({ data: [] as SessionChugAttemptRow[], error: null }),
      sessionIds.length > 0
        ? fetchSessionBuddySummaries(sessionIds).catch((error) => {
            console.error('Session buddies fetch error:', error);
            return new Map<string, SessionBuddy[]>();
          })
        : Promise.resolve(new Map<string, SessionBuddy[]>()),
      fetchOfficialPostLinkedChallengeSummaries(officialPosts).catch((error) => {
        console.error('Official challenge actions fetch error:', error);
        return new Map<string, ChallengeSummary>();
      }),
      sessionIds.length > 0
        ? fetchSessionNightRuns(sessionIds)
        : Promise.resolve(new Map<string, number>()),
      authorIds.length > 0
        ? fetchWeeklyStreaks(authorIds)
        : Promise.resolve(new Map<string, WeeklyStreak>()),
    ]),
    timeoutMs,
    'Feed details are taking too long.'
  );

  if (chugsResult.error) {
    console.error('Session chugs fetch error:', chugsResult.error);
  }

  const chugRows = ((chugsResult.data || []) as SessionChugAttemptRow[]).map(mapChugAttemptRow);
  const chugsBySession = chugRows.reduce((acc, attempt) => {
    const existing = acc.get(attempt.sessionId) || [];
    existing.push(attempt);
    acc.set(attempt.sessionId, existing);
    return acc;
  }, new Map<string, SessionChugAttempt[]>());

  const pageSessions = sessionRows.map((session): FeedItem => {
    const detail = detailsBySession.get(session.id);
    const detailCheers = detail?.cheers || [];
    const detailComments = detail?.comments || [];
    const sessionBeers = (detail?.beers && detail.beers.length > 0)
      ? detail.beers
      : (session.beer_name
          ? [{
              session_id: session.id,
              beer_name: session.beer_name,
              volume: session.volume,
              quantity: session.quantity,
              abv: session.abv ?? null,
              consumed_at: session.created_at,
            }]
          : []);

    return {
      type: 'session',
      id: session.id,
      publishedAt: session.published_at || session.created_at,
      session: {
        ...session,
        session_photos: detail?.photos || [],
        session_beers: sessionBeers,
        units: detail?.units ?? null,
        session_chug_attempts: chugsBySession.get(session.id) || [],
        drinking_buddies: buddiesBySession.get(session.id) || [],
        profiles: detail?.author
          ? { username: detail.author.username, avatar_url: detail.author.avatarUrl }
          : null,
        author_current_streak: detail?.authorCurrentStreak ?? 0,
        nights_in_a_row: nightRunsBySession.get(session.id) ?? null,
        author_weekly_streak: weeklyStreaksByUser.get(session.user_id)?.weeklyStreak ?? 0,
        cheer_profiles: detailCheers.map((cheer) => ({
          id: cheer.userId,
          username: cheer.username,
          avatar_url: cheer.avatarUrl,
        })),
        comments: detailComments.map((comment) => ({
          id: comment.id,
          session_id: session.id,
          user_id: comment.userId,
          body: comment.body,
          created_at: comment.createdAt,
          updated_at: comment.updatedAt,
          profiles: {
            id: comment.userId,
            username: comment.username,
            avatar_url: comment.avatarUrl,
          },
        })),
        comments_count: detail?.commentsCount ?? detailComments.length,
        cheers_count: detail?.cheersCount ?? detailCheers.length,
        has_cheered: detailCheers.some((cheer) => cheer.userId === user.id),
      },
    };
  });

  const pageCrawls = crawls.map((crawl): FeedItem => ({
    type: 'pub_crawl',
    id: crawl.id,
    publishedAt: crawl.publishedAt || crawl.createdAt || '',
    crawl: {
      ...crawl,
      has_cheered: crawl.cheerProfiles.some((profile) => profile.id === user.id),
    } as any,
  }));

  const pageMateResults = mateResults.map((result): FeedItem => ({
    type: 'mate_challenge',
    id: `mate-${result.id}`,
    publishedAt: result.endsAt,
    result,
  }));

  const pageOfficialPosts = officialPosts.map((post): FeedItem => ({
    type: 'official_post',
    id: post.id,
    publishedAt: post.publishedAt || post.createdAt || '',
    post,
  }));

  const commentSourceIds = [
    ...pageSessions.flatMap((feedItem) => (
      feedItem.type === 'session'
        ? feedItem.session.comments.map((comment) => comment.id)
        : []
    )),
    ...pageCrawls.flatMap((feedItem) => (
      feedItem.type === 'pub_crawl'
        ? feedItem.crawl.comments.map((comment) => comment.id)
        : []
    )),
  ];
  const postSourceIds = [
    ...pageSessions.flatMap((feedItem) => (
      feedItem.type === 'session' ? [feedItem.session.id] : []
    )),
    ...pageCrawls.flatMap((feedItem) => (
      feedItem.type === 'pub_crawl'
        ? feedItem.crawl.stops.map((stop) => stop.id)
        : []
    )),
  ];

  const ownPostViewTargets: PostViewTarget[] = [
    ...sessionRows
      .filter((session) => session.user_id === user.id)
      .map((session): PostViewTarget => ({ targetType: 'session', targetId: session.id })),
    ...crawls
      .filter((crawl) => crawl.userId === user.id)
      .map((crawl): PostViewTarget => ({ targetType: 'pub_crawl', targetId: crawl.id })),
  ];

  const [commentMentionsBySource, postMentionsBySource, viewCountsByPost] = await withTimeout(
    Promise.all([
      fetchContentMentionsForSources(supabase, 'comment', commentSourceIds),
      fetchContentMentionsForSources(supabase, 'post', postSourceIds),
      fetchMyPostViewCounts(ownPostViewTargets).catch((error) => {
        console.error('Post view counts fetch error:', error);
        return new Map<string, number>();
      }),
    ]),
    timeoutMs,
    'Feed mentions are taking too long.'
  );

  const hydratedPageSessions = pageSessions.map((feedItem): FeedItem => {
    if (feedItem.type !== 'session') return feedItem;
    return {
      ...feedItem,
      session: {
        ...feedItem.session,
        views_count: viewCountsByPost.get(getPostViewKey({ targetType: 'session', targetId: feedItem.session.id })) ?? null,
        mentions: postMentionsBySource.get(feedItem.session.id) || [],
        comments: feedItem.session.comments.map((comment) => ({
          ...comment,
          mentions: commentMentionsBySource.get(comment.id) || [],
        })),
      },
    };
  });

  const hydratedPageCrawls = pageCrawls.map((feedItem): FeedItem => {
    if (feedItem.type !== 'pub_crawl') return feedItem;
    return {
      ...feedItem,
      crawl: {
        ...feedItem.crawl,
        viewsCount: viewCountsByPost.get(getPostViewKey({ targetType: 'pub_crawl', targetId: feedItem.crawl.id })) ?? null,
        authorWeeklyStreak: weeklyStreaksByUser.get(feedItem.crawl.userId)?.weeklyStreak ?? 0,
        comments: feedItem.crawl.comments.map((comment) => ({
          ...comment,
          mentions: commentMentionsBySource.get(comment.id) || [],
        })),
        stops: feedItem.crawl.stops.map((stop) => ({
          ...stop,
          mentions: postMentionsBySource.get(stop.id) || [],
        })),
      },
    };
  });

  return {
    items: sortFeedItemsByPublishedAt([...hydratedPageSessions, ...hydratedPageCrawls, ...pageOfficialPosts, ...pageMateResults]),
    currentUserId,
    followedUserCount: followingIds.length,
    hasMore,
    loadedSessionCount: sessionRows.length,
    loadedCrawlCount: crawlsResult.loadedCount,
    loadedOfficialPostCount: officialPosts.length,
    loadedMateChallengeCount: mateResults.length,
    officialPostChallengesById: officialPostChallengeSummaries,
  };
};
