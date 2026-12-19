import "server-only";
import { createServerSupabaseClient } from "./supabase/server";
import {
  maxEventDuration,
  plannerWeek,
  weekDays,
  type PlannerDeadline,
  type PlannerEvent,
} from "./planner";
import type { Task } from "./tasks";

type Session = NonNullable<Awaited<ReturnType<typeof taskClient>>>;

export async function taskClient(writable = false) {
  const client = await createServerSupabaseClient({ writable });
  if (!client) return null;
  const { data, error } = await client.auth.getClaims();
  return !error && data?.claims.sub ? { client, owner: data.claims.sub } : null;
}

export async function taskTimezone(session: Session) {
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
  const subjects = includeSubjects ? await loadSubjects(session) : [];
  return { tasks, timezone, subjects };
}

async function loadSubjects(session: Session) {
  const subjects: { id: string; name: string }[] = [];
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
  return subjects.sort((a, b) => a.name.localeCompare(b.name));
}

/** Counts the verified owner's planner events per subject id. */
export async function loadSubjectEventCounts() {
  const session = await taskClient();
  if (!session) throw new Error("Planner unavailable");
  const counts: Record<string, number> = {};
  let last: string | undefined;
  for (;;) {
    let query = session.client
      .from("planner_events")
      .select("id,subject_id")
      .eq("owner_id", session.owner)
      .not("subject_id", "is", null)
      .order("id")
      .limit(100);
    if (last) query = query.gt("id", last);
    const { data, error } = await query;
    if (error || !data) throw new Error("Planner events unavailable");
    for (const { subject_id } of data)
      if (subject_id) counts[subject_id] = (counts[subject_id] ?? 0) + 1;
    last = data.at(-1)?.id;
    if (data.length < 100) return counts;
  }
}

/** Whether the verified owner has any planner event. */
export async function hasPlannerEvent() {
  const session = await taskClient();
  if (!session) throw new Error("Planner unavailable");
  const { data, error } = await session.client
    .from("planner_events")
    .select("id")
    .eq("owner_id", session.owner)
    .limit(1);
  if (error || !data) throw new Error("Planner events unavailable");
  return data.length > 0;
}

/**
 * Loads one local week for the verified owner: events overlapping the week and
 * live task deadlines inside it, read from tasks rather than copied.
 */
export async function loadPlannerData(requestedWeek: string | undefined) {
  const session = await taskClient();
  if (!session) throw new Error("Planner unavailable");
  const timezone = await taskTimezone(session);
  const week = plannerWeek(requestedWeek, timezone);
  const days = weekDays(week.monday, timezone);
  const weekStart = new Date(days[0].start).toISOString();
  const weekEnd = new Date(days[6].end).toISOString();
  // Events last at most 168 hours, so this bounded range finds every overlap.
  const earliestStart = new Date(days[0].start - maxEventDuration).toISOString();
  const events: PlannerEvent[] = [];
  for (;;) {
    let query = session.client
      .from("planner_events")
      .select("id,kind,title,description,subject_id,starts_at,ends_at,revision")
      .eq("owner_id", session.owner)
      .gte("starts_at", earliestStart)
      .lt("starts_at", weekEnd)
      .gt("ends_at", weekStart)
      .order("id")
      .limit(100);
    const last = events.at(-1);
    if (last) query = query.gt("id", last.id);
    const { data, error } = await query;
    if (error || !data) throw new Error("Planner events unavailable");
    events.push(...data);
    if (data.length < 100) break;
  }
  const deadlines: PlannerDeadline[] = [];
  for (;;) {
    let query = session.client
      .from("tasks")
      .select("id,title,status,due_at,subject_id")
      .eq("owner_id", session.owner)
      .is("deleted_at", null)
      .gte("due_at", weekStart)
      .lt("due_at", weekEnd)
      .order("id")
      .limit(100);
    const last = deadlines.at(-1);
    if (last) query = query.gt("id", last.id);
    const { data, error } = await query;
    if (error || !data) throw new Error("Deadlines unavailable");
    deadlines.push(...data);
    if (data.length < 100) break;
  }
  const subjects = await loadSubjects(session);
  return { timezone, week, days, events, deadlines, subjects };
}
