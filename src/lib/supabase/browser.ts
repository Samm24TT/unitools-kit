import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "./database.types";
import { getSupabaseConfig } from "./env";

export function createBrowserSupabaseClient() {
  const config = getSupabaseConfig();
  if (!config) return null;

  return createBrowserClient<Database>(config.url, config.publishableKey);
}
