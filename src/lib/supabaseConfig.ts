const SUPABASE_PROJECT_REF = 'yzrfihijpusvjypypnip';

export const SUPABASE_URL = `https://${SUPABASE_PROJECT_REF}.supabase.co`;
export const SUPABASE_ANON_KEY = 'sb_publishable_s-eJ6PwDoAIjnVlAH_ul1w_E3sgmM9v';

// Where supabase-js saves the signed-in session. This is its default name, set
// explicitly so startup can read the session without waiting for the client.
export const SUPABASE_AUTH_STORAGE_KEY = `sb-${SUPABASE_PROJECT_REF}-auth-token`;

// An auth request (such as the token refresh on startup) that gets no answer
// is abandoned after this long. supabase-js then retries it, for up to 30
// seconds in all, instead of waiting on a dead connection forever.
export const AUTH_REQUEST_TIMEOUT_MS = 10000;
