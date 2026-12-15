import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import type { Database } from "./database.types";
import { getSupabaseConfig } from "./env";

export async function createServerSupabaseClient({ writable = false } = {}) {
  const config = getSupabaseConfig(process.env);
  if (!config) return null;

  const cookieStore = await cookies();
  return createServerClient<Database>(config.url, config.publishableKey, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch (error) {
          if (writable) throw error;
          // Server Components cannot write cookies. The session helper owns refresh on matched routes.
        }
      },
    },
  });
}
