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

/** The verified identity and the id of the session it came from. */
export async function verifiedSession() {
  try {
    const client = await createServerSupabaseClient();
    if (!client) return null;
    const { data, error } = await client.auth.getClaims();
    const claims = data?.claims;
    if (error || typeof claims?.sub !== "string" || !claims.sub) return null;
    const sessionId = (claims as { session_id?: unknown }).session_id;
    return {
      userId: claims.sub,
      sessionId: typeof sessionId === "string" && sessionId ? sessionId : null,
      email: typeof claims.email === "string" ? claims.email : null,
    };
  } catch {
    return null;
  }
}
