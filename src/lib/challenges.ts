export const CHALLENGE_STATUS = {
  UPCOMING: 'upcoming',
  ACTIVE: 'active',
  ENDED: 'ended',
} as const;

export const CHALLENGE_TYPE = {
  TARGET: 'target',
  LEADERBOARD: 'leaderboard',
} as const;

export const CHALLENGE_LEADERBOARD_SCOPE = {
  LOCAL: 'local',
  GLOBAL: 'global',
} as const;

export const CHALLENGE_METRIC_TYPE = {
  TRUE_PINTS: 'true_pints',
  ALCOHOL_UNITS: 'alcohol_units',
} as const;

export const CHALLENGE_METRIC_TYPES = [
  CHALLENGE_METRIC_TYPE.ALCOHOL_UNITS,
  CHALLENGE_METRIC_TYPE.TRUE_PINTS,
] as const;

export type ChallengeStatus = typeof CHALLENGE_STATUS[keyof typeof CHALLENGE_STATUS];
export type ChallengeType = typeof CHALLENGE_TYPE[keyof typeof CHALLENGE_TYPE];
export type ChallengeLeaderboardScope = typeof CHALLENGE_LEADERBOARD_SCOPE[keyof typeof CHALLENGE_LEADERBOARD_SCOPE];
export type ChallengeMetricType = typeof CHALLENGE_METRIC_TYPE[keyof typeof CHALLENGE_METRIC_TYPE];

export type ChallengeSummaryRow = {
  id?: string | null;
  slug?: string | null;
  title?: string | null;
  description?: string | null;
  metric_type?: ChallengeMetricType | string | null;
  challenge_type?: ChallengeType | string | null;
  target_value?: number | string | null;
  starts_at?: string | null;
  ends_at?: string | null;
  join_closes_at?: string | null;
  joined_at?: string | null;
  entrants_count?: number | string | null;
  current_user_rank?: number | string | null;
  current_user_progress?: number | string | null;
};

export type ChallengeLeaderboardRow = {
  rank?: number | string | null;
  user_id?: string | null;
  username?: string | null;
  avatar_url?: string | null;
  progress_value?: number | string | null;
  completed?: boolean | null;
  nights_out?: number | string | null;
};

export type ChallengeLeaderboardScopeRow = {
  entrants_count?: number | string | null;
  current_user_rank?: number | string | null;
  leaderboard?: ChallengeLeaderboardRow[] | null;
};

export type ChallengeDetailRow = ChallengeSummaryRow & {
  leaderboards?: {
    local?: ChallengeLeaderboardScopeRow | null;
    global?: ChallengeLeaderboardScopeRow | null;
  } | null;
};

export type ChallengeSummary = {
  id: string;
  slug: string;
  title: string;
  description: string;
  metricType: ChallengeMetricType;
  challengeType: ChallengeType;
  targetValue: number | null;
  startsAt: string;
  endsAt: string;
  joinClosesAt: string;
  joinedAt: string | null;
  joined: boolean;
  entrantsCount: number;
  currentUserRank: number | null;
  currentUserProgress: number;
  status: ChallengeStatus;
  joinOpen: boolean;
  raw: ChallengeSummaryRow;
};

export type ChallengeLeaderboardEntry = {
  rank: number;
  userId: string;
  username: string | null;
  avatarUrl: string | null;
  progressValue: number;
  completed: boolean;
  // Distinct 06:00-06:00 drinking days inside the challenge window. Null when
  // the backend predates the nights-out column.
  nightsOut: number | null;
};

export type ChallengeLeaderboard = {
  entrantsCount: number;
  currentUserRank: number | null;
  entries: ChallengeLeaderboardEntry[];
};

export type ChallengeDetail = ChallengeSummary & {
  leaderboards: Record<ChallengeLeaderboardScope, ChallengeLeaderboard>;
};

const toNumber = (value: number | string | null | undefined) => {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const toInteger = (value: number | string | null | undefined) => Math.round(toNumber(value));

const toIntegerOrNull = (value: number | string | null | undefined) => {
  const parsed = toNumber(value);
  return parsed > 0 ? Math.round(parsed) : null;
};

const toNightsOutOrNull = (value: number | string | null | undefined) => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? Math.max(0, Math.round(parsed)) : null;
};

const toStringOrNull = (value: string | null | undefined) => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

export const toChallengeMetricType = (value: string | null | undefined): ChallengeMetricType => (
  value === CHALLENGE_METRIC_TYPE.ALCOHOL_UNITS
    ? CHALLENGE_METRIC_TYPE.ALCOHOL_UNITS
    : CHALLENGE_METRIC_TYPE.TRUE_PINTS
);

export const isAlcoholUnitChallenge = (
  metricType: ChallengeMetricType | string | null | undefined
) => toChallengeMetricType(metricType) === CHALLENGE_METRIC_TYPE.ALCOHOL_UNITS;

// Sentence-case wording for running copy: "8.4 units", "8.4 true pints".
export const getChallengeMetricLabel = (
  metricType: ChallengeMetricType | string | null | undefined
) => (isAlcoholUnitChallenge(metricType) ? 'units' : 'true pints');

// Title-case wording for labels and buttons.
export const getChallengeMetricTitle = (
  metricType: ChallengeMetricType | string | null | undefined
) => (isAlcoholUnitChallenge(metricType) ? 'Units' : 'True pints');

const toChallengeType = (value: string | null | undefined): ChallengeType => (
  value === CHALLENGE_TYPE.LEADERBOARD ? CHALLENGE_TYPE.LEADERBOARD : CHALLENGE_TYPE.TARGET
);

const toTargetValue = (value: number | string | null | undefined, challengeType: ChallengeType) => {
  if (challengeType === CHALLENGE_TYPE.LEADERBOARD) return null;
  return toNumber(value);
};

export const isLeaderboardChallenge = (challenge: { challengeType?: ChallengeType | string | null }) => (
  challenge.challengeType === CHALLENGE_TYPE.LEADERBOARD
);

export const getChallengeStatus = (
  challenge: Pick<ChallengeSummary, 'startsAt' | 'endsAt'> | { startsAt?: string | null; endsAt?: string | null },
  now = new Date()
): ChallengeStatus => {
  const startsAt = new Date(challenge.startsAt || '');
  const endsAt = new Date(challenge.endsAt || '');

  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
    return CHALLENGE_STATUS.ENDED;
  }

  if (now.getTime() < startsAt.getTime()) return CHALLENGE_STATUS.UPCOMING;
  if (now.getTime() >= endsAt.getTime()) return CHALLENGE_STATUS.ENDED;
  return CHALLENGE_STATUS.ACTIVE;
};

export const isChallengeJoinOpen = (
  challenge: { joinClosesAt?: string | null },
  now = new Date()
) => {
  const joinClosesAt = new Date(challenge.joinClosesAt || '');
  return !Number.isNaN(joinClosesAt.getTime()) && now.getTime() < joinClosesAt.getTime();
};

export const formatChallengeProgress = (
  progress: number | string | null | undefined,
  target: number | string | null | undefined,
  challengeType: ChallengeType = CHALLENGE_TYPE.TARGET,
  metricType: ChallengeMetricType | string | null | undefined = 'true_pints'
) => {
  const progressValue = toNumber(progress).toFixed(1);
  if (challengeType === CHALLENGE_TYPE.LEADERBOARD) {
    return `${progressValue} ${getChallengeMetricLabel(metricType)}`;
  }

  const targetValue = toNumber(target).toFixed(0);
  if (isAlcoholUnitChallenge(metricType)) {
    return `${progressValue}/${targetValue} units`;
  }

  return `${progressValue}/${targetValue}`;
};

export const formatChallengeRank = (rank: number | null | undefined) => (
  rank ? `#${rank}` : 'Unranked'
);

export const formatChallengeStatusLabel = (status: ChallengeStatus) => {
  if (status === CHALLENGE_STATUS.UPCOMING) return 'Upcoming';
  if (status === CHALLENGE_STATUS.ENDED) return 'Closed';
  return 'Active';
};

export const getChallengePreJoinCopy = (
  challenge: Pick<ChallengeSummary, 'challengeType' | 'slug'> | { challengeType?: ChallengeType | string | null; slug?: string | null }
) => (
  challenge.slug === 'karnevalsdruk-2026'
    ? 'Join to count your Karneval drinks from the full 06:00 to 06:00 window.'
    : 'Join this challenge to track your progress.'
);

export const formatNightsOut = (nights: number) => (
  `${nights} ${nights === 1 ? 'night' : 'nights'} out`
);

export const getLeaderboardEntryMeta = (
  entry: Pick<ChallengeLeaderboardEntry, 'completed' | 'progressValue'> & { nightsOut?: number | null }
    | { completed?: boolean | null; progressValue?: number | string | null; nightsOut?: number | null },
  challenge: Pick<ChallengeSummary, 'challengeType' | 'metricType'> | { challengeType?: ChallengeType | string | null; metricType?: ChallengeMetricType | string | null }
) => {
  if (isLeaderboardChallenge(challenge)) {
    // The total sits on the right of the row, so the subtitle says how many
    // nights out it took. Older backends without nights_out keep the total.
    if (typeof entry.nightsOut === 'number') {
      return formatNightsOut(entry.nightsOut);
    }
    return formatChallengeProgress(entry.progressValue, null, CHALLENGE_TYPE.LEADERBOARD, challenge.metricType);
  }

  return entry.completed ? 'Completed' : 'In progress';
};

export const mapChallengeSummaryRow = (row: ChallengeSummaryRow): ChallengeSummary => {
  const challengeType = toChallengeType(row.challenge_type);
  const mapped = {
    id: toStringOrNull(row.id) || 'unknown',
    slug: toStringOrNull(row.slug) || 'unknown',
    title: toStringOrNull(row.title) || 'Challenge',
    description: toStringOrNull(row.description) || '',
    metricType: toChallengeMetricType(row.metric_type),
    challengeType,
    targetValue: toTargetValue(row.target_value, challengeType),
    startsAt: toStringOrNull(row.starts_at) || '',
    endsAt: toStringOrNull(row.ends_at) || '',
    joinClosesAt: toStringOrNull(row.join_closes_at) || '',
    joinedAt: toStringOrNull(row.joined_at),
    joined: Boolean(toStringOrNull(row.joined_at)),
    entrantsCount: toInteger(row.entrants_count),
    currentUserRank: toIntegerOrNull(row.current_user_rank),
    currentUserProgress: toNumber(row.current_user_progress),
    raw: row,
  };

  return {
    ...mapped,
    status: getChallengeStatus(mapped),
    joinOpen: isChallengeJoinOpen(mapped),
  };
};

export const mapChallengeLeaderboardRow = (row: ChallengeLeaderboardRow): ChallengeLeaderboardEntry => ({
  rank: toInteger(row.rank),
  userId: toStringOrNull(row.user_id) || 'unknown',
  username: toStringOrNull(row.username),
  avatarUrl: toStringOrNull(row.avatar_url),
  progressValue: toNumber(row.progress_value),
  completed: row.completed === true,
  nightsOut: toNightsOutOrNull(row.nights_out),
});

const mapChallengeLeaderboardScopeRow = (
  row: ChallengeLeaderboardScopeRow | null | undefined
): ChallengeLeaderboard => ({
  entrantsCount: toInteger(row?.entrants_count),
  currentUserRank: toIntegerOrNull(row?.current_user_rank),
  entries: (row?.leaderboard || []).map(mapChallengeLeaderboardRow),
});

export const mapChallengeDetailRow = (row: ChallengeDetailRow): ChallengeDetail => ({
  ...mapChallengeSummaryRow(row),
  leaderboards: {
    [CHALLENGE_LEADERBOARD_SCOPE.LOCAL]: mapChallengeLeaderboardScopeRow(row.leaderboards?.local),
    [CHALLENGE_LEADERBOARD_SCOPE.GLOBAL]: mapChallengeLeaderboardScopeRow(row.leaderboards?.global),
  },
});

// --- Compete tab (redesign phase 5) ---

export type ChallengeStandingRow = {
  challenge_id?: string | null;
  current_rank?: number | string | null;
  week_start_rank?: number | string | null;
  rank_movement?: number | string | null;
  nights_out?: number | string | null;
};

export type ChallengeStanding = {
  challengeId: string;
  currentRank: number | null;
  weekStartRank: number | null;
  // Places gained since Monday 06:00; negative is down. Null when there was no
  // Monday standing (the challenge or your entry started this week).
  rankMovement: number | null;
  nightsOut: number;
};

const toSignedIntegerOrNull = (value: number | string | null | undefined) => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? Math.round(parsed) : null;
};

export const mapChallengeStandingRow = (row: ChallengeStandingRow): ChallengeStanding => ({
  challengeId: toStringOrNull(row.challenge_id) || 'unknown',
  currentRank: toIntegerOrNull(row.current_rank),
  weekStartRank: toIntegerOrNull(row.week_start_rank),
  rankMovement: toSignedIntegerOrNull(row.rank_movement),
  nightsOut: Math.max(0, toInteger(row.nights_out)),
});

export type RankMovement = {
  direction: 'up' | 'down' | 'same';
  label: string;
  accessibilityLabel: string;
};

export const formatRankMovement = (movement: number | null | undefined): RankMovement | null => {
  if (movement === null || movement === undefined || !Number.isFinite(movement)) return null;
  if (movement > 0) {
    return { direction: 'up', label: `${movement} since Monday`, accessibilityLabel: `Up ${movement} ${movement === 1 ? 'place' : 'places'} since Monday` };
  }
  if (movement < 0) {
    const places = Math.abs(movement);
    return { direction: 'down', label: `${places} since Monday`, accessibilityLabel: `Down ${places} ${places === 1 ? 'place' : 'places'} since Monday` };
  }
  return { direction: 'same', label: 'Same as Monday', accessibilityLabel: 'Same place as on Monday' };
};

export type ChallengeGroupKey = 'yours' | 'open' | 'upcoming' | 'finished';

export type ChallengeGroup = {
  key: ChallengeGroupKey;
  title: string;
  challenges: ChallengeSummary[];
};

const GROUP_TITLES: Record<ChallengeGroupKey, string> = {
  yours: 'Your challenges',
  open: 'Open to join',
  upcoming: 'Coming up',
  finished: 'Finished',
};

const byStart = (a: ChallengeSummary, b: ChallengeSummary) => (
  new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime()
);
const byEndDescending = (a: ChallengeSummary, b: ChallengeSummary) => (
  new Date(b.endsAt).getTime() - new Date(a.endsAt).getTime()
);

// Joined challenges first, then ones you can still join, then ones that have
// not started and are not open yet, then finished ones (newest first).
export const groupChallenges = (challenges: ChallengeSummary[]): ChallengeGroup[] => {
  const buckets: Record<ChallengeGroupKey, ChallengeSummary[]> = { yours: [], open: [], upcoming: [], finished: [] };
  challenges.forEach((challenge) => {
    if (challenge.status === CHALLENGE_STATUS.ENDED) buckets.finished.push(challenge);
    else if (challenge.joined) buckets.yours.push(challenge);
    else if (challenge.joinOpen) buckets.open.push(challenge);
    else buckets.upcoming.push(challenge);
  });
  buckets.yours.sort(byStart);
  buckets.open.sort(byStart);
  buckets.upcoming.sort(byStart);
  buckets.finished.sort(byEndDescending);

  return (Object.keys(GROUP_TITLES) as ChallengeGroupKey[])
    .filter((key) => buckets[key].length > 0)
    .map((key) => ({ key, title: GROUP_TITLES[key], challenges: buckets[key] }));
};

export const formatChallengeEnds = (endsAt: string, now = new Date()) => {
  const end = new Date(endsAt);
  if (Number.isNaN(end.getTime())) return null;
  const date = end.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Europe/Copenhagen' });
  return end.getTime() <= now.getTime() ? `Ended ${date}` : `Ends ${date}`;
};
