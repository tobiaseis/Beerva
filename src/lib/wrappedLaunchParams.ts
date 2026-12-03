// Parses "?wrapped=2026&notificationId=..." from push links. Kept free of
// imports so the web and Android routing code can share it.

export type WrappedLaunchParams = {
  notificationId: string | null;
};

export const getWrappedLaunchParamsFromSearch = (search: string): WrappedLaunchParams | null => {
  const params = new URLSearchParams(search);
  if (params.get('wrapped')?.trim() !== '2026') return null;
  return { notificationId: params.get('notificationId')?.trim() || null };
};
