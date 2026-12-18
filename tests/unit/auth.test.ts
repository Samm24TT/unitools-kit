import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseLogin } from "@/lib/auth-input";
import { signIn } from "@/app/login/actions";
import { signOut } from "@/app/dashboard/actions";
import { verifiedUserId } from "@/lib/auth";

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
});
