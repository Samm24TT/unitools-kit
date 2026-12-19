"use server";
import {
  parseEmailLink,
  parseNewPassword,
  type LinkPasswordState,
} from "@/lib/auth-input";
import { authUnreachable } from "@/lib/supabase/errors";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const linkInvalid = "This link is invalid, expired or has already been used.";
const unavailable = "Your password could not be saved. Try again later.";
const linkUsed =
  "Your password could not be saved, and this link has now been used. Request a new link to try again.";

/**
 * Saves a first or new password from an emailed invitation or recovery link.
 * The token and the password arrive together, and the token is verified and
 * the password saved in this one request, for the account the link was sent
 * to. Nothing carries over between requests, so no session, cookie or earlier
 * sign-in can stand in for the link, and a used link cannot be reused. Opening
 * the link only shows the form, so mail scanners cannot use the token up, and
 * the password is checked before the token is touched, so a rejected form does
 * not use the link up. Failures say nothing about why a link failed.
 */
export async function savePasswordFromLink(
  _state: LinkPasswordState,
  form: FormData,
): Promise<LinkPasswordState> {
  const link = parseEmailLink(form.get("type"), form.get("token_hash"));
  if (!link) return { error: linkInvalid };
  const parsed = parseNewPassword(form);
  if (!parsed.password) return { fields: parsed.fields };
  try {
    const client = await createServerSupabaseClient({ writable: true });
    if (!client) return { error: unavailable };
    const { data, error } = await client.auth.verifyOtp({
      type: link.type,
      token_hash: link.tokenHash,
    });
    if (error && authUnreachable(error)) return { error: unavailable };
    if (error || !data.session) return { error: linkInvalid };
    // The link is now used. Save the password with the session it created.
    const { error: saveError } = await client.auth.updateUser({
      password: parsed.password,
    });
    if (saveError) {
      await client.auth.signOut({ scope: "local" }).catch(() => undefined);
      if (saveError.code === "same_password")
        return {
          error: linkUsed,
          fields: { password: "Choose a password you have not used before." },
        };
      if (saveError.code === "weak_password")
        return { error: linkUsed, fields: { password: "Choose a stronger password." } };
      return { error: linkUsed };
    }
    const others = await client.auth.signOut({ scope: "others" }).catch(() => ({
      error: new Error("failed"),
    }));
    return {
      saved: { email: data.user?.email ?? null, othersEnded: !others.error },
    };
  } catch {
    return { error: unavailable };
  }
}
