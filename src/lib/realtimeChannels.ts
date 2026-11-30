import type { RealtimeChannel, RealtimePostgresChangesFilter } from '@supabase/supabase-js';

import { supabase } from './supabase';

// Every realtime subscription in the app goes through here.
//
// supabase.channel(name) hands back the channel already open under that name,
// and adding postgres_changes listeners to a channel that is joining or joined
// throws. So two screens watching the same table (Home and Mates both show
// who's out) must never share a name, and neither may a screen that comes back
// while its old channel is still leaving. Each call gets its own channel.
let channelCount = 0;

const nextChannelName = (base: string) => {
  channelCount += 1;
  return `${base}-${channelCount}`;
};

type PostgresChangesFilter = RealtimePostgresChangesFilter<'*' | 'INSERT' | 'UPDATE' | 'DELETE'>;

// Calls onChange when a matching row changes; returns a function that stops
// listening. Realtime only saves a refresh: if it fails, the screen still works
// from its normal fetches, so failures are logged, never thrown.
export const watchPostgresChanges = (
  name: string,
  filter: PostgresChangesFilter,
  onChange: () => void
): (() => void) => {
  let channel: RealtimeChannel | null = null;

  try {
    channel = supabase
      .channel(nextChannelName(name))
      .on('postgres_changes', filter as RealtimePostgresChangesFilter<'*'>, () => onChange())
      .subscribe();
  } catch (error) {
    console.warn(`Realtime unavailable for ${name}:`, error);
    channel = null;
  }

  return () => {
    if (!channel) return;
    const closing = channel;
    channel = null;
    supabase.removeChannel(closing).catch((error) => {
      console.warn(`Could not close realtime channel ${name}:`, error);
    });
  };
};
