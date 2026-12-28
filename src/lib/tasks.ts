import type { Database } from "./supabase/database.types.ts";

export type Task = Database["public"]["Tables"]["tasks"]["Row"];
export const statuses = ["pending", "in_progress", "completed"] as const;
export const statusLabels = {
  pending: "Pending",
  in_progress: "In progress",
  completed: "Completed",
};
export const priorityLabels = ["", "Low", "Medium", "High"];
export const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// Creating a formatter is slow, and a weekly series needs hundreds of them.
const minuteFormats = new Map<string, Intl.DateTimeFormat>();

export function localMinute(instant: Date, timeZone: string) {
  let format = minuteFormats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("sv-SE", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    minuteFormats.set(timeZone, format);
  }
  return format.format(instant).replace(" ", "T");
}

export function deadlineInstant(value: string, timezone: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const nominal = Date.parse(value + ":00Z");
  if (!Number.isFinite(nominal) || new Date(nominal).toISOString().slice(0, 16) !== value)
    return null;
  const matches = new Set<number>();
  for (const hours of [-36, 0, 36]) {
    const sample = nominal + hours * 3600000;
    const offset = Date.parse(localMinute(new Date(sample), timezone) + ":00Z") - sample;
    const candidate = nominal - offset;
    if (localMinute(new Date(candidate), timezone) === value) matches.add(candidate);
  }
  return matches.size === 1 ? new Date([...matches][0]).toISOString() : null;
}

export function taskInput(form: FormData, timezone: string) {
  const title = form.get("title");
  const description = form.get("description");
  const priority = form.get("priority");
  const subject = form.get("subject_id");
  const deadline = form.get("deadline");
  if (
    typeof title !== "string" ||
    !title.trim() ||
    [...title.trim()].length > 200 ||
    typeof description !== "string" ||
    [...description].length > 4000 ||
    typeof priority !== "string" ||
    !/^[123]$/.test(priority) ||
    typeof subject !== "string" ||
    (subject && !uuidPattern.test(subject)) ||
    typeof deadline !== "string"
  )
    return null;
  const due = deadline ? deadlineInstant(deadline, timezone) : null;
  if (deadline && !due) return null;
  return {
    title: title.trim(),
    description: description.trim() || null,
    priority: Number(priority),
    subject_id: subject || null,
    due_at: due,
  };
}

export function filterTasks(
  tasks: Task[],
  search: string,
  status: string,
  priority: string,
  sort: string,
  subject = "",
) {
  const title = search.trim().toLowerCase();
  return tasks
    .filter(
      (task) =>
        task.title?.toLowerCase().includes(title) &&
        (!status || task.status === status) &&
        (!priority || String(task.priority) === priority) &&
        (!subject ||
          (subject === "none" ? !task.subject_id : task.subject_id === subject)),
    )
    .sort((a, b) => {
      if (sort === "priority" && a.priority !== b.priority)
        return b.priority - a.priority;
      if (sort === "deadline") {
        const compare =
          (a.due_at ? Date.parse(a.due_at) : Infinity) -
          (b.due_at ? Date.parse(b.due_at) : Infinity);
        if (compare) return compare;
      }
      return (
        Date.parse(b.created_at) - Date.parse(a.created_at) || a.id.localeCompare(b.id)
      );
    });
}

/**
 * Groups tasks by deadline for the dashboard: overdue, due later today, and
 * due in the rest of a rolling window of today and the next six local calendar
 * days. This window is not the Monday-based reporting period.
 *
 * Completed tasks are left out unless listed in `keep`, so a task ticked a
 * moment ago stays in place and can be unticked. `open` counts exclude them.
 */
export function dueTasks(
  tasks: Task[],
  timezone: string,
  now = new Date(),
  keep: ReadonlySet<string> = new Set(),
) {
  const today = localMinute(now, timezone).slice(0, 10);
  const day = (offset: number) =>
    new Date(Date.parse(today + "T00:00Z") + offset * 86400000)
      .toISOString()
      .slice(0, 10);
  const lastUpcomingDay = day(6);
  const overdue: Task[] = [];
  const dueToday: Task[] = [];
  const upcoming: Task[] = [];
  const shown = tasks.filter((task) => task.status !== "completed" || keep.has(task.id));
  for (const task of filterTasks(shown, "", "", "", "deadline")) {
    if (!task.due_at) continue;
    const due = localMinute(new Date(task.due_at), timezone).slice(0, 10);
    if (Date.parse(task.due_at) < +now) overdue.push(task);
    else if (due === today) dueToday.push(task);
    else if (due <= lastUpcomingDay) upcoming.push(task);
  }
  const open = (group: Task[]) =>
    group.filter((task) => task.status !== "completed").length;
  return {
    overdue,
    today: dueToday,
    upcoming,
    open: { overdue: open(overdue), today: open(dueToday), upcoming: open(upcoming) },
    firstUpcomingDay: day(1),
    lastUpcomingDay,
  };
}
