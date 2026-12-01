import { fetchWithTimeout } from './timeouts';

const urlOf = (input: RequestInfo | URL): string => {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
};

// The fetch the Supabase client uses. Auth requests get a timeout: supabase-js
// holds its session lock while refreshing the token, so a refresh stuck on a
// dead connection would hold up every query in the app. Other requests are
// left alone: uploads can take long on purpose, and queries have their own
// timeouts in the app.
export const createSupabaseFetch = (fetchImpl: typeof fetch, authTimeoutMs: number): typeof fetch => {
  const authFetch = fetchWithTimeout(fetchImpl, authTimeoutMs);
  return (input, init) => (
    urlOf(input).includes('/auth/v1/') ? authFetch(input, init) : fetchImpl(input, init)
  );
};
