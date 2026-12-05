import { supabase } from './supabase';

export type MutualFollowerProfile = {
  id: string;
  username?: string | null;
  avatar_url?: string | null;
};

type FollowOutRow = {
  following_id: string;
};

type FollowInRow = {
  follower_id: string;
};

// A chug verifier must be a mutual follower: you follow them and they follow you.
export const loadMutualFollowers = async (): Promise<MutualFollowerProfile[]> => {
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
