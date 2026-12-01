// Ranking for the mate search on the challenge form. Pure (no React, no
// Supabase), so the order can be tested directly.
import type { MateChallengeSummary } from './mateChallenges';
import { normalizeSearchText } from './searchText';

export type SearchableMate = {
  id: string;
  username: string | null;
  avatarUrl: string | null;
};

export type MateSuggestion<T extends SearchableMate = SearchableMate> = {
  mate: T;
  outNow: boolean;
};

export const MATE_SUGGESTION_LIMIT_EMPTY = 5;
export const MATE_SUGGESTION_LIMIT_TYPING = 6;

const WORD_BREAK = /[\s_.-]+/;

// 0: the name starts with the text; 1: a word in it does; 2: it contains the
// text anywhere; null: no match.
const matchTier = (name: string, query: string) => {
  if (name.startsWith(query)) return 0;
  if (name.split(WORD_BREAK).some((word) => word.startsWith(query))) return 1;
  if (name.includes(query)) return 2;
  return null;
};

export const rankMateSuggestions = <T extends SearchableMate>({
  mates,
  query,
  excludeIds = new Set<string>(),
  outNowIds = new Set<string>(),
  recentIds = [],
  limit,
}: {
  mates: T[];
  query: string;
  excludeIds?: Set<string>;
  outNowIds?: Set<string>;
  recentIds?: string[];
  limit?: number;
}): MateSuggestion<T>[] => {
  const text = normalizeSearchText(query.trim());
  const recentRank = new Map(recentIds.map((id, index) => [id, index]));

  // The smart order: out now, then challenged lately (newest first), then by name.
  const group = (mate: T) => (outNowIds.has(mate.id) ? 0 : recentRank.has(mate.id) ? 1 : 2);
  const compareSmart = (a: T, b: T) => (
    group(a) - group(b)
    || (group(a) === 1 ? (recentRank.get(a.id) ?? 0) - (recentRank.get(b.id) ?? 0) : 0)
    || (a.username || '').localeCompare(b.username || '', undefined, { sensitivity: 'base' })
    || a.id.localeCompare(b.id)
  );

  const seen = new Set<string>();
  const candidates = mates.filter((mate) => {
    if (excludeIds.has(mate.id) || seen.has(mate.id)) return false;
    seen.add(mate.id);
    return true;
  });

  const ranked = text
    ? candidates
      .map((mate) => ({ mate, tier: matchTier(normalizeSearchText(mate.username || ''), text) }))
      .filter((entry): entry is { mate: T; tier: number } => entry.tier !== null)
      .sort((a, b) => a.tier - b.tier || compareSmart(a.mate, b.mate))
      .map((entry) => entry.mate)
    : [...candidates].sort(compareSmart);

  const max = limit ?? (text ? MATE_SUGGESTION_LIMIT_TYPING : MATE_SUGGESTION_LIMIT_EMPTY);
  return ranked.slice(0, max).map((mate) => ({ mate, outNow: outNowIds.has(mate.id) }));
};

// Mates you were in a challenge with lately, newest start first. The list
// carries each challenge's creator and leader but no other members, so those
// two are used; in a one-on-one that is always your opponent.
export const recentMateIds = (
  challenges: Array<Pick<MateChallengeSummary, 'startsAt' | 'createdBy' | 'leaderUserId' | 'role'>>,
  currentUserId: string | null
) => {
  const ids: string[] = [];
  [...challenges]
    .filter((challenge) => challenge.role === 'member')
    .sort((a, b) => new Date(b.startsAt).getTime() - new Date(a.startsAt).getTime())
    .forEach((challenge) => {
      [challenge.createdBy, challenge.leaderUserId].forEach((id) => {
        if (id && id !== currentUserId && !ids.includes(id)) ids.push(id);
      });
    });
  return ids;
};
