import { mapMateSuggestionRow, MateProfile, MateSuggestion, MateSuggestionRow } from './mates';
import { supabase } from './supabase';
import { getErrorMessage, withTimeout } from './timeouts';

const MATES_TIMEOUT_MS = 12000;

// Suggestions are extra: if the RPC is not deployed yet or fails, the Mates
// tab simply shows no suggestions.
export const fetchMateSuggestions = async (limit = 8): Promise<MateSuggestion[]> => {
  try {
    const { data, error } = await withTimeout(
      supabase.rpc('get_mate_suggestions', { result_limit: limit }),
      MATES_TIMEOUT_MS,
      'Suggestions are taking too long.'
    );
    if (error) throw error;
    return ((data || []) as MateSuggestionRow[])
      .map(mapMateSuggestionRow)
      .filter((suggestion): suggestion is MateSuggestion => Boolean(suggestion));
  } catch (error) {
    console.warn('Mate suggestions unavailable:', getErrorMessage(error, 'unknown error'));
    return [];
  }
};

// Who follows you, and the profiles behind a set of ids (your follows and
// followers), so Mates can list them even when they are not in the browse list.
export const fetchFollowerIds = async (userId: string): Promise<Set<string>> => {
  const { data, error } = await supabase
    .from('follows')
    .select('follower_id')
    .eq('following_id', userId);
  if (error) {
    console.warn('Followers unavailable:', error.message);
    return new Set();
  }
  return new Set(((data || []) as Array<{ follower_id: string }>).map((row) => row.follower_id));
};

export const fetchProfilesByIds = async (ids: string[]): Promise<MateProfile[]> => {
  if (ids.length === 0) return [];
  const { data, error } = await supabase
    .from('profiles')
    .select('id, username, avatar_url')
    .in('id', ids);
  if (error) {
    console.warn('Mate profiles unavailable:', error.message);
    return [];
  }
  return (data || []) as MateProfile[];
};
