// Splits the notification list into Today, This week and Earlier, as header
// rows interleaved with the notifications, so a plain FlatList can render it.
// Uses the device's local day, which is what "today" means to the reader.

export type NotificationGroupRow<T> =
  | { kind: 'header'; key: string; title: string }
  | { kind: 'item'; key: string; notification: T };

type Groupable = { id: string; created_at?: string | null };

const GROUPS = [
  { id: 'today', title: 'Today' },
  { id: 'week', title: 'This week' },
  { id: 'earlier', title: 'Earlier' },
] as const;

const DAY_MS = 24 * 60 * 60 * 1000;

const getGroupIndex = (createdAt: string | null | undefined, now: Date) => {
  const time = createdAt ? new Date(createdAt).getTime() : NaN;
  if (!Number.isFinite(time)) return 2;
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (time >= startOfToday) return 0;
  // The six days before today, so "This week" always covers seven days.
  if (time >= startOfToday - 6 * DAY_MS) return 1;
  return 2;
};

export const groupNotificationRows = <T extends Groupable>(notifications: T[], now: Date): NotificationGroupRow<T>[] => {
  const buckets: T[][] = [[], [], []];
  notifications.forEach((notification) => {
    buckets[getGroupIndex(notification.created_at, now)].push(notification);
  });

  return buckets.flatMap((bucket, index) => (bucket.length === 0 ? [] : [
    { kind: 'header' as const, key: `header-${GROUPS[index].id}`, title: GROUPS[index].title },
    ...bucket.map((notification) => ({ kind: 'item' as const, key: notification.id, notification })),
  ]));
};
