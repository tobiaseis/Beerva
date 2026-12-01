// Push and in-app copy for mate challenges.
//
// Imported by the send-push Edge Function (Deno) and by the app, so a push and
// the notifications list always say the same thing. Keep it free of imports
// so both runtimes can load it.

export type MateChallengeMetadata = {
  challenge_id?: string | null;
  challenge_title?: string | null;
  stakes?: string | null;
  length_kind?: string | null;
  ends_at?: string | null;
  rematch?: boolean | null;
  response?: string | null;
  outcome?: string | null;
  place?: number | string | null;
  units?: number | string | null;
  players?: number | string | null;
  won?: boolean | null;
  winner_names?: unknown;
};

export type MateChallengeCopy = {
  title: string;
  body: string;
};

const clean = (value: unknown) => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

const toCount = (value: unknown) => {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? Math.max(0, Math.round(parsed)) : 0;
};

const toNames = (value: unknown) => (
  Array.isArray(value)
    ? value
      .filter((name): name is string => typeof name === 'string' && name.trim().length > 0)
      .map((name) => name.trim())
    : []
);

const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);

// 1st, 2nd, 3rd, 4th ... 11th, 12th, 13th ... 21st.
export const formatPlace = (place: number) => {
  const value = Math.max(0, Math.round(place));
  const lastTwo = value % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return `${value}th`;
  const suffix = ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[value % 10] || 'th';
  return `${value}${suffix}`;
};

// "mads", "mads and sofie", "mads, sofie and jonas".
export const joinNames = (names: string[]) => {
  if (names.length <= 1) return names[0] || '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
};

export const buildMateChallengeCopy = (
  type: string,
  actorName: string,
  metadata?: MateChallengeMetadata | null
): MateChallengeCopy => {
  const actor = clean(actorName) || 'A mate';
  const title = clean(metadata?.challenge_title) || 'your challenge';
  const stakes = clean(metadata?.stakes);
  const withStakes = (text: string) => (stakes ? `${sentence(text)} ${sentence(stakes)}` : sentence(text));

  if (type === 'mate_challenge_invite') {
    return metadata?.rematch === true
      ? { title: 'Rematch!', body: withStakes(`${actor} wants revenge: ${title}`) }
      : { title: 'You have been challenged', body: withStakes(`${actor} challenged you: ${title}`) };
  }

  if (type === 'mate_challenge_response') {
    return metadata?.response === 'in'
      ? { title: 'Game on', body: sentence(`${actor} is in: ${title}`) }
      : { title: 'Not tonight', body: sentence(`${actor} can't make it: ${title}`) };
  }

  if (type === 'mate_challenge_cancelled') {
    return { title: 'Challenge called off', body: sentence(`${actor} called off ${title}`) };
  }

  if (type === 'mate_challenge_result') {
    if (metadata?.outcome === 'nobody') {
      return { title: 'Nobody took you up on it', body: `Nobody took you up on ${title}. Rematch?` };
    }
    // winner_names holds the other winners, never the reader.
    const others = toNames(metadata?.winner_names);
    if (metadata?.won === true) {
      return others.length > 0
        ? { title: 'Joint winners', body: withStakes(`You and ${joinNames(others)} tied for first in ${title}`) }
        : { title: 'You won!', body: withStakes(`You won ${title}`) };
    }
    const place = toCount(metadata?.place);
    const placeText = place > 0 ? `You finished ${formatPlace(place)}. ` : '';
    return others.length > 0
      ? { title: 'Challenge over', body: withStakes(`${placeText}${joinNames(others)} won ${title}`) }
      : { title: 'Challenge over', body: sentence(`${placeText}${title} is over`) };
  }

  return { title: 'Beerva', body: sentence(title) };
};
