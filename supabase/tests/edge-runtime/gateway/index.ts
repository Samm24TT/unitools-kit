// Test-only stand-in for the Supabase API gateway, used by
// supabase/tests/run-sender-runtime.mjs. Like the hosted gateway, it serves
// the Data API under /rest/v1/ by forwarding to PostgREST, unchanged
// otherwise. Everything else is not found.

export {};

declare const Deno: {
  serve(handler: (request: Request) => Response | Promise<Response>): unknown;
};

Deno.serve(async (request) => {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/rest/v1/")) return new Response(null, { status: 404 });
  const target = new URL(
    url.pathname.slice("/rest/v1".length) + url.search,
    "http://rest:3000",
  );
  return fetch(target, {
    method: request.method,
    headers: request.headers,
    body: request.method === "GET" ? undefined : await request.arrayBuffer(),
    redirect: "manual",
  });
});
