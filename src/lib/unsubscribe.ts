import "server-only";
import { createClient } from "@supabase/supabase-js";
import { isUnsubscribeToken } from "./email-sender/unsubscribe";
import type { Database } from "./supabase/database.types";
import { getSupabaseConfig } from "./supabase/env";

export type UnsubscribeResult = "done" | "invalid" | "unavailable";

/**
 * Calls unsubscribe_report_emails with the publishable key and no session.
 * Only POST handlers may call this: a GET must never change preferences.
 *
 * The database turns weekly emails off for the token's owner and returns
 * nothing, so "done" means the request was processed, not that the token
 * matched an account. The token is never logged or stored by the app.
 */
export async function unsubscribeWithToken(token: unknown): Promise<UnsubscribeResult> {
  if (!isUnsubscribeToken(token)) return "invalid";
  let config;
  try {
    config = getSupabaseConfig(process.env);
  } catch {
    return "unavailable";
  }
  if (!config) return "unavailable";
  const client = createClient<Database>(config.url, config.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  try {
    const { error } = await client.rpc("unsubscribe_report_emails", { token });
    return error ? "unavailable" : "done";
  } catch {
    return "unavailable";
  }
}
