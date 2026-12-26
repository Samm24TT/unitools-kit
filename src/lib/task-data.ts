import "server-only";
import { createServerSupabaseClient } from "./supabase/server";
import {
  addDays,
  localDate,
  localDayStart,
  maxEventDuration,
  placeWeek,
  plannerWeek,
  weekDays,
  type PlannerDeadline,
  type PlannerEvent,
} from "./planner";
import type { ScheduledEvent } from "./schedule";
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

/** Whether the owner has any planner event. */
async function hasPlannerEvent(session: Session) {
  const { data, error } = await session.client
    .from("planner_events")
    .select("id")
    .eq("owner_id", session.owner)
    .limit(1)
    .retry(false);
  if (error || !data) throw new Error("Planner events unavailable");
  return data.length > 0;
}

/**
 * The owner's events that overlap [start, end), in no particular order. The
 * client retries a failed read for several seconds unless `retry` is off.
 */
async function loadEvents(session: Session, start: number, end: number, retry = true) {
  // Events last at most 168 hours, so this bounded range finds every overlap.
  const earliestStart = new Date(start - maxEventDuration).toISOString();
  const events: PlannerEvent[] = [];
  for (;;) {
    let query = session.client
      .from("planner_events")
      .select("id,kind,title,description,subject_id,starts_at,ends_at,revision")
      .eq("owner_id", session.owner)
      .gte("starts_at", earliestStart)
      .lt("starts_at", new Date(end).toISOString())
      .gt("ends_at", new Date(start).toISOString())
      .order("id")
      .limit(100)
      .retry(retry);
    const last = events.at(-1);
    if (last) query = query.gt("id", last.id);
    const { data, error } = await query;
    if (error || !data) throw new Error("Planner events unavailable");
    events.push(...data);
    if (data.length < 100) return events;
  }
}

/**
 * The verified owner's events on the local day that contains `now`. A failed
 * read is not retried here, because the dashboard's tasks wait for it.
 */
export async function loadTodayEvents(now: Date) {
  const session = await taskClient();
  if (!session) throw new Error("Planner unavailable");
  const timezone = await taskTimezone(session);
  const date = localDate(now, timezone);
  const start = localDayStart(date, timezone);
  const end = localDayStart(addDays(date, 1), timezone);
  const [day] = placeWeek(
    [{ date, start, end }],
    await loadEvents(session, start, end, false),
    [],
  );
  const events = day.items.filter(
    (item): item is ScheduledEvent => item.type === "event",
  );
  return {
    timezone,
    events,
    dayEnd: end,
    hasAnyEvent: events.length > 0 || (await hasPlannerEvent(session)),
  };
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
  const events = await loadEvents(session, days[0].start, days[6].end);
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
