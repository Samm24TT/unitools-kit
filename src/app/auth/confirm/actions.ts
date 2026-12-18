"use server";
import { redirect } from "next/navigation";
import { parseEmailLink, type ConfirmLinkState } from "@/lib/auth-input";
import { authUnreachable } from "@/lib/supabase/errors";
import { createServerSupabaseClient } from "@/lib/supabase/server";

/**
 * Verifies an emailed invitation or recovery token. Only this POST uses the
 * token: opening the link just shows a button, so mail scanners that follow
 * links cannot use it up. A successful verification signs in the account the
 * link was sent to, replacing any other session in this browser. The signed
 * session itself records that a link signed it in, which is what lets it
 * choose a password. Failures say nothing about why.
 */
export async function confirmEmailLink(
  _state: ConfirmLinkState,
  form: FormData,
): Promise<ConfirmLinkState> {
  const link = parseEmailLink(form.get("type"), form.get("token_hash"));
  if (!link) return { error: "This link is invalid, expired or has already been used." };
  try {
    const client = await createServerSupabaseClient({ writable: true });
    if (!client) return { error: "Verification is unavailable. Try again later." };
    const { data, error } = await client.auth.verifyOtp({
      type: link.type,
      token_hash: link.tokenHash,
    });
    if (error && authUnreachable(error))
      return { error: "Verification is unavailable. Try again later." };
    if (error || !data.session)
      return { error: "This link is invalid, expired or has already been used." };
  } catch {
    return { error: "Verification is unavailable. Try again later." };
  }
  redirect("/auth/set-password");
}
