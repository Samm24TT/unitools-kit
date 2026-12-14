"use server";
import { redirect } from "next/navigation";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function signOut() {
  let failed = false;
  try {
    const client = await createServerSupabaseClient({ writable: true });
    if (client) {
      const { error } = await client.auth.signOut({ scope: "local" });
      failed = !!error;
    }
  } catch {
    failed = true;
  }
  redirect(failed ? "/dashboard?signout=failed" : "/login");
}
