import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { ArrowLeft, Beer, Camera, CheckCircle2, Download, Home, Images, LocateFixed, MapPin, MessageSquare, PlusCircle, Route, Sparkles, Star, X } from 'lucide-react-native';
import * as ImagePicker from 'expo-image-picker';

import { AppButton } from '../components/AppButton';
import { AutocompleteInput } from '../components/AutocompleteInput';
import { BeerDraftForm } from '../components/BeerDraftForm';
import { ChugAttemptModal } from '../components/ChugAttemptModal';
import { ChugBottleButton } from '../components/ChugBottleButton';
import { DrinkingBuddiesPicker } from '../components/DrinkingBuddiesPicker';
import { MentionComposer } from '../components/MentionComposer';
import { PubRouletteModal } from '../components/PubRouletteModal';
import { Surface } from '../components/Surface';
import { confirmDestructive, showAlert } from '../lib/dialogs';
import { hapticError, hapticMedium, hapticSuccess, hapticWarning } from '../lib/haptics';
import { saveImageToDeviceLibrary } from '../lib/devicePhotoSave';
import {
  deletePublicImageUrl,
  prepareWebImageFromPickerAsset,
  SelectedImage,
  UPLOAD_IMAGE_MAX_WIDTH,
  uploadImageToBucket,
} from '../lib/imageUpload';
import {
  buildSessionPhotoRecords,
  MAX_SESSION_PHOTOS,
  SessionPhoto,
  sortSessionPhotos,
} from '../lib/sessionPhotos';
import {
  beerDraftToPayload,
  createEmptyBeerDraft,
  getAdjustedBeerQuantity,
  getBeerQuantity,
  getLegacySessionBeerFields,
  SessionBeer,
} from '../lib/sessionBeers';
import {
  BeverageSubmissionCategory,
  submitSessionBeverage,
} from '../lib/beverageSubmissions';
import {
  CHUG_CONTAINER_TYPE,
  CHUG_REQUIRED_VOLUME,
  CHUG_VIDEO_MAX_SECONDS,
} from '../lib/chugAttempts';
import { analyzeChugVideo } from '../lib/chugMediaPipe';
import { chugVideoFromPickerAsset, SelectedChugVideo, uploadChugProofVideo } from '../lib/chugProofStorage';
import {
  createUserPub,
  fetchAndCacheNearbyPubs,
  formatPubDetail,
  formatPubLabel,
  incrementPubUseCount,
  labelsMatchPub,
  PlaceCategory,
  PubRecord,
  searchCachedPubs,
  UserLocation,
} from '../lib/pubDirectory';
import { getRouletteNoPubsMessage, prepareRoulettePubs } from '../lib/pubRoulette';
import {
  ActivePubCrawlState,
  cancelPubCrawl,
  convertActiveSessionToPubCrawl,
  fetchActivePubCrawl,
  finishCrawlStopAndStartNext,
  publishPubCrawl,
  updateCurrentCrawlStopPub,
} from '../lib/pubCrawlsApi';
import { supabase } from '../lib/supabase';
import { getCurrentUser } from '../lib/authSession';
import { getCurrentTimezone } from '../lib/timezone';
import { fetchProfileStats } from '../lib/profileStatsApi';
import { didUnlockAllTrophies, getTrophies } from '../lib/profileStats';
import { useFocused } from '../lib/useFocused';
import { formatLiveDuration, notifyActiveSessionChanged } from '../lib/activeSessionClock';
import { pickQuickAddDrinks, pickRecentPubs, QuickAddDrink, summarizeNight, toQuickAddDraft } from '../lib/logNight';
import { useLogHistory } from '../lib/useLogHistory';
import { LiveNightHeader } from './log/LiveNightHeader';
import { MateChallengeLiveLine } from '../components/compete/MateChallengeLiveLine';
import { NightTab } from './log/NightTab';
import { PubChipRow } from './log/PubChipRow';
import { QuickAddDrinks } from './log/QuickAddDrinks';
import { useBeverageCatalog } from '../lib/beverageCatalogContext';
import { getCurrentDeviceLocation, getPreviouslyGrantedDeviceLocation } from '../lib/deviceLocation';
import { MentionCandidate } from '../lib/mentions';
import { notifyContentMentionsSafely } from '../lib/mentionNotifications';
import { colors } from '../theme/colors';
import { radius, shadows, spacing } from '../theme/layout';
import { usePwaParityInsets } from '../theme/usePwaParityInsets';
import { fontFamily, typography } from '../theme/typography';


type ActiveSession = {
  id: string;
  user_id: string;
  pub_id: string | null;
  pub_name: string;
  status: 'active';
  comment: string | null;
  image_url: string | null;
  started_at: string;
  timezone?: string | null;
  pub_crawl_id?: string | null;
  crawl_stop_order?: number | null;
  is_crawl_stop?: boolean | null;
  hide_from_feed?: boolean | null;
};

type SessionImageDraft = SelectedImage & {
  persistedUrl?: string | null;
};

type FollowOutRow = {
  following_id: string;
};

type FollowInRow = {
  follower_id: string;
};

type MutualFollowerProfile = {
  id: string;
  username?: string | null;
  avatar_url?: string | null;
};

type ChugAnalysisPreview = {
  durationMs: number;
  confidenceScore?: number | null;
  detectedStartMs?: number | null;
  detectedEndMs?: number | null;
};

const PUB_SEARCH_MIN_LENGTH = 3;
const NEARBY_CACHE_MIN_RESULTS = 8;
const COMMENT_AUTOSAVE_DELAY_MS = 750;

const createLegacyPlaceholder = () => ({
  beer_name: 'Session in progress',
  volume: 'Pint',
  quantity: 1,
  abv: 0,
});

type PubDraftTarget = 'session' | 'crawl';

const getLocationCacheKey = (location: UserLocation) => (
  `${location.latitude.toFixed(2)},${location.longitude.toFixed(2)}`
);

const getPubRecordKey = (pubRecord: PubRecord) => (
  pubRecord.id
  || `${pubRecord.source || 'pub'}:${pubRecord.source_id || `${pubRecord.name}-${pubRecord.city || ''}`}`.toLowerCase()
);

const mergePubRecords = (...groups: PubRecord[][]) => {
  const merged = new Map<string, PubRecord>();
  groups.flat().forEach((pubRecord) => {
    merged.set(getPubRecordKey(pubRecord), pubRecord);
  });
  return Array.from(merged.values());
};

const uniquePhotoUrls = (urls: Array<string | null | undefined>) => {
  const seen = new Set<string>();
  return urls.filter((url): url is string => {
    if (!url || seen.has(url)) return false;
    seen.add(url);
    return true;
  });
};

export const RecordScreen = ({ navigation }: any) => {
  const { screenTopBarPaddingTop, tabContentPaddingBottom } = usePwaParityInsets();
  const { catalog } = useBeverageCatalog();
  const [activeSession, setActiveSession] = useState<ActiveSession | null>(null);

  // Tell the Log tab (live timer) whenever a night starts or ends.
  useEffect(() => {
    notifyActiveSessionChanged();
  }, [activeSession?.id]);
  const [activeCrawl, setActiveCrawl] = useState<ActivePubCrawlState | null>(null);
  const [sessionBeers, setSessionBeers] = useState<SessionBeer[]>([]);
  const [beerDraft, setBeerDraft] = useState(createEmptyBeerDraft);

  const [pub, setPub] = useState('');
  const [pubOptions, setPubOptions] = useState<PubRecord[]>([]);
  const [selectedPub, setSelectedPub] = useState<PubRecord | null>(null);
  const [userLocation, setUserLocation] = useState<UserLocation | null>(null);
  const [comment, setComment] = useState('');
  const [postMentions, setPostMentions] = useState<MentionCandidate[]>([]);
  const commentFocus = useFocused();

  const [selectedImages, setSelectedImages] = useState<SessionImageDraft[]>([]);
  const [keeperIndex, setKeeperIndex] = useState(0);
  const [existingImageUrl, setExistingImageUrl] = useState<string | null>(null);
  const [photoChoiceVisible, setPhotoChoiceVisible] = useState(false);
  const [photoSaveChoice, setPhotoSaveChoice] = useState<SessionImageDraft | null>(null);
  const [savingDevicePhoto, setSavingDevicePhoto] = useState(false);
  const [pubCategoryChoiceVisible, setPubCategoryChoiceVisible] = useState(false);
  const [pubCategoryTarget, setPubCategoryTarget] = useState<PubDraftTarget>('session');
  const [chugVisible, setChugVisible] = useState(false);
  const [chugBusy, setChugBusy] = useState(false);
  const [chugAnalyzing, setChugAnalyzing] = useState(false);
  const [chugSkippingAnalysis, setChugSkippingAnalysis] = useState(false);
  const [chugNeedsManualTiming, setChugNeedsManualTiming] = useState(false);
  const [chugError, setChugError] = useState<string | null>(null);
  const [chugSelectedBeerId, setChugSelectedBeerId] = useState<string | null>(null);
  const [chugSelectedVerifierId, setChugSelectedVerifierId] = useState<string | null>(null);
  const [chugAnalysisPreview, setChugAnalysisPreview] = useState<ChugAnalysisPreview | null>(null);
  const [chugVideo, setChugVideo] = useState<SelectedChugVideo | null>(null);
  const [mutualFollowers, setMutualFollowers] = useState<MutualFollowerProfile[]>([]);

  const [loadingActive, setLoadingActive] = useState(true);
  // Which night is on screen, read by background checks when they answer.
  const activeSessionIdRef = useRef<string | null>(null);
  activeSessionIdRef.current = activeSession?.id ?? null;
  const hasLoadedActiveRef = useRef(false);
  const activeLoadRequestIdRef = useRef(0);
  const [starting, setStarting] = useState(false);
  const [addingBeer, setAddingBeer] = useState(false);
  const [ending, setEnding] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [pubSearching, setPubSearching] = useState(false);
  const [pubRefreshingNearby, setPubRefreshingNearby] = useState(false);
  const [pubSearchError, setPubSearchError] = useState<string | null>(null);
  const [locatingPubs, setLocatingPubs] = useState(false);
  const [addingPub, setAddingPub] = useState(false);
  const [savingPhoto, setSavingPhoto] = useState(false);
  const [convertingCrawl, setConvertingCrawl] = useState(false);
  const [crawlBusy, setCrawlBusy] = useState(false);
  const [crawlPubAction, setCrawlPubAction] = useState<'change' | 'next' | null>(null);
  const [crawlPubDraft, setCrawlPubDraft] = useState('');
  const [photoWarningAction, setPhotoWarningAction] = useState<'next' | 'end' | null>(null);
  const [rouletteVisible, setRouletteVisible] = useState(false);
  const [rouletteLoading, setRouletteLoading] = useState(false);
  const [rouletteError, setRouletteError] = useState<string | null>(null);
  const [roulettePubs, setRoulettePubs] = useState<PubRecord[]>([]);
  // Log steps: live night by default; publishOpen shows the post review.
  const [publishOpen, setPublishOpen] = useState(false);
  const [captionOpen, setCaptionOpen] = useState(false);
  const [otherDrinkOpen, setOtherDrinkOpen] = useState(false);
  const [quickAddingKey, setQuickAddingKey] = useState<string | null>(null);
  const [startAsCrawl, setStartAsCrawl] = useState(false);
  const [matesNotified, setMatesNotified] = useState(false);
  const logHistory = useLogHistory();
  const scrollRef = useRef<ScrollView>(null);

  const pubSearchCache = useRef<Map<string, PubRecord[]>>(new Map());
  const pubSearchAbort = useRef<AbortController | null>(null);
  const remotePubSearchCache = useRef<Set<string>>(new Set());
  const nearbySeedKeys = useRef<Set<string>>(new Set());
  const rouletteRequestId = useRef(0);
  const passiveLocationAttempted = useRef(false);
  const passiveSeedAttempted = useRef(false);
  const photoWarningBypassAction = useRef<'next' | 'end' | null>(null);
  const chugAnalysisRunRef = useRef(0);
  const lastSavedComment = useRef<{ sessionId: string | null; comment: string }>({
    sessionId: null,
    comment: '',
  });
  const persistedPhotoUrls = useRef<string[]>([]);

  useEffect(() => {
    if (passiveSeedAttempted.current) return;
    passiveSeedAttempted.current = true;

    let cancelled = false;
    (async () => {
      const cachedLocation = await getPreviouslyGrantedDeviceLocation();
      if (cancelled || !cachedLocation) return;

      passiveLocationAttempted.current = true;
      setUserLocation((current) => current || cachedLocation);

      const cacheKey = getLocationCacheKey(cachedLocation);
      if (nearbySeedKeys.current.has(cacheKey)) return;

      try {
        const { lookupError } = await fetchAndCacheNearbyPubs(cachedLocation, '');
        if (cancelled) return;
        nearbySeedKeys.current.add(cacheKey);
        pubSearchCache.current.clear();
        if (lookupError) {
          console.warn('Pre-warm pub cache lookup error:', lookupError);
        }
      } catch (err) {
        console.warn('Pre-warm pub cache failed:', err);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const isCrawlAction = activeCrawl && crawlPubAction;
    const currentSearchText = isCrawlAction ? crawlPubDraft : pub;
    const cleanPub = currentSearchText.trim();

    if ((activeSession && !isCrawlAction) || (cleanPub.length < 2 && !userLocation)) {
      setPubOptions([]);
      setPubSearching(false);
      setPubRefreshingNearby(false);
      setPubSearchError(null);
      return;
    }

    const locationKey = userLocation ? getLocationCacheKey(userLocation) : 'no-location';
    const cacheKey = `${cleanPub.toLowerCase()}|${locationKey}`;
    const cachedOptions = pubSearchCache.current.get(cacheKey);
    if (cachedOptions) {
      setPubOptions(cachedOptions);
      setPubSearching(false);
      setPubRefreshingNearby(false);
      setPubSearchError(null);
      return;
    }

    let cancelled = false;
    setPubSearching(true);
    setPubRefreshingNearby(false);
    setPubSearchError(null);

    const delayDebounceFn = setTimeout(async () => {
      let remoteError: string | null = null;
      try {
        const results = await searchCachedPubs(
          cleanPub,
          userLocation,
          cleanPub.length >= PUB_SEARCH_MIN_LENGTH ? 20 : 12
        );

        let nextResults = results;
        let searchLocation = userLocation;
        if (cancelled) return;

        if (results.length > 0) {
          pubSearchCache.current.set(cacheKey, results);
        }
        setPubOptions(results);
        setPubSearchError(null);
        setPubSearching(false);

        const shouldRefreshNearby = cleanPub.length >= PUB_SEARCH_MIN_LENGTH && results.length < 6;
        if (!shouldRefreshNearby) {
          pubSearchCache.current.set(cacheKey, results);
          return;
        }

        setPubRefreshingNearby(true);

        if (!searchLocation && cleanPub.length >= PUB_SEARCH_MIN_LENGTH && !passiveLocationAttempted.current) {
          passiveLocationAttempted.current = true;
          try {
            searchLocation = await getPreviouslyGrantedDeviceLocation();
            if (searchLocation && !cancelled) {
              setUserLocation(searchLocation);
            }
          } catch (locationErr) {
            console.warn('Could not get location for pub search:', locationErr);
          }
        }

        if (searchLocation && cleanPub.length >= PUB_SEARCH_MIN_LENGTH) {
          const remoteKey = `${cleanPub.toLowerCase()}|${getLocationCacheKey(searchLocation)}`;
          if (!remotePubSearchCache.current.has(remoteKey)) {
            try {
              const remote = await fetchAndCacheNearbyPubs(searchLocation, cleanPub);
              remotePubSearchCache.current.add(remoteKey);
              nextResults = mergePubRecords(remote.pubs, results);
              pubSearchCache.current.clear();
              console.log('[Beerva] Pub search remote response:', {
                query: cleanPub,
                location: searchLocation,
                lookupError: remote.lookupError,
                diagnostics: remote.diagnostics,
                merged_count: nextResults.length,
              });
              if (remote.lookupError && nextResults.length === 0) {
                remoteError = remote.lookupError;
              }
            } catch (err: any) {
              remoteError = err?.message || 'Remote pub search unavailable.';
              console.warn('Remote pub search unavailable:', err);
            }
          }
        } else if (cleanPub.length >= PUB_SEARCH_MIN_LENGTH && !searchLocation) {
          console.log('[Beerva] Pub search skipped remote: no location available.');
        }

        if (cancelled) return;
        pubSearchCache.current.set(cacheKey, nextResults);
        setPubOptions(nextResults);
        setPubSearchError(nextResults.length === 0 && remoteError ? remoteError : null);
      } catch (e: any) {
        if (!cancelled) {
          console.error('Pub search error:', e);
          setPubSearchError(e?.message || 'Pub search failed.');
        }
      } finally {
        if (!cancelled) {
          setPubSearching(false);
          setPubRefreshingNearby(false);
        }
      }
    }, 320);

    return () => {
      cancelled = true;
      clearTimeout(delayDebounceFn);
    };
  }, [activeSession, pub, userLocation, activeCrawl, crawlPubAction, crawlPubDraft]);

  const resetActiveState = useCallback(() => {
    setActiveSession(null);
    setActiveCrawl(null);
    setSessionBeers([]);
    setBeerDraft(createEmptyBeerDraft());
    setComment('');
    setPostMentions([]);
    setSelectedImages([]);
    setKeeperIndex(0);
    setExistingImageUrl(null);
    setSavingPhoto(false);
    setPhotoSaveChoice(null);
    setSavingDevicePhoto(false);
    setChugVisible(false);
    setChugBusy(false);
    setChugAnalyzing(false);
    setChugNeedsManualTiming(false);
    setChugError(null);
    setChugSelectedBeerId(null);
    setChugSelectedVerifierId(null);
    setChugAnalysisPreview(null);
    setChugVideo(null);
    setMutualFollowers([]);
    setSelectedPub(null);
    setCrawlPubAction(null);
    setCrawlPubDraft('');
    setPhotoWarningAction(null);
    photoWarningBypassAction.current = null;
    lastSavedComment.current = { sessionId: null, comment: '' };
    persistedPhotoUrls.current = [];
    setPublishOpen(false);
    setCaptionOpen(false);
    setOtherDrinkOpen(false);
    setQuickAddingKey(null);
    setMatesNotified(false);
  }, []);

  const fetchSessionBeers = useCallback(async (sessionId: string) => {
    const { data, error } = await supabase
      .from('session_beers')
      .select('id, session_id, beer_name, volume, quantity, abv, beverage_category, beverage_submission_id, beverage_submission_status, note, consumed_at, created_at')
      .eq('session_id', sessionId)
      .order('consumed_at', { ascending: true });

    if (error) throw error;
    setSessionBeers((data || []) as SessionBeer[]);
  }, []);

  const fetchActiveSessionPhotos = useCallback(async (session: ActiveSession) => {
    const { data, error } = await supabase
      .from('session_photos')
      .select('id, session_id, image_url, is_keeper, expires_at, created_at')
      .eq('session_id', session.id);

    if (error) throw error;

    const savedPhotos = sortSessionPhotos((data || []) as SessionPhoto[]);
    const photoUrls = savedPhotos.length > 0
      ? savedPhotos.map((photo) => photo.image_url)
      : uniquePhotoUrls([session.image_url]);
    const photoDrafts = photoUrls.slice(0, MAX_SESSION_PHOTOS).map((imageUrl) => ({
      uri: imageUrl,
      persistedUrl: imageUrl,
      mimeType: 'image/jpeg',
    }));

    persistedPhotoUrls.current = uniquePhotoUrls(photoDrafts.map((image) => image.persistedUrl));
    setSelectedImages(photoDrafts);
    setKeeperIndex(0);
    setExistingImageUrl(photoDrafts[0]?.persistedUrl || session.image_url || null);
  }, []);

  // Coming back to the Log tab runs a background check (`background: true`):
  // the screen stays as it is, with no spinner, and only reloads if a night
  // started or ended somewhere else (another device, or the stale-session
  // cleanup). The first load, and reloads after a failed change, still cover
  // the screen with a spinner and rebuild it from the server.
  const fetchActiveSession = useCallback(async ({ background = false }: { background?: boolean } = {}) => {
    const quiet = background && hasLoadedActiveRef.current;
    const requestId = activeLoadRequestIdRef.current + 1;
    activeLoadRequestIdRef.current = requestId;
    const shownSessionId = activeSessionIdRef.current;
    // A newer load wins. So does a night started or ended on this screen
    // while a background check was out: the check's answer is older.
    const outdated = () => (
      requestId !== activeLoadRequestIdRef.current
      || (quiet && activeSessionIdRef.current !== shownSessionId)
    );

    try {
      if (!quiet) setLoadingActive(true);
      // The signed-in user comes from the saved session, without a round trip.
      const user = await getCurrentUser();
      if (outdated()) return;
      if (!user) {
        resetActiveState();
        return;
      }

      const { data, error } = await supabase
        .from('sessions')
        .select('id, user_id, pub_id, pub_name, status, comment, image_url, started_at, timezone, pub_crawl_id, crawl_stop_order, is_crawl_stop, hide_from_feed')
        .eq('user_id', user.id)
        .eq('status', 'active')
        .order('started_at', { ascending: false })
        .limit(1);

      if (error) throw error;
      if (outdated()) return;

      const session = (data || [])[0] as ActiveSession | undefined;
      // Same night as on screen, or still no night: keep the screen, drafts
      // and open sheets just as they are.
      if (quiet && (session?.id ?? null) === shownSessionId) return;
      if (!session) {
        resetActiveState();
        return;
      }

      setActiveSession(session);
      setPub('');
      setSelectedPub(null);
      setComment(session.comment || '');
      setPostMentions([]);
      lastSavedComment.current = {
        sessionId: session.id,
        comment: (session.comment || '').trim(),
      };
      setSavingPhoto(false);
      const [, , nextActiveCrawl] = await Promise.all([
        fetchActiveSessionPhotos(session),
        fetchSessionBeers(session.id),
        session.pub_crawl_id ? fetchActivePubCrawl() : Promise.resolve(null),
      ]);
      setActiveCrawl(nextActiveCrawl);
    } catch (error: any) {
      console.error('Active session fetch error:', error);
      // A failed background check leaves the screen as it was; no pop-up.
      if (!quiet) {
        showAlert('Could not load session', error?.message || 'Please try again.');
      }
    } finally {
      if (requestId === activeLoadRequestIdRef.current) {
        hasLoadedActiveRef.current = true;
        setLoadingActive(false);
      }
    }
  }, [fetchActivePubCrawl, fetchActiveSessionPhotos, fetchSessionBeers, resetActiveState]);

  useFocusEffect(
    useCallback(() => {
      fetchActiveSession({ background: true });
    }, [fetchActiveSession])
  );

  const saveActiveSessionComment = useCallback(async (nextComment: string) => {
    if (!activeSession) return;

    const sessionId = activeSession.id;
    const draftComment = nextComment.trim();
    if (
      lastSavedComment.current.sessionId === sessionId
      && lastSavedComment.current.comment === draftComment
    ) {
      return;
    }

    const { error } = await supabase
      .from('sessions')
      .update({ comment: draftComment || null })
      .eq('id', sessionId)
      .eq('user_id', activeSession.user_id)
      .eq('status', 'active');

    if (error) {
      console.warn('Could not autosave session comment:', error.message);
      return;
    }

    lastSavedComment.current = { sessionId, comment: draftComment };
  }, [activeSession]);

  useEffect(() => {
    if (!activeSession || loadingActive) return;

    const sessionId = activeSession.id;
    const draftComment = comment.trim();
    if (
      lastSavedComment.current.sessionId === sessionId
      && lastSavedComment.current.comment === draftComment
    ) {
      return;
    }

    const timeout = setTimeout(async () => {
      await saveActiveSessionComment(draftComment);
    }, COMMENT_AUTOSAVE_DELAY_MS);

    return () => clearTimeout(timeout);
  }, [activeSession, comment, loadingActive, saveActiveSessionComment]);

  const ensureProfile = async (user: any) => {
    const { data: existingProfile } = await supabase
      .from('profiles')
      .select('id')
      .eq('id', user.id)
      .maybeSingle();

    if (existingProfile) return;

    const { error } = await supabase.from('profiles').upsert({
      id: user.id,
      username: user.user_metadata?.username || user.email?.split('@')[0] || 'beer_lover',
      avatar_url: user.user_metadata?.avatar_url || 'https://i.pravatar.cc/150?u=' + user.id,
      timezone: getCurrentTimezone(),
      updated_at: new Date().toISOString(),
    }, { onConflict: 'id' });

    if (error) throw error;
  };

  const notifyMatesSessionStarted = async (sessionId: string, userId: string, pubName: string) => {
    try {
      const [followingResult, followersResult] = await Promise.all([
        supabase.from('follows').select('following_id').eq('follower_id', userId),
        supabase.from('follows').select('follower_id').eq('following_id', userId),
      ]);

      if (followingResult.error) throw followingResult.error;
      if (followersResult.error) throw followersResult.error;

      const followers = new Set(((followersResult.data || []) as FollowInRow[]).map((row) => row.follower_id));
      const mutualIds = ((followingResult.data || []) as FollowOutRow[])
        .map((row) => row.following_id)
        .filter((id) => followers.has(id));

      if (mutualIds.length === 0) return;

      const { error } = await supabase.from('notifications').insert(
        mutualIds.map((mateId) => ({
          user_id: mateId,
          actor_id: userId,
          type: 'session_started',
          reference_id: sessionId,
          metadata: { pub_name: pubName },
        }))
      );

      if (error) {
        console.error('Session started notification insert error:', error);
      }
    } catch (error) {
      console.error('Session started notification error:', error);
    }
  };

  const notifyMatesPubCrawlStarted = async (crawlId: string, pubName: string) => {
    try {
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) return;

      const [followingResult, followersResult] = await Promise.all([
        supabase.from('follows').select('following_id').eq('follower_id', user.id),
        supabase.from('follows').select('follower_id').eq('following_id', user.id),
      ]);

      if (followingResult.error) throw followingResult.error;
      if (followersResult.error) throw followersResult.error;

      const followers = new Set(((followersResult.data || []) as FollowInRow[]).map((row) => row.follower_id));
      const mutualIds = ((followingResult.data || []) as FollowOutRow[])
        .map((row) => row.following_id)
        .filter((id) => followers.has(id));

      if (mutualIds.length === 0) return;

      const { error } = await supabase.from('notifications').insert(
        mutualIds.map((mateId) => ({
          user_id: mateId,
          actor_id: user.id,
          type: 'pub_crawl_started',
          reference_id: crawlId,
          metadata: { pub_name: pubName },
        }))
      );

      if (error) throw error;
    } catch (error) {
      console.warn('Could not send pub crawl started notifications', error);
    }
  };

  const seedNearbyPubs = useCallback(async (location: UserLocation, signal?: AbortSignal) => {
    const cacheKey = getLocationCacheKey(location);
    const query = pub.trim();
    let cachedPubs: PubRecord[] = [];

    try {
      cachedPubs = await searchCachedPubs(query, location, 24);
    } catch (error) {
      console.warn('Cached nearby pub search failed:', error);
    }

    if (signal?.aborted) return { pubs: [] as PubRecord[], lookupError: null, diagnostics: null };

    if (nearbySeedKeys.current.has(cacheKey)) {
      return { pubs: cachedPubs, lookupError: null, diagnostics: null };
    }

    const hasUsefulCachedResults = query
      ? cachedPubs.length >= NEARBY_CACHE_MIN_RESULTS
      : cachedPubs.length > 0;

    if (hasUsefulCachedResults) {
      nearbySeedKeys.current.add(cacheKey);
      return { pubs: cachedPubs, lookupError: null, diagnostics: null };
    }

    let remote;
    try {
      remote = await fetchAndCacheNearbyPubs(location, query);
    } catch (error: any) {
      if (cachedPubs.length > 0) {
        console.warn('Live nearby pub refresh failed; using cached pubs:', error?.message || error);
        return { pubs: cachedPubs, lookupError: null, diagnostics: null };
      }

      throw error;
    }

    if (signal?.aborted) return { pubs: [] as PubRecord[], lookupError: null, diagnostics: null };
    nearbySeedKeys.current.add(cacheKey);
    pubSearchCache.current.clear();
    const mergedPubs = mergePubRecords(remote.pubs, cachedPubs);

    return {
      ...remote,
      pubs: mergedPubs,
      lookupError: mergedPubs.length > 0 ? null : remote.lookupError,
    };
  }, [pub]);

  const useNearbyPubs = async () => {
    if (locatingPubs) return;

    setLocatingPubs(true);
    pubSearchAbort.current?.abort();
    const abortController = new AbortController();
    pubSearchAbort.current = abortController;

    try {
      const location = await getCurrentDeviceLocation();
      setUserLocation(location);
      const { pubs: nearbyPubs, lookupError } = await seedNearbyPubs(location, abortController.signal);
      if (abortController.signal.aborted) return;
      setPubOptions(nearbyPubs);
      setPubSearchError(nearbyPubs.length === 0 && lookupError ? lookupError : null);
      hapticSuccess();

      if (nearbyPubs.length === 0 && !lookupError) {
        showAlert('No pubs nearby yet', 'Type the pub name and Beerva will add it.');
      } else if (lookupError) {
        showAlert('Pub data partial', lookupError);
      }
    } catch (error: any) {
      if (error?.name !== 'AbortError') {
        hapticError();
        showAlert('Nearby search unavailable', error?.message || 'Type the pub name and Beerva will add it.');
      }
    } finally {
      setLocatingPubs(false);
    }
  };

  const selectPubRecord = (pubRecord: PubRecord) => {
    setSelectedPub(pubRecord);
    setPub(formatPubLabel(pubRecord));
  };

  const selectCrawlPubRecord = (pubRecord: PubRecord) => {
    setSelectedPub(pubRecord);
    setCrawlPubDraft(formatPubLabel(pubRecord));
  };

  const selectPubLabel = (label: string) => {
    const matchingPub = pubOptions.find((option) => labelsMatchPub(label, option));
    if (matchingPub) {
      selectPubRecord(matchingPub);
    } else {
      setSelectedPub(null);
    }
  };

  const selectCrawlPubLabel = (label: string) => {
    const matchingPub = pubOptions.find((option) => labelsMatchPub(label, option));
    if (matchingPub) {
      selectCrawlPubRecord(matchingPub);
    } else {
      setSelectedPub(null);
      setCrawlPubDraft(label);
    }
  };

  const openCrawlPubAction = (action: 'change' | 'next', draft = '') => {
    setSelectedPub(null);
    setCrawlPubDraft(draft);
    setCrawlPubAction(action);
  };

  // New places should be pinned where the user is right now, not where the crawl started.
  const resolveNewPlaceLocation = async (): Promise<UserLocation | null> => {
    try {
      const freshLocation = await getPreviouslyGrantedDeviceLocation();
      if (freshLocation) {
        setUserLocation(freshLocation);
        return freshLocation;
      }
    } catch (error) {
      console.warn('Could not refresh location for the new place:', error);
    }
    return userLocation;
  };

  const loadRoulettePubs = useCallback(async () => {
    const requestId = rouletteRequestId.current + 1;
    rouletteRequestId.current = requestId;

    setRouletteLoading(true);
    setRouletteError(null);

    try {
      const location = userLocation || await getCurrentDeviceLocation();
      if (rouletteRequestId.current !== requestId) return;
      setUserLocation(location);

      let cachedPubs: PubRecord[] = [];
      try {
        cachedPubs = await searchCachedPubs('', location, 36);
      } catch (error) {
        console.warn('Roulette cached pub search failed:', error);
      }

      if (rouletteRequestId.current !== requestId) return;
      const cachedNearbyPubs = prepareRoulettePubs(cachedPubs);
      if (cachedNearbyPubs.length > 0) {
        setRoulettePubs(cachedNearbyPubs);
        setPubOptions((previous) => mergePubRecords(cachedNearbyPubs, previous));
        setRouletteError(null);
      }

      let remotePubs: PubRecord[] = [];
      try {
        const remote = await fetchAndCacheNearbyPubs(location, '');
        remotePubs = remote.pubs;
        nearbySeedKeys.current.add(getLocationCacheKey(location));
        pubSearchCache.current.clear();
      } catch (error: any) {
        console.warn('Roulette live pub lookup failed:', error);
      }

      if (rouletteRequestId.current !== requestId) return;

      const nearbyPubs = prepareRoulettePubs(mergePubRecords(remotePubs, cachedPubs));
      setRoulettePubs(nearbyPubs);
      setPubOptions((previous) => mergePubRecords(nearbyPubs, previous));

      if (nearbyPubs.length === 0) {
        setRouletteError(getRouletteNoPubsMessage());
        hapticWarning();
      } else {
        hapticSuccess();
      }
    } catch (error: any) {
      if (rouletteRequestId.current !== requestId) return;
      hapticError();
      setRoulettePubs([]);
      setRouletteError(error?.message || 'Could not open Beer Roulette.');
    } finally {
      if (rouletteRequestId.current === requestId) {
        setRouletteLoading(false);
      }
    }
  }, [userLocation]);

  const openPubRoulette = () => {
    setRouletteVisible(true);
    hapticMedium();
    loadRoulettePubs();
  };

  const closePubRoulette = () => {
    rouletteRequestId.current += 1;
    setRouletteVisible(false);
    setRouletteLoading(false);
  };

  const useRoulettePub = (pubRecord: PubRecord) => {
    selectPubRecord(pubRecord);
    setRouletteVisible(false);
    hapticSuccess();
  };

  const openPubCategoryChoice = (target: PubDraftTarget = 'session') => {
    const draft = target === 'crawl' ? crawlPubDraft.trim() : pub.trim();
    if (draft.length < 2 || addingPub) return;
    setPubCategoryTarget(target);
    setPubCategoryChoiceVisible(true);
    hapticMedium();
  };

  const addTypedPub = async (placeCategory: PlaceCategory = 'pub') => {
    const isCrawlDraft = pubCategoryTarget === 'crawl';
    const cleanPub = (isCrawlDraft ? crawlPubDraft : pub).trim();
    if (cleanPub.length < 2 || addingPub) return;

    setPubCategoryChoiceVisible(false);
    setAddingPub(true);
    try {
      const placeLocation = await resolveNewPlaceLocation();
      const pubRecord = await createUserPub(cleanPub, placeLocation, placeCategory);
      setPubOptions((previous) => [
        pubRecord,
        ...previous.filter((item) => item.id !== pubRecord.id),
      ]);
      if (isCrawlDraft) {
        selectCrawlPubRecord(pubRecord);
      } else {
        selectPubRecord(pubRecord);
      }
      hapticSuccess();
    } catch (error: any) {
      hapticError();
      showAlert('Could not add pub', error?.message || 'Please try again.');
    } finally {
      setAddingPub(false);
    }
  };

  const startSessionForPub = async (pubRecord: PubRecord | null, fallbackPubName: string) => {
    if (starting) return;

    const trimmedPub = fallbackPubName.trim();
    if (!pubRecord && !trimmedPub) {
      showAlert('Missing pub', 'Choose where you are drinking before starting the session.');
      return;
    }

    setStarting(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Not logged in!');

      await ensureProfile(user);

      const resolvedPubRecord = pubRecord || await createUserPub(trimmedPub, await resolveNewPlaceLocation());
      const sessionPubName = resolvedPubRecord ? formatPubLabel(resolvedPubRecord) : trimmedPub;
      const now = new Date().toISOString();
      const { data, error } = await supabase
        .from('sessions')
        .insert({
          user_id: user.id,
          pub_id: resolvedPubRecord?.id || null,
          pub_name: sessionPubName,
          status: 'active',
          started_at: now,
          timezone: getCurrentTimezone(),
          comment: null,
          image_url: null,
          ...createLegacyPlaceholder(),
        })
        .select('id, user_id, pub_id, pub_name, status, comment, image_url, started_at, timezone')
        .single();

      if (error) throw error;

      const session = data as ActiveSession;
      setActiveSession(session);
      setActiveCrawl(null);
      setSessionBeers([]);
      setComment('');
      setPostMentions([]);
      lastSavedComment.current = { sessionId: session.id, comment: '' };
      setSelectedImages([]);
      setKeeperIndex(0);
      setExistingImageUrl(null);
      setSavingPhoto(false);
      persistedPhotoUrls.current = [];
      setPub('');
      setSelectedPub(null);
      setPublishOpen(false);
      setMatesNotified(true);
      hapticSuccess();
      if (startAsCrawl) {
        // "Make it a pub crawl" was on: convert straight away, and tell mates
        // about the crawl instead of a plain night.
        try {
          const crawlState = await convertActiveSessionToPubCrawl(session.id, { session, beers: [] });
          setActiveCrawl(crawlState);
          setStartAsCrawl(false);
          notifyMatesPubCrawlStarted(crawlState.crawl.id, crawlState.activeStop?.pubName || session.pub_name);
        } catch (crawlError: any) {
          console.error('Start as pub crawl error:', crawlError);
          notifyMatesSessionStarted(session.id, user.id, session.pub_name);
          showAlert('Started a normal night', 'Could not make it a pub crawl. You can still turn it into one from here.');
        }
      } else {
        notifyMatesSessionStarted(session.id, user.id, session.pub_name);
      }
    } catch (error: any) {
      console.error('Start session error:', error);
      if (error?.code === '23505') {
        await fetchActiveSession();
        showAlert('Session already active', 'You already have a drinking session running.');
      } else {
        hapticError();
        showAlert('Could not start session', error?.message || 'Please try again.');
      }
    } finally {
      setStarting(false);
    }
  };

  const turnIntoPubCrawl = async () => {
    if (!activeSession || convertingCrawl) return;
    
    setConvertingCrawl(true);
    try {
      const crawlState = await convertActiveSessionToPubCrawl(activeSession.id, {
        session: activeSession,
        beers: sessionBeers,
      });
      setActiveCrawl(crawlState);
      hapticSuccess();
      notifyMatesPubCrawlStarted(crawlState.crawl.id, crawlState.activeStop?.pubName || activeSession.pub_name);
    } catch (error: any) {
      console.error('Convert to pub crawl error:', error);
      hapticError();
      showAlert('Could not start pub crawl', error?.message || 'Please try again.');
    } finally {
      setConvertingCrawl(false);
    }
  };

  const startSession = async () => {
    const trimmedPub = pub.trim();
    if (!trimmedPub) {
      showAlert('Missing pub', 'Choose where you are drinking before starting the session.');
      return;
    }

    const matchingPub = selectedPub || pubOptions.find((option) => labelsMatchPub(trimmedPub, option)) || null;
    await startSessionForPub(matchingPub, trimmedPub);
  };

  const startRouletteSession = async (pubRecord: PubRecord) => {
    selectPubRecord(pubRecord);
    setRouletteVisible(false);
    await startSessionForPub(pubRecord, formatPubLabel(pubRecord));
  };

  const syncLegacyFields = async (sessionId: string, beers: SessionBeer[]) => {
    const legacyFields = beers.length > 0 ? getLegacySessionBeerFields(beers) : createLegacyPlaceholder();
    const { error } = await supabase
      .from('sessions')
      .update(legacyFields)
      .eq('id', sessionId);

    if (error) {
      console.warn('Could not sync legacy session fields:', error.message);
    }
  };

  const chugSelectedBeer = sessionBeers.find((beer) => beer.id === chugSelectedBeerId) || null;

  const addBeerToSession = async (draftOverride?: typeof beerDraft): Promise<SessionBeer | null> => {
    if (!activeSession) return null;
    const draftToAdd = draftOverride || beerDraft;
    if (!draftToAdd.beerName.trim()) {
      showAlert('Missing drink', 'Add what you are drinking.');
      return null;
    }

    setAddingBeer(true);
    try {
      const payload = {
        session_id: activeSession.id,
        ...beerDraftToPayload(draftToAdd, catalog),
        consumed_at: new Date().toISOString(),
      };

      const { data, error } = await supabase
        .from('session_beers')
        .insert(payload)
        .select('id, session_id, beer_name, volume, quantity, abv, beverage_category, beverage_submission_id, beverage_submission_status, note, consumed_at, created_at')
        .single();

      if (error) throw error;

      const nextBeers = [...sessionBeers, data as SessionBeer];
      setSessionBeers(nextBeers);
      setBeerDraft(createEmptyBeerDraft());
      syncLegacyFields(activeSession.id, nextBeers);
      hapticSuccess();
      return data as SessionBeer;
    } catch (error: any) {
      console.error('Add beer error:', error);
      hapticError();
      showAlert('Could not add drink', error?.message || 'Please try again.');
      return null;
    } finally {
      setAddingBeer(false);
    }
  };

  const submitUnknownBeerToSession = async ({
    draft,
    category,
    abv,
  }: {
    draft: typeof beerDraft;
    category: BeverageSubmissionCategory;
    abv: number;
  }) => {
    if (!activeSession) {
      showAlert('Start a session first', 'Choose where you are drinking before adding a new drink.');
      return;
    }

    setAddingBeer(true);
    try {
      const createdBeer = await submitSessionBeverage({
        sessionId: activeSession.id,
        draft,
        category,
        abv,
      });
      const nextBeers = [...sessionBeers, createdBeer];
      setSessionBeers(nextBeers);
      setBeerDraft(createEmptyBeerDraft());
      await syncLegacyFields(activeSession.id, nextBeers);
      hapticSuccess();
      showAlert('Drink added', 'This drink is on your session and waiting for Beerva approval.');
    } catch (error: any) {
      console.error('Submit beverage error:', error);
      hapticError();
      showAlert('Could not submit drink', error?.message || 'Please try again.');
    } finally {
      setAddingBeer(false);
    }
  };

  const adjustBeerQuantityInSession = async (beer: SessionBeer, delta: number) => {
    if (!activeSession || !beer.id) return;

    const currentQuantity = getBeerQuantity(beer);
    const nextQuantity = getAdjustedBeerQuantity(beer, delta);
    if (nextQuantity === currentQuantity) return;

    const nextBeers = sessionBeers.map((item) => (
      item.id === beer.id ? { ...item, quantity: nextQuantity } : item
    ));

    setSessionBeers(nextBeers);

    const { data, error } = await supabase
      .from('session_beers')
      .update({ quantity: nextQuantity })
      .eq('id', beer.id)
      .eq('session_id', activeSession.id)
      .select('id, session_id, beer_name, volume, quantity, abv, beverage_category, beverage_submission_id, beverage_submission_status, note, consumed_at, created_at')
      .single();

    if (error) {
      setSessionBeers(sessionBeers);
      hapticError();
      showAlert(delta > 0 ? 'Could not add one more' : 'Could not remove one', error.message);
      return;
    }

    const persistedBeers = sessionBeers.map((item) => (
      item.id === beer.id ? data as SessionBeer : item
    ));
    setSessionBeers(persistedBeers);
    syncLegacyFields(activeSession.id, persistedBeers);
    hapticSuccess();
  };

  const incrementBeerInSession = (beer: SessionBeer) => adjustBeerQuantityInSession(beer, 1);

  const decrementBeerInSession = (beer: SessionBeer) => adjustBeerQuantityInSession(beer, -1);

  const removeBeerFromSession = async (beer: SessionBeer) => {
    if (!activeSession || !beer.id) return;

    hapticWarning();
    const nextBeers = sessionBeers.filter((item) => item.id !== beer.id);
    setSessionBeers(nextBeers);

    const { error } = await supabase
      .from('session_beers')
      .delete()
      .eq('id', beer.id)
      .eq('session_id', activeSession.id);

    if (error) {
      setSessionBeers(sessionBeers);
      showAlert('Could not remove beer', error.message);
      return;
    }

    syncLegacyFields(activeSession.id, nextBeers);
  };

  // One tap repeats a recent drink through the normal add path.
  const addQuickDrink = async (drink: QuickAddDrink) => {
    if (addingBeer || quickAddingKey) return;
    setQuickAddingKey(drink.key);
    try {
      await addBeerToSession(toQuickAddDraft(drink));
    } finally {
      setQuickAddingKey(null);
    }
  };

  // "End night" opens the review step; posting happens from there.
  const openPublish = () => {
    if (sessionBeers.length === 0) {
      showAlert(
        'Add a drink first',
        activeCrawl
          ? 'The current stop needs at least one drink before ending the crawl.'
          : 'A session needs at least one drink before it can be posted.'
      );
      return;
    }
    saveActiveSessionComment(comment);
    setPublishOpen(true);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  };

  const closePublish = () => {
    setPublishOpen(false);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  };

  const loadMutualFollowers = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return [];

    const [followingResult, followersResult] = await Promise.all([
      supabase.from('follows').select('following_id').eq('follower_id', user.id),
      supabase.from('follows').select('follower_id').eq('following_id', user.id),
    ]);

    if (followingResult.error) throw followingResult.error;
    if (followersResult.error) throw followersResult.error;

    const followers = new Set(((followersResult.data || []) as FollowInRow[]).map((row) => row.follower_id));
    const mutualIds = ((followingResult.data || []) as FollowOutRow[])
      .map((row) => row.following_id)
      .filter((id) => followers.has(id));

    if (mutualIds.length === 0) return [];

    const { data, error } = await supabase
      .from('profiles')
      .select('id, username, avatar_url')
      .in('id', mutualIds)
      .order('username', { ascending: true });

    if (error) throw error;
    return (data || []) as MutualFollowerProfile[];
  };

  const openChugFlow = async () => {
    if (!activeSession) return;

    setChugVisible(true);
    setChugError(null);
    setChugAnalysisPreview(null);
    setChugNeedsManualTiming(false);
    setChugAnalyzing(false);
    setChugSkippingAnalysis(false);
    setChugVideo(null);
    setChugSelectedBeerId(null);
    setChugSelectedVerifierId(null);
    chugAnalysisRunRef.current += 1;

    try {
      const followers = await loadMutualFollowers();
      setMutualFollowers(followers);
    } catch (error: any) {
      setChugError(error?.message || 'Could not load mutual followers.');
    }
  };

  const createChugBeer = async (beerName: string) => {
    if (chugBusy) return;
    setChugBusy(true);

    try {
      const createdBeer = await addBeerToSession({
        beerName,
        volume: CHUG_REQUIRED_VOLUME,
        quantity: 1,
      });
      if (createdBeer?.id) {
        setChugSelectedBeerId(createdBeer.id);
        setChugError(null);
      }
    } finally {
      setChugBusy(false);
    }
  };

  const recordChugVideo = async () => {
    if (!activeSession || !chugSelectedBeerId || !chugSelectedVerifierId || chugBusy || chugSkippingAnalysis) return;

    setChugBusy(true);
    setChugError(null);
    setChugAnalysisPreview(null);
    setChugNeedsManualTiming(false);
    setChugSkippingAnalysis(false);
    setChugVideo(null);
    let analysisRunId: number | null = null;

    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        setChugError('Camera access is needed to record a chug attempt.');
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['videos'],
        allowsEditing: false,
        quality: 0.65,
        videoMaxDuration: CHUG_VIDEO_MAX_SECONDS,
        videoQuality: ImagePicker.UIImagePickerControllerQualityType.Low,
        cameraType: ImagePicker.CameraType.back,
      });

      if (result.canceled || !result.assets[0]) return;

      const preparedVideo = await chugVideoFromPickerAsset(result.assets[0]);
      setChugVideo(preparedVideo);
      analysisRunId = chugAnalysisRunRef.current + 1;
      chugAnalysisRunRef.current = analysisRunId;
      setChugAnalyzing(true);

      try {
        const analysis = await analyzeChugVideo(preparedVideo);
        if (chugAnalysisRunRef.current !== analysisRunId) return;

        if (!analysis.ok || !analysis.durationMs) {
          setChugNeedsManualTiming(true);
          setChugError(analysis.reason || 'Could not detect a clean chug start and stop.');
          return;
        }

        setChugAnalysisPreview({
          durationMs: analysis.durationMs,
          confidenceScore: analysis.confidenceScore,
          detectedStartMs: analysis.detectedStartMs,
          detectedEndMs: analysis.detectedEndMs,
        });
      } catch (analysisError: any) {
        if (chugAnalysisRunRef.current !== analysisRunId) return;
        setChugNeedsManualTiming(true);
        setChugError(analysisError?.message || 'Could not analyze this chug attempt.');
      } finally {
        if (chugAnalysisRunRef.current === analysisRunId) {
          setChugAnalyzing(false);
        }
      }
    } catch (error: any) {
      if (analysisRunId === null || chugAnalysisRunRef.current === analysisRunId) {
        setChugError(error?.message || 'Could not analyze this chug attempt.');
      }
    } finally {
      if (analysisRunId === null || chugAnalysisRunRef.current === analysisRunId) {
        setChugBusy(false);
      }
    }
  };

  const saveChugAttempt = async (
    timingSource: 'ai' | 'pending_manual',
    options: { allowWhileBusy?: boolean } = {}
  ) => {
    const durationMs = timingSource === 'ai' ? chugAnalysisPreview?.durationMs ?? null : null;
    if (
      !activeSession
      || !chugSelectedBeerId
      || !chugSelectedVerifierId
      || !chugVideo
      || (timingSource === 'ai' && !chugAnalysisPreview)
      || (chugBusy && !options.allowWhileBusy)
    ) {
      return;
    }

    setChugBusy(true);
    setChugError(null);

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Not logged in.');

      const videoPath = await uploadChugProofVideo(chugVideo, user.id);
      const { data: attempt, error } = await supabase
        .from('session_chug_attempts')
        .insert({
          session_id: activeSession.id,
          session_beer_id: chugSelectedBeerId,
          user_id: user.id,
          verifier_user_id: chugSelectedVerifierId,
          status: 'unverified',
          duration_ms: durationMs,
          ai_duration_ms: durationMs,
          timing_source: timingSource,
          confidence_score: chugAnalysisPreview?.confidenceScore ?? null,
          detected_start_ms: chugAnalysisPreview?.detectedStartMs ?? null,
          detected_end_ms: chugAnalysisPreview?.detectedEndMs ?? null,
          container_type: CHUG_CONTAINER_TYPE,
          required_volume: CHUG_REQUIRED_VOLUME,
          video_path: videoPath,
        })
        .select('id')
        .single();

      if (error) throw error;

      const selectedBeer = sessionBeers.find((beer) => beer.id === chugSelectedBeerId);
      const { error: notifError } = await supabase.from('notifications').insert({
        user_id: chugSelectedVerifierId,
        actor_id: user.id,
        type: 'chug_verification',
        reference_id: attempt.id,
        metadata: {
          target_type: 'chug_attempt',
          session_id: activeSession.id,
          beer_name: selectedBeer?.beer_name || null,
          duration_ms: durationMs,
          pub_name: activeSession.pub_name,
        },
      });

      if (notifError) console.error('Chug verification notification insert error:', notifError);

      setChugVisible(false);
      setChugAnalysisPreview(null);
      setChugNeedsManualTiming(false);
      setChugSkippingAnalysis(false);
      setChugVideo(null);
      hapticSuccess();
      showAlert(
        'Chug saved',
        timingSource === 'pending_manual'
          ? 'Your mate will set the time while reviewing the video.'
          : 'Your result is on the post as unverified until your mate reviews it.'
      );
    } catch (error: any) {
      setChugError(error?.message || 'Could not save chug attempt.');
    } finally {
      setChugBusy(false);
    }
  };

  const acceptChugAttempt = () => saveChugAttempt('ai');
  const sendChugForManualTiming = () => saveChugAttempt('pending_manual');
  const skipChugAnalysis = async () => {
    if (chugSkippingAnalysis || !chugAnalyzing) return;
    if (!activeSession || !chugSelectedBeerId || !chugSelectedVerifierId || !chugVideo) {
      chugAnalysisRunRef.current += 1;
      setChugAnalyzing(false);
      setChugBusy(false);
      setChugNeedsManualTiming(true);
      setChugError('Could not send this chug yet. Try recording it again.');
      return;
    }

    chugAnalysisRunRef.current += 1;
    setChugSkippingAnalysis(true);
    setChugAnalysisPreview(null);
    setChugNeedsManualTiming(true);
    setChugError(null);

    try {
      await saveChugAttempt('pending_manual', { allowWhileBusy: true });
    } finally {
      setChugSkippingAnalysis(false);
      setChugAnalyzing(false);
    }
  };

  const prepareSessionImageAsset = async (asset: ImagePicker.ImagePickerAsset): Promise<SessionImageDraft> => {
    if (Platform.OS === 'web') {
      return prepareWebImageFromPickerAsset(asset);
    }

    const ImageManipulator = await import('expo-image-manipulator');
    const manipResult = await ImageManipulator.manipulateAsync(
      asset.uri,
      [{ resize: { width: UPLOAD_IMAGE_MAX_WIDTH } }],
      { compress: 0.6, format: ImageManipulator.SaveFormat.JPEG }
    );
    return {
      uri: manipResult.uri,
      mimeType: 'image/jpeg',
    };
  };

  const saveSelectedSessionPhotos = async (
    sessionId: string,
    userId: string,
    images: SessionImageDraft[] = selectedImages,
    imageKeeperIndex = keeperIndex
  ) => {
    const limitedImages = images.slice(0, MAX_SESSION_PHOTOS);
    const uploadedUrls: string[] = [];
    const savedImages: SessionImageDraft[] = [];

    try {
      for (const image of limitedImages) {
        const persistedUrl = image.persistedUrl || await uploadImageToBucket('session_images', image, `users/${userId}/sessions`);
        if (!image.persistedUrl) uploadedUrls.push(persistedUrl);

        savedImages.push({
          ...image,
          persistedUrl,
          uri: image.uri || persistedUrl,
        });
      }

      const photoUrls = uniquePhotoUrls(savedImages.map((image) => image.persistedUrl));
      const photoRecords = buildSessionPhotoRecords(sessionId, photoUrls, imageKeeperIndex);
      const previousUrls = persistedPhotoUrls.current;
      const nextUrlSet = new Set(photoUrls);
      const removedUrls = previousUrls.filter((url) => !nextUrlSet.has(url));

      const { error: deleteError } = await supabase
        .from('session_photos')
        .delete()
        .eq('session_id', sessionId);
      if (deleteError) throw deleteError;

      if (photoRecords.length > 0) {
        const { error: photoError } = await supabase
          .from('session_photos')
          .insert(photoRecords);
        if (photoError) throw photoError;
      }

      const keeper = photoRecords.find((record) => record.is_keeper);
      persistedPhotoUrls.current = photoUrls;
      removedUrls.forEach((url) => deletePublicImageUrl('session_images', url));

      return {
        keeperImageUrl: keeper?.image_url || null,
        uploadedUrls,
        savedImages,
      };
    } catch (error) {
      uploadedUrls.forEach((url) => deletePublicImageUrl('session_images', url));
      throw error;
    }
  };

  const persistActiveSessionPhotos = async (
    nextImages: SessionImageDraft[],
    nextKeeperIndex = Math.min(keeperIndex, Math.max(nextImages.length - 1, 0))
  ) => {
    if (!activeSession) return;

    setSavingPhoto(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Not logged in!');

      const savedPhotos = await saveSelectedSessionPhotos(activeSession.id, user.id, nextImages, nextKeeperIndex);
      const { error } = await supabase
        .from('sessions')
        .update({ image_url: savedPhotos.keeperImageUrl })
        .eq('id', activeSession.id)
        .eq('user_id', user.id)
        .eq('status', 'active');
      if (error) throw error;

      const safeKeeperIndex = savedPhotos.savedImages.length > 0
        ? Math.min(nextKeeperIndex, savedPhotos.savedImages.length - 1)
        : 0;
      setSelectedImages(savedPhotos.savedImages);
      setKeeperIndex(safeKeeperIndex);
      setExistingImageUrl(savedPhotos.keeperImageUrl);
      setActiveSession((current) => (
        current?.id === activeSession.id
          ? { ...current, image_url: savedPhotos.keeperImageUrl }
          : current
      ));
    } finally {
      setSavingPhoto(false);
    }
  };

  const handleImageAssets = async (assets: ImagePicker.ImagePickerAsset[]) => {
    const availableSlots = MAX_SESSION_PHOTOS - selectedImages.length;
    if (availableSlots <= 0) {
      showAlert('Photo limit reached', `A session can have up to ${MAX_SESSION_PHOTOS} photos.`);
      return;
    }

    const preparedImages = await Promise.all(
      assets.slice(0, availableSlots).map(prepareSessionImageAsset)
    );

    if (preparedImages.length === 0) return;

    const nextImages = [...selectedImages, ...preparedImages].slice(0, MAX_SESSION_PHOTOS);
    const nextKeeperIndex = Math.min(keeperIndex, Math.max(nextImages.length - 1, 0));
    setSelectedImages(nextImages);
    setKeeperIndex(nextKeeperIndex);
    photoWarningBypassAction.current = null;

    await persistActiveSessionPhotos(nextImages);
  };

  const chooseFromLibrary = async () => {
    setPhotoChoiceVisible(false);
    const availableSlots = MAX_SESSION_PHOTOS - selectedImages.length;
    if (availableSlots <= 0) {
      showAlert('Photo limit reached', `Remove a photo before adding another one.`);
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: availableSlots === 1,
      allowsMultipleSelection: availableSlots > 1,
      orderedSelection: true,
      selectionLimit: availableSlots,
      aspect: [4, 3],
      quality: 1,
    });

    if (!result.canceled && result.assets?.length) {
      try {
        await handleImageAssets(result.assets);
      } catch (error: any) {
        showAlert('Could not add photo', error?.message || 'Please try again.');
      }
    }
  };

  const takePhoto = async () => {
    setPhotoChoiceVisible(false);
    if (selectedImages.length >= MAX_SESSION_PHOTOS) {
      showAlert('Photo limit reached', `Remove a photo before adding another one.`);
      return;
    }

    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      showAlert('Camera access needed', 'Allow camera access to take a new session photo.');
      return;
    }

    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [4, 3],
      quality: 1,
      cameraType: ImagePicker.CameraType.back,
    });

    if (!result.canceled && result.assets[0]) {
      try {
        await handleImageAssets([result.assets[0]]);
      } catch (error: any) {
        showAlert('Could not add photo', error?.message || 'Please try again.');
      }
    }
  };

  const chooseKeeperImage = async (index: number) => {
    setKeeperIndex(index);
    try {
      await persistActiveSessionPhotos(selectedImages, index);
    } catch (error: any) {
      showAlert('Could not update keeper photo', error?.message || 'Please try again.');
      await fetchActiveSession();
    }
  };

  const removeSelectedImage = async (index: number) => {
    const nextImages = selectedImages.filter((_, imageIndex) => imageIndex !== index);
    let nextKeeperIndex = 0;
    if (nextImages.length > 0) {
      if (index === keeperIndex) {
        nextKeeperIndex = Math.min(index, nextImages.length - 1);
      } else if (index < keeperIndex) {
        nextKeeperIndex = keeperIndex - 1;
      } else {
        nextKeeperIndex = Math.min(keeperIndex, nextImages.length - 1);
      }
    }

    setSelectedImages(nextImages);
    setKeeperIndex(nextKeeperIndex);

    try {
      await persistActiveSessionPhotos(nextImages, nextKeeperIndex);
    } catch (error: any) {
      showAlert('Could not remove photo', error?.message || 'Please try again.');
      await fetchActiveSession();
    }
  };

  const openPhotoSaveSheet = (image: SessionImageDraft) => {
    if (savingPhoto || savingDevicePhoto) return;
    setPhotoSaveChoice(image);
  };

  const closePhotoSaveSheet = () => {
    if (savingDevicePhoto) return;
    setPhotoSaveChoice(null);
  };

  const savePhotoToDevice = async () => {
    if (!photoSaveChoice || savingDevicePhoto) return;

    setSavingDevicePhoto(true);
    try {
      await saveImageToDeviceLibrary(photoSaveChoice.uri || photoSaveChoice.persistedUrl || '');
      setPhotoSaveChoice(null);
      hapticSuccess();
      showAlert('Photo saved', 'Saved to your camera roll.');
    } catch (error: any) {
      hapticError();
      const message = error?.message || 'Could not save photo.';
      const title = message === 'Photo library access needed.'
        ? 'Photo library access needed'
        : 'Could not save photo';
      showAlert(title, message);
    } finally {
      setSavingDevicePhoto(false);
    }
  };

  // Typed-but-unknown crawl stops must still land in the pub directory, just like Start Session does.
  const resolveCrawlPubRecord = async (cleanDraft: string): Promise<PubRecord | null> => {
    const knownPub = selectedPub && labelsMatchPub(cleanDraft, selectedPub)
      ? selectedPub
      : pubOptions.find((option) => labelsMatchPub(cleanDraft, option)) || null;
    if (knownPub) return knownPub;

    try {
      return await createUserPub(cleanDraft, await resolveNewPlaceLocation());
    } catch (error: any) {
      console.warn('Could not add the typed crawl stop as a place:', error?.message || error);
      return null;
    }
  };

  const handleChangeCurrentCrawlPub = async () => {
    if (!activeCrawl || !activeSession) return;
    const cleanDraft = crawlPubDraft.trim();
    if (cleanDraft.length < 2) return;
    if (cleanDraft === activeSession.pub_name.trim() && !selectedPub) {
      setCrawlPubAction(null);
      return;
    }

    setCrawlBusy(true);
    try {
      const pubRecord = await resolveCrawlPubRecord(cleanDraft);
      await updateCurrentCrawlStopPub(activeCrawl.crawl.id, pubRecord, cleanDraft);
      setCrawlPubAction(null);
      setSelectedPub(null);
      await fetchActiveSession();
      hapticSuccess();
    } catch (e: any) {
      hapticError();
      showAlert('Could not change pub', e?.message);
    } finally {
      setCrawlBusy(false);
    }
  };

  const handleNextCrawlStop = async () => {
    if (!activeCrawl || !activeSession) return;
    if (sessionBeers.length === 0) {
      showAlert('Add a drink first', 'The current stop needs at least one drink before moving on.');
      return;
    }
    if (!existingImageUrl && selectedImages.length === 0 && photoWarningBypassAction.current !== 'next') {
      setPhotoWarningAction('next');
      return;
    }
    
    if (crawlPubAction !== 'next') {
      openCrawlPubAction('next');
      setPhotoWarningAction(null);
      return;
    }

    const cleanDraft = crawlPubDraft.trim();
    if (cleanDraft.length < 2) return;

    setCrawlBusy(true);
    try {
      if (selectedImages.length > 0) {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) throw new Error('Not logged in!');

        const savedPhotos = await saveSelectedSessionPhotos(activeSession.id, user.id);

        const { error } = await supabase
          .from('sessions')
          .update({ image_url: savedPhotos.keeperImageUrl })
          .eq('id', activeSession.id);
        if (error) throw error;
      }

      await saveActiveSessionComment(comment);

      const pubRecord = await resolveCrawlPubRecord(cleanDraft);
      const { finishedStop } = await finishCrawlStopAndStartNext(activeCrawl.crawl.id, pubRecord, cleanDraft);

      if (finishedStop?.id) {
        notifyContentMentionsSafely({
          targetType: activeCrawl ? 'pub_crawl' : 'session',
          targetId: activeCrawl.crawl.id,
          surface: 'post',
          sourceId: finishedStop.id,
          text: comment.trim(),
          mentions: postMentions,
        });
      }
      setPostMentions([]);
      
      setCrawlPubAction(null);
      setCrawlPubDraft('');
      setSelectedPub(null);
      setPhotoWarningAction(null);
      photoWarningBypassAction.current = null;
      await fetchActiveSession();
      hapticSuccess();
    } catch (e: any) {
      hapticError();
      showAlert('Could not start next stop', e?.message);
    } finally {
      setCrawlBusy(false);
    }
  };

  const handleEndPubCrawl = async () => {
    if (!activeCrawl || !activeSession) return;
    if (sessionBeers.length === 0) {
      showAlert('Add a drink first', 'The current stop needs at least one drink before ending the crawl.');
      return;
    }
    if (!existingImageUrl && selectedImages.length === 0 && photoWarningBypassAction.current !== 'end') {
      setPhotoWarningAction('end');
      return;
    }

    setCrawlBusy(true);
    try {
      if (selectedImages.length > 0) {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) throw new Error('Not logged in!');

        const savedPhotos = await saveSelectedSessionPhotos(activeSession.id, user.id);

        const { error } = await supabase
          .from('sessions')
          .update({ image_url: savedPhotos.keeperImageUrl })
          .eq('id', activeSession.id);
        if (error) throw error;
      }

      const { data: { user } } = await supabase.auth.getUser();
      const oldStats = user ? await fetchProfileStats(user.id) : null;
      const oldTrophies = oldStats ? getTrophies(oldStats) : [];

      await saveActiveSessionComment(comment);
      await publishPubCrawl(activeCrawl.crawl.id);
      notifyContentMentionsSafely({
        targetType: activeCrawl ? 'pub_crawl' : 'session',
        targetId: activeCrawl.crawl.id,
        surface: 'post',
        sourceId: activeSession.id,
        text: comment.trim(),
        mentions: postMentions,
      });
      setPostMentions([]);

      const newStats = user ? await fetchProfileStats(user.id) : null;
      const newTrophies = newStats ? getTrophies(newStats) : [];
      const newlyUnlockedTrophies = newTrophies.filter((nt) =>
        nt.earned && !oldTrophies.find((ot) => ot.id === nt.id && ot.earned)
      );
      const allTrophiesUnlocked = didUnlockAllTrophies(oldTrophies, newTrophies);

      resetActiveState();
      setPub('');
      hapticSuccess();
      navigation.navigate('Feed', { newlyUnlockedTrophies, allTrophiesUnlocked });
    } catch (e: any) {
      hapticError();
      showAlert('Could not end crawl', e?.message);
    } finally {
      setCrawlBusy(false);
    }
  };

  const handleCancelCrawl = () => {
    if (!activeCrawl || cancelling) return;
    
    hapticWarning();
    confirmDestructive('Cancel Pub Crawl', 'Discard this entire pub crawl and all its stops?', 'Cancel Crawl', async () => {
      setCancelling(true);
      try {
        await cancelPubCrawl(activeCrawl.crawl.id);
        if (existingImageUrl) {
          deletePublicImageUrl('session_images', existingImageUrl);
        }
        resetActiveState();
      } catch (error: any) {
        showAlert('Could not cancel crawl', error?.message || 'Please try again.');
      } finally {
        setCancelling(false);
      }
    });
  };

  const endSession = async () => {
    if (!activeSession) return;
    if (sessionBeers.length === 0) {
      showAlert('Add a drink first', 'A session needs at least one drink before it can be posted.');
      return;
    }

    setEnding(true);
    let keeperImageUrl = existingImageUrl;

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Not logged in!');

      if (selectedImages.length > 0) {
        const savedPhotos = await saveSelectedSessionPhotos(activeSession.id, user.id);
        keeperImageUrl = savedPhotos.keeperImageUrl;
      }

      const oldStats = await fetchProfileStats(user.id);
      const oldTrophies = getTrophies(oldStats);

      const now = new Date().toISOString();
      const imageUrl = keeperImageUrl;
      const { error } = await supabase
        .from('sessions')
        .update({
          status: 'published',
          ended_at: now,
          published_at: now,
          timezone: getCurrentTimezone(),
          comment: comment.trim() || null,
          image_url: imageUrl,
          ...getLegacySessionBeerFields(sessionBeers),
        })
        .eq('id', activeSession.id)
        .eq('user_id', user.id);

      if (error) throw error;

      notifyContentMentionsSafely({
        targetType: activeCrawl ? 'pub_crawl' : 'session',
        targetId: activeCrawl?.crawl.id || activeSession.id,
        surface: 'post',
        sourceId: activeSession.id,
        text: comment.trim(),
        mentions: postMentions,
      });
      setPostMentions([]);

      incrementPubUseCount(activeSession.pub_id);

      const newStats = await fetchProfileStats(user.id);
      const newTrophies = getTrophies(newStats);
      const newlyUnlockedTrophies = newTrophies.filter((nt) =>
        nt.earned && !oldTrophies.find((ot) => ot.id === nt.id && ot.earned)
      );
      const allTrophiesUnlocked = didUnlockAllTrophies(oldTrophies, newTrophies);

      resetActiveState();
      setPub('');
      hapticSuccess();
      navigation.navigate('Feed', { newlyUnlockedTrophies, allTrophiesUnlocked });
    } catch (error: any) {
      console.error('End session error:', error);
      hapticError();
      showAlert('Could not end session', error?.message || 'Please try again.');
    } finally {
      setEnding(false);
    }
  };

  const cancelSession = () => {
    if (!activeSession || cancelling) return;

    hapticWarning();
    confirmDestructive('Cancel Session', 'Discard this active drinking session?', 'Cancel Session', async () => {
      setCancelling(true);
      try {
        const { error } = await supabase
          .from('sessions')
          .update({ status: 'cancelled', ended_at: new Date().toISOString() })
          .eq('id', activeSession.id)
          .eq('status', 'active');

        if (error) throw error;

        if (existingImageUrl) {
          deletePublicImageUrl('session_images', existingImageUrl);
        }

        resetActiveState();
      } catch (error: any) {
        showAlert('Could not cancel session', error?.message || 'Please try again.');
      } finally {
        setCancelling(false);
      }
    });
  };

  const selectedPhotoCountLabel = `${selectedImages.length}/${MAX_SESSION_PHOTOS}`;
  const cleanPub = pub.trim();
  const cleanCrawlPubDraft = crawlPubDraft.trim();
  const pubOptionLabels = useMemo(() => pubOptions.map(formatPubLabel), [pubOptions]);
  const hasExactPubOption = cleanPub.length >= 2 && pubOptions.some((option) => labelsMatchPub(cleanPub, option));
  const nearbyQuickPubs = !cleanPub && userLocation ? pubOptions.slice(0, 4) : [];
  const selectedPubDetail = selectedPub ? formatPubDetail(selectedPub) : '';
  const crawlSelectedPub = selectedPub && labelsMatchPub(cleanCrawlPubDraft, selectedPub) ? selectedPub : null;
  const crawlSelectedPubDetail = crawlSelectedPub ? formatPubDetail(crawlSelectedPub) : '';
  const quickAddDrinks = useMemo(
    () => pickQuickAddDrinks(sessionBeers, logHistory.beers, catalog),
    [catalog, logHistory.beers, sessionBeers]
  );
  const recentPubs = useMemo(
    () => pickRecentPubs(logHistory.sessions, logHistory.pubsById),
    [logHistory]
  );
  const nightTotals = useMemo(() => summarizeNight(sessionBeers), [sessionBeers]);
  const showDrinkForm = otherDrinkOpen || quickAddDrinks.length === 0;
  const crawlStopNumber = activeCrawl?.activeStop?.stopOrder || 1;
  const nightStartedAt = activeCrawl?.crawl.startedAt || activeSession?.started_at || null;

  const renderAddPlaceFooter = (draft: string, target: PubDraftTarget) => {
    const matchedSelection = selectedPub && labelsMatchPub(draft, selectedPub);
    const hasExactOption = pubOptions.some((option) => labelsMatchPub(draft, option));
    if (draft.length < 2 || matchedSelection || hasExactOption) return null;

    return (
      <TouchableOpacity
        style={styles.addPubFooter}
        onPress={() => openPubCategoryChoice(target)}
        disabled={addingPub}
        activeOpacity={0.76}
      >
        <View style={styles.addPubIcon}>
          <PlusCircle color={colors.primary} size={19} />
        </View>
        <View style={styles.addPubText}>
          <Text style={styles.addPubTitle} numberOfLines={1}>
            {addingPub ? 'Adding pub...' : `Add "${draft}"`}
          </Text>
          <Text style={styles.addPubHint}>New Beerva pub</Text>
        </View>
      </TouchableOpacity>
    );
  };

  const addPubFooter = renderAddPlaceFooter(cleanPub, 'session');
  const addCrawlPubFooter = renderAddPlaceFooter(cleanCrawlPubDraft, 'crawl');

  if (loadingActive) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  // Caption with mentions. Lives on the publish step, and stays reachable
  // during the night: a crawl captions each stop before moving on.
  const renderCaptionComposer = () => (
    <View style={styles.captionBlock}>
      <Text style={styles.sectionLabel}>{activeCrawl ? `Caption for stop ${crawlStopNumber}` : 'Caption'}</Text>
      <View style={[styles.commentContainer, commentFocus.focused ? styles.inputFocused : null]}>
        <MessageSquare color={colors.textMuted} size={20} />
        <MentionComposer
          containerStyle={styles.commentMentionComposer}
          inputStyle={styles.commentInput}
          value={comment}
          onChangeText={setComment}
          mentions={postMentions}
          onMentionsChange={setPostMentions}
          currentUserId={activeSession?.user_id || null}
          placeholder="How was it? Tag your mates with @"
          placeholderTextColor={colors.textMuted}
          multiline
          maxLength={220}
          textAlignVertical="top"
          onFocus={commentFocus.onFocus}
          onBlur={() => {
            commentFocus.onBlur();
            saveActiveSessionComment(comment);
          }}
        />
      </View>
      <Text style={styles.characterCount}>{comment.length}/220</Text>
    </View>
  );

  const renderPhotoStrip = () => (selectedImages.length > 0 ? (
    <View style={styles.photoStripBlock}>
      <View style={styles.photoStripHeader}>
        <Text style={styles.photoStripTitle}>Photos tonight</Text>
        <Text style={styles.photoStripCount}>{selectedPhotoCountLabel}</Text>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.photoStripContent}
      >
        {selectedImages.map((image, index) => {
          const isKeeper = index === keeperIndex;
          return (
            <View
              key={`${image.uri}-${index}`}
              style={[styles.photoTile, isKeeper ? styles.photoTileKeeper : null]}
            >
              <TouchableOpacity
                style={styles.photoTileImageAction}
                onLongPress={() => openPhotoSaveSheet(image)}
                disabled={savingPhoto || savingDevicePhoto}
                activeOpacity={0.88}
                accessibilityRole="button"
                accessibilityLabel={`Photo ${index + 1}`}
                accessibilityHint="Long press to save this photo to your phone."
              >
                <Image source={{ uri: image.uri }} style={styles.photoTileImage} />
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.keeperButton, isKeeper ? styles.keeperButtonActive : null]}
                onPress={() => chooseKeeperImage(index)}
                disabled={savingPhoto}
                activeOpacity={0.78}
                accessibilityRole="button"
                accessibilityLabel={`Make photo ${index + 1} the keeper`}
              >
                <Star
                  color={isKeeper ? colors.background : colors.primary}
                  fill={isKeeper ? colors.background : 'transparent'}
                  size={15}
                />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.removePhotoChip}
                onPress={() => removeSelectedImage(index)}
                disabled={savingPhoto}
                activeOpacity={0.78}
                accessibilityRole="button"
                accessibilityLabel={`Remove photo ${index + 1}`}
              >
                <X color={colors.background} size={14} />
              </TouchableOpacity>
            </View>
          );
        })}
        {selectedImages.length < MAX_SESSION_PHOTOS ? (
          <TouchableOpacity
            style={styles.addPhotoTile}
            onPress={() => setPhotoChoiceVisible(true)}
            disabled={savingPhoto}
            activeOpacity={0.76}
            accessibilityRole="button"
            accessibilityLabel="Add another session photo"
          >
            <PlusCircle color={colors.primary} size={22} />
          </TouchableOpacity>
        ) : null}
      </ScrollView>
      <Text style={styles.photoKeeperHint}>Starred photo stays. Others disappear after 24 hours.</Text>
    </View>
  ) : null);

  const renderBuddies = (session: ActiveSession) => (
    <View style={styles.postDetailBuddies}>
      <DrinkingBuddiesPicker
        sessionId={session.id}
        disabled={ending || cancelling || crawlBusy}
        variant="inline"
      />
    </View>
  );

  const renderIdle = () => (
    <View style={styles.idle}>
      <Text style={styles.heroTitle}>Start a night</Text>
      <View style={styles.introRow}>
        <Text style={styles.introTitle}>Where are you drinking?</Text>
        <TouchableOpacity
          style={[styles.nearbyButton, locatingPubs ? styles.nearbyButtonActive : null]}
          onPress={useNearbyPubs}
          disabled={locatingPubs}
          activeOpacity={0.76}
        >
          {locatingPubs ? (
            <ActivityIndicator color={colors.primary} size="small" />
          ) : (
            <LocateFixed color={colors.primary} size={17} />
          )}
          <Text style={styles.nearbyButtonText}>{locatingPubs ? 'Looking' : 'Nearby'}</Text>
        </TouchableOpacity>
      </View>
      <AutocompleteInput
        value={pub}
        onChangeText={(text) => {
          setPub(text);
          setSelectedPub(null);
        }}
        onSelectItem={selectPubLabel}
        data={pubOptionLabels}
        placeholder="Search pub"
        icon={<MapPin color={colors.textMuted} size={20} />}
        footer={addPubFooter}
        containerStyle={styles.idleSearch}
      />
      <PubChipRow
        title="Nearby"
        pubs={nearbyQuickPubs}
        selectedPubId={selectedPub?.id}
        onSelect={selectPubRecord}
      />
      {!cleanPub ? (
        <PubChipRow
          title="Your recent pubs"
          pubs={recentPubs}
          selectedPubId={selectedPub?.id}
          onSelect={selectPubRecord}
        />
      ) : null}
      {selectedPub ? (
        <View style={styles.selectedPubBox}>
          <CheckCircle2 color={colors.success} size={18} />
          <View style={styles.selectedPubText}>
            <Text style={styles.selectedPubName} numberOfLines={1}>{formatPubLabel(selectedPub)}</Text>
            {selectedPubDetail ? (
              <Text style={styles.selectedPubDetail} numberOfLines={1}>{selectedPubDetail}</Text>
            ) : null}
          </View>
        </View>
      ) : pubSearching ? (
        <Text style={styles.pubSearchHint}>Searching pubs...</Text>
      ) : pubRefreshingNearby ? (
        <Text style={styles.pubSearchHint}>Checking nearby pubs...</Text>
      ) : pubSearchError ? (
        <Text style={styles.pubSearchError} numberOfLines={3}>{pubSearchError}</Text>
      ) : (cleanPub.length >= 2 && pubOptions.length === 0 && !userLocation && !hasExactPubOption) ? (
        <Text style={styles.pubSearchHint}>No match found. Tap "Nearby" for location-based discovery, or add the pub below.</Text>
      ) : null}

      <TouchableOpacity
        style={styles.crawlToggle}
        onPress={() => setStartAsCrawl((current) => !current)}
        activeOpacity={0.78}
        accessibilityRole="switch"
        accessibilityState={{ checked: startAsCrawl }}
        accessibilityLabel="Make it a pub crawl"
      >
        <Route color={startAsCrawl ? colors.primary : colors.textMuted} size={20} />
        <View style={styles.crawlToggleText}>
          <Text style={styles.crawlToggleTitle}>Make it a pub crawl</Text>
          <Text style={styles.crawlToggleHint}>Every bar becomes a stop on one post.</Text>
        </View>
        <View style={[styles.switchTrack, startAsCrawl ? styles.switchTrackOn : null]}>
          <View style={[styles.switchKnob, startAsCrawl ? styles.switchKnobOn : null]} />
        </View>
      </TouchableOpacity>

      <AppButton label={startAsCrawl ? 'Start the crawl' : 'Start the night'} onPress={startSession} loading={starting} />
      <TouchableOpacity
        style={[styles.rouletteCta, rouletteLoading || starting ? styles.rouletteCtaDisabled : null]}
        onPress={openPubRoulette}
        disabled={rouletteLoading || starting}
        activeOpacity={0.78}
      >
        <View style={styles.rouletteCtaColorRail}>
          <View style={[styles.rouletteCtaRailSegment, styles.rouletteCtaRailRed]} />
          <View style={[styles.rouletteCtaRailSegment, styles.rouletteCtaRailGold]} />
          <View style={[styles.rouletteCtaRailSegment, styles.rouletteCtaRailBlue]} />
          <View style={[styles.rouletteCtaRailSegment, styles.rouletteCtaRailGreen]} />
          <View style={[styles.rouletteCtaRailSegment, styles.rouletteCtaRailPurple]} />
        </View>
        <View style={styles.rouletteCtaIcon}>
          {rouletteLoading ? (
            <ActivityIndicator color={colors.primary} size="small" />
          ) : (
            <Sparkles color={colors.primary} size={22} />
          )}
        </View>
        <View style={styles.rouletteCtaText}>
          <Text style={styles.rouletteCtaKicker}>Beer Roulette</Text>
          <Text style={styles.rouletteCtaTitle}>Don't know where to beer?</Text>
          <Text style={styles.rouletteCtaSubtitle}>Let the wheel decide</Text>
        </View>
        <View style={styles.rouletteCtaJackpot}>
          <Text style={styles.rouletteCtaJackpotText}>777</Text>
        </View>
      </TouchableOpacity>
    </View>
  );

  const renderLive = (session: ActiveSession) => (
    <View style={styles.live}>
      <LiveNightHeader
        pubName={session.pub_name}
        startedAt={nightStartedAt}
        stopLabel={activeCrawl ? `Pub crawl, stop ${crawlStopNumber}` : null}
        note={matesNotified ? 'Your mates know you\'re out.' : null}
        aside={!activeCrawl ? (
          <TouchableOpacity
            style={[
              styles.crawlConvertButton,
              convertingCrawl ? styles.crawlConvertButtonDisabled : null,
            ]}
            onPress={() => turnIntoPubCrawl()}
            disabled={convertingCrawl}
            activeOpacity={0.78}
            accessibilityRole="button"
            accessibilityLabel="Turn into pub crawl"
          >
            {convertingCrawl ? (
              <ActivityIndicator color={colors.primary} size="small" />
            ) : (
              <Route color={colors.primary} size={20} />
            )}
            <Text style={styles.crawlConvertLabel}>Make it a crawl</Text>
          </TouchableOpacity>
        ) : null}
      >
        {activeCrawl && crawlPubAction === 'change' ? (
          <Surface style={styles.formSurface}>
            <View style={styles.introRow}>
              <Text style={styles.sectionLabel}>Change current pub</Text>
              <TouchableOpacity
                style={[styles.nearbyButton, locatingPubs ? styles.nearbyButtonActive : null]}
                onPress={useNearbyPubs}
                disabled={locatingPubs}
                activeOpacity={0.76}
              >
                {locatingPubs ? (
                  <ActivityIndicator color={colors.primary} size="small" />
                ) : (
                  <LocateFixed color={colors.primary} size={17} />
                )}
                <Text style={styles.nearbyButtonText}>{locatingPubs ? 'Looking' : 'Nearby'}</Text>
              </TouchableOpacity>
            </View>
            <AutocompleteInput
              value={crawlPubDraft}
              onChangeText={(text) => {
                setCrawlPubDraft(text);
                setSelectedPub(null);
              }}
              onSelectItem={selectCrawlPubLabel}
              data={pubOptionLabels}
              placeholder="Search pub"
              icon={<MapPin color={colors.textMuted} size={20} />}
              footer={addCrawlPubFooter}
            />
            {crawlSelectedPub ? (
              <View style={styles.selectedPubBox}>
                <CheckCircle2 color={colors.success} size={18} />
                <View style={styles.selectedPubText}>
                  <Text style={styles.selectedPubName} numberOfLines={1}>{formatPubLabel(crawlSelectedPub)}</Text>
                  {crawlSelectedPubDetail ? (
                    <Text style={styles.selectedPubDetail} numberOfLines={1}>{crawlSelectedPubDetail}</Text>
                  ) : null}
                </View>
              </View>
            ) : null}
            <View style={styles.crawlPubEditActions}>
              <TouchableOpacity onPress={() => { setCrawlPubAction(null); setSelectedPub(null); }} style={styles.cancelButton}>
                <Text style={styles.cancelText}>Cancel</Text>
              </TouchableOpacity>
              <View style={styles.endButtonWrap}>
                <AppButton label="Save" onPress={handleChangeCurrentCrawlPub} loading={crawlBusy} />
              </View>
            </View>
          </Surface>
        ) : activeCrawl && !crawlPubAction ? (
          <TouchableOpacity onPress={() => openCrawlPubAction('change', session.pub_name)} style={styles.changePubButton}>
            <Text style={styles.changePubText}>Wrong pub? Change it</Text>
          </TouchableOpacity>
        ) : null}
      </LiveNightHeader>

      <MateChallengeLiveLine refreshKey={nightTotals.units} />

      {activeCrawl && crawlPubAction === 'next' ? (
        <Surface style={styles.formSurface}>
          <View style={styles.introRow}>
            <Text style={styles.sectionTitle}>Where to next?</Text>
            <TouchableOpacity
              style={[styles.nearbyButton, locatingPubs ? styles.nearbyButtonActive : null]}
              onPress={useNearbyPubs}
              disabled={locatingPubs}
              activeOpacity={0.76}
            >
              {locatingPubs ? (
                <ActivityIndicator color={colors.primary} size="small" />
              ) : (
                <LocateFixed color={colors.primary} size={17} />
              )}
              <Text style={styles.nearbyButtonText}>{locatingPubs ? 'Looking' : 'Nearby'}</Text>
            </TouchableOpacity>
          </View>
          <AutocompleteInput
            value={crawlPubDraft}
            onChangeText={(text) => {
              setCrawlPubDraft(text);
              setSelectedPub(null);
            }}
            onSelectItem={selectCrawlPubLabel}
            data={pubOptionLabels}
            placeholder="Search next pub"
            icon={<MapPin color={colors.textMuted} size={20} />}
            footer={addCrawlPubFooter}
          />
          {crawlSelectedPub ? (
            <View style={styles.selectedPubBox}>
              <CheckCircle2 color={colors.success} size={18} />
              <View style={styles.selectedPubText}>
                <Text style={styles.selectedPubName} numberOfLines={1}>{formatPubLabel(crawlSelectedPub)}</Text>
                {crawlSelectedPubDetail ? (
                  <Text style={styles.selectedPubDetail} numberOfLines={1}>{crawlSelectedPubDetail}</Text>
                ) : null}
              </View>
            </View>
          ) : pubSearching ? (
            <Text style={styles.pubSearchHint}>Searching pubs...</Text>
          ) : pubRefreshingNearby ? (
            <Text style={styles.pubSearchHint}>Checking nearby pubs...</Text>
          ) : pubSearchError ? (
            <Text style={styles.pubSearchError} numberOfLines={3}>{pubSearchError}</Text>
          ) : null}
          <View style={styles.crawlPubEditActions}>
            <TouchableOpacity onPress={() => { photoWarningBypassAction.current = null; setCrawlPubAction(null); setSelectedPub(null); }} style={styles.cancelButton}>
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
            <View style={styles.endButtonWrap}>
              <AppButton label="Start next stop" onPress={handleNextCrawlStop} loading={crawlBusy} />
            </View>
          </View>
        </Surface>
      ) : null}

      {quickAddDrinks.length > 0 ? (
        <QuickAddDrinks
          title={sessionBeers.length > 0 ? 'Another round?' : 'First round?'}
          drinks={quickAddDrinks}
          addingKey={quickAddingKey}
          disabled={addingBeer || Boolean(quickAddingKey)}
          otherOpen={otherDrinkOpen}
          onAdd={addQuickDrink}
          onOther={() => setOtherDrinkOpen((open) => !open)}
        />
      ) : (
        <Text style={styles.stepTitle}>{sessionBeers.length > 0 ? 'Another round?' : 'What are you drinking?'}</Text>
      )}

      {showDrinkForm ? (
        <Surface style={styles.formSurface}>
          <BeerDraftForm
            draft={beerDraft}
            onChange={setBeerDraft}
            onSubmit={addBeerToSession}
            onSubmitUnknown={submitUnknownBeerToSession}
            submitLabel="Add Drink"
            loading={addingBeer && !quickAddingKey}
          />
        </Surface>
      ) : null}

      <NightTab
        title={activeCrawl ? `Stop ${crawlStopNumber} tab` : 'Tonight\'s tab'}
        beers={sessionBeers}
        totals={nightTotals}
        emptyText="Nothing on the tab yet. Add your first drink above."
        onIncrement={incrementBeerInSession}
        onDecrement={decrementBeerInSession}
        onRemove={removeBeerFromSession}
      />

      <View style={styles.secondaryActions}>
        <TouchableOpacity
          style={[styles.secondaryAction, savingPhoto ? styles.secondaryActionBusy : null]}
          onPress={() => setPhotoChoiceVisible(true)}
          disabled={savingPhoto || selectedImages.length >= MAX_SESSION_PHOTOS}
          activeOpacity={0.76}
          accessibilityRole="button"
          accessibilityLabel="Add a photo"
        >
          {savingPhoto ? <ActivityIndicator color={colors.primary} size="small" /> : <Camera color={colors.primary} size={18} />}
          <Text style={styles.secondaryActionText}>{savingPhoto ? 'Saving photo...' : 'Photo'}</Text>
        </TouchableOpacity>
        {!activeCrawl ? (
          <TouchableOpacity
            style={[styles.secondaryAction, captionOpen ? styles.secondaryActionOn : null]}
            onPress={() => setCaptionOpen((open) => !open)}
            activeOpacity={0.76}
            accessibilityRole="button"
            accessibilityState={{ expanded: captionOpen }}
            accessibilityLabel={captionOpen ? 'Hide caption' : 'Write a caption'}
          >
            <MessageSquare color={colors.primary} size={18} />
            <Text style={styles.secondaryActionText}>{comment.trim() ? 'Caption added' : 'Caption'}</Text>
          </TouchableOpacity>
        ) : null}
        {activeCrawl && crawlPubAction !== 'next' ? (
          <TouchableOpacity
            style={styles.secondaryAction}
            onPress={handleNextCrawlStop}
            disabled={crawlBusy}
            activeOpacity={0.76}
            accessibilityRole="button"
            accessibilityLabel="Move to next bar"
          >
            {crawlBusy ? <ActivityIndicator color={colors.primary} size="small" /> : <Route color={colors.primary} size={18} />}
            <Text style={styles.secondaryActionText}>Move to next bar</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {renderPhotoStrip()}
      {activeCrawl || captionOpen ? renderCaptionComposer() : null}
      {renderBuddies(session)}

      <ChugBottleButton onPress={openChugFlow} />

      <View style={styles.endActions}>
        <TouchableOpacity
          style={styles.cancelButton}
          onPress={activeCrawl ? handleCancelCrawl : cancelSession}
          disabled={cancelling}
          activeOpacity={0.76}
        >
          <Text style={styles.cancelText}>{cancelling ? 'Cancelling...' : activeCrawl ? 'Cancel crawl' : 'Cancel night'}</Text>
        </TouchableOpacity>
        <View style={styles.endButtonWrap}>
          <AppButton
            label="End night"
            onPress={openPublish}
            disabled={cancelling}
          />
        </View>
      </View>
    </View>
  );

  const renderPublish = (session: ActiveSession) => {
    const timeOut = nightStartedAt ? formatLiveDuration(nightStartedAt) : null;
    return (
      <View style={styles.live}>
        <TouchableOpacity
          style={styles.backLink}
          onPress={closePublish}
          activeOpacity={0.72}
          accessibilityRole="button"
          accessibilityLabel="Back to the night"
        >
          <ArrowLeft color={colors.textMuted} size={18} />
          <Text style={styles.backLinkText}>Back to the night</Text>
        </TouchableOpacity>
        <View>
          <Text style={styles.heroTitle}>{activeCrawl ? 'Wrap up the crawl' : 'Your night'}</Text>
          <Text style={styles.heroSubtitle}>
            {activeCrawl
              ? `Last stop: ${session.pub_name}. Earlier stops are already saved.`
              : `At ${session.pub_name}. Check the tab, add a caption, then post it.`}
          </Text>
        </View>

        <NightTab
          title={activeCrawl ? `Stop ${crawlStopNumber}, ${session.pub_name}` : session.pub_name}
          beers={sessionBeers}
          totals={nightTotals}
          timeOut={timeOut}
          readOnly
        />

        {renderCaptionComposer()}

        {selectedImages.length === 0 ? (
          <TouchableOpacity
            style={styles.photoNudge}
            onPress={() => setPhotoChoiceVisible(true)}
            disabled={savingPhoto}
            activeOpacity={0.78}
            accessibilityRole="button"
            accessibilityLabel="Add a photo to your post"
          >
            <View style={styles.photoNudgeIcon}>
              {savingPhoto ? <ActivityIndicator color={colors.primary} size="small" /> : <Camera color={colors.primary} size={20} />}
            </View>
            <View style={styles.photoNudgeText}>
              <Text style={styles.photoNudgeTitle}>{savingPhoto ? 'Saving photo...' : 'Add a photo'}</Text>
              <Text style={styles.photoNudgeHint}>Show your mates what the night looked like.</Text>
            </View>
          </TouchableOpacity>
        ) : renderPhotoStrip()}

        {renderBuddies(session)}

        <AppButton
          label={activeCrawl ? 'Post the crawl' : 'Post your night'}
          onPress={activeCrawl ? handleEndPubCrawl : endSession}
          loading={activeCrawl ? crawlBusy && photoWarningAction !== 'end' : ending}
        />
      </View>
    );
  };

  return (
    <ScrollView
      ref={scrollRef}
      style={styles.container}
      contentContainerStyle={[styles.scrollContent, { paddingTop: screenTopBarPaddingTop, paddingBottom: tabContentPaddingBottom }]}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="always"
      nestedScrollEnabled
    >
      <View style={styles.content}>
        {!activeSession ? renderIdle() : publishOpen ? renderPublish(activeSession) : renderLive(activeSession)}
      </View>

      <ChugAttemptModal
        visible={chugVisible}
        mutualFollowers={mutualFollowers}
        selectedBeer={chugSelectedBeer}
        selectedVerifierId={chugSelectedVerifierId}
        analysisPreview={chugAnalysisPreview}
        needsManualTiming={chugNeedsManualTiming}
        analyzing={chugAnalyzing}
        skipAnalysisBusy={chugSkippingAnalysis}
        busy={chugBusy}
        error={chugError}
        onClose={() => setChugVisible(false)}
        onCreateBeer={createChugBeer}
        onSelectVerifier={setChugSelectedVerifierId}
        onRecord={recordChugVideo}
        onRetry={recordChugVideo}
        onAccept={acceptChugAttempt}
        onSubmitManualTiming={sendChugForManualTiming}
        onSkipAnalysis={skipChugAnalysis}
      />

      <PubRouletteModal
        visible={rouletteVisible}
        pubs={roulettePubs}
        loading={rouletteLoading && roulettePubs.length === 0}
        refreshing={rouletteLoading && roulettePubs.length > 0}
        error={rouletteError}
        starting={starting}
        onClose={closePubRoulette}
        onRefresh={loadRoulettePubs}
        onUsePub={useRoulettePub}
        onStartHere={startRouletteSession}
      />

      <Modal
        visible={!!photoWarningAction}
        transparent
        animationType="fade"
        onRequestClose={() => setPhotoWarningAction(null)}
      >
        <View style={styles.photoChoiceBackdrop}>
          <View style={styles.photoChoiceSheet}>
            <View style={styles.photoChoiceHeader}>
              <Text style={styles.photoChoiceTitle}>No Photo Added</Text>
              <TouchableOpacity
                style={styles.photoChoiceClose}
                onPress={() => setPhotoWarningAction(null)}
                hitSlop={{ top: 10, right: 10, bottom: 10, left: 10 }}
              >
                <X color={colors.text} size={22} />
              </TouchableOpacity>
            </View>

            <Text style={[styles.sectionLabel, { marginBottom: 12 }]}>
              Are you sure you want to move on without a photo?
            </Text>

            <TouchableOpacity style={styles.photoChoiceOption} onPress={() => { photoWarningBypassAction.current = null; setPhotoWarningAction(null); setPhotoChoiceVisible(true); }} activeOpacity={0.76}>
              <View style={styles.photoChoiceIcon}>
                <Camera color={colors.primary} size={22} />
              </View>
              <View style={styles.photoChoiceText}>
                <Text style={styles.photoChoiceLabel}>Add Photo</Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity style={styles.photoChoiceOption} onPress={() => {
              const action = photoWarningAction;
              setPhotoWarningAction(null);
              photoWarningBypassAction.current = action;
              if (action === 'next') handleNextCrawlStop();
              else if (action === 'end') handleEndPubCrawl();
            }} activeOpacity={0.76}>
              <View style={[styles.photoChoiceIcon, {backgroundColor: colors.surface}]}>
                <CheckCircle2 color={colors.textMuted} size={22} />
              </View>
              <View style={styles.photoChoiceText}>
                <Text style={styles.photoChoiceLabel}>Move On</Text>
              </View>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal
        visible={pubCategoryChoiceVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setPubCategoryChoiceVisible(false)}
      >
        <View style={styles.photoChoiceBackdrop}>
          <View style={styles.photoChoiceSheet}>
            <View style={styles.photoChoiceHeader}>
              <Text style={styles.photoChoiceTitle}>Choose place type</Text>
              <TouchableOpacity
                style={styles.photoChoiceClose}
                onPress={() => setPubCategoryChoiceVisible(false)}
                hitSlop={{ top: 10, right: 10, bottom: 10, left: 10 }}
              >
                <X color={colors.text} size={22} />
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={styles.photoChoiceOption}
              onPress={() => addTypedPub('pub')}
              disabled={addingPub}
              activeOpacity={0.76}
            >
              <View style={styles.photoChoiceIcon}>
                <Beer color={colors.primary} size={22} />
              </View>
              <View style={styles.photoChoiceText}>
                <Text style={styles.photoChoiceLabel}>Pub</Text>
                <Text style={styles.photoChoiceHint}>Counts toward Pub Legends</Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.photoChoiceOption}
              onPress={() => addTypedPub('other')}
              disabled={addingPub}
              activeOpacity={0.76}
            >
              <View style={[styles.photoChoiceIcon, { backgroundColor: colors.surface }]}>
                <Home color={colors.textMuted} size={22} />
              </View>
              <View style={styles.photoChoiceText}>
                <Text style={styles.photoChoiceLabel}>Other</Text>
                <Text style={styles.photoChoiceHint}>Excluded from Pub Legends</Text>
              </View>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal
        visible={Boolean(photoSaveChoice)}
        transparent
        animationType="fade"
        onRequestClose={closePhotoSaveSheet}
      >
        <View style={styles.photoChoiceBackdrop}>
          <View style={styles.photoChoiceSheet}>
            <View style={styles.photoChoiceHeader}>
              <Text style={styles.photoChoiceTitle}>Photo Options</Text>
              <TouchableOpacity
                style={styles.photoChoiceClose}
                onPress={closePhotoSaveSheet}
                disabled={savingDevicePhoto}
                hitSlop={{ top: 10, right: 10, bottom: 10, left: 10 }}
              >
                <X color={colors.text} size={22} />
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={styles.photoChoiceOption}
              onPress={savePhotoToDevice}
              disabled={savingDevicePhoto}
              activeOpacity={0.76}
              accessibilityRole="button"
              accessibilityLabel="Save selected session photo to your phone"
            >
              <View style={styles.photoChoiceIcon}>
                {savingDevicePhoto ? (
                  <ActivityIndicator color={colors.primary} size="small" />
                ) : (
                  <Download color={colors.primary} size={22} />
                )}
              </View>
              <View style={styles.photoChoiceText}>
                <Text style={styles.photoChoiceLabel}>Save Photo</Text>
                <Text style={styles.photoChoiceHint}>Save to camera roll</Text>
              </View>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal
        visible={photoChoiceVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setPhotoChoiceVisible(false)}
      >
        <View style={styles.photoChoiceBackdrop}>
          <View style={styles.photoChoiceSheet}>
            <View style={styles.photoChoiceHeader}>
              <Text style={styles.photoChoiceTitle}>Add Photo</Text>
              <TouchableOpacity
                style={styles.photoChoiceClose}
                onPress={() => setPhotoChoiceVisible(false)}
                hitSlop={{ top: 10, right: 10, bottom: 10, left: 10 }}
              >
                <X color={colors.text} size={22} />
              </TouchableOpacity>
            </View>

            <TouchableOpacity style={styles.photoChoiceOption} onPress={takePhoto} activeOpacity={0.76}>
              <View style={styles.photoChoiceIcon}>
                <Camera color={colors.primary} size={22} />
              </View>
              <View style={styles.photoChoiceText}>
                <Text style={styles.photoChoiceLabel}>Take Photo</Text>
                <Text style={styles.photoChoiceHint}>Open camera</Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity style={styles.photoChoiceOption} onPress={chooseFromLibrary} activeOpacity={0.76}>
              <View style={styles.photoChoiceIcon}>
                <Images color={colors.primary} size={22} />
              </View>
              <View style={styles.photoChoiceText}>
                <Text style={styles.photoChoiceLabel}>Upload Photo</Text>
                <Text style={styles.photoChoiceHint}>Choose from library</Text>
              </View>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
  scrollContent: {
    flexGrow: 1,
  },
  content: {
    padding: 16,
    paddingTop: 0,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
  idle: {
    gap: spacing.md,
  },
  // The idle stack spaces its own rows, so drop the input's bottom margin.
  idleSearch: {
    marginBottom: 0,
  },
  live: {
    gap: spacing.lg,
  },
  heroTitle: {
    ...typography.h1,
  },
  heroSubtitle: {
    ...typography.caption,
    marginTop: 4,
  },
  stepTitle: {
    ...typography.h2,
    fontSize: 24,
    lineHeight: 28,
  },
  formSurface: {
    gap: spacing.sm,
  },
  introRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  introTitle: {
    ...typography.h3,
    flex: 1,
    minWidth: 0,
  },
  nearbyButton: {
    minHeight: 44,
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  nearbyButtonActive: {
    opacity: 0.78,
  },
  nearbyButtonText: {
    ...typography.caption,
    color: colors.primary,
    fontWeight: '800',
  },
  addPubFooter: {
    minHeight: 62,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: colors.borderSoft,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  addPubIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  addPubText: {
    flex: 1,
    minWidth: 0,
  },
  addPubTitle: {
    ...typography.body,
    fontWeight: '800',
  },
  addPubHint: {
    ...typography.caption,
    marginTop: 2,
  },
  selectedPubBox: {
    minHeight: 52,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(143, 191, 90, 0.30)',
    backgroundColor: colors.successSoft,
    paddingHorizontal: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: -6,
    marginBottom: 4,
  },
  selectedPubText: {
    flex: 1,
    minWidth: 0,
  },
  selectedPubName: {
    ...typography.body,
    fontWeight: '800',
  },
  selectedPubDetail: {
    ...typography.caption,
    marginTop: 2,
  },
  pubSearchHint: {
    ...typography.caption,
    color: colors.textMuted,
    marginTop: -6,
  },
  pubSearchError: {
    ...typography.caption,
    color: colors.danger,
    marginTop: -6,
  },
  rouletteCta: {
    minHeight: 108,
    borderRadius: radius.xl,
    paddingHorizontal: spacing.lg,
    paddingTop: 20,
    paddingBottom: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: '#2A063D',
    borderWidth: 2,
    borderColor: '#FACC15',
    overflow: 'hidden',
    ...shadows.card,
  },
  rouletteCtaColorRail: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 9,
    flexDirection: 'row',
  },
  rouletteCtaRailSegment: {
    flex: 1,
  },
  rouletteCtaRailRed: {
    backgroundColor: '#E11D48',
  },
  rouletteCtaRailGold: {
    backgroundColor: '#FACC15',
  },
  rouletteCtaRailBlue: {
    backgroundColor: '#0EA5E9',
  },
  rouletteCtaRailGreen: {
    backgroundColor: '#16A34A',
  },
  rouletteCtaRailPurple: {
    backgroundColor: '#7C3AED',
  },
  rouletteCtaDisabled: {
    opacity: 0.68,
  },
  rouletteCtaIcon: {
    width: 58,
    height: 58,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#111827',
    borderWidth: 2,
    borderColor: '#FDE68A',
    transform: [{ rotate: '-6deg' }],
  },
  rouletteCtaText: {
    flex: 1,
    minWidth: 0,
  },
  rouletteCtaKicker: {
    ...typography.tiny,
    color: '#38BDF8',
    fontWeight: '900',
  },
  rouletteCtaTitle: {
    ...typography.body,
    color: '#FDE68A',
    fontWeight: '900',
    marginTop: 2,
  },
  rouletteCtaSubtitle: {
    ...typography.h3,
    marginTop: 2,
    color: colors.text,
  },
  rouletteCtaJackpot: {
    minWidth: 50,
    minHeight: 44,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#E11D48',
    borderWidth: 2,
    borderColor: '#FDE68A',
    transform: [{ rotate: '5deg' }],
  },
  rouletteCtaJackpotText: {
    ...typography.body,
    color: '#FDE68A',
    fontWeight: '900',
    fontSize: 19,
    lineHeight: 22,
  },
  crawlConvertButton: {
    minHeight: 44,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    backgroundColor: colors.primarySoft,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    gap: 6,
    marginTop: 18,
  },
  crawlConvertButtonDisabled: {
    opacity: 0.68,
  },
  crawlConvertLabel: {
    ...typography.caption,
    fontFamily: fontFamily.bodySemiBold,
    color: colors.primary,
    fontSize: 13,
  },
  sectionTitle: {
    ...typography.h3,
  },
  sectionLabel: {
    ...typography.caption,
    fontFamily: fontFamily.bodySemiBold,
    color: colors.textMuted,
  },
  commentContainer: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    borderRadius: radius.md,
    padding: 16,
    minHeight: 104,
    gap: 12,
  },
  inputFocused: {
    borderColor: colors.primary,
  },
  commentMentionComposer: {
    flex: 1,
  },
  commentInput: {
    flex: 1,
    ...typography.body,
    color: colors.text,
    minHeight: 72,
    padding: 0,
  },
  characterCount: {
    ...typography.caption,
    textAlign: 'right',
  },
  captionBlock: {
    gap: 8,
  },
  crawlToggle: {
    minHeight: 64,
    borderRadius: radius.xl,
    backgroundColor: colors.card,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  crawlToggleText: {
    flex: 1,
    minWidth: 0,
  },
  crawlToggleTitle: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
    lineHeight: 21,
  },
  crawlToggleHint: {
    ...typography.caption,
    fontSize: 13,
    lineHeight: 18,
  },
  switchTrack: {
    width: 46,
    height: 28,
    borderRadius: 14,
    padding: 3,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
  },
  switchTrackOn: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  switchKnob: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.textMuted,
  },
  switchKnobOn: {
    alignSelf: 'flex-end',
    backgroundColor: colors.onPrimary,
  },
  secondaryActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  secondaryAction: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  secondaryActionOn: {
    borderColor: colors.primaryBorder,
    backgroundColor: colors.primarySoft,
  },
  secondaryActionBusy: {
    opacity: 0.7,
  },
  secondaryActionText: {
    ...typography.caption,
    fontFamily: fontFamily.bodySemiBold,
    color: colors.text,
  },
  backLink: {
    alignSelf: 'flex-start',
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  backLinkText: {
    ...typography.caption,
    fontFamily: fontFamily.bodySemiBold,
  },
  photoNudge: {
    minHeight: 64,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.primaryBorder,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  photoNudgeIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  photoNudgeText: {
    flex: 1,
    minWidth: 0,
  },
  photoNudgeTitle: {
    ...typography.body,
    fontFamily: fontFamily.bodySemiBold,
    color: colors.primary,
    lineHeight: 21,
  },
  photoNudgeHint: {
    ...typography.caption,
    fontSize: 13,
    lineHeight: 18,
  },
  photoStripBlock: {
    marginTop: -4,
    marginBottom: spacing.md,
  },
  photoStripHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  photoStripTitle: {
    ...typography.caption,
    color: colors.text,
    fontWeight: '800',
  },
  photoStripCount: {
    ...typography.caption,
    color: colors.textMuted,
    fontWeight: '800',
  },
  photoStripContent: {
    gap: 10,
    paddingRight: 4,
  },
  photoTile: {
    width: 82,
    height: 82,
    borderRadius: radius.md,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.borderSoft,
    backgroundColor: colors.surface,
  },
  photoTileKeeper: {
    borderColor: colors.primary,
  },
  photoTileImageAction: {
    width: '100%',
    height: '100%',
  },
  photoTileImage: {
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
  keeperButton: {
    position: 'absolute',
    left: 6,
    bottom: 6,
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  keeperButtonActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  removePhotoChip: {
    position: 'absolute',
    right: 6,
    top: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(33, 27, 23, 0.82)',
  },
  addPhotoTile: {
    width: 82,
    height: 82,
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.primaryBorder,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoKeeperHint: {
    ...typography.caption,
    marginTop: 8,
    color: colors.textMuted,
  },
  postDetailBuddies: {
    marginBottom: spacing.md,
  },
  endActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  cancelButton: {
    minHeight: 48,
    borderRadius: radius.md,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  cancelText: {
    ...typography.body,
    fontWeight: '800',
    color: colors.textMuted,
  },
  endButtonWrap: {
    flex: 1,
  },
  photoChoiceBackdrop: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'flex-end',
    padding: 16,
  },
  photoChoiceSheet: {
    backgroundColor: colors.card,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    padding: 16,
    gap: 12,
  },
  photoChoiceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  photoChoiceTitle: {
    ...typography.h3,
    color: colors.text,
  },
  photoChoiceClose: {
    width: 34,
    height: 34,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  photoChoiceOption: {
    minHeight: 68,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    gap: 12,
  },
  photoChoiceIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoChoiceText: {
    flex: 1,
  },
  photoChoiceLabel: {
    ...typography.body,
    fontWeight: '800',
  },
  photoChoiceHint: {
    ...typography.caption,
    marginTop: 3,
  },
  crawlPubEditActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  changePubButton: {
    alignSelf: 'flex-start',
    minHeight: 32,
    justifyContent: 'center',
  },
  changePubText: {
    ...typography.caption,
    fontFamily: fontFamily.bodySemiBold,
    color: colors.primary,
  },
});
