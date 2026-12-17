// send-report-emails: the weekly report email sender (Supabase Edge Function).
//
// Invoked by the proposed Supabase Cron dispatcher through pg_net with a
// single-use run token. Dry run is the default; see the handler for the
// configuration and request contract. All logic lives in runtime-neutral
// modules under src/lib so the application, Vitest and this runtime share it.
import { handleSenderRequest } from "../../../src/lib/email-sender/handler.ts";

// The Supabase Edge runtime provides Deno; this declares only what is used,
// so the application's TypeScript check covers this file too.
declare const Deno: {
  env: { toObject(): Record<string, string> };
  serve(handler: (request: Request) => Response | Promise<Response>): unknown;
};

Deno.serve((request) => handleSenderRequest(request, Deno.env.toObject()));
