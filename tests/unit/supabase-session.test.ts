import type { CookieOptions, SetAllCookies } from "@supabase/ssr";
import { AuthApiError } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { refreshSupabaseSession } from "@/lib/supabase/session";

type CookieAdapter = {
  getAll: () => { name: string; value: string }[];
  setAll: SetAllCookies;
};

const { createServerClient, getClaims } = vi.hoisted(() => ({
  createServerClient: vi.fn(),
  getClaims: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@supabase/ssr", () => ({ createServerClient }));

function sessionRequest() {
  return new NextRequest("http://localhost:3000/workspace", {
    headers: { cookie: "fictional-session=old-token" },
  });
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv(
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    "sb_publishable_fictionalTestKey12345",
  );
  createServerClient.mockImplementation(() => ({ auth: { getClaims } }));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

describe("Supabase session refresh", () => {
  it("passes through an unconfigured app without creating a client", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", undefined);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", undefined);

    const { response, status } = await refreshSupabaseSession(sessionRequest());

    expect(status).toBe("unconfigured");
    expect(response.cookies.getAll()).toEqual([]);
    expect(createServerClient).not.toHaveBeenCalled();
  });

  it("propagates refreshed cookies and cache headers to the final response", async () => {
    const options: CookieOptions = { path: "/", httpOnly: true, sameSite: "lax" };
    createServerClient.mockImplementation(
      (_url: string, _key: string, { cookies }: { cookies: CookieAdapter }) => ({
        auth: {
          getClaims: async () => {
            expect(cookies.getAll()).toEqual([
              { name: "fictional-session", value: "old-token" },
            ]);
            cookies.setAll([{ name: "fictional-session", value: "new-token", options }], {
              "Cache-Control": "private, no-store",
              Expires: "0",
              Pragma: "no-cache",
            });
            cookies.setAll([{ name: "another-cookie", value: "fictional", options }], {});
            return { data: { claims: { sub: "fictional-user" } }, error: null };
          },
        },
      }),
    );

    const request = sessionRequest();
    const { response, status } = await refreshSupabaseSession(request);

    expect(status).toBe("verified");
    expect(request.cookies.get("fictional-session")?.value).toBe("new-token");
    expect(response.headers.get("x-middleware-request-cookie")).toContain(
      "fictional-session=new-token",
    );
    expect(response.cookies.get("fictional-session")).toMatchObject({
      value: "new-token",
      ...options,
    });
    expect(response.cookies.get("another-cookie")?.value).toBe("fictional");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("expires")).toBe("0");
    expect(response.headers.get("pragma")).toBe("no-cache");
  });

  it.each([
    [
      "a rate limit, which keeps the browser's session",
      429,
      "over_request_rate_limit",
      0,
    ],
    ["a refused session, which ends it", 400, "refresh_token_not_found", 1],
    ["a banned account, which ends it", 403, "user_banned", 1],
  ])("counts as signed out after %s", async (_name, httpStatus, code, cleared) => {
    createServerClient.mockImplementation(
      (_url: string, _key: string, { cookies }: { cookies: CookieAdapter }) => ({
        auth: {
          getClaims: async () => {
            const options = { maxAge: 0, path: "/" };
            cookies.setAll([{ name: "fictional-session", value: "", options }], {});
            return { data: null, error: new AuthApiError("Refused", httpStatus, code) };
          },
        },
      }),
    );

    const request = sessionRequest();
    const { response, status } = await refreshSupabaseSession(request);

    expect(status).toBe("unverified");
    // The pages behind this request never see the session, whatever the reason.
    expect(request.cookies.get("fictional-session")?.value).toBe("");
    expect(response.cookies.getAll()).toHaveLength(cleared);
  });

  it("preserves the expired cookie when Supabase rejects refresh", async () => {
    createServerClient.mockImplementation(
      (_url: string, _key: string, { cookies }: { cookies: CookieAdapter }) => ({
        auth: {
          getClaims: async () => {
            cookies.setAll(
              [
                {
                  name: "fictional-session",
                  value: "",
                  options: { maxAge: 0, path: "/" },
                },
              ],
              {},
            );
            return { data: null, error: new Error("Fictional invalid refresh token") };
          },
        },
      }),
    );

    const { response, status } = await refreshSupabaseSession(sessionRequest());

    expect(status).toBe("unverified");
    expect(response.cookies.get("fictional-session")).toMatchObject({
      value: "",
      maxAge: 0,
    });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("returns an unverified, uncacheable response when the Auth request throws", async () => {
    getClaims.mockRejectedValue(new Error("Fictional network failure"));

    const { response, status } = await refreshSupabaseSession(sessionRequest());

    expect(getClaims).toHaveBeenCalledOnce();
    expect(status).toBe("unverified");
    expect(response.cookies.getAll()).toEqual([]);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
});
