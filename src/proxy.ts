import { type NextRequest, NextResponse } from "next/server";
import { refreshSupabaseSession } from "@/lib/supabase/session";

export async function proxy(request: NextRequest) {
  let response: NextResponse;
  try {
    ({ response } = await refreshSupabaseSession(request));
  } catch {
    response = NextResponse.next({ request });
  }
  response.headers.set("cache-control", "private, no-store");
  return response;
}

export const config = {
  matcher: [
    "/login",
    "/forgot-password",
    "/auth/:path*",
    "/dashboard/:path*",
    "/tasks/:path*",
    "/subjects/:path*",
    "/planner/:path*",
    "/reports/:path*",
    "/settings/:path*",
  ],
};
