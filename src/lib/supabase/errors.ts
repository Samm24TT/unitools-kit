import { isAuthRetryableFetchError, type AuthError } from "@supabase/supabase-js";

/**
 * True when Auth could not be reached or answered with a gateway failure.
 * That never depends on which account a request concerns, so it can be
 * reported, unlike a refusal from Auth itself.
 */
export const authUnreachable = (error: AuthError) =>
  isAuthRetryableFetchError(error) || !error.status;
