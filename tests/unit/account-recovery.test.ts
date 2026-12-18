import { AuthApiError, AuthRetryableFetchError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { requestPasswordReset } from "@/app/forgot-password/actions";
import { confirmEmailLink } from "@/app/auth/confirm/actions";
import { setPassword } from "@/app/auth/set-password/actions";
import {
  accessTokenSessionId,
  parseEmailLink,
  parseNewPassword,
  parseResetRequest,
} from "@/lib/auth-input";

const { createClient, redirect, verifiedSession, armed, arm, clear } = vi.hoisted(() => ({
  createClient: vi.fn(),
  redirect: vi.fn((path: string) => {
    throw new Error(`redirect:${path}`);
  }),
  verifiedSession: vi.fn(),
  armed: vi.fn(),
  arm: vi.fn(),
  clear: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: createClient }));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("@/lib/auth", () => ({ verifiedSession }));
vi.mock("@/lib/password-setup", () => ({
  armPasswordSetup: arm,
  passwordSetupArmed: armed,
  clearPasswordSetup: clear,
}));

const hash = "a".repeat(56);
const sessionId = "6f1b7c52-1111-4222-8333-444455556666";
const jwt = (claims: object) =>
  `e30.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.sig`;

function form(values: Partial<Record<string, string>>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(values))
    if (value !== undefined) data.set(name, value);
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  redirect.mockImplementation((path: string) => {
    throw new Error(`redirect:${path}`);
  });
});

describe("input parsing", () => {
  it("accepts only invitation and recovery links with a plain token", () => {
    expect(parseEmailLink("invite", hash)).toEqual({ type: "invite", tokenHash: hash });
    expect(parseEmailLink("recovery", hash)?.type).toBe("recovery");
    for (const type of ["signup", "magiclink", "email", "email_change", "", null])
      expect(parseEmailLink(type, hash)).toBeNull();
    for (const bad of ["", "short", "a".repeat(129), `${hash}/..`, `${hash}?x=1`, null])
      expect(parseEmailLink("recovery", bad)).toBeNull();
  });

  it("validates addresses and new passwords without rewriting them", () => {
    expect(parseResetRequest(form({ email: " a@example.com " }))).toEqual({
      email: "a@example.com",
    });
    expect(parseResetRequest(form({ email: "nope" }))).toHaveProperty("fields.email");
    const ok = parseNewPassword(
      form({ password: " pass word ", confirm: " pass word " }),
    );
    expect(ok).toEqual({ password: " pass word " });
    expect(
      parseNewPassword(form({ password: "short", confirm: "short" })),
    ).toHaveProperty("fields.password");
    expect(
      parseNewPassword(form({ password: "long enough 1", confirm: "different 22" })),
    ).toHaveProperty("fields.confirm");
    // 72 bytes is the most the Auth service hashes.
    expect(
      parseNewPassword(form({ password: "a".repeat(73), confirm: "a".repeat(73) })),
    ).toHaveProperty("fields.password");
    expect(
      parseNewPassword(form({ password: "é".repeat(37), confirm: "é".repeat(37) })),
    ).toHaveProperty("fields.password");
    expect(
      parseNewPassword(form({ password: "a".repeat(72), confirm: "a".repeat(72) })),
    ).toEqual({
      password: "a".repeat(72),
    });
  });

  it("reads the session id from a token and tolerates anything else", () => {
    expect(accessTokenSessionId(jwt({ session_id: sessionId }))).toBe(sessionId);
    for (const bad of [undefined, "", "x", jwt({}), jwt({ session_id: 7 }), "a.%%%.c"])
      expect(accessTokenSessionId(bad)).toBeNull();
  });
});

describe("password reset request", () => {
  const reset = (outcome: unknown) => {
    const resetPasswordForEmail = vi.fn().mockResolvedValue(outcome);
    createClient.mockResolvedValue({ auth: { resetPasswordForEmail } });
    return resetPasswordForEmail;
  };
  const known = form({ email: "known@example.com" });

  it("answers alike whether or not Auth accepts, refuses or rate-limits the address", async () => {
    const outcomes = [
      { data: {}, error: null },
      { data: {}, error: new AuthApiError("limited", 429, "over_email_send_rate_limit") },
      { data: {}, error: new AuthApiError("failed", 500, "unexpected_failure") },
      { data: {}, error: new AuthApiError("no user", 400, "user_not_found") },
    ];
    for (const outcome of outcomes) {
      reset(outcome);
      expect(await requestPasswordReset({}, known)).toEqual({ sent: true });
    }
  });

  it("sends no destination and reports only a failure to reach Auth", async () => {
    const call = reset({ data: {}, error: null });
    await requestPasswordReset(
      {},
      form({ email: "a@example.com", redirect_to: "https://evil.example" }),
    );
    expect(call).toHaveBeenCalledWith("a@example.com");
    for (const outcome of [
      { data: {}, error: new AuthRetryableFetchError("offline", 0) },
      { data: {}, error: new AuthRetryableFetchError("gateway", 503) },
    ]) {
      reset(outcome);
      expect(await requestPasswordReset({}, known)).toEqual({
        error: "Password reset is unavailable. Try again later.",
      });
    }
    createClient.mockRejectedValue(new Error("boom"));
    expect(await requestPasswordReset({}, known)).toHaveProperty("error");
    createClient.mockResolvedValue(null);
    expect(await requestPasswordReset({}, known)).toHaveProperty("error");
  });

  it("rejects a malformed address before contacting Auth", async () => {
    const call = reset({ data: {}, error: null });
    expect(await requestPasswordReset({}, form({ email: "nope" }))).toHaveProperty(
      "fields.email",
    );
    expect(call).not.toHaveBeenCalled();
  });
});

describe("emailed link verification", () => {
  const verify = (outcome: unknown) => {
    const verifyOtp = vi.fn().mockResolvedValue(outcome);
    createClient.mockResolvedValue({ auth: { verifyOtp } });
    return verifyOtp;
  };
  const link = form({ type: "invite", token_hash: hash });

  it("verifies once, arms the new session and sends the student to a fixed page", async () => {
    const verifyOtp = verify({
      data: { session: { access_token: jwt({ session_id: sessionId }) } },
      error: null,
    });
    await expect(confirmEmailLink({}, link)).rejects.toThrow(
      "redirect:/auth/set-password",
    );
    expect(verifyOtp).toHaveBeenCalledExactlyOnceWith({
      type: "invite",
      token_hash: hash,
    });
    expect(arm).toHaveBeenCalledExactlyOnceWith(sessionId);
  });

  it("never contacts Auth for a malformed or unsupported link", async () => {
    const verifyOtp = verify({ data: {}, error: null });
    for (const values of [
      { type: "signup", token_hash: hash },
      { type: "recovery", token_hash: "short" },
      { type: "recovery" },
    ])
      expect(await confirmEmailLink({}, form(values))).toHaveProperty("error");
    expect(verifyOtp).not.toHaveBeenCalled();
    expect(arm).not.toHaveBeenCalled();
  });

  it("refuses expired, used and unverifiable tokens without arming anything", async () => {
    verify({
      data: { session: null },
      error: new AuthApiError("expired", 403, "otp_expired"),
    });
    expect(await confirmEmailLink({}, link)).toEqual({
      error: "This link is invalid, expired or has already been used.",
    });
    // A session without an id cannot be tied to the password page.
    verify({ data: { session: { access_token: jwt({}) } }, error: null });
    expect(await confirmEmailLink({}, link)).toHaveProperty("error");
    verify({ data: { session: null }, error: new AuthRetryableFetchError("offline", 0) });
    expect(await confirmEmailLink({}, link)).toEqual({
      error: "Verification is unavailable. Try again later.",
    });
    expect(arm).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });
});

describe("setting a password", () => {
  const password = form({ password: "a new password", confirm: "a new password" });
  const client = (updateOutcome: unknown = { data: {}, error: null }) => {
    const updateUser = vi.fn().mockResolvedValue(updateOutcome);
    const signOut = vi.fn().mockResolvedValue({ error: null });
    createClient.mockResolvedValue({ auth: { updateUser, signOut } });
    return { updateUser, signOut };
  };

  it("changes nothing without a verified session", async () => {
    const { updateUser } = client();
    verifiedSession.mockResolvedValue(null);
    await expect(setPassword({}, password)).rejects.toThrow("redirect:/login");
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("changes nothing from a session an emailed link did not verify", async () => {
    const { updateUser } = client();
    verifiedSession.mockResolvedValue({ userId: "u", sessionId, email: "a@example.com" });
    armed.mockResolvedValue(false);
    expect(await setPassword({}, password)).toHaveProperty("error");
    verifiedSession.mockResolvedValue({ userId: "u", sessionId: null, email: null });
    expect(await setPassword({}, password)).toHaveProperty("error");
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("checks the session's marker against its own id", async () => {
    client();
    verifiedSession.mockResolvedValue({ userId: "u", sessionId, email: null });
    armed.mockResolvedValue(false);
    await setPassword({}, password);
    expect(armed).toHaveBeenCalledWith(sessionId);
  });

  it("validates before contacting Auth", async () => {
    const { updateUser } = client();
    verifiedSession.mockResolvedValue({ userId: "u", sessionId, email: null });
    armed.mockResolvedValue(true);
    expect(
      await setPassword({}, form({ password: "a new password", confirm: "other one" })),
    ).toHaveProperty("fields.confirm");
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("sets only the password, signs out other sessions and ends setup", async () => {
    const { updateUser, signOut } = client();
    verifiedSession.mockResolvedValue({ userId: "u", sessionId, email: null });
    armed.mockResolvedValue(true);
    await expect(
      setPassword(
        {},
        form({
          password: "a new password",
          confirm: "a new password",
          email: "someone-else@example.com",
          user_id: "another",
        }),
      ),
    ).rejects.toThrow("redirect:/auth/set-password?updated=1");
    expect(updateUser).toHaveBeenCalledExactlyOnceWith({ password: "a new password" });
    expect(signOut).toHaveBeenCalledWith({ scope: "others" });
    expect(clear).toHaveBeenCalledOnce();
  });

  it("reports Auth refusals without ending setup", async () => {
    verifiedSession.mockResolvedValue({ userId: "u", sessionId, email: null });
    armed.mockResolvedValue(true);
    client({ data: {}, error: new AuthApiError("same", 422, "same_password") });
    expect(await setPassword({}, password)).toHaveProperty("fields.password");
    client({ data: {}, error: new AuthApiError("weak", 422, "weak_password") });
    expect(await setPassword({}, password)).toHaveProperty("fields.password");
    client({ data: {}, error: new AuthApiError("down", 500, "unexpected_failure") });
    expect(await setPassword({}, password)).toHaveProperty("error");
    expect(clear).not.toHaveBeenCalled();
  });
});
