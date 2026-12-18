/**
 * How long after an emailed invitation or recovery link was verified a
 * session may set a password without the current one.
 */
export const passwordSetupWindowSeconds = 900;

/**
 * Whether a session may set a password now. The instant comes from the
 * `amr` claim of the session's access token, which the Auth service signs and
 * the server verifies on every request, so it is bound to that account and
 * session and cannot be forged by the browser. It is null for a session that
 * did not come from a link, such as an ordinary sign-in.
 */
export function passwordSetupOpen(linkVerifiedAt: number | null, nowMs = Date.now()) {
  if (linkVerifiedAt === null) return false;
  const age = nowMs / 1000 - linkVerifiedAt;
  // A little skew is tolerated; a future instant is not trusted.
  return age >= -60 && age <= passwordSetupWindowSeconds;
}
