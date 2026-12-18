export type LoginState = {
  error?: string;
  fields?: { email?: string; password?: string };
};

export function parseLogin(form: FormData) {
  const value = form.get("email");
  const password = form.get("password");
  const email = typeof value === "string" ? value.trim() : "";
  const fields: NonNullable<LoginState["fields"]> = {};
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    fields.email = "Enter a valid email address.";
  if (typeof password !== "string" || !password.length || password.length > 1024) {
    return {
      fields: { ...fields, password: "Enter your password (up to 1024 characters)." },
    };
  }
  if (fields.email) return { fields };
  return { credentials: { email, password } };
}

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type ResetRequestState = {
  /** The same message for every address, so a response never reveals an account. */
  sent?: boolean;
  error?: string;
  fields?: { email?: string };
};

export function parseResetRequest(form: FormData) {
  const value = form.get("email");
  const email = typeof value === "string" ? value.trim() : "";
  if (email.length > 254 || !emailPattern.test(email))
    return { fields: { email: "Enter a valid email address." } };
  return { email };
}

/** The link types an email may carry. Anything else is never sent to Auth. */
export const emailLinkTypes = ["invite", "recovery"] as const;
export type EmailLinkType = (typeof emailLinkTypes)[number];

const tokenHashPattern = /^[A-Za-z0-9_-]{20,128}$/;

export function parseEmailLink(type: unknown, tokenHash: unknown) {
  if (typeof tokenHash !== "string" || !tokenHashPattern.test(tokenHash)) return null;
  const linkType = emailLinkTypes.find((candidate) => candidate === type);
  return linkType ? { type: linkType, tokenHash } : null;
}

export type ConfirmLinkState = { error?: string };

export const passwordRules = { minLength: 8, maxBytes: 72 } as const;

export type NewPasswordState = {
  error?: string;
  fields?: { password?: string; confirm?: string };
};

/**
 * Checks a new password without rewriting it. The limit is in bytes because
 * the Auth service hashes at most the first 72 bytes.
 */
export function parseNewPassword(form: FormData) {
  const password = form.get("password");
  const confirm = form.get("confirm");
  const fields: NonNullable<NewPasswordState["fields"]> = {};
  if (typeof password !== "string" || [...password].length < passwordRules.minLength)
    fields.password = `Use at least ${passwordRules.minLength} characters.`;
  else if (new TextEncoder().encode(password).length > passwordRules.maxBytes)
    fields.password = `Use at most ${passwordRules.maxBytes} bytes. Long non-Latin passwords count more.`;
  if (!fields.password && password !== confirm)
    fields.confirm = "The passwords do not match.";
  return Object.keys(fields).length ? { fields } : { password: password as string };
}

/** Reads the session id from an access token the Auth service just returned. */
export function accessTokenSessionId(accessToken: string | undefined) {
  try {
    const payload = JSON.parse(
      Buffer.from(accessToken?.split(".")[1] ?? "", "base64url").toString("utf8"),
    ) as { session_id?: unknown };
    return typeof payload.session_id === "string" && payload.session_id
      ? payload.session_id
      : null;
  } catch {
    return null;
  }
}
