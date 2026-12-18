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

/**
 * The verified identity, plus when an emailed invitation or recovery link
 * signed this session in, from the signed `amr` claim. Null when the session
 * came from anything else.
 */
export async function verifiedSession() {
  try {
    const client = await createServerSupabaseClient();
    if (!client) return null;
    const { data, error } = await client.auth.getClaims();
    const claims = data?.claims;
    if (error || typeof claims?.sub !== "string" || !claims.sub) return null;
    const amr: unknown = (claims as { amr?: unknown }).amr;
    const instants = (Array.isArray(amr) ? amr : [])
      .filter(
        (entry): entry is { method: string; timestamp: number } =>
          typeof entry === "object" &&
          entry !== null &&
          ["recovery", "invite"].includes(
            (entry as { method?: unknown }).method as string,
          ) &&
          Number.isFinite((entry as { timestamp?: unknown }).timestamp),
      )
      .map((entry) => entry.timestamp);
    return {
      userId: claims.sub,
      email: typeof claims.email === "string" ? claims.email : null,
      linkVerifiedAt: instants.length ? Math.max(...instants) : null,
    };
  } catch {
    return null;
  }
}
