import {
  isAuthApiError,
  isAuthRetryableFetchError,
  type AuthError,
} from "@supabase/supabase-js";

/**
 * True when Auth could not be reached or answered with a gateway failure.
 * That never depends on which account a request concerns, so it can be
 * reported, unlike a refusal from Auth itself.
 */
export const authUnreachable = (error: AuthError) =>
  isAuthRetryableFetchError(error) || !error.status;

/** True when Auth refused only because of a rate limit, which passes by itself. */
export const authRateLimited = (error: unknown) =>
  isAuthApiError(error) && error.status === 429;

/**
 * The code of a failed database call, never empty: an unreachable database or a
 * gateway error has no code of its own and must not pass for success.
 */
export const failureCode = (error: { code?: string } | null) =>
  error ? error.code || "unknown" : undefined;

/** Shown when a save arrives while the student counts as signed out. */
export const signedOut =
  "Nothing was saved, because you are signed out for now. Try again in a few minutes, or sign in from another tab first.";
