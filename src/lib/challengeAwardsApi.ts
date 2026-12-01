import { ChallengeAwardRow, mapChallengeAwardRow } from './challengeAwards';
import { buildMateChallengeTrophy } from './mateChallenges';
import { fetchMateChallengeWins } from './mateChallengesApi';
import { TrophyDefinition } from './profileStats';
import { supabase } from './supabase';
import { getErrorMessage, withTimeout } from './timeouts';

const CHALLENGE_AWARDS_TIMEOUT_MS = 15000;

const fetchOfficialChallengeAwards = async (userId: string): Promise<TrophyDefinition[]> => {
  try {
    const { data, error } = await withTimeout(
      supabase.rpc('get_challenge_awards', { target_user_id: userId }),
      CHALLENGE_AWARDS_TIMEOUT_MS,
      'Challenge awards are taking too long.'
    );

    if (error) throw error;
    return ((data || []) as ChallengeAwardRow[]).map(mapChallengeAwardRow);
  } catch (error) {
    console.warn('Challenge awards unavailable:', getErrorMessage(error, 'Could not load challenge awards.'));
    return [];
  }
};

// Official awards, then the mate challenge coaster: earned once you have
// beaten your mates, a blank mat with how to earn it until then. Left out
// while mate challenges are not deployed.
export const fetchChallengeAwards = async (userId: string): Promise<TrophyDefinition[]> => {
  const [awards, mateWins] = await Promise.all([
    fetchOfficialChallengeAwards(userId),
    fetchMateChallengeWins(userId),
  ]);
  return mateWins === null ? awards : [...awards, buildMateChallengeTrophy(mateWins)];
};
