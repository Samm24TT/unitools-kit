"use server";
import { parseResetRequest, type ResetRequestState } from "@/lib/auth-input";
import { authUnreachable } from "@/lib/supabase/errors";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const unavailable = "Password reset is unavailable. Try again later.";

/**
 * Asks Auth to email a reset link. Every answer from Auth, including refusals
 * and rate limits, gets the same response, because some of them occur only for
 * addresses that have an account. Only a failure to reach Auth at all, which
 * does not depend on the address, is reported differently. The email's link is
 * built by the Auth template, so no redirect destination comes from the form.
 */
export async function requestPasswordReset(
  _state: ResetRequestState,
  form: FormData,
): Promise<ResetRequestState> {
  const parsed = parseResetRequest(form);
  if (!parsed.email) return { fields: parsed.fields };
  try {
    const client = await createServerSupabaseClient({ writable: true });
    if (!client) return { error: unavailable };
    const { error } = await client.auth.resetPasswordForEmail(parsed.email);
    if (error && authUnreachable(error)) return { error: unavailable };
  } catch {
    return { error: unavailable };
  }
  return { sent: true };
}
