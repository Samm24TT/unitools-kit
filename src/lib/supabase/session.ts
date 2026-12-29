import "server-only";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";
import type { Database } from "./database.types";
import { getSupabaseConfig } from "./env";
import { authRateLimited } from "./errors";

type SessionStatus = "unconfigured" | "verified" | "unverified";

export async function refreshSupabaseSession(
  request: NextRequest,
): Promise<{ response: NextResponse; status: SessionStatus }> {
  const config = getSupabaseConfig(process.env);
  if (!config)
    return { response: NextResponse.next({ request }), status: "unconfigured" };

  const responseCookies: { name: string; value: string; options: CookieOptions }[] = [];
  const responseHeaders = new Headers();
  const supabase = createServerClient<Database>(config.url, config.publishableKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet, headers) {
        for (const cookie of cookiesToSet) {
          request.cookies.set(cookie.name, cookie.value);
          responseCookies.push(cookie);
        }
        for (const [name, value] of Object.entries(headers)) {
          responseHeaders.set(name, value);
        }
      },
    },
  });

  let status: SessionStatus = "unverified";
  let limited = false;
  try {
    const { data, error } = await supabase.auth.getClaims();
    if (!error && data?.claims.sub) status = "verified";
    limited = authRateLimited(error);
  } catch {
    // A failed refresh gives the caller no verified identity.
  }

  const response = NextResponse.next({ request });
  // The library drops the session on any refusal. A rate limit says nothing about
  // the session, so the browser keeps its cookie for a later try. This request
  // still counts as signed out: the cookie is already gone from what it forwards.
  if (!limited)
    for (const { name, value, options } of responseCookies) {
      response.cookies.set(name, value, options);
    }
  responseHeaders.forEach((value, name) => response.headers.set(name, value));
  if (!response.headers.has("cache-control")) {
    response.headers.set("cache-control", "private, no-store");
  }
  return { response, status };
}
