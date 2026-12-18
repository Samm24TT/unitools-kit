"use server";
import { redirect } from "next/navigation";
import { parseNewPassword, type NewPasswordState } from "@/lib/auth-input";
import { verifiedSession } from "@/lib/auth";
import { clearPasswordSetup, passwordSetupArmed } from "@/lib/password-setup";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const unavailable = "Your password could not be saved. Try again later.";

/**
 * Sets the password of the verified session's own account. The account is
 * never read from the form. The session must be the one an emailed link just
 * verified, so a session from an ordinary sign-in cannot change the password
 * without knowing the current one. Other sessions are signed out afterwards.
 */
export async function setPassword(
  _state: NewPasswordState,
  form: FormData,
): Promise<NewPasswordState> {
  const session = await verifiedSession();
  if (!session) redirect("/login");
  if (!session.sessionId || !(await passwordSetupArmed(session.sessionId)))
    return {
      error:
        "This page can only be used right after opening an emailed link. Request a new link and try again.",
    };
  const parsed = parseNewPassword(form);
  if (!parsed.password) return { fields: parsed.fields };
  try {
    const client = await createServerSupabaseClient({ writable: true });
    if (!client) return { error: unavailable };
    const { error } = await client.auth.updateUser({ password: parsed.password });
    if (error) {
      if (error.code === "same_password")
        return { fields: { password: "Choose a password you have not used before." } };
      if (error.code === "weak_password")
        return { fields: { password: "Choose a stronger password." } };
      return { error: unavailable };
    }
    // Best effort: the password is already changed.
    await client.auth.signOut({ scope: "others" }).catch(() => undefined);
  } catch {
    return { error: unavailable };
  }
  await clearPasswordSetup();
  redirect("/auth/set-password?updated=1");
}
