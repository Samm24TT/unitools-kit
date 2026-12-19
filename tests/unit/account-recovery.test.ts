import { readFileSync } from "node:fs";
import { AuthApiError, AuthRetryableFetchError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { requestPasswordReset } from "@/app/forgot-password/actions";
import { savePasswordFromLink } from "@/app/auth/confirm/actions";
import {
  parseEmailLink,
  parseNewPassword,
  parseResetRequest,
  tokenFromFragment,
} from "@/lib/auth-input";

const { createClient, redirect } = vi.hoisted(() => ({
  createClient: vi.fn(),
  redirect: vi.fn((path: string) => {
    throw new Error(`redirect:${path}`);
  }),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: createClient }));
vi.mock("next/navigation", () => ({ redirect }));

const hash = "a".repeat(56);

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

describe("saving a password from an emailed link", () => {
  const link = { type: "recovery", token_hash: hash };
  const password = { password: "a new password", confirm: "a new password" };
  const submit = { ...link, ...password };
  const refusal = (code: string, status = 422) =>
    new AuthApiError("refused", status, code);
  const client = (
    outcomes: {
      verify?: unknown;
      update?: unknown;
      signOut?: unknown;
    } = {},
  ) => {
    const verifyOtp = vi.fn().mockResolvedValue(
      outcomes.verify ?? {
        data: { session: { access_token: "t" }, user: { email: "a@example.com" } },
        error: null,
      },
    );
    const updateUser = vi
      .fn()
      .mockResolvedValue(outcomes.update ?? { data: {}, error: null });
    const signOut = vi.fn().mockResolvedValue(outcomes.signOut ?? { error: null });
    // An existing session, even a fresh one-time-password one, must change nothing.
    const getClaims = vi.fn().mockResolvedValue({
      data: { claims: { sub: "u", amr: [{ method: "otp", timestamp: 4_000_000_000 }] } },
      error: null,
    });
    createClient.mockResolvedValue({
      auth: { verifyOtp, updateUser, signOut, getClaims },
    });
    return { verifyOtp, updateUser, signOut, getClaims };
  };

  it("verifies the link and saves the password in one request", async () => {
    const { verifyOtp, updateUser, signOut } = client();
    expect(await savePasswordFromLink({}, form(submit))).toEqual({
      saved: { email: "a@example.com", othersEnded: true },
    });
    expect(verifyOtp).toHaveBeenCalledExactlyOnceWith({
      type: "recovery",
      token_hash: hash,
    });
    expect(updateUser).toHaveBeenCalledExactlyOnceWith({ password: "a new password" });
    expect(signOut).toHaveBeenCalledExactlyOnceWith({ scope: "others" });
    // The password is saved only after the link is verified.
    expect(verifyOtp.mock.invocationCallOrder[0]).toBeLessThan(
      updateUser.mock.invocationCallOrder[0],
    );
    expect(redirect).not.toHaveBeenCalled();
  });

  it("saves for the link's account, whatever the form claims", async () => {
    const { updateUser } = client();
    await savePasswordFromLink(
      {},
      form({ ...submit, email: "someone-else@example.com", user_id: "another" }),
    );
    expect(updateUser).toHaveBeenCalledExactlyOnceWith({ password: "a new password" });
  });

  it("never lets an existing session stand in for a verified link", async () => {
    // A recent one-time-password session exists, as a magic link would make.
    for (const outcome of [
      { data: { session: null }, error: refusal("otp_expired", 403) },
      { data: { session: null }, error: null },
    ]) {
      const { updateUser, getClaims } = client({ verify: outcome });
      expect(await savePasswordFromLink({}, form(submit))).toEqual({
        error: "This link is invalid, expired or has already been used.",
      });
      expect(updateUser).not.toHaveBeenCalled();
      expect(getClaims).not.toHaveBeenCalled();
    }
  });

  it("never contacts Auth for a malformed or unsupported link", async () => {
    const { verifyOtp, updateUser } = client();
    for (const values of [
      { ...password, type: "signup", token_hash: hash },
      { ...password, type: "recovery", token_hash: "short" },
      { ...password, type: "recovery" },
      password,
    ])
      expect(await savePasswordFromLink({}, form(values))).toHaveProperty("error");
    expect(verifyOtp).not.toHaveBeenCalled();
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("checks the password before the link, so a rejected form keeps the link", async () => {
    const { verifyOtp, updateUser } = client();
    expect(
      await savePasswordFromLink(
        {},
        form({ ...link, password: "short", confirm: "short" }),
      ),
    ).toHaveProperty("fields.password");
    expect(
      await savePasswordFromLink(
        {},
        form({ ...link, password: "a new password", confirm: "another one" }),
      ),
    ).toHaveProperty("fields.confirm");
    expect(verifyOtp).not.toHaveBeenCalled();
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("reports only a failure to reach Auth differently from a bad link", async () => {
    for (const verify of [
      { data: { session: null }, error: new AuthRetryableFetchError("offline", 0) },
      { data: { session: null }, error: new AuthRetryableFetchError("gateway", 503) },
    ]) {
      const { updateUser } = client({ verify });
      expect(await savePasswordFromLink({}, form(submit))).toEqual({
        error: "Your password could not be saved. Try again later.",
      });
      expect(updateUser).not.toHaveBeenCalled();
    }
    createClient.mockRejectedValue(new Error("boom"));
    expect(await savePasswordFromLink({}, form(submit))).toHaveProperty("error");
    createClient.mockResolvedValue(null);
    expect(await savePasswordFromLink({}, form(submit))).toHaveProperty("error");
  });

  it("says the link is used, and leaves no session, when Auth refuses the password", async () => {
    for (const [update, field] of [
      [{ data: {}, error: refusal("same_password") }, "fields.password"],
      [{ data: {}, error: refusal("weak_password") }, "fields.password"],
      [{ data: {}, error: refusal("unexpected_failure", 500) }, "error"],
    ] as const) {
      const { signOut } = client({ update });
      const state = await savePasswordFromLink({}, form(submit));
      expect(state).toHaveProperty(field);
      expect(state.error).toContain("this link has now been used");
      expect(state.saved).toBeUndefined();
      expect(signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
    }
  });

  it("is honest when other sessions could not be signed out", async () => {
    client({ signOut: { error: new AuthRetryableFetchError("offline", 0) } });
    expect((await savePasswordFromLink({}, form(submit))).saved).toEqual({
      email: "a@example.com",
      othersEnded: false,
    });
  });
});

describe("emailed link tokens", () => {
  it("are read only from the fragment", () => {
    expect(tokenFromFragment(`#token_hash=${hash}`)).toBe(hash);
    for (const fragment of ["", "#", "#other=1", `#${hash}`])
      expect(tokenFromFragment(fragment)).toBeNull();
  });

  it("stay in the fragment of every documented email template", () => {
    const guide = readFileSync("docs/AUTH_SETUP.md", "utf8");
    const links = guide.match(/href="[^"]*\.TokenHash[^"]*"/g);
    expect(links).toEqual(
      ["invite", "recovery"].map(
        (type) =>
          `href="{{ .SiteURL }}/auth/confirm?type=${type}#token_hash={{ .TokenHash }}"`,
      ),
    );
  });
});
