// Mate challenges: the pure rules behind the Compete cards, the challenge
// page, the form and the Log line. No Supabase here (mateChallengesApi.ts
// talks to the database), so the wording and the time maths can be tested
// directly. Days run 06:00 to 06:00 in Copenhagen, as on the server.
import { formatPlace, joinNames } from '../../supabase/functions/_shared/mateChallengeCopy';
import type { TrophyDefinition } from './profileStats';

export type MateChallengeLengthKind = 'tonight' | 'weekend' | 'week' | 'custom';
export type MateChallengeVisibility = 'private' | 'mates';
export type MateChallengeMemberStatus = 'invited' | 'in' | 'declined' | 'left';
export type MateChallengeRole = 'member' | 'watcher';
export type MateChallengePhase = 'upcoming' | 'live' | 'finished' | 'cancelled';
export type MateChallengeViewerRole = 'creator' | 'member' | 'invitee' | 'watcher';

export const MATE_CHALLENGE_MAX_PEOPLE = 10;
export const MATE_CHALLENGE_TITLE_MAX = 40;
export const MATE_CHALLENGE_STAKES_MAX = 80;
export const MATE_CHALLENGE_CUSTOM_MAX_DAYS = 31;
export const MATE_CHALLENGE_CUSTOM_START_WITHIN_DAYS = 30;

export const MATE_CHALLENGE_LENGTHS: ReadonlyArray<{ kind: MateChallengeLengthKind; label: string }> = [
  { kind: 'tonight', label: 'Tonight' },
  { kind: 'weekend', label: 'This weekend' },
  { kind: 'week', label: 'This week' },
  { kind: 'custom', label: 'Custom' },
];

export const STAKES_SUGGESTIONS = [
  'Loser buys the next round',
  'Loser buys breakfast',
  'Winner picks the next bar',
  'Loser does a chug',
];

// A pint (568 ml) of 4.6% pilsner in Danish units: 568 x 0.046 x 0.789 / 12.
export const UNITS_PER_PINT = (568 * 0.046 * 0.789) / 12;

const LENGTH_KINDS: MateChallengeLengthKind[] = ['tonight', 'weekend', 'week', 'custom'];
const MEMBER_STATUSES: MateChallengeMemberStatus[] = ['invited', 'in', 'declined', 'left'];

const clean = (value: unknown) => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

const toNumberOrNull = (value: unknown) => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const toLengthKind = (value: unknown): MateChallengeLengthKind => (
  LENGTH_KINDS.includes(value as MateChallengeLengthKind) ? value as MateChallengeLengthKind : 'custom'
);

const toMemberStatus = (value: unknown): MateChallengeMemberStatus | null => (
  MEMBER_STATUSES.includes(value as MateChallengeMemberStatus) ? value as MateChallengeMemberStatus : null
);

// --- Rows from the database ---

export type MateChallengeSummaryRow = {
  id?: string | null;
  title?: string | null;
  stakes?: string | null;
  length_kind?: string | null;
  visibility?: string | null;
  starts_at?: string | null;
  ends_at?: string | null;
  settled_at?: string | null;
  created_by?: string | null;
  creator_username?: string | null;
  my_status?: string | null;
  role?: string | null;
  member_count?: number | string | null;
  my_rank?: number | string | null;
  my_units?: number | string | null;
  leader_user_id?: string | null;
  leader_username?: string | null;
  leader_units?: number | string | null;
  rival_username?: string | null;
  rival_units?: number | string | null;
};

export type MateChallengeSummary = {
  id: string;
  title: string;
  stakes: string | null;
  lengthKind: MateChallengeLengthKind;
  visibility: MateChallengeVisibility;
  startsAt: string;
  endsAt: string;
  settledAt: string | null;
  createdBy: string;
  creatorUsername: string | null;
  myStatus: MateChallengeMemberStatus | null;
  role: MateChallengeRole;
  memberCount: number;
  myRank: number | null;
  myUnits: number | null;
  leaderUserId: string | null;
  leaderUsername: string | null;
  leaderUnits: number | null;
  rivalUsername: string | null;
  rivalUnits: number | null;
};

export const mapMateChallengeSummaryRow = (row: MateChallengeSummaryRow): MateChallengeSummary | null => {
  const id = clean(row.id);
  const startsAt = clean(row.starts_at);
  const endsAt = clean(row.ends_at);
  const createdBy = clean(row.created_by);
  if (!id || !startsAt || !endsAt || !createdBy) return null;

  return {
    id,
    title: clean(row.title) || 'Mate challenge',
    stakes: clean(row.stakes),
    lengthKind: toLengthKind(row.length_kind),
    visibility: row.visibility === 'mates' ? 'mates' : 'private',
    startsAt,
    endsAt,
    settledAt: clean(row.settled_at),
    createdBy,
    creatorUsername: clean(row.creator_username),
    myStatus: toMemberStatus(row.my_status),
    role: row.role === 'watcher' ? 'watcher' : 'member',
    memberCount: Math.max(0, Math.round(toNumberOrNull(row.member_count) ?? 0)),
    myRank: toNumberOrNull(row.my_rank),
    myUnits: toNumberOrNull(row.my_units),
    leaderUserId: clean(row.leader_user_id),
    leaderUsername: clean(row.leader_username),
    leaderUnits: toNumberOrNull(row.leader_units),
    rivalUsername: clean(row.rival_username),
    rivalUnits: toNumberOrNull(row.rival_units),
  };
};

export type MateChallengeMember = {
  userId: string;
  username: string | null;
  avatarUrl: string | null;
  status: MateChallengeMemberStatus;
  rank: number | null;
  units: number | null;
};

type MateChallengeMemberRow = {
  user_id?: string | null;
  username?: string | null;
  avatar_url?: string | null;
  status?: string | null;
  rank?: number | string | null;
  units?: number | string | null;
};

const mapMember = (row: MateChallengeMemberRow): MateChallengeMember | null => {
  const userId = clean(row?.user_id);
  if (!userId) return null;
  return {
    userId,
    username: clean(row.username),
    avatarUrl: clean(row.avatar_url),
    status: toMemberStatus(row.status) || 'in',
    rank: toNumberOrNull(row.rank),
    units: toNumberOrNull(row.units),
  };
};

const mapMembers = (value: unknown) => (
  Array.isArray(value)
    ? (value as MateChallengeMemberRow[]).map(mapMember).filter((member): member is MateChallengeMember => Boolean(member))
    : []
);

export type MateChallengeDetail = {
  id: string;
  title: string;
  stakes: string | null;
  lengthKind: MateChallengeLengthKind;
  visibility: MateChallengeVisibility;
  startsAt: string;
  endsAt: string;
  cancelledAt: string | null;
  settledAt: string | null;
  createdBy: string;
  myStatus: MateChallengeMemberStatus | null;
  members: MateChallengeMember[];
};

export const mapMateChallengeDetail = (value: unknown): MateChallengeDetail | null => {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  const id = clean(row.id);
  const startsAt = clean(row.starts_at);
  const endsAt = clean(row.ends_at);
  const createdBy = clean(row.created_by);
  if (!id || !startsAt || !endsAt || !createdBy) return null;

  return {
    id,
    title: clean(row.title) || 'Mate challenge',
    stakes: clean(row.stakes),
    lengthKind: toLengthKind(row.length_kind),
    visibility: row.visibility === 'mates' ? 'mates' : 'private',
    startsAt,
    endsAt,
    cancelledAt: clean(row.cancelled_at),
    settledAt: clean(row.settled_at),
    createdBy,
    myStatus: toMemberStatus(row.my_status),
    members: mapMembers(row.members),
  };
};

export type MateChallengeFeedRow = {
  id?: string | null;
  title?: string | null;
  stakes?: string | null;
  length_kind?: string | null;
  ends_at?: string | null;
  players?: number | string | null;
  podium?: unknown;
};

export type MateChallengeResult = {
  id: string;
  title: string;
  stakes: string | null;
  lengthKind: MateChallengeLengthKind;
  endsAt: string;
  players: number;
  podium: MateChallengeMember[];
};

export const mapMateChallengeFeedRow = (row: MateChallengeFeedRow): MateChallengeResult | null => {
  const id = clean(row.id);
  const endsAt = clean(row.ends_at);
  if (!id || !endsAt) return null;
  return {
    id,
    title: clean(row.title) || 'Mate challenge',
    stakes: clean(row.stakes),
    lengthKind: toLengthKind(row.length_kind),
    endsAt,
    players: Math.max(0, Math.round(toNumberOrNull(row.players) ?? 0)),
    podium: mapMembers(row.podium),
  };
};

// --- Phases and roles ---

export const getMateChallengePhase = (
  challenge: { startsAt: string; endsAt: string; cancelledAt?: string | null },
  now: Date
): MateChallengePhase => {
  if (challenge.cancelledAt) return 'cancelled';
  const time = now.getTime();
  if (time >= new Date(challenge.endsAt).getTime()) return 'finished';
  if (time < new Date(challenge.startsAt).getTime()) return 'upcoming';
  return 'live';
};

export const getViewerRole = (
  detail: Pick<MateChallengeDetail, 'myStatus' | 'createdBy'>,
  currentUserId: string | null
): MateChallengeViewerRole => {
  if (detail.myStatus === 'invited') return 'invitee';
  if (detail.myStatus === 'in') return currentUserId && detail.createdBy === currentUserId ? 'creator' : 'member';
  return 'watcher';
};

// --- Wording ---

export const formatUnits = (units: number | null | undefined) => `${(units ?? 0).toFixed(1)} units`;

// The gap as something you can picture at the bar. Scoring stays in units.
export const formatGapInDrinks = (gapUnits: number) => {
  const pints = Math.abs(gapUnits) / UNITS_PER_PINT;
  if (pints < 0.25) return 'a sip';
  if (pints < 0.75) return 'about half a pint';
  if (pints < 1.5) return 'about a pint';
  return `about ${Math.round(pints)} pints`;
};

export type MateChallengeStanding = {
  myRank: number | null;
  myUnits: number | null;
  rivalUsername: string | null;
  rivalUnits: number | null;
};

// "about half a pint behind mads", "level with mads", "waiting for your mates".
export const describeGap = (standing: MateChallengeStanding) => {
  if (!standing.rivalUsername || standing.rivalUnits === null) return 'waiting for your mates';
  const gap = (standing.myUnits ?? 0) - standing.rivalUnits;
  if (Math.abs(gap) < 0.05) return `level with ${standing.rivalUsername}`;
  return gap > 0
    ? `${formatGapInDrinks(gap)} ahead of ${standing.rivalUsername}`
    : `${formatGapInDrinks(gap)} behind ${standing.rivalUsername}`;
};

// "2nd, about half a pint behind mads".
export const describeStanding = (standing: MateChallengeStanding) => {
  if (!standing.myRank) return null;
  return `${formatPlace(standing.myRank)}, ${describeGap(standing)}`;
};

// One member's standing on the challenge page, worked out like the list does:
// the person just above you, or second place if you lead.
export const getMemberStanding = (members: MateChallengeMember[], userId: string | null): MateChallengeStanding | null => {
  if (!userId) return null;
  const ranked = members
    .filter((member) => member.status === 'in')
    .sort((a, b) => (
      (a.rank ?? 99) - (b.rank ?? 99)
      || (b.units ?? 0) - (a.units ?? 0)
      || (a.username || '').localeCompare(b.username || '')
      || a.userId.localeCompare(b.userId)
    ));
  const index = ranked.findIndex((member) => member.userId === userId);
  if (index === -1) return null;
  const me = ranked[index];
  const rival = index === 0 ? ranked[1] : ranked[index - 1];
  return {
    myRank: me.rank,
    myUnits: me.units,
    rivalUsername: rival ? rival.username || 'a mate' : null,
    rivalUnits: rival ? rival.units : null,
  };
};

export const formatTimeLeft = (endsAt: string, now: Date) => {
  const remaining = new Date(endsAt).getTime() - now.getTime();
  if (!Number.isFinite(remaining) || remaining <= 0) return 'ended';
  const minutes = Math.ceil(remaining / 60000);
  if (minutes < 60) return `${minutes}m left`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h left`;
  return `${Math.floor(hours / 24)} days left`;
};

// --- The 06:00 day in Copenhagen ---

const COPENHAGEN = 'Europe/Copenhagen';
const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (value: number) => String(value).padStart(2, '0');

// Calendar days are "YYYY-MM-DD" keys, counted in UTC so clock changes never
// shift them.
const fromKey = (key: string) => {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
};
const toKey = (date: Date) => `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;

export const addDays = (key: string, days: number) => {
  const date = fromKey(key);
  date.setUTCDate(date.getUTCDate() + days);
  return toKey(date);
};

export const daysBetween = (fromDay: string, toDay: string) => (
  Math.round((fromKey(toDay).getTime() - fromKey(fromDay).getTime()) / 86400000)
);

const weekdayOf = (key: string) => fromKey(key).getUTCDay();

export const formatDayKey = (key: string) => {
  const date = fromKey(key);
  return `${WEEKDAYS_SHORT[date.getUTCDay()]} ${date.getUTCDate()} ${MONTHS_SHORT[date.getUTCMonth()]}`;
};

type WallClock = { dayKey: string; hour: number; minute: number };

// The date and time on a Copenhagen wall clock, whatever the phone's zone.
export const getCopenhagenWallClock = (date: Date): WallClock => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: COPENHAGEN,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value || 0);
  return { dayKey: `${get('year')}-${pad(get('month'))}-${pad(get('day'))}`, hour: get('hour') % 24, minute: get('minute') };
};

// The drinking day: before 06:00 it is still the night before.
export const getDrinkingDayKey = (now: Date) => {
  const wall = getCopenhagenWallClock(now);
  return wall.hour < 6 ? addDays(wall.dayKey, -1) : wall.dayKey;
};

// "06:00 tomorrow", "Friday 06:00", "Thu 10 Dec 06:00", seen from now.
const formatWhen = (dayKey: string, time: string, now: Date) => {
  const diff = daysBetween(getCopenhagenWallClock(now).dayKey, dayKey);
  if (diff === 0) return `${time} ${Number(time.slice(0, 2)) < 12 ? 'this morning' : 'today'}`;
  if (diff === 1) return `${time} tomorrow`;
  if (diff > 1 && diff < 7) return `${WEEKDAYS_LONG[weekdayOf(dayKey)]} ${time}`;
  return `${formatDayKey(dayKey)} ${time}`;
};

const formatInstant = (iso: string, now: Date) => {
  const wall = getCopenhagenWallClock(new Date(iso));
  return formatWhen(wall.dayKey, `${pad(wall.hour)}:${pad(wall.minute)}`, now);
};

export type MateChallengeWindowPreview = {
  startsNow: boolean;
  startDay: string;
  // The day whose 06:00 ends the challenge.
  endDay: string;
};

// The same windows the server works out, for the line above Send.
export const previewMateChallengeWindow = (
  kind: MateChallengeLengthKind,
  startDay: string,
  endDay: string,
  now: Date
): MateChallengeWindowPreview => {
  const today = getDrinkingDayKey(now);
  const weekday = weekdayOf(today);
  const daysToMonday = ((8 - weekday) % 7) || 7;
  if (kind === 'tonight') return { startsNow: true, startDay: today, endDay: addDays(today, 1) };
  if (kind === 'week') return { startsNow: true, startDay: today, endDay: addDays(today, daysToMonday) };
  if (kind === 'weekend') {
    const beforeFriday = weekday >= 1 && weekday <= 4;
    return {
      startsNow: !beforeFriday,
      startDay: beforeFriday ? addDays(today, 5 - weekday) : today,
      endDay: addDays(today, daysToMonday),
    };
  }
  return { startsNow: startDay === today, startDay, endDay: addDays(endDay, 1) };
};

export const describeWindowPreview = (preview: MateChallengeWindowPreview, now: Date) => {
  const end = formatWhen(preview.endDay, '06:00', now);
  return preview.startsNow ? `Ends ${end}` : `Starts ${formatWhen(preview.startDay, '06:00', now)}, ends ${end}`;
};

// The line under a challenge's name on its page.
export const describeChallengeWindow = (
  challenge: { startsAt: string; endsAt: string; cancelledAt?: string | null },
  now: Date
) => {
  const phase = getMateChallengePhase(challenge, now);
  if (phase === 'cancelled') return 'Called off';
  if (phase === 'finished') return `Finished ${formatInstant(challenge.endsAt, now)}`;
  if (phase === 'upcoming') return `Starts ${formatInstant(challenge.startsAt, now)}`;
  return `Ends ${formatInstant(challenge.endsAt, now)}, ${formatTimeLeft(challenge.endsAt, now)}`;
};

export const getDefaultTitle = (kind: MateChallengeLengthKind) => {
  if (kind === 'tonight') return 'Tonight';
  if (kind === 'weekend') return 'This weekend';
  if (kind === 'week') return 'This week';
  return 'Name it, like Roskilde 2027';
};

// --- Compete, the Log line, Home and Me ---

// Every card says your place, the gap and the time left.
export const describeMateChallengeCard = (challenge: MateChallengeSummary, now: Date) => {
  const phase = getMateChallengePhase(challenge, now);
  const timeLeft = formatTimeLeft(challenge.endsAt, now);

  if (challenge.role === 'watcher') {
    if (phase === 'upcoming') return `Starts ${formatInstant(challenge.startsAt, now)}`;
    if (challenge.leaderUsername && (challenge.leaderUnits ?? 0) > 0) {
      return `${challenge.leaderUsername} leads with ${formatUnits(challenge.leaderUnits)}, ${timeLeft}`;
    }
    return `Nobody has a drink in yet, ${timeLeft}`;
  }

  if (challenge.myStatus === 'invited') {
    const who = challenge.creatorUsername || 'A mate';
    return phase === 'upcoming'
      ? `${who} challenged you. Starts ${formatInstant(challenge.startsAt, now)}`
      : `${who} challenged you, ${timeLeft}`;
  }

  if (phase === 'upcoming') return `Starts ${formatInstant(challenge.startsAt, now)}`;

  if (phase === 'finished') {
    if (challenge.myRank === 1) {
      const tied = challenge.rivalUsername
        && challenge.rivalUnits !== null
        && Math.abs((challenge.myUnits ?? 0) - challenge.rivalUnits) < 0.05;
      return tied ? `You tied for first with ${challenge.rivalUsername}` : 'You won';
    }
    return `You finished ${formatPlace(challenge.myRank ?? challenge.memberCount)}. ${challenge.leaderUsername || 'A mate'} won`;
  }

  const standing = describeStanding(challenge);
  return standing ? `${standing}, ${timeLeft}` : timeLeft;
};

const timeOf = (iso: string) => new Date(iso).getTime();

// Invitations first, then running, upcoming and finished; watched ones apart.
export const groupMateChallenges = (challenges: MateChallengeSummary[], now: Date) => {
  const order = (challenge: MateChallengeSummary) => {
    if (challenge.myStatus === 'invited') return 0;
    const phase = getMateChallengePhase(challenge, now);
    if (phase === 'live') return 1;
    if (phase === 'upcoming') return 2;
    return 3;
  };
  const mine = challenges
    .filter((challenge) => challenge.role === 'member')
    .sort((a, b) => (
      order(a) - order(b)
      || (order(a) === 3 ? timeOf(b.endsAt) - timeOf(a.endsAt) : timeOf(a.endsAt) - timeOf(b.endsAt))
    ));
  const watching = challenges
    .filter((challenge) => challenge.role === 'watcher')
    .sort((a, b) => timeOf(a.endsAt) - timeOf(b.endsAt));
  return { mine, watching };
};

// The running challenge you are in that ends soonest, for the Log tab.
export const pickLiveMateChallenge = (challenges: MateChallengeSummary[], now: Date) => (
  challenges
    .filter((challenge) => (
      challenge.role === 'member'
      && challenge.myStatus === 'in'
      && getMateChallengePhase(challenge, now) === 'live'
    ))
    .sort((a, b) => timeOf(a.endsAt) - timeOf(b.endsAt))[0] || null
);

export const describeLiveLine = (challenge: MateChallengeSummary) => (
  `${challenge.title}: ${describeStanding(challenge) || 'waiting for your mates'}`
);

export const describeResultHeadline = (result: MateChallengeResult) => {
  const winners = result.podium.filter((entry) => entry.rank === 1).map((entry) => entry.username || 'A mate');
  if (winners.length === 0) return `${result.title} is over`;
  if (winners.length === 1) return `${winners[0]} won ${result.title}`;
  return `${joinNames(winners)} tied in ${result.title}`;
};

export const buildMateChallengeTrophy = (wins: number): TrophyDefinition => ({
  id: 'mate-challenge-wins',
  title: 'Mate challenges won',
  description: wins > 0
    ? `Won ${wins} ${wins === 1 ? 'mate challenge' : 'mate challenges'}.`
    : 'Win a challenge against your mates.',
  kind: 'challenge',
  earned: wins > 0,
});
