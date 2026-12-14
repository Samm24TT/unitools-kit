"use server";
import { redirect } from "next/navigation";
import { parseLogin, type LoginState } from "@/lib/auth-input";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function signIn(_state: LoginState, form: FormData): Promise<LoginState> {
  const parsed = parseLogin(form);
  if (!parsed.credentials) return { fields: parsed.fields };
  try {
    const client = await createServerSupabaseClient({ writable: true });
    if (!client) return { error: "Sign-in is unavailable. Try again later." };
    const { data, error } = await client.auth.signInWithPassword(parsed.credentials);
    if (error || !data.session)
      return { error: "Sign-in failed. Check your email and password and try again." };
  } catch {
    return { error: "Sign-in is unavailable. Try again later." };
  }
  redirect("/dashboard");
}
