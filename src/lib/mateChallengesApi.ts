// Every Supabase call for mate challenges. Changes go through the database
// functions, which check the rules and word their errors for people, so
// those messages are shown as they are.
import {
  mapMateChallengeDetail,
  mapMateChallengeFeedRow,
  mapMateChallengeSummaryRow,
  MateChallengeDetail,
  MateChallengeFeedRow,
  MateChallengeLengthKind,
  MateChallengeMemberStatus,
  MateChallengeResult,
  MateChallengeSummary,
  MateChallengeSummaryRow,
  MateChallengeVisibility,
} from './mateChallenges';
import { supabase } from './supabase';
import { withTimeout } from './timeouts';

const MATE_CHALLENGES_TIMEOUT_MS = 12000;

// PostgREST says PGRST202 when a function does not exist (the migration is
// not deployed yet); Postgres itself says 42883.
const isMissingFunction = (error: unknown) => {
  const code = (error as { code?: unknown } | null)?.code;
  return code === 'PGRST202' || code === '42883';
};

const toError = (error: unknown, fallback: string) => {
  const message = (error as { message?: unknown } | null)?.message;
  const next = new Error(typeof message === 'string' && message.trim() ? message : fallback) as Error & { code?: unknown };
  next.code = (error as { code?: unknown } | null)?.code;
  return next;
};

const callRpc = async <T>(name: string, args: Record<string, unknown> | undefined, fallback: string): Promise<T> => {
  const { data, error } = await withTimeout(
    supabase.rpc(name, args),
    MATE_CHALLENGES_TIMEOUT_MS,
    'Beerva is taking too long. Try again.'
  );
  if (error) throw toError(error, fallback);
  return data as T;
};

// Null when mate challenges are not deployed yet, so Compete hides them.
export const fetchMateChallenges = async (): Promise<MateChallengeSummary[] | null> => {
  try {
    const rows = await callRpc<MateChallengeSummaryRow[] | null>('get_mate_challenges', undefined, 'Could not load mate challenges.');
    return (rows || [])
      .map(mapMateChallengeSummaryRow)
      .filter((row): row is MateChallengeSummary => Boolean(row));
  } catch (error) {
    if (isMissingFunction(error)) return null;
    throw error;
  }
};

export const fetchMateChallenge = async (challengeId: string): Promise<MateChallengeDetail> => {
  const data = await callRpc<unknown>('get_mate_challenge', { target_challenge_id: challengeId }, 'Could not load the challenge.');
  const detail = mapMateChallengeDetail(data);
  if (!detail) throw new Error('This challenge is private.');
  return detail;
};

export type NewMateChallenge = {
  inviteeIds: string[];
  lengthKind: MateChallengeLengthKind;
  startDay: string | null;
  endDay: string | null;
  title: string;
  stakes: string;
  visibility: MateChallengeVisibility;
};

export const createMateChallenge = async (input: NewMateChallenge): Promise<string> => {
  const id = await callRpc<string>('create_mate_challenge', {
    invitee_ids: input.inviteeIds,
    length_kind: input.lengthKind,
    start_day: input.startDay,
    end_day: input.endDay,
    challenge_title: input.title.trim() || null,
    challenge_stakes: input.stakes.trim() || null,
    challenge_visibility: input.visibility,
  }, 'Could not send the challenge.');
  if (typeof id !== 'string' || !id) throw new Error('Could not send the challenge.');
  return id;
};

export const inviteToMateChallenge = async (challengeId: string, inviteeIds: string[]) => {
  await callRpc<null>('invite_to_mate_challenge', { target_challenge_id: challengeId, invitee_ids: inviteeIds }, 'Could not send the invites.');
};

export const respondToMateChallenge = async (challengeId: string, response: 'in' | 'declined') => {
  await callRpc<string>('respond_to_mate_challenge', { target_challenge_id: challengeId, response }, 'Could not answer the challenge.');
};

export const leaveMateChallenge = async (challengeId: string) => {
  await callRpc<null>('leave_mate_challenge', { target_challenge_id: challengeId }, 'Could not leave the challenge.');
};

export const cancelMateChallenge = async (challengeId: string) => {
  await callRpc<null>('cancel_mate_challenge', { target_challenge_id: challengeId }, 'Could not call off the challenge.');
};

export const rematchMateChallenge = async (challengeId: string): Promise<string> => {
  const id = await callRpc<string>('rematch_mate_challenge', { target_challenge_id: challengeId }, 'Could not start a rematch.');
  if (typeof id !== 'string' || !id) throw new Error('Could not start a rematch.');
  return id;
};

// Your answer to each challenge invite, for the notifications list. Empty on
// failure: the list then shows invites without buttons.
export const fetchMyMateChallengeStatuses = async (
  userId: string,
  challengeIds: string[]
): Promise<Map<string, MateChallengeMemberStatus>> => {
  const statuses = new Map<string, MateChallengeMemberStatus>();
  if (challengeIds.length === 0) return statuses;
  try {
    const { data, error } = await withTimeout(
      supabase
        .from('mate_challenge_members')
        .select('challenge_id, status')
        .eq('user_id', userId)
        .in('challenge_id', challengeIds),
      MATE_CHALLENGES_TIMEOUT_MS,
      'Challenge invites are taking too long.'
    );
    if (error) throw error;
    ((data || []) as Array<{ challenge_id: string; status: MateChallengeMemberStatus }>)
      .forEach((row) => statuses.set(row.challenge_id, row.status));
  } catch (error) {
    console.warn('Challenge invite answers unavailable:', error);
  }
  return statuses;
};

// Settled, visible results for Home. Empty on failure so the feed never breaks.
export const fetchMateChallengeFeedPage = async (limit: number, offset: number): Promise<MateChallengeResult[]> => {
  try {
    const rows = await callRpc<MateChallengeFeedRow[] | null>(
      'get_mate_challenge_feed',
      { page_offset: offset, page_size: limit },
      'Could not load challenge results.'
    );
    return (rows || [])
      .map(mapMateChallengeFeedRow)
      .filter((row): row is MateChallengeResult => Boolean(row));
  } catch (error) {
    if (!isMissingFunction(error)) console.warn('Challenge results unavailable:', error);
    return [];
  }
};

// How many challenges this person won against mates; null when unavailable.
export const fetchMateChallengeWins = async (userId: string): Promise<number | null> => {
  try {
    const wins = await callRpc<number | string | null>('get_mate_challenge_wins', { target_user_id: userId }, 'Could not load challenge wins.');
    const parsed = Number(wins);
    return Number.isFinite(parsed) ? parsed : 0;
  } catch (error) {
    if (!isMissingFunction(error)) console.warn('Challenge wins unavailable:', error);
    return null;
  }
};
