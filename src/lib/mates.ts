// The Mates tab: suggestions, invite text and how the sections are built.
// Pure helpers here; the Supabase calls live in matesApi.ts.

export type MateSuggestionRow = {
  user_id?: string | null;
  username?: string | null;
  avatar_url?: string | null;
  reason?: string | null;
  mutual_count?: number | string | null;
  shared_pub?: string | null;
};

export type MateSuggestion = {
  userId: string;
  username: string | null;
  avatarUrl: string | null;
  reason: 'mates_follow' | 'same_pubs';
  mutualCount: number;
  sharedPub: string | null;
};

const clean = (value: unknown) => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

export const mapMateSuggestionRow = (row: MateSuggestionRow): MateSuggestion | null => {
  const userId = clean(row.user_id);
  if (!userId) return null;
  const parsed = Number(row.mutual_count);
  return {
    userId,
    username: clean(row.username),
    avatarUrl: clean(row.avatar_url),
    reason: row.reason === 'same_pubs' ? 'same_pubs' : 'mates_follow',
    mutualCount: Number.isFinite(parsed) ? Math.max(0, Math.round(parsed)) : 0,
    sharedPub: clean(row.shared_pub),
  };
};

export const describeSuggestion = (suggestion: Pick<MateSuggestion, 'reason' | 'mutualCount' | 'sharedPub'>) => {
  if (suggestion.reason === 'same_pubs') {
    return suggestion.sharedPub ? `Also drinks at ${suggestion.sharedPub}` : 'Drinks at your pubs';
  }
  const count = suggestion.mutualCount;
  return count === 1 ? 'Followed by a mate of yours' : `Followed by ${count} of your mates`;
};

export const DEFAULT_SITE_URL = 'https://beerva.vercel.app';

export const getSiteUrl = (configured?: string | null) => (
  configured?.trim().replace(/\/$/, '') || DEFAULT_SITE_URL
);

export const buildInviteMessage = (siteUrl: string, username?: string | null) => {
  const from = username?.trim() ? ` (I'm ${username.trim()})` : '';
  return `Come log your nights out with me on Beerva${from}. ${siteUrl}`;
};

export type MateProfile = {
  id: string;
  username: string | null;
  avatar_url: string | null;
};

export type MateSections = {
  following: MateProfile[];
  // People who follow you that you don't follow back.
  followsYou: MateProfile[];
  // Everyone else from the browse list, minus anyone already shown.
  others: MateProfile[];
};

const byName = (a: MateProfile, b: MateProfile) => (a.username || '').localeCompare(b.username || '', undefined, { sensitivity: 'base' });

export const buildMateSections = ({
  profiles,
  followingIds,
  followerIds,
  hiddenIds = new Set<string>(),
}: {
  profiles: MateProfile[];
  followingIds: Set<string>;
  followerIds: Set<string>;
  hiddenIds?: Set<string>;
}): MateSections => {
  const seen = new Set<string>();
  const unique = profiles.filter((profile) => {
    if (seen.has(profile.id)) return false;
    seen.add(profile.id);
    return true;
  });
  return {
    following: unique.filter((profile) => followingIds.has(profile.id)).sort(byName),
    followsYou: unique.filter((profile) => followerIds.has(profile.id) && !followingIds.has(profile.id)).sort(byName),
    others: unique
      .filter((profile) => !followingIds.has(profile.id) && !followerIds.has(profile.id) && !hiddenIds.has(profile.id))
      .sort(byName),
  };
};
