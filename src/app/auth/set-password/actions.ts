"use server";
import { redirect } from "next/navigation";
import { parseNewPassword, type NewPasswordState } from "@/lib/auth-input";
import { verifiedSession } from "@/lib/auth";
import { passwordSetupOpen } from "@/lib/password-setup";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const unavailable = "Your password could not be saved. Try again later.";

/**
 * Sets the password of the verified session's own account. The account is
 * never read from the form. The session must have been signed in by an
 * emailed link within the last 15 minutes, a fact read from the signed token
 * and checked again here, so an ordinary session cannot change the password
 * without the current one. Afterwards the link session is ended and an
 * ordinary one started with the new password, so the permission cannot be
 * used twice, and the account's other sessions are signed out.
 */
export async function setPassword(
  _state: NewPasswordState,
  form: FormData,
): Promise<NewPasswordState> {
  const session = await verifiedSession();
  if (!session) redirect("/login");
  if (!passwordSetupOpen(session.linkVerifiedAt))
    return {
      error:
        "This page can only be used within 15 minutes of opening an emailed link. Request a new link and try again.",
    };
  const parsed = parseNewPassword(form);
  if (!parsed.password) return { fields: parsed.fields };
  let signedIn = false;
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
    // The password is saved. End the link session, then start an ordinary one.
    await client.auth.signOut({ scope: "others" }).catch(() => undefined);
    const ended = await client.auth.signOut({ scope: "local" });
    if (ended.error)
      return {
        error:
          "Your password was saved, but this session could not be closed. Sign in again with your new password.",
      };
    if (session.email) {
      const { data, error: signInError } = await client.auth.signInWithPassword({
        email: session.email,
        password: parsed.password,
      });
      signedIn = !signInError && !!data.session;
    }
  } catch {
    return { error: unavailable };
  }
  redirect(signedIn ? "/auth/set-password?updated=1" : "/login");
}
