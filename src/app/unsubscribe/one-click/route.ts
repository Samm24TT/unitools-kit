import { unsubscribeWithToken } from "@/lib/unsubscribe";

/**
 * RFC 8058 one-click unsubscribe, named in each email's List-Unsubscribe
 * header. Mail clients POST "List-Unsubscribe=One-Click" here; the token is in
 * the query string because the header URL must carry it. Only POST changes
 * the preference. The response never says whether the token matched.
 */

export const dynamic = "force-dynamic";

const headers = {
  "Cache-Control": "no-store",
  "Content-Type": "text/plain; charset=utf-8",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex",
};

export async function POST(request: Request) {
  const token = new URL(request.url).searchParams.get("token");
  const result = await unsubscribeWithToken(token);
  if (result === "invalid")
    return new Response("Invalid unsubscribe link.\n", { status: 400, headers });
  if (result === "unavailable")
    return new Response("Unsubscribe is temporarily unavailable.\n", {
      status: 503,
      headers,
    });
  return new Response("Unsubscribe request processed.\n", { status: 200, headers });
}

export function GET() {
  return new Response("Use POST to unsubscribe.\n", {
    status: 405,
    headers: { ...headers, Allow: "POST" },
  });
}
