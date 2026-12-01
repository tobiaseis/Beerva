// Parses "?mate_challenge=<id>&notificationId=..." from push links. Kept free
// of imports so the web and Android routing code can share it.

export type MateChallengeLaunchParams = {
  challengeId: string;
  notificationId: string | null;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const getMateChallengeLaunchParamsFromSearch = (search: string): MateChallengeLaunchParams | null => {
  const params = new URLSearchParams(search);
  const challengeId = params.get('mate_challenge')?.trim() || '';
  if (!UUID_PATTERN.test(challengeId)) return null;

  return {
    challengeId,
    notificationId: params.get('notificationId')?.trim() || null,
  };
};
