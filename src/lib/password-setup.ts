import "server-only";
import { cookies } from "next/headers";

/**
 * Marks the one session that an emailed invitation or recovery link just
 * verified. Only that session may set a password without the current one, so a
 * session from an ordinary sign-in, or from before the link, cannot. The value
 * is the session id, which a new sign-in always changes.
 */
const name = "unitools-password-setup";

export async function armPasswordSetup(sessionId: string) {
  (await cookies()).set(name, sessionId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/auth",
    maxAge: 3600,
  });
}

export async function passwordSetupArmed(sessionId: string) {
  return (await cookies()).get(name)?.value === sessionId;
}

export async function clearPasswordSetup() {
  (await cookies()).set(name, "", { path: "/auth", maxAge: 0 });
}
