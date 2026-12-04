import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';
import { Archive, ArrowLeft, Beer, Camera, Check, ChevronDown, Edit3, ImagePlus, Megaphone, PartyPopper, Plus, RotateCcw, Search, ShieldCheck, Trophy, X } from 'lucide-react-native';

import { AppButton } from '../components/AppButton';
import {
  AdminBeverage,
  AdminBeverageSubmission,
  AdminChallenge,
  AdminModerationDrink,
  AdminOfficialPostPublishError,
  approveAdminBeverageSubmission,
  archiveAdminChallenge,
  createAdminRequestKey,
  fetchAdminBeverages,
  fetchAdminBeverageSubmissions,
  fetchAdminChallenges,
  fetchAdminModerationDrinks,
  fetchAdminOfficialPosts,
  publishAdminOfficialPost,
  rejectAdminBeverageSubmission,
  restoreAdminChallenge,
  saveAdminBeverage,
  saveAdminChallenge,
  setAdminDrinkExcluded,
  updateAdminOfficialPost,
} from '../lib/adminApi';
import {
  AdminBeverageDraft,
  AdminChallengeDraft,
  AdminOfficialPostDraft,
  adminBeverageToDraft,
  adminChallengeToDraft,
  applyOfficialPostChallengePrefill,
  createEmptyBeverageDraft,
  createEmptyChallengeDraft,
  createEmptyOfficialPostDraft,
  fromLocalDateTimeInput,
  getAdminBeverageSubmissionMeta,
  getAdminBeverageSubmissionTitle,
  getAdminModerationDrinkMeta,
  getAdminModerationDrinkTitle,
  getChallengeMetricSummary,
  getChallengeTargetLabel,
  officialPostToDraft,
  validateBeverageDraft,
  validateChallengeDraft,
  validateOfficialPostDraft,
} from '../lib/adminTools';
import { useBeverageCatalog } from '../lib/beverageCatalogContext';
import { CHALLENGE_METRIC_TYPES, getChallengeMetricTitle } from '../lib/challenges';
import { confirmDestructive } from '../lib/dialogs';
import {
  deletePublicImageUrl,
  SelectedImage,
  uploadImageToBucket,
} from '../lib/imageUpload';
import {
  isOfficialWinnerPost,
  mapOfficialFeedPostRow,
  OFFICIAL_POST_PHOTO_ASPECT,
  OFFICIAL_POST_PHOTO_WIDTH,
  OfficialFeedPost,
} from '../lib/officialFeedPosts';
import { OfficialFeedPostCard } from '../components/OfficialFeedPostCard';
import { PhotoCropModal } from '../components/PhotoCropModal';
import { getBeverageCatalogItem } from '../lib/sessionBeers';
import { supabase } from '../lib/supabase';
import { colors } from '../theme/colors';
import { radius, shadows, spacing } from '../theme/layout';
import { usePwaParityInsets } from '../theme/usePwaParityInsets';
import { typography } from '../theme/typography';

type AdminSegment = 'challenges' | 'beverages' | 'submissions' | 'official-posts' | 'moderation';
type ActiveModal = 'challenge' | 'beverage' | 'official-post' | null;

const ADMIN_SEGMENT_OPTIONS = [
  {
    segment: 'challenges',
    label: 'Challenges',
    description: 'Create competitions and goals',
    Icon: Trophy,
  },
  {
    segment: 'beverages',
    label: 'Beverages',
    description: 'Add official catalog drinks',
    Icon: Beer,
  },
  {
    segment: 'submissions',
    label: 'Submissions',
    description: 'Approve user-submitted drinks',
    Icon: Plus,
  },
  {
    segment: 'official-posts',
    label: 'Official posts',
    description: 'Publish Beerva announcements',
    Icon: Megaphone,
  },
  {
    segment: 'moderation',
    label: 'Moderation',
    description: 'Review suspicious drinks',
    Icon: ShieldCheck,
  },
] as const satisfies ReadonlyArray<{
  segment: AdminSegment;
  label: string;
  description: string;
  Icon: React.ComponentType<{ color: string; size: number }>;
}>;

const ADMIN_SEGMENTS: AdminSegment[] = ADMIN_SEGMENT_OPTIONS.map((option) => option.segment);

const getSegmentOption = (segment: AdminSegment) => (
  ADMIN_SEGMENT_OPTIONS.find((option) => option.segment === segment) || ADMIN_SEGMENT_OPTIONS[0]
);

const getSegmentLabel = (segment: AdminSegment) => {
  return getSegmentOption(segment).label;
};

const formatChallengeWindow = (challenge: AdminChallenge) => {
  const start = new Date(challenge.startsAt);
  const end = new Date(challenge.endsAt);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 'Invalid date window';
  return `${start.toLocaleDateString()} - ${end.toLocaleDateString()}`;
};

export const AdminToolsScreen = ({ navigation, route }: any) => {
  const { screenTopBarPaddingTop } = usePwaParityInsets();
  const { refresh: refreshCatalog } = useBeverageCatalog();
  const initialSegment = route?.params?.initialSegment as AdminSegment | undefined;
  const [activeSegment, setActiveSegment] = useState<AdminSegment>(
    ADMIN_SEGMENTS.includes(initialSegment as AdminSegment) ? initialSegment as AdminSegment : 'challenges'
  );
  const [challenges, setChallenges] = useState<AdminChallenge[]>([]);
  const [beverages, setBeverages] = useState<AdminBeverage[]>([]);
  const [beverageSubmissions, setBeverageSubmissions] = useState<AdminBeverageSubmission[]>([]);
  const [officialPosts, setOfficialPosts] = useState<OfficialFeedPost[]>([]);
  const [moderationDrinks, setModerationDrinks] = useState<AdminModerationDrink[]>([]);
  const [moderationSearch, setModerationSearch] = useState('');
  const [moderationLoading, setModerationLoading] = useState(false);
  const [moderationBusyId, setModerationBusyId] = useState<string | null>(null);
  const [submissionBusyId, setSubmissionBusyId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [activeModal, setActiveModal] = useState<ActiveModal>(null);
  const [adminSegmentMenuVisible, setAdminSegmentMenuVisible] = useState(false);
  const [beverageDraft, setBeverageDraft] = useState<AdminBeverageDraft>(createEmptyBeverageDraft);
  const [challengeDraft, setChallengeDraft] = useState<AdminChallengeDraft>(createEmptyChallengeDraft);
  const [selectedChallenge, setSelectedChallenge] = useState<AdminChallenge | null>(null);
  const [officialPostDraft, setOfficialPostDraft] = useState<AdminOfficialPostDraft>(createEmptyOfficialPostDraft);
  const [selectedOfficialPost, setSelectedOfficialPost] = useState<OfficialFeedPost | null>(null);
  const [selectedOfficialPostImage, setSelectedOfficialPostImage] = useState<SelectedImage | null>(null);
  // A freshly chosen photo waiting in the cropper.
  const [officialPostCropAsset, setOfficialPostCropAsset] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [officialPostImageChanged, setOfficialPostImageChanged] = useState(false);
  const [officialPostRequestKey, setOfficialPostRequestKey] = useState(createAdminRequestKey);
  const [pendingOfficialPostImageUrl, setPendingOfficialPostImageUrl] = useState<string | null>(null);
  const [officialPostPublishUncertain, setOfficialPostPublishUncertain] = useState(false);
  const isEditingOfficialPost = selectedOfficialPost !== null;
  const selectedOfficialPostHasNotification = Boolean(
    typeof selectedOfficialPost?.raw.metadata?.notification_body === 'string'
      && selectedOfficialPost.raw.metadata.notification_body.trim()
  );

  const loadAll = useCallback(async ({ refresh = false } = {}) => {
    refresh ? setRefreshing(true) : setLoading(true);
    setErrorMessage(null);
    try {
      const [challengeRows, beverageRows, submissionRows, officialPostRows, moderationRows] = await Promise.all([
        fetchAdminChallenges(),
        fetchAdminBeverages(),
        fetchAdminBeverageSubmissions({ status: 'pending', limit: 100 }),
        fetchAdminOfficialPosts(),
        fetchAdminModerationDrinks({ limit: 100 }),
      ]);
      setChallenges(challengeRows);
      setBeverages(beverageRows);
      setBeverageSubmissions(submissionRows);
      setOfficialPosts(officialPostRows);
      setModerationDrinks(moderationRows);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not load admin tools.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadAll();
    }, [loadAll])
  );

  const closeModal = () => {
    if (saving) return;
    if (activeModal === 'official-post') {
      if (officialPostPublishUncertain) {
        setFormError('Resolve the uncertain publish before closing this post. Press Publish Official Post again to confirm whether it was sent.');
        return;
      }
      setSelectedOfficialPost(null);
      setSelectedOfficialPostImage(null);
      setOfficialPostImageChanged(false);
      setPendingOfficialPostImageUrl(null);
      setOfficialPostPublishUncertain(false);
    }
    setSelectedChallenge(null);
    setActiveModal(null);
    setFormError(null);
  };

  const openNewBeverage = () => {
    setBeverageDraft(createEmptyBeverageDraft());
    setFormError(null);
    setActiveModal('beverage');
  };

  const openBeverage = (beverage: AdminBeverage) => {
    setBeverageDraft(adminBeverageToDraft(beverage));
    setFormError(null);
    setActiveModal('beverage');
  };

  const openNewChallenge = () => {
    setSelectedChallenge(null);
    setChallengeDraft(createEmptyChallengeDraft());
    setFormError(null);
    setActiveModal('challenge');
  };

  const openChallenge = (challenge: AdminChallenge) => {
    setSelectedChallenge(challenge);
    setChallengeDraft(adminChallengeToDraft(challenge));
    setFormError(null);
    setActiveModal('challenge');
  };

  const openNewOfficialPost = () => {
    setSelectedOfficialPost(null);
    setOfficialPostDraft(createEmptyOfficialPostDraft());
    setSelectedOfficialPostImage(null);
    setOfficialPostImageChanged(false);
    setOfficialPostRequestKey(createAdminRequestKey());
    setPendingOfficialPostImageUrl(null);
    setOfficialPostPublishUncertain(false);
    setFormError(null);
    setActiveModal('official-post');
  };

  const openOfficialPost = (post: OfficialFeedPost) => {
    if (isOfficialWinnerPost(post)) return;

    setSelectedOfficialPost(post);
    setOfficialPostDraft(officialPostToDraft(post));
    setSelectedOfficialPostImage(post.imageUrl ? { uri: post.imageUrl } : null);
    setOfficialPostImageChanged(false);
    setPendingOfficialPostImageUrl(null);
    setOfficialPostPublishUncertain(false);
    setFormError(null);
    setActiveModal('official-post');
  };

  // A new photo goes through the cropper first; the crop is what gets uploaded.
  const setOfficialPostPhoto = (asset: ImagePicker.ImagePickerAsset) => {
    if (pendingOfficialPostImageUrl) {
      setFormError('Retry publishing before changing the photo.');
      return;
    }
    setFormError(null);
    setOfficialPostCropAsset(asset);
  };

  const confirmOfficialPostCrop = (image: SelectedImage) => {
    setSelectedOfficialPostImage(image);
    setOfficialPostImageChanged(true);
    setOfficialPostCropAsset(null);
  };

  const removeOfficialPostPhoto = () => {
    if (pendingOfficialPostImageUrl) {
      setFormError('Retry publishing before removing the photo.');
      return;
    }
    setSelectedOfficialPostImage(null);
    setOfficialPostImageChanged(true);
  };

  const chooseOfficialPostPhoto = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 1,
    });
    if (result.canceled || !result.assets[0]) return;
    setOfficialPostPhoto(result.assets[0]);
  };

  const takeOfficialPostPhoto = async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      setFormError('Camera permission is required to take a photo.');
      return;
    }

    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 1,
      cameraType: ImagePicker.CameraType.back,
    });
    if (result.canceled || !result.assets[0]) return;
    setOfficialPostPhoto(result.assets[0]);
  };

  const selectOfficialPostChallenge = (challenge: AdminChallenge | null) => {
    if (!challenge) {
      setOfficialPostDraft((current) => ({ ...current, linkedChallengeId: null }));
      return;
    }

    setOfficialPostDraft((current) => applyOfficialPostChallengePrefill(current, challenge));
  };

  const handleSaveBeverage = async () => {
    const validationError = validateBeverageDraft(beverageDraft);
    if (validationError) {
      setFormError(validationError);
      return;
    }

    if (getBeverageCatalogItem(beverageDraft.name)) {
      setFormError('That beverage already exists in the built-in catalog.');
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      await saveAdminBeverage({
        id: beverageDraft.id,
        name: beverageDraft.name.trim(),
        abv: Number(beverageDraft.abv.replace(',', '.')),
        category: beverageDraft.category,
      });
      const rows = await fetchAdminBeverages();
      setBeverages(rows);
      await refreshCatalog();
      setActiveModal(null);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Could not save beverage.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveChallenge = async () => {
    const validationError = validateChallengeDraft(challengeDraft);
    if (validationError) {
      setFormError(validationError);
      return;
    }

    const startsAt = fromLocalDateTimeInput(challengeDraft.startsAt);
    const endsAt = fromLocalDateTimeInput(challengeDraft.endsAt);
    const joinClosesAt = fromLocalDateTimeInput(challengeDraft.joinClosesAt);
    if (!startsAt || !endsAt || !joinClosesAt) return;

    setSaving(true);
    setFormError(null);
    try {
      await saveAdminChallenge({
        id: challengeDraft.id,
        title: challengeDraft.title.trim(),
        description: challengeDraft.description.trim(),
        metricType: challengeDraft.metricType,
        challengeType: challengeDraft.challengeType,
        targetValue: challengeDraft.challengeType === 'target'
          ? Number(challengeDraft.targetValue.replace(',', '.'))
          : null,
        startsAt,
        endsAt,
        joinClosesAt,
        winnerTrophyEnabled: challengeDraft.challengeType === 'leaderboard' && challengeDraft.winnerTrophyEnabled,
        winnerTrophyTitle: challengeDraft.winnerTrophyEnabled
          ? challengeDraft.winnerTrophyTitle.trim()
          : null,
        winnerTrophyDescription: challengeDraft.winnerTrophyEnabled
          ? challengeDraft.winnerTrophyDescription.trim()
          : null,
      });
      setChallenges(await fetchAdminChallenges());
      setSelectedChallenge(null);
      setActiveModal(null);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Could not save challenge.');
    } finally {
      setSaving(false);
    }
  };

  const selectedChallengeEnded = useMemo(() => {
    if (!selectedChallenge?.endsAt) return false;
    const endsAt = new Date(selectedChallenge.endsAt);
    return !Number.isNaN(endsAt.getTime()) && endsAt.getTime() <= Date.now();
  }, [selectedChallenge]);

  const canArchiveSelectedChallenge = Boolean(
    selectedChallenge
      && !selectedChallenge.archivedAt
      && selectedChallengeEnded
  );

  const canRestoreSelectedChallenge = Boolean(
    selectedChallenge?.archivedAt
  );

  const refreshChallengesAfterStateChange = async () => {
    setSelectedChallenge(null);
    setActiveModal(null);
    try {
      setChallenges(await fetchAdminChallenges());
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not load admin challenges.');
    }
  };

  const handleArchiveChallenge = () => {
    if (!selectedChallenge || saving) return;

    confirmDestructive(
      'Archive Challenge',
      `Hide "${selectedChallenge.title}" from the app? History, entries, and awards will be kept.`,
      'Archive',
      async () => {
        setSaving(true);
        setFormError(null);
        try {
          await archiveAdminChallenge(selectedChallenge.id);
          await refreshChallengesAfterStateChange();
        } catch (error) {
          setFormError(error instanceof Error ? error.message : 'Could not archive challenge.');
        } finally {
          setSaving(false);
        }
      }
    );
  };

  const handleRestoreChallenge = async () => {
    if (!selectedChallenge || saving) return;

    setSaving(true);
    setFormError(null);
    try {
      await restoreAdminChallenge(selectedChallenge.id);
      await refreshChallengesAfterStateChange();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Could not restore challenge.');
    } finally {
      setSaving(false);
    }
  };

  const refreshModerationDrinks = useCallback(async () => {
    setModerationLoading(true);
    setErrorMessage(null);
    try {
      setModerationDrinks(await fetchAdminModerationDrinks({
        searchQuery: moderationSearch,
        limit: 100,
      }));
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not load moderation drinks.');
    } finally {
      setModerationLoading(false);
    }
  }, [moderationSearch]);

  const handleSetDrinkExcluded = useCallback(async (drink: AdminModerationDrink, excluded: boolean) => {
    setModerationBusyId(drink.sessionBeerId);
    setErrorMessage(null);
    try {
      await setAdminDrinkExcluded(drink.sessionBeerId, excluded, excluded ? 'Marked from admin tools' : null);
      setModerationDrinks(await fetchAdminModerationDrinks({
        searchQuery: moderationSearch,
        limit: 100,
      }));
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not update drink moderation.');
    } finally {
      setModerationBusyId(null);
    }
  }, [moderationSearch]);

  const refreshBeverageSubmissions = useCallback(async () => {
    setErrorMessage(null);
    setBeverageSubmissions(await fetchAdminBeverageSubmissions({ status: 'pending', limit: 100 }));
  }, []);

  const handleApproveSubmission = useCallback(async (submission: AdminBeverageSubmission) => {
    setSubmissionBusyId(submission.id);
    setErrorMessage(null);
    try {
      await approveAdminBeverageSubmission(submission.id);
      await Promise.all([
        refreshBeverageSubmissions(),
        fetchAdminBeverages().then(setBeverages),
        refreshCatalog(),
      ]);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not approve beverage submission.');
    } finally {
      setSubmissionBusyId(null);
    }
  }, [refreshBeverageSubmissions, refreshCatalog]);

  const handleRejectSubmission = useCallback((submission: AdminBeverageSubmission) => {
    confirmDestructive(
      'Reject beverage',
      `Keep "${submission.name}" on the post but reset its ABV to the category default?`,
      'Reject',
      async () => {
        setSubmissionBusyId(submission.id);
        setErrorMessage(null);
        try {
          await rejectAdminBeverageSubmission(submission.id);
          await refreshBeverageSubmissions();
        } catch (error) {
          setErrorMessage(error instanceof Error ? error.message : 'Could not reject beverage submission.');
        } finally {
          setSubmissionBusyId(null);
        }
      }
    );
  }, [refreshBeverageSubmissions]);

  const handlePublishOfficialPost = async () => {
    const validationError = validateOfficialPostDraft(officialPostDraft);
    if (validationError) {
      setFormError(validationError);
      return;
    }

    setSaving(true);
    setFormError(null);
    let uploadedUrl = pendingOfficialPostImageUrl;
    let publicationAttempted = false;

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Not logged in.');

      if (selectedOfficialPostImage && !uploadedUrl) {
        uploadedUrl = await uploadImageToBucket(
          'official_post_images',
          selectedOfficialPostImage,
          `admins/${user.id}/posts`
        );
        setPendingOfficialPostImageUrl(uploadedUrl);
      }

      publicationAttempted = true;
      const published = await publishAdminOfficialPost({
        requestKey: officialPostRequestKey,
        title: officialPostDraft.title.trim(),
        body: officialPostDraft.body.trim(),
        imageUrl: uploadedUrl,
        linkedChallengeId: officialPostDraft.linkedChallengeId,
        sendInAppNotification: officialPostDraft.sendInAppNotification,
        notificationBody: officialPostDraft.sendInAppNotification
          ? officialPostDraft.notificationBody.trim()
          : null,
        sendPushNotification: officialPostDraft.sendPushNotification,
        pushTitle: officialPostDraft.sendPushNotification
          ? officialPostDraft.pushTitle.trim()
          : null,
        pushBody: officialPostDraft.sendPushNotification
          ? officialPostDraft.pushBody.trim()
          : null,
      });

      setOfficialPosts((current) => [published, ...current.filter((post) => post.id !== published.id)]);
      setSelectedOfficialPostImage(null);
      setPendingOfficialPostImageUrl(null);
      setOfficialPostPublishUncertain(false);
      setActiveModal(null);
    } catch (error) {
      if (publicationAttempted && error instanceof AdminOfficialPostPublishError && error.uncertain) {
        setOfficialPostPublishUncertain(true);
      } else {
        setOfficialPostPublishUncertain(false);
      }

      if (
        publicationAttempted
        && uploadedUrl
        && error instanceof AdminOfficialPostPublishError
        && !error.uncertain
      ) {
        void deletePublicImageUrl('official_post_images', uploadedUrl);
        setPendingOfficialPostImageUrl(null);
      }
      setFormError(error instanceof Error ? error.message : 'Could not publish official post.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveOfficialPost = async () => {
    if (!selectedOfficialPost) {
      setFormError('Choose an official post to edit.');
      return;
    }

    const validationError = validateOfficialPostDraft({
      ...officialPostDraft,
      sendInAppNotification: selectedOfficialPostHasNotification,
      sendPushNotification: false,
      pushTitle: '',
      pushBody: '',
    });
    if (validationError) {
      setFormError(validationError);
      return;
    }

    setSaving(true);
    setFormError(null);

    const previousImageUrl = selectedOfficialPost.imageUrl;
    let uploadedReplacementUrl: string | null = null;
    let nextImageUrl = officialPostImageChanged ? null : previousImageUrl;

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Not logged in.');

      if (officialPostImageChanged && selectedOfficialPostImage) {
        uploadedReplacementUrl = await uploadImageToBucket(
          'official_post_images',
          selectedOfficialPostImage,
          `admins/${user.id}/posts`
        );
        nextImageUrl = uploadedReplacementUrl;
      }

      const updated = await updateAdminOfficialPost({
        id: selectedOfficialPost.id,
        title: officialPostDraft.title.trim(),
        body: officialPostDraft.body.trim(),
        imageUrl: nextImageUrl,
        linkedChallengeId: officialPostDraft.linkedChallengeId,
        notificationBody: selectedOfficialPostHasNotification
          ? officialPostDraft.notificationBody.trim()
          : null,
      });

      setOfficialPosts((current) => current.map((post) => (
        post.id === updated.id ? updated : post
      )));
      setSelectedOfficialPost(null);
      setSelectedOfficialPostImage(null);
      setOfficialPostImageChanged(false);
      setActiveModal(null);

      if (officialPostImageChanged && previousImageUrl && previousImageUrl !== nextImageUrl) {
        void deletePublicImageUrl('official_post_images', previousImageUrl);
      }
    } catch (error) {
      if (uploadedReplacementUrl) {
        void deletePublicImageUrl('official_post_images', uploadedReplacementUrl);
      }
      setFormError(error instanceof Error ? error.message : 'Could not save official post.');
    } finally {
      setSaving(false);
    }
  };

  const emptyCopy = useMemo(() => (
    activeSegment === 'challenges'
      ? 'No challenges yet.'
      : activeSegment === 'beverages'
        ? 'No admin-added beverages yet.'
        : activeSegment === 'submissions'
          ? 'No beverage submissions pending.'
          : activeSegment === 'official-posts'
            ? 'No official posts yet.'
            : 'No drinks found.'
  ), [activeSegment]);

  const renderChallenge = useCallback(({ item }: { item: AdminChallenge }) => (
    <Pressable
      style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : null]}
      onPress={() => openChallenge(item)}
      accessibilityRole="button"
      accessibilityLabel={`Edit ${item.title}`}
    >
      <View style={styles.rowIcon}>
        <Trophy color={colors.primary} size={18} />
      </View>
      <View style={styles.rowBody}>
        <Text style={styles.rowTitle} numberOfLines={1}>{item.title}</Text>
        <Text style={styles.rowMeta} numberOfLines={1}>
          {getChallengeMetricSummary(item)} - {formatChallengeWindow(item)}
        </Text>
        {item.winnerTrophyEnabled ? (
          <Text style={styles.rowAccent} numberOfLines={1}>Winner trophy: {item.winnerTrophyTitle}</Text>
        ) : null}
        {item.archivedAt ? (
          <Text style={styles.rowDanger} numberOfLines={1}>Archived</Text>
        ) : null}
      </View>
      <Edit3 color={colors.textMuted} size={17} />
    </Pressable>
  ), []);

  const renderBeverage = useCallback(({ item }: { item: AdminBeverage }) => (
    <Pressable
      style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : null]}
      onPress={() => openBeverage(item)}
      accessibilityRole="button"
      accessibilityLabel={`Edit ${item.name}`}
    >
      <View style={styles.rowIcon}>
        <Beer color={colors.primary} size={18} />
      </View>
      <View style={styles.rowBody}>
        <Text style={styles.rowTitle} numberOfLines={1}>{item.name}</Text>
        <Text style={styles.rowMeta}>
          {item.abv}% ABV - {item.category === 'wine' ? 'Wine' : item.category === 'drink' ? 'Drink' : 'Beer'}
        </Text>
      </View>
      <Edit3 color={colors.textMuted} size={17} />
    </Pressable>
  ), []);

  const renderSubmission = useCallback(({ item }: { item: AdminBeverageSubmission }) => {
    const busy = submissionBusyId === item.id;
    return (
      <View style={styles.row}>
        <View style={styles.rowIcon}>
          <Beer color={colors.primary} size={18} />
        </View>
        <View style={styles.rowBody}>
          <Text style={styles.rowTitle} numberOfLines={1}>{getAdminBeverageSubmissionTitle(item)}</Text>
          <Text style={styles.rowMeta} numberOfLines={2}>{getAdminBeverageSubmissionMeta(item)}</Text>
        </View>
        <View style={styles.submissionActions}>
          <TouchableOpacity
            style={[styles.moderationActionButton, busy ? styles.rowMuted : null]}
            onPress={() => handleApproveSubmission(item)}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={`Approve ${item.name}`}
          >
            {busy ? <ActivityIndicator color={colors.background} size="small" /> : <Text style={styles.moderationActionText}>Approve</Text>}
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.moderationActionButton, styles.moderationRestoreButton, busy ? styles.rowMuted : null]}
            onPress={() => handleRejectSubmission(item)}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={`Reject ${item.name}`}
          >
            <Text style={[styles.moderationActionText, styles.moderationRestoreText]}>Reject</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }, [handleApproveSubmission, handleRejectSubmission, submissionBusyId]);

  const renderOfficialPost = useCallback(({ item }: { item: OfficialFeedPost }) => {
    if (isOfficialWinnerPost(item)) {
      return (
        <View style={styles.row}>
          <View style={styles.rowIcon}>
            <Megaphone color={colors.primary} size={18} />
          </View>
          <View style={styles.rowBody}>
            <Text style={styles.rowTitle} numberOfLines={1}>{item.title}</Text>
            <Text style={styles.rowMeta} numberOfLines={2}>{item.body}</Text>
            {item.challengeSlug ? <Text style={styles.rowAccent}>Challenge: {item.challengeSlug}</Text> : null}
          </View>
        </View>
      );
    }

    return (
      <Pressable
        style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : null]}
        onPress={() => openOfficialPost(item)}
        accessibilityRole="button"
        accessibilityLabel={`Edit ${item.title}`}
      >
        <View style={styles.rowIcon}>
          <Megaphone color={colors.primary} size={18} />
        </View>
        <View style={styles.rowBody}>
          <Text style={styles.rowTitle} numberOfLines={1}>{item.title}</Text>
          <Text style={styles.rowMeta} numberOfLines={2}>{item.body}</Text>
          {item.challengeSlug ? <Text style={styles.rowAccent}>Challenge: {item.challengeSlug}</Text> : null}
        </View>
        <Edit3 color={colors.textMuted} size={17} />
      </Pressable>
    );
  }, []);

  const renderModerationDrink = useCallback(({ item }: { item: AdminModerationDrink }) => {
    const busy = moderationBusyId === item.sessionBeerId;
    return (
      <View style={[styles.row, item.excludedFromStats ? styles.rowMuted : null]}>
        <View style={styles.rowIcon}>
          <ShieldCheck color={item.excludedFromStats ? colors.textMuted : colors.primary} size={18} />
        </View>
        <View style={styles.rowBody}>
          <Text style={styles.rowTitle} numberOfLines={1}>{getAdminModerationDrinkTitle(item)}</Text>
          <Text style={styles.rowMeta} numberOfLines={2}>{getAdminModerationDrinkMeta(item)}</Text>
          {item.excludedFromStats ? (
            <Text style={styles.rowAccent} numberOfLines={1}>Ignored in stats</Text>
          ) : null}
        </View>
        <TouchableOpacity
          style={[styles.moderationActionButton, item.excludedFromStats ? styles.moderationRestoreButton : null]}
          onPress={() => handleSetDrinkExcluded(item, !item.excludedFromStats)}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel={item.excludedFromStats ? 'Restore to stats' : 'Ignore in stats'}
        >
          {busy ? (
            <ActivityIndicator color={item.excludedFromStats ? colors.text : colors.background} size="small" />
          ) : (
            <Text style={[styles.moderationActionText, item.excludedFromStats ? styles.moderationRestoreText : null]}>
              {item.excludedFromStats ? 'Restore to stats' : 'Ignore in stats'}
            </Text>
          )}
        </TouchableOpacity>
      </View>
    );
  }, [handleSetDrinkExcluded, moderationBusyId]);

  const renderModerationHeader = useCallback(() => (
    <View style={styles.moderationSearchBar}>
      <TextInput
        style={styles.moderationSearchInput}
        value={moderationSearch}
        onChangeText={setModerationSearch}
        onSubmitEditing={refreshModerationDrinks}
        placeholder="Search user, drink, or pub"
        placeholderTextColor={colors.textMuted}
        returnKeyType="search"
      />
      <TouchableOpacity
        style={styles.searchButton}
        onPress={refreshModerationDrinks}
        disabled={moderationLoading}
        accessibilityRole="button"
        accessibilityLabel="Search moderation drinks"
      >
        {moderationLoading ? (
          <ActivityIndicator color={colors.background} size="small" />
        ) : (
          <Search color={colors.background} size={18} />
        )}
      </TouchableOpacity>
    </View>
  ), [moderationLoading, moderationSearch, refreshModerationDrinks]);

  // The draft as an official post, for "How it looks in the feed".
  const officialPostPreview = useMemo(() => mapOfficialFeedPostRow({
    id: 'preview',
    kind: 'announcement',
    title: officialPostDraft.title.trim() || 'Your title',
    body: officialPostDraft.body.trim() || 'Your text',
    image_url: selectedOfficialPostImage?.uri || null,
    linked_challenge_id: officialPostDraft.linkedChallengeId,
    published_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
    metadata: {},
  }), [officialPostDraft.body, officialPostDraft.linkedChallengeId, officialPostDraft.title, selectedOfficialPostImage?.uri]);

  const addAction = activeSegment === 'challenges'
      ? openNewChallenge
      : activeSegment === 'beverages'
        ? openNewBeverage
        : activeSegment === 'official-posts'
          ? openNewOfficialPost
          : null;
  const addActionLabel = activeSegment === 'challenges'
    ? 'Create challenge'
    : activeSegment === 'beverages'
      ? 'Add beverage'
      : activeSegment === 'official-posts'
        ? 'Create official post'
        : null;
  const activeSegmentOption = getSegmentOption(activeSegment);
  const ActiveSegmentIcon = activeSegmentOption.Icon;
  const selectAdminSegment = (segment: AdminSegment) => {
    setActiveSegment(segment);
    setAdminSegmentMenuVisible(false);
  };

  return (
    <View style={styles.container}>
      <View style={[styles.topBar, { paddingTop: screenTopBarPaddingTop }]}>
        <TouchableOpacity
          style={styles.iconButton}
          onPress={() => navigation.goBack()}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <ArrowLeft color={colors.text} size={21} />
        </TouchableOpacity>
        <View style={styles.titleBlock}>
          <Text style={styles.screenTitle}>Admin tools</Text>
          <Text style={styles.screenSubtitle}>Official Beerva content</Text>
        </View>
        {/* Admins can open Wrapped before launch: get_wrapped answers them early. */}
        <TouchableOpacity
          style={styles.iconButton}
          onPress={() => navigation.navigate('Wrapped')}
          accessibilityRole="button"
          accessibilityLabel="Preview Beerva Wrapped"
        >
          <PartyPopper color={colors.text} size={20} />
        </TouchableOpacity>
      </View>

      <View style={styles.segmentSelectorWrap}>
        <TouchableOpacity
          style={styles.segmentSelector}
          onPress={() => setAdminSegmentMenuVisible((visible) => !visible)}
          activeOpacity={0.78}
          accessibilityRole="button"
          accessibilityLabel="Choose admin tool"
          accessibilityState={{ expanded: adminSegmentMenuVisible }}
        >
          <View style={styles.segmentSelectorIcon}>
            <ActiveSegmentIcon color={colors.primary} size={18} />
          </View>
          <View style={styles.segmentSelectorCopy}>
            <Text style={styles.segmentSelectorLabel} numberOfLines={1}>{activeSegmentOption.label}</Text>
            <Text style={styles.segmentSelectorDescription} numberOfLines={1}>{activeSegmentOption.description}</Text>
          </View>
          <ChevronDown color={colors.textMuted} size={20} />
        </TouchableOpacity>

        {adminSegmentMenuVisible ? (
          <View style={styles.segmentMenu}>
            {ADMIN_SEGMENT_OPTIONS.map((option) => {
              const selected = activeSegment === option.segment;
              const OptionIcon = option.Icon;
              return (
                <TouchableOpacity
                  key={option.segment}
                  style={[styles.segmentMenuItem, selected ? styles.segmentMenuItemActive : null]}
                  onPress={() => selectAdminSegment(option.segment)}
                  activeOpacity={0.76}
                  accessibilityRole="menuitem"
                  accessibilityState={{ selected }}
                >
                  <View style={[styles.segmentMenuIcon, selected ? styles.segmentMenuIconActive : null]}>
                    <OptionIcon color={selected ? colors.background : colors.primary} size={17} />
                  </View>
                  <View style={styles.segmentMenuCopy}>
                    <Text style={[styles.segmentMenuLabel, selected ? styles.segmentMenuLabelActive : null]} numberOfLines={1}>
                      {option.label}
                    </Text>
                    <Text style={styles.segmentMenuDescription} numberOfLines={1}>
                      {option.description}
                    </Text>
                  </View>
                  {selected ? <Check color={colors.primary} size={18} /> : null}
                </TouchableOpacity>
              );
            })}
          </View>
        ) : null}
      </View>

      <View style={styles.toolbar}>
        <View>
          <Text style={styles.toolbarTitle}>
            {getSegmentLabel(activeSegment)}
          </Text>
          <Text style={styles.toolbarMeta}>
            {activeSegment === 'challenges'
              ? challenges.length
              : activeSegment === 'beverages'
                ? beverages.length
                : activeSegment === 'submissions'
                  ? beverageSubmissions.length
                  : activeSegment === 'official-posts'
                    ? officialPosts.length
                    : moderationDrinks.length} total
          </Text>
        </View>
        {addAction && addActionLabel ? (
          <TouchableOpacity
            style={styles.addButton}
            onPress={addAction}
            accessibilityRole="button"
            accessibilityLabel={addActionLabel}
          >
            <Plus color={colors.background} size={20} />
          </TouchableOpacity>
        ) : (
          <View style={styles.addButtonPlaceholder} />
        )}
      </View>

      {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}

      {loading ? (
        <View style={styles.loader}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : activeSegment === 'challenges' ? (
        <FlatList
          data={challenges}
          keyExtractor={(item) => item.id}
          renderItem={renderChallenge}
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={[styles.listContent, challenges.length === 0 ? styles.emptyContent : null]}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadAll({ refresh: true })} tintColor={colors.primary} />}
          ListEmptyComponent={<Text style={styles.emptyText}>{emptyCopy}</Text>}
        />
      ) : activeSegment === 'beverages' ? (
        <FlatList
          data={beverages}
          keyExtractor={(item) => item.id}
          renderItem={renderBeverage}
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={[styles.listContent, beverages.length === 0 ? styles.emptyContent : null]}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadAll({ refresh: true })} tintColor={colors.primary} />}
          ListEmptyComponent={<Text style={styles.emptyText}>{emptyCopy}</Text>}
        />
      ) : activeSegment === 'submissions' ? (
        <FlatList
          data={beverageSubmissions}
          keyExtractor={(item) => item.id}
          renderItem={renderSubmission}
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={[styles.listContent, beverageSubmissions.length === 0 ? styles.emptyContent : null]}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadAll({ refresh: true })} tintColor={colors.primary} />}
          ListEmptyComponent={<Text style={styles.emptyText}>{emptyCopy}</Text>}
        />
      ) : activeSegment === 'official-posts' ? (
        <FlatList
          data={officialPosts}
          keyExtractor={(item) => item.id}
          renderItem={renderOfficialPost}
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={[styles.listContent, officialPosts.length === 0 ? styles.emptyContent : null]}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadAll({ refresh: true })} tintColor={colors.primary} />}
          ListEmptyComponent={<Text style={styles.emptyText}>{emptyCopy}</Text>}
        />
      ) : (
        <FlatList
          data={moderationDrinks}
          keyExtractor={(item) => item.sessionBeerId}
          renderItem={renderModerationDrink}
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={[styles.listContent, moderationDrinks.length === 0 ? styles.emptyContent : null]}
          refreshControl={<RefreshControl refreshing={moderationLoading} onRefresh={refreshModerationDrinks} tintColor={colors.primary} />}
          ListHeaderComponent={renderModerationHeader}
          ListEmptyComponent={<Text style={styles.emptyText}>{emptyCopy}</Text>}
        />
      )}

      <Modal visible={activeModal !== null} transparent animationType="slide" onRequestClose={closeModal}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <View style={styles.modalTitleBlock}>
                <Text style={styles.modalTitle}>
                  {activeModal === 'beverage'
                    ? beverageDraft.id ? 'Edit beverage' : 'Add beverage'
                    : activeModal === 'challenge'
                      ? challengeDraft.id ? 'Edit challenge' : 'Create challenge'
                      : isEditingOfficialPost ? 'Edit official post' : 'Create official post'}
                </Text>
                <Text style={styles.modalSubtitle}>
                  {activeModal === 'beverage'
                    ? 'Admin beverage catalog entry'
                    : activeModal === 'challenge'
                      ? 'Official true-pint competition'
                      : 'Official Beerva feed announcement'}
                </Text>
              </View>
              <TouchableOpacity
                style={styles.modalClose}
                onPress={closeModal}
                disabled={saving}
                accessibilityRole="button"
                accessibilityLabel="Close form"
              >
                <X color={colors.text} size={20} />
              </TouchableOpacity>
            </View>

            <ScrollView
              contentInsetAdjustmentBehavior="automatic"
              contentContainerStyle={styles.formContent}
              keyboardShouldPersistTaps="handled"
            >
              {activeModal === 'beverage' ? (
                <>
                  <FormLabel>Category</FormLabel>
                  <View style={styles.typeControl}>
                    {(['beer', 'wine', 'drink'] as const).map((category) => (
                      <TouchableOpacity
                        key={category}
                        style={[styles.typeButton, beverageDraft.category === category ? styles.typeButtonActive : null]}
                        onPress={() => setBeverageDraft((current) => ({ ...current, category }))}
                        accessibilityRole="button"
                        accessibilityState={{ selected: beverageDraft.category === category }}
                      >
                        <Text style={[styles.typeText, beverageDraft.category === category ? styles.typeTextActive : null]}>
                          {category === 'beer' ? 'Beer' : category === 'wine' ? 'Wine' : 'Drink'}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  <FormLabel>Name</FormLabel>
                  <FormInput
                    value={beverageDraft.name}
                    onChangeText={(name) => setBeverageDraft((current) => ({ ...current, name }))}
                    placeholder="Beverage name"
                  />
                  <FormLabel>ABV %</FormLabel>
                  <FormInput
                    value={beverageDraft.abv}
                    onChangeText={(abv) => setBeverageDraft((current) => ({ ...current, abv }))}
                    placeholder="4.6"
                    keyboardType="decimal-pad"
                  />
                </>
              ) : activeModal === 'challenge' ? (
                <>
                  <FormLabel>Title</FormLabel>
                  <FormInput
                    value={challengeDraft.title}
                    onChangeText={(title) => setChallengeDraft((current) => ({ ...current, title }))}
                    placeholder="Summer sprint"
                  />
                  <FormLabel>Description</FormLabel>
                  <FormInput
                    value={challengeDraft.description}
                    onChangeText={(description) => setChallengeDraft((current) => ({ ...current, description }))}
                    placeholder="Describe the challenge"
                    multiline
                  />
                  <FormLabel>Type</FormLabel>
                  <View style={styles.typeControl}>
                    {(['target', 'leaderboard'] as const).map((challengeType) => (
                      <TouchableOpacity
                        key={challengeType}
                        style={[styles.typeButton, challengeDraft.challengeType === challengeType ? styles.typeButtonActive : null]}
                        onPress={() => setChallengeDraft((current) => ({
                          ...current,
                          challengeType,
                          winnerTrophyEnabled: challengeType === 'leaderboard' && current.winnerTrophyEnabled,
                        }))}
                        accessibilityRole="button"
                        accessibilityState={{ selected: challengeDraft.challengeType === challengeType }}
                      >
                        <Text style={[styles.typeText, challengeDraft.challengeType === challengeType ? styles.typeTextActive : null]}>
                          {challengeType === 'target' ? 'Target' : 'Leaderboard'}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  <FormLabel>Counts</FormLabel>
                  <View style={styles.typeControl}>
                    {CHALLENGE_METRIC_TYPES.map((metricType) => (
                      <TouchableOpacity
                        key={metricType}
                        style={[styles.typeButton, challengeDraft.metricType === metricType ? styles.typeButtonActive : null]}
                        onPress={() => setChallengeDraft((current) => ({ ...current, metricType }))}
                        accessibilityRole="button"
                        accessibilityState={{ selected: challengeDraft.metricType === metricType }}
                      >
                        <Text style={[styles.typeText, challengeDraft.metricType === metricType ? styles.typeTextActive : null]}>
                          {getChallengeMetricTitle(metricType)}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  <Text style={styles.fieldHint}>
                    {challengeDraft.metricType === 'alcohol_units'
                      ? 'Scores the alcohol in every drink, so a strong short counts more than a weak pint.'
                      : 'Scores serving volume normalized to 568 ml pints, whatever the strength.'}
                  </Text>

                  {challengeDraft.challengeType === 'target' ? (
                    <>
                      <FormLabel>{getChallengeTargetLabel(challengeDraft.metricType)}</FormLabel>
                      <FormInput
                        value={challengeDraft.targetValue}
                        onChangeText={(targetValue) => setChallengeDraft((current) => ({ ...current, targetValue }))}
                        placeholder="15"
                        keyboardType="decimal-pad"
                      />
                    </>
                  ) : null}

                  <FormLabel>Starts at</FormLabel>
                  <FormInput
                    value={challengeDraft.startsAt}
                    onChangeText={(startsAt) => setChallengeDraft((current) => ({ ...current, startsAt }))}
                    placeholder="YYYY-MM-DDTHH:mm"
                  />
                  <FormLabel>Ends at</FormLabel>
                  <FormInput
                    value={challengeDraft.endsAt}
                    onChangeText={(endsAt) => setChallengeDraft((current) => ({ ...current, endsAt }))}
                    placeholder="YYYY-MM-DDTHH:mm"
                  />
                  <FormLabel>Joining closes at</FormLabel>
                  <FormInput
                    value={challengeDraft.joinClosesAt}
                    onChangeText={(joinClosesAt) => setChallengeDraft((current) => ({ ...current, joinClosesAt }))}
                    placeholder="YYYY-MM-DDTHH:mm"
                  />

                  {challengeDraft.challengeType === 'leaderboard' ? (
                    <>
                      <View style={styles.switchRow}>
                        <View style={styles.switchCopy}>
                          <Text style={styles.switchTitle}>Winner trophy</Text>
                          <Text style={styles.switchDescription}>Add a persistent Trophy Cabinet award.</Text>
                        </View>
                        <Switch
                          value={challengeDraft.winnerTrophyEnabled}
                          onValueChange={(winnerTrophyEnabled) => setChallengeDraft((current) => ({
                            ...current,
                            winnerTrophyEnabled,
                          }))}
                          trackColor={{ false: colors.border, true: colors.primaryBorder }}
                          thumbColor={challengeDraft.winnerTrophyEnabled ? colors.primary : colors.textMuted}
                        />
                      </View>
                      {challengeDraft.winnerTrophyEnabled ? (
                        <>
                          <FormLabel>Trophy title</FormLabel>
                          <FormInput
                            value={challengeDraft.winnerTrophyTitle}
                            onChangeText={(winnerTrophyTitle) => setChallengeDraft((current) => ({ ...current, winnerTrophyTitle }))}
                            placeholder="Summer Sprint Champion"
                          />
                          <FormLabel>Trophy description</FormLabel>
                          <FormInput
                            value={challengeDraft.winnerTrophyDescription}
                            onChangeText={(winnerTrophyDescription) => setChallengeDraft((current) => ({ ...current, winnerTrophyDescription }))}
                            placeholder="Won the Summer Sprint leaderboard."
                            multiline
                          />
                        </>
                      ) : null}
                    </>
                  ) : null}
                </>
              ) : (
                <>
                  <FormLabel>Title</FormLabel>
                  <FormInput
                    value={officialPostDraft.title}
                    onChangeText={(title) => setOfficialPostDraft((current) => ({ ...current, title }))}
                    placeholder="Official Beerva announcement"
                  />
                  <FormLabel>Feed body</FormLabel>
                  <FormInput
                    value={officialPostDraft.body}
                    onChangeText={(body) => setOfficialPostDraft((current) => ({ ...current, body }))}
                    placeholder="Tell the beer crew what is happening"
                    multiline
                  />

                  <FormLabel>Optional photo</FormLabel>
                  {selectedOfficialPostImage ? (
                    <>
                      <Image source={{ uri: selectedOfficialPostImage.uri }} style={styles.officialPostPhotoPreview} />
                      <View style={styles.inlineActions}>
                        <TouchableOpacity style={styles.smallActionButton} onPress={chooseOfficialPostPhoto}>
                          <ImagePlus color={colors.primary} size={16} />
                          <Text style={styles.smallActionText}>Replace</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={styles.smallActionButton} onPress={removeOfficialPostPhoto}>
                          <X color={colors.text} size={16} />
                          <Text style={styles.smallActionText}>Remove</Text>
                        </TouchableOpacity>
                      </View>
                    </>
                  ) : (
                    <View style={styles.inlineActions}>
                      <TouchableOpacity style={styles.smallActionButton} onPress={chooseOfficialPostPhoto}>
                        <ImagePlus color={colors.primary} size={16} />
                        <Text style={styles.smallActionText}>Choose photo</Text>
                      </TouchableOpacity>
                      <TouchableOpacity style={styles.smallActionButton} onPress={takeOfficialPostPhoto}>
                        <Camera color={colors.primary} size={16} />
                        <Text style={styles.smallActionText}>Take photo</Text>
                      </TouchableOpacity>
                    </View>
                  )}

                  <FormLabel>Select a challenge</FormLabel>
                  <TouchableOpacity
                    style={[styles.challengeChoice, !officialPostDraft.linkedChallengeId ? styles.challengeChoiceActive : null]}
                    onPress={() => selectOfficialPostChallenge(null)}
                  >
                    <Text style={styles.challengeChoiceText}>No linked challenge</Text>
                  </TouchableOpacity>
                  {challenges.filter((challenge) => !challenge.archivedAt).map((challenge) => (
                    <TouchableOpacity
                      key={challenge.id}
                      style={[styles.challengeChoice, officialPostDraft.linkedChallengeId === challenge.id ? styles.challengeChoiceActive : null]}
                      onPress={() => selectOfficialPostChallenge(challenge)}
                    >
                      <Text style={styles.challengeChoiceText}>{challenge.title}</Text>
                    </TouchableOpacity>
                  ))}

                  {isEditingOfficialPost && selectedOfficialPostHasNotification ? (
                    <>
                      <FormLabel>Notification body</FormLabel>
                      <FormInput
                        value={officialPostDraft.notificationBody}
                        onChangeText={(notificationBody) => setOfficialPostDraft((current) => ({ ...current, notificationBody }))}
                        placeholder="Short inbox copy"
                        multiline
                      />
                    </>
                  ) : null}

                  {!isEditingOfficialPost ? (
                    <View style={styles.switchRow}>
                      <View style={styles.switchCopy}>
                        <Text style={styles.switchTitle}>Send in-app notification</Text>
                        <Text style={styles.switchDescription}>Add this announcement to every user's notification inbox.</Text>
                      </View>
                      <Switch
                        value={officialPostDraft.sendInAppNotification}
                        onValueChange={(sendInAppNotification) => setOfficialPostDraft((current) => ({
                          ...current,
                          sendInAppNotification,
                          sendPushNotification: sendInAppNotification ? current.sendPushNotification : false,
                        }))}
                        trackColor={{ false: colors.border, true: colors.primaryBorder }}
                        thumbColor={officialPostDraft.sendInAppNotification ? colors.primary : colors.textMuted}
                      />
                    </View>
                  ) : null}

                  {!isEditingOfficialPost && officialPostDraft.sendInAppNotification ? (
                    <>
                      <FormLabel>Notification body</FormLabel>
                      <FormInput
                        value={officialPostDraft.notificationBody}
                        onChangeText={(notificationBody) => setOfficialPostDraft((current) => ({ ...current, notificationBody }))}
                        placeholder="Short inbox copy"
                        multiline
                      />
                      <View style={styles.switchRow}>
                        <View style={styles.switchCopy}>
                          <Text style={styles.switchTitle}>Send push notification</Text>
                          <Text style={styles.switchDescription}>Notify subscribed devices too.</Text>
                        </View>
                        <Switch
                          value={officialPostDraft.sendPushNotification}
                          onValueChange={(sendPushNotification) => setOfficialPostDraft((current) => ({ ...current, sendPushNotification }))}
                          trackColor={{ false: colors.border, true: colors.primaryBorder }}
                          thumbColor={officialPostDraft.sendPushNotification ? colors.primary : colors.textMuted}
                        />
                      </View>
                    </>
                  ) : null}

                  {!isEditingOfficialPost && officialPostDraft.sendPushNotification ? (
                    <>
                      <FormLabel>Push title</FormLabel>
                      <FormInput
                        value={officialPostDraft.pushTitle}
                        onChangeText={(pushTitle) => setOfficialPostDraft((current) => ({ ...current, pushTitle }))}
                        placeholder="New challenge"
                      />
                      <FormLabel>Push body</FormLabel>
                      <FormInput
                        value={officialPostDraft.pushBody}
                        onChangeText={(pushBody) => setOfficialPostDraft((current) => ({ ...current, pushBody }))}
                        placeholder="Short device notification copy"
                        multiline
                      />
                    </>
                  ) : null}

                  <FormLabel>How it looks in the feed</FormLabel>
                  <View style={styles.officialPostPreview} accessibilityLabel="Preview of the post in the feed">
                    <OfficialFeedPostCard post={officialPostPreview} onOpenProfile={() => {}} />
                  </View>
                  <PhotoCropModal
                    visible={Boolean(officialPostCropAsset)}
                    asset={officialPostCropAsset}
                    aspect={OFFICIAL_POST_PHOTO_ASPECT}
                    outputWidth={OFFICIAL_POST_PHOTO_WIDTH}
                    title="Crop photo"
                    onCancel={() => setOfficialPostCropAsset(null)}
                    onConfirm={confirmOfficialPostCrop}
                  />
                </>
              )}

              {formError ? <Text style={styles.formError}>{formError}</Text> : null}
              <AppButton
                label={
                  activeModal === 'beverage'
                    ? 'Save Beverage'
                    : activeModal === 'challenge'
                      ? 'Save Challenge'
                      : isEditingOfficialPost ? 'Save Official Post' : 'Publish Official Post'
                }
                onPress={
                  activeModal === 'beverage'
                    ? handleSaveBeverage
                    : activeModal === 'challenge'
                      ? handleSaveChallenge
                      : isEditingOfficialPost ? handleSaveOfficialPost : handlePublishOfficialPost
                }
                loading={saving}
                icon={activeModal === 'beverage'
                  ? <Beer color={colors.background} size={18} />
                  : activeModal === 'challenge'
                    ? <ShieldCheck color={colors.background} size={18} />
                    : <Megaphone color={colors.background} size={18} />}
              />
              {activeModal === 'challenge' && canArchiveSelectedChallenge ? (
                <AppButton
                  label="Archive Challenge"
                  onPress={handleArchiveChallenge}
                  loading={saving}
                  variant="danger"
                  icon={<Archive color={colors.danger} size={18} />}
                />
              ) : null}
              {activeModal === 'challenge' && canRestoreSelectedChallenge ? (
                <AppButton
                  label="Restore Challenge"
                  onPress={handleRestoreChallenge}
                  loading={saving}
                  variant="secondary"
                  icon={<RotateCcw color={colors.text} size={18} />}
                />
              ) : null}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const FormLabel = ({ children }: { children: React.ReactNode }) => (
  <Text style={styles.formLabel}>{children}</Text>
);

type FormInputProps = {
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  keyboardType?: 'default' | 'decimal-pad';
  multiline?: boolean;
};

const FormInput = ({ value, onChangeText, placeholder, keyboardType = 'default', multiline = false }: FormInputProps) => (
  <TextInput
    style={[styles.input, multiline ? styles.inputMultiline : null]}
    value={value}
    onChangeText={onChangeText}
    placeholder={placeholder}
    placeholderTextColor={colors.textMuted}
    keyboardType={keyboardType}
    multiline={multiline}
    textAlignVertical={multiline ? 'top' : 'center'}
  />
);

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
    gap: 12,
  },
  iconButton: {
    width: 38,
    height: 38,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  titleBlock: {
    flex: 1,
    alignItems: 'center',
  },
  screenTitle: {
    ...typography.h3,
    fontSize: 18,
  },
  screenSubtitle: {
    ...typography.tiny,
    marginTop: 1,
  },
  segmentSelectorWrap: {
    marginHorizontal: 16,
    marginTop: 16,
    gap: 8,
  },
  segmentSelector: {
    minHeight: 58,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    paddingHorizontal: 12,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  segmentSelectorIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  segmentSelectorCopy: {
    flex: 1,
    minWidth: 0,
  },
  segmentSelectorLabel: {
    ...typography.body,
    color: colors.text,
    fontWeight: '900',
  },
  segmentSelectorDescription: {
    ...typography.caption,
    color: colors.textMuted,
    marginTop: 2,
  },
  segmentMenu: {
    borderRadius: radius.lg,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    overflow: 'hidden',
    ...shadows.card,
  },
  segmentMenuItem: {
    minHeight: 58,
    paddingHorizontal: 12,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSoft,
  },
  segmentMenuItemActive: {
    backgroundColor: colors.primarySoft,
  },
  segmentMenuIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  segmentMenuIconActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  segmentMenuCopy: {
    flex: 1,
    minWidth: 0,
  },
  segmentMenuLabel: {
    ...typography.body,
    color: colors.text,
    fontWeight: '800',
  },
  segmentMenuLabelActive: {
    color: colors.primary,
  },
  segmentMenuDescription: {
    ...typography.caption,
    color: colors.textMuted,
    marginTop: 1,
  },
  toolbar: {
    paddingHorizontal: 16,
    paddingTop: 18,
    paddingBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  toolbarTitle: {
    ...typography.h3,
  },
  toolbarMeta: {
    ...typography.caption,
    marginTop: 2,
  },
  addButton: {
    width: 42,
    height: 42,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
  },
  addButtonPlaceholder: {
    width: 42,
    height: 42,
  },
  errorText: {
    ...typography.caption,
    color: colors.danger,
    marginHorizontal: 16,
    marginTop: 6,
  },
  loader: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listContent: {
    padding: 16,
    paddingBottom: 32,
    gap: spacing.sm,
  },
  emptyContent: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  emptyText: {
    ...typography.bodyMuted,
    textAlign: 'center',
  },
  row: {
    minHeight: 68,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    backgroundColor: colors.card,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    ...shadows.card,
  },
  rowPressed: {
    opacity: 0.78,
  },
  rowMuted: {
    opacity: 0.72,
    borderColor: colors.border,
  },
  rowIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  rowBody: {
    flex: 1,
    minWidth: 0,
  },
  rowTitle: {
    ...typography.body,
    color: colors.text,
    fontWeight: '800',
  },
  rowMeta: {
    ...typography.caption,
    marginTop: 2,
  },
  rowAccent: {
    ...typography.tiny,
    color: colors.primary,
    marginTop: 3,
  },
  rowDanger: {
    ...typography.tiny,
    color: colors.danger,
    marginTop: 3,
    fontWeight: '800',
  },
  moderationSearchBar: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 2,
  },
  moderationSearchInput: {
    ...typography.body,
    flex: 1,
    minHeight: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    backgroundColor: colors.surface,
    color: colors.text,
    paddingHorizontal: 13,
  },
  searchButton: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
  },
  submissionActions: {
    alignItems: 'flex-end',
    gap: 6,
  },
  moderationActionButton: {
    minHeight: 34,
    maxWidth: 116,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
  },
  moderationRestoreButton: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  moderationActionText: {
    ...typography.tiny,
    color: colors.background,
    fontWeight: '900',
    textAlign: 'center',
  },
  moderationRestoreText: {
    color: colors.text,
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: colors.overlay,
    padding: 16,
  },
  modalSheet: {
    maxHeight: '92%',
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    backgroundColor: colors.card,
    padding: 16,
    gap: spacing.sm,
    ...shadows.raised,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  modalTitleBlock: {
    flex: 1,
    minWidth: 0,
  },
  modalTitle: {
    ...typography.h3,
    color: colors.text,
  },
  modalSubtitle: {
    ...typography.caption,
    marginTop: 2,
  },
  modalClose: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  formContent: {
    paddingTop: 8,
    paddingBottom: 2,
    gap: 8,
  },
  formLabel: {
    ...typography.caption,
    color: colors.textMuted,
    fontWeight: '800',
    marginTop: 4,
  },
  input: {
    ...typography.body,
    minHeight: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    backgroundColor: colors.surface,
    color: colors.text,
    paddingHorizontal: 13,
  },
  inputMultiline: {
    minHeight: 88,
    paddingTop: 12,
  },
  officialPostPhotoPreview: {
    width: 120,
    aspectRatio: OFFICIAL_POST_PHOTO_ASPECT,
    borderRadius: radius.md,
    backgroundColor: colors.cardMuted,
  },
  officialPostPreview: {
    pointerEvents: 'none',
  },
  inlineActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  smallActionButton: {
    minHeight: 38,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  smallActionText: {
    ...typography.caption,
    color: colors.text,
    fontWeight: '800',
  },
  challengeChoice: {
    minHeight: 40,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  challengeChoiceActive: {
    borderColor: colors.primaryBorder,
    backgroundColor: colors.primarySoft,
  },
  challengeChoiceText: {
    ...typography.caption,
    color: colors.text,
    fontWeight: '800',
  },
  typeControl: {
    minHeight: 42,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    backgroundColor: colors.surface,
    padding: 3,
    flexDirection: 'row',
  },
  typeButton: {
    flex: 1,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  typeButtonActive: {
    backgroundColor: colors.primarySoft,
  },
  typeText: {
    ...typography.caption,
    color: colors.textMuted,
    fontWeight: '800',
  },
  typeTextActive: {
    color: colors.primary,
  },
  switchRow: {
    minHeight: 68,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    backgroundColor: colors.surface,
    paddingHorizontal: 13,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 4,
  },
  switchCopy: {
    flex: 1,
    minWidth: 0,
  },
  switchTitle: {
    ...typography.body,
    color: colors.text,
    fontWeight: '800',
  },
  switchDescription: {
    ...typography.caption,
    marginTop: 2,
  },
  fieldHint: {
    ...typography.caption,
    marginTop: 6,
  },
  formError: {
    ...typography.caption,
    color: colors.danger,
    marginVertical: 4,
  },
});
