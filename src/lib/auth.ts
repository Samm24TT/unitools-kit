import "server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function verifiedUserId() {
  try {
    const client = await createServerSupabaseClient();
    if (!client) return null;
    const { data, error } = await client.auth.getClaims();
    return !error && typeof data?.claims.sub === "string" && data.claims.sub
      ? data.claims.sub
      : null;
  } catch {
    return null;
  }
}
