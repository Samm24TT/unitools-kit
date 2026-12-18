import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseLogin } from "@/lib/auth-input";
import { signIn } from "@/app/login/actions";
import { signOut } from "@/app/dashboard/actions";
import { verifiedSession, verifiedUserId } from "@/lib/auth";

const { createClient, redirect } = vi.hoisted(() => ({
  createClient: vi.fn(),
  redirect: vi.fn((path: string) => {
    throw new Error(path);
  }),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: createClient }));
vi.mock("next/navigation", () => ({ redirect }));

function form(email = "fictional@example.com", password = " test password ") {
  const values = new FormData();
  values.set("email", email);
  values.set("password", password);
  values.set("next", "https://example.com");
  return values;
}
beforeEach(() => vi.clearAllMocks());

describe("server authentication", () => {
  it("validates input without rewriting passwords", () => {
    expect(parseLogin(form(" invalid ", ""))).toHaveProperty("fields.password");
    expect(parseLogin(form(" fictional@example.com "))).toEqual({
      credentials: { email: "fictional@example.com", password: " test password " },
    });
  });

  it("redirects successful login only to the fixed dashboard destination", async () => {
    const signInWithPassword = vi
      .fn()
      .mockResolvedValue({ data: { session: {} }, error: null });
    createClient.mockResolvedValue({ auth: { signInWithPassword } });
    await expect(signIn({}, form())).rejects.toThrow("/dashboard");
    expect(signInWithPassword).toHaveBeenCalledWith({
      email: "fictional@example.com",
      password: " test password ",
    });
    expect(redirect).toHaveBeenCalledWith("/dashboard");
  });

  it("returns a generic error when the provider rejects credentials", async () => {
    createClient.mockResolvedValue({
      auth: {
        signInWithPassword: vi.fn().mockResolvedValue({
          data: { session: null },
          error: new Error("Account missing"),
        }),
      },
    });
    const result = await signIn({}, form());
    expect(result.error).toBe(
      "Sign-in failed. Check your email and password and try again.",
    );
    expect(redirect).not.toHaveBeenCalled();
  });

  it("fails closed when configuration is absent or claims are invalid", async () => {
    createClient.mockResolvedValue(null);
    await expect(signIn({}, form())).resolves.toEqual({
      error: "Sign-in is unavailable. Try again later.",
    });
    expect(await verifiedUserId()).toBeNull();
    createClient.mockResolvedValue({
      auth: {
        getClaims: vi.fn().mockResolvedValue({ data: null, error: new Error("expired") }),
      },
    });
    expect(await verifiedUserId()).toBeNull();
  });

  it("signs out locally and redirects only on success", async () => {
    const logout = vi.fn().mockResolvedValue({ error: null });
    createClient.mockResolvedValue({ auth: { signOut: logout } });
    await expect(signOut()).rejects.toThrow("/login");
    expect(logout).toHaveBeenCalledWith({ scope: "local" });
    logout.mockResolvedValue({ error: new Error("provider unavailable") });
    await expect(signOut()).rejects.toThrow("/dashboard?signout=failed");
  });

  it("reads when an emailed link signed the session in from the signed claims", async () => {
    const claims = (amr: unknown) => ({
      data: { claims: { sub: "u1", email: "a@example.com", amr } },
      error: null,
    });
    const session = (amr: unknown) => {
      createClient.mockResolvedValue({
        auth: { getClaims: vi.fn().mockResolvedValue(claims(amr)) },
      });
      return verifiedSession();
    };
    expect(await session([{ method: "password", timestamp: 100 }])).toEqual({
      userId: "u1",
      email: "a@example.com",
      linkVerifiedAt: null,
    });
    const linked = await session([
      { method: "recovery", timestamp: 100 },
      { method: "token_refresh", timestamp: 900 },
      { method: "invite", timestamp: 300 },
    ]);
    expect(linked?.linkVerifiedAt).toBe(300);
    for (const odd of [undefined, "recovery", [null, 7, { method: "recovery" }]])
      expect((await session(odd))?.linkVerifiedAt).toBeNull();
    expect(
      (await session([{ method: "recovery", timestamp: "100" }]))?.linkVerifiedAt,
    ).toBeNull();
  });

  it("gives no session without verified claims", async () => {
    createClient.mockResolvedValue(null);
    expect(await verifiedSession()).toBeNull();
    createClient.mockResolvedValue({
      auth: {
        getClaims: vi.fn().mockResolvedValue({ data: null, error: new Error("x") }),
      },
    });
    expect(await verifiedSession()).toBeNull();
  });
});
