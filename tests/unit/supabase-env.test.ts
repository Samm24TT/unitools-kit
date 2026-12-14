import { describe, expect, it } from "vitest";
import { getSupabaseConfig } from "@/lib/supabase/env";

const publishableKey = "sb_publishable_fictionalTestKey12345";

describe("Supabase configuration", () => {
  it("allows an unconfigured app", () => {
    expect(getSupabaseConfig({})).toBeNull();
    expect(
      getSupabaseConfig({
        NEXT_PUBLIC_SUPABASE_URL: " ",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "",
      }),
    ).toBeNull();
  });

  it.each([
    { NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321" },
    { NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: publishableKey },
  ])("rejects partial configuration", (env) => {
    expect(() => getSupabaseConfig(env)).toThrow("requires both");
  });

  it.each([
    "https://fictional.supabase.co",
    "http://localhost:54321",
    "http://127.0.0.1:54321",
    "http://[::1]:54321",
  ])("accepts %s as an API origin", (url) => {
    expect(
      getSupabaseConfig({
        NEXT_PUBLIC_SUPABASE_URL: url,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: publishableKey,
      }),
    ).toEqual({ url, publishableKey });
  });

  it.each([
    "invalid-url",
    "https:fictional.supabase.co",
    "http://fictional.supabase.co",
    "ftp://127.0.0.1",
    "https://name:sample-password@fictional.supabase.co",
    "https://fictional.supabase.co/rest/v1",
    "https://fictional.supabase.co/?token=fictional",
    "https://fictional.supabase.co/#fragment",
  ])("rejects invalid API origin %s with a value-free error", (url) => {
    expect(() =>
      getSupabaseConfig({
        NEXT_PUBLIC_SUPABASE_URL: url,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: publishableKey,
      }),
    ).toThrowError(
      /^NEXT_PUBLIC_SUPABASE_URL must be an HTTPS origin or a loopback HTTP origin\.$/,
    );
  });

  it.each([
    "invalid",
    "sb_publishable_short",
    "sb_secret_fictionalAdminKey12345",
    "legacy.jwt.key",
  ])("rejects a non-publishable key with a value-free error", (key) => {
    expect(() =>
      getSupabaseConfig({
        NEXT_PUBLIC_SUPABASE_URL: "https://fictional.supabase.co",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key,
      }),
    ).toThrowError(
      /^NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY must be a Supabase publishable key\.$/,
    );
  });
});
