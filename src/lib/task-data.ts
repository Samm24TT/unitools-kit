import "server-only";
import { createServerSupabaseClient } from "./supabase/server";
import type { Task } from "./tasks";

export async function taskClient(writable = false) {
  const client = await createServerSupabaseClient({ writable });
  if (!client) return null;
  const { data, error } = await client.auth.getClaims();
  return !error && data?.claims.sub ? { client, owner: data.claims.sub } : null;
}

export async function taskTimezone(
  session: NonNullable<Awaited<ReturnType<typeof taskClient>>>,
) {
  const { data, error } = await session.client
    .from("profiles")
    .select("timezone")
    .eq("user_id", session.owner)
    .single();
  if (error || !data) throw new Error("Workspace unavailable");
  return data.timezone;
}

export async function loadTaskData(includeSubjects = false) {
  const session = await taskClient();
  if (!session) throw new Error("Workspace unavailable");
  const timezone = await taskTimezone(session);
  const tasks: Task[] = [];
  for (;;) {
    let query = session.client
      .from("tasks")
      .select("*")
      .eq("owner_id", session.owner)
      .is("deleted_at", null)
      .order("id")
      .limit(100);
    const last = tasks.at(-1);
    if (last) query = query.gt("id", last.id);
    const { data, error } = await query;
    if (error || !data) throw new Error("Tasks unavailable");
    tasks.push(...data);
    if (data.length < 100) break;
  }
  const subjects: { id: string; name: string }[] = [];
  if (includeSubjects) {
    for (;;) {
      let query = session.client
        .from("subjects")
        .select("id,name")
        .eq("owner_id", session.owner)
        .order("id")
        .limit(100);
      const last = subjects.at(-1);
      if (last) query = query.gt("id", last.id);
      const { data, error } = await query;
      if (error || !data) throw new Error("Subjects unavailable");
      subjects.push(...data);
      if (data.length < 100) break;
    }
    subjects.sort((a, b) => a.name.localeCompare(b.name));
  }
  return { tasks, timezone, subjects };
}
