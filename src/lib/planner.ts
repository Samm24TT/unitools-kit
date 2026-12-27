import type { Database } from "./supabase/database.types.ts";
import { addDays, clockTime, localDate } from "./dates.ts";
import { localMinute, uuidPattern } from "./tasks.ts";

export { addDays, localDate };

export type PlannerEvent = Pick<
  Database["public"]["Tables"]["planner_events"]["Row"],
  | "id"
  | "kind"
  | "title"
  | "description"
  | "subject_id"
  | "starts_at"
  | "ends_at"
  | "revision"
  | "series_id"
  | "series_index"
  | "series_starts_at"
  | "series_ends_at"
>;
export type PlannerDeadline = Pick<
  Database["public"]["Tables"]["tasks"]["Row"],
  "id" | "title" | "status" | "due_at" | "subject_id"
>;

export const eventKinds = ["class", "study", "other"] as const;
export type EventKind = (typeof eventKinds)[number];
export const eventKindLabels: Record<EventKind, string> = {
  class: "Class",
  study: "Study",
  other: "Other",
};

const hour = 3600000;
/** The database allows an event to last exactly this many elapsed milliseconds. */
export const maxEventDuration = 168 * hour;
/** Supported week range: Mondays from 2000-01-03 through 2100-12-27. */
export const firstWeek = "2000-01-03";
export const lastWeek = "2100-12-27";

const datePattern = /^\d{4}-\d{2}-\d{2}$/;

/** Validates a calendar date in YYYY-MM-DD form. */
export function isCalendarDate(value: string) {
  if (!datePattern.test(value)) return false;
  const time = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

/**
 * The one day phones show: the chosen day while its week is open, otherwise
 * today, otherwise the first day. An open page can move to a new week, so a
 * chosen day may no longer be in it.
 */
export function shownDay(dates: string[], chosen: string | null, today: string) {
  return [chosen, today].find((date) => date && dates.includes(date)) ?? dates[0];
}

/** The Monday on or before a YYYY-MM-DD date. */
export function mondayOf(date: string) {
  const weekday = new Date(date + "T00:00:00Z").getUTCDay();
  return addDays(date, -((weekday + 6) % 7));
}

/**
 * Resolves a local wall-clock minute (YYYY-MM-DDTHH:MM) in a timezone.
 * Reports times skipped or repeated by a daylight-saving change.
 */
export type LocalMinute =
  { instant: number } | { problem: "format" | "nonexistent" | "ambiguous" };

export function resolveLocalMinute(value: string, timeZone: string): LocalMinute {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return { problem: "format" };
  const nominal = Date.parse(value + ":00Z");
  if (!Number.isFinite(nominal) || new Date(nominal).toISOString().slice(0, 16) !== value)
    return { problem: "format" };
  const matches = new Set<number>();
  for (const hours of [-36, 0, 36]) {
    const sample = nominal + hours * hour;
    const offset = Date.parse(localMinute(new Date(sample), timeZone) + ":00Z") - sample;
    const candidate = nominal - offset;
    if (localMinute(new Date(candidate), timeZone) === value) matches.add(candidate);
  }
  const [instant] = matches;
  if (instant === undefined) return { problem: "nonexistent" };
  if (matches.size > 1) return { problem: "ambiguous" };
  return { instant };
}

/**
 * The earliest instant whose local date in the timezone is on or after the date.
 * Handles a skipped midnight (the day starts at the transition) and a repeated
 * midnight (the earlier occurrence).
 */
export function localDayStart(date: string, timeZone: string) {
  const nominal = Date.parse(date + "T00:00:00Z");
  const matches: number[] = [];
  for (const hours of [-36, 0, 36]) {
    const sample = nominal + hours * hour;
    const offset = Date.parse(localMinute(new Date(sample), timeZone) + ":00Z") - sample;
    const candidate = nominal - offset;
    if (localMinute(new Date(candidate), timeZone) === date + "T00:00")
      matches.push(candidate);
  }
  if (matches.length) return Math.min(...matches);
  // Local midnight was skipped: find the first instant whose local date is the date.
  let low = nominal - 15 * hour;
  let high = nominal + 14 * hour;
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (localDate(new Date(middle), timeZone) >= date) high = middle;
    else low = middle;
  }
  return high;
}

export type WeekDay = { date: string; start: number; end: number };

/** Seven local days with independently resolved half-open [start, end) bounds. */
export function weekDays(monday: string, timeZone: string): WeekDay[] {
  const starts = Array.from({ length: 8 }, (_, index) =>
    localDayStart(addDays(monday, index), timeZone),
  );
  return starts.slice(0, 7).map((start, index) => ({
    date: addDays(monday, index),
    start,
    end: starts[index + 1],
  }));
}

/**
 * Chooses the week to show. A valid requested date in the supported range is
 * normalized to its Monday; anything else falls back to the current local week.
 */
export function plannerWeek(
  requested: string | undefined,
  timeZone: string,
  now = new Date(),
) {
  const current = mondayOf(localDate(now, timeZone));
  if (requested === undefined || requested === "")
    return { monday: current, current, rejected: false };
  if (isCalendarDate(requested)) {
    const monday = mondayOf(requested);
    if (monday >= firstWeek && monday <= lastWeek)
      return { monday, current, rejected: false };
  }
  return { monday: current, current, rejected: true };
}

/** Shown when an event ends at or before its start. */
export const endNotAfterStart = "The end must be after the start.";

/** The dates and times the event form shows for a saved event. */
export function eventFields(starts_at: string, ends_at: string, timeZone: string) {
  const [startDate, startTime] = localMinute(new Date(starts_at), timeZone).split("T");
  const [endDate, endTime] = localMinute(new Date(ends_at), timeZone).split("T");
  return { startDate, startTime, endDate, endTime, spansDays: startDate !== endDate };
}

/**
 * Replaces the form's date and time fields with the two local minutes the server
 * validates. Without "Ends on another day" the event ends on its start date.
 */
export function joinEventTimes(form: FormData) {
  const take = (name: string) => {
    const value = form.get(name);
    form.delete(name);
    return typeof value === "string" ? value : "";
  };
  const startDate = take("start_date");
  const endDate = take("end_date");
  const spansDays = take("other_day") !== "";
  form.set("starts_at", `${startDate}T${take("start_time")}`);
  form.set("ends_at", `${spansDays ? endDate : startDate}T${take("end_time")}`);
  return { startDate, spansDays };
}

export type EventValues = {
  kind: EventKind;
  title: string;
  description: string | null;
  subject_id: string | null;
  starts_at: string;
  ends_at: string;
};

export function timeProblem(
  label: string,
  problem: string,
  value: string,
  timeZone: string,
) {
  if (problem === "nonexistent")
    return `The ${label} time ${value.replace("T", " ")} does not exist in ${timeZone} because of a daylight-saving change. Choose another time.`;
  if (problem === "ambiguous")
    return `The ${label} time ${value.replace("T", " ")} occurs twice in ${timeZone} because of a daylight-saving change. Choose another time.`;
  return `Enter a valid ${label} date and time.`;
}

/**
 * Validates submitted event fields and returns only the editable columns.
 * Owner, revision and timestamps are never taken from the form.
 */
export function eventInput(
  form: FormData,
  timeZone: string,
): { values: EventValues } | { error: string } {
  const field = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value : null;
  };
  const title = field("title")?.trim() ?? "";
  if (!title || [...title].length > 200)
    return { error: "Enter a title of 1 to 200 characters." };
  const kind = field("kind");
  if (!eventKinds.some((value) => value === kind))
    return { error: "Choose class, study or other." };
  const description = field("description")?.trim() ?? "";
  if ([...description].length > 4000)
    return { error: "Keep the description to 4000 characters or fewer." };
  const subject = field("subject_id") ?? "";
  if (subject && !uuidPattern.test(subject))
    return { error: "Choose an available subject." };
  const startValue = field("starts_at") ?? "";
  const endValue = field("ends_at") ?? "";
  const start = resolveLocalMinute(startValue, timeZone);
  if (!("instant" in start))
    return { error: timeProblem("start", start.problem, startValue, timeZone) };
  const end = resolveLocalMinute(endValue, timeZone);
  if (!("instant" in end))
    return { error: timeProblem("end", end.problem, endValue, timeZone) };
  if (end.instant <= start.instant) return { error: endNotAfterStart };
  if (end.instant - start.instant > maxEventDuration)
    return { error: "An event can last at most 7 days (168 hours)." };
  return {
    values: {
      kind: kind as EventKind,
      title,
      description: description || null,
      subject_id: subject || null,
      starts_at: new Date(start.instant).toISOString(),
      ends_at: new Date(end.instant).toISOString(),
    },
  };
}

export type DayItem =
  | {
      type: "event";
      event: PlannerEvent;
      at: number;
      startsBefore: boolean;
      endsAfter: boolean;
    }
  | { type: "deadline"; task: PlannerDeadline; at: number };

/**
 * Places events on every local day they overlap and deadlines on the day that
 * contains them, using half-open [start, end) intervals.
 */
export function placeWeek(
  days: WeekDay[],
  events: PlannerEvent[],
  deadlines: PlannerDeadline[],
) {
  return days.map((weekDay) => {
    const items: DayItem[] = [];
    for (const event of events) {
      const start = Date.parse(event.starts_at);
      const end = Date.parse(event.ends_at);
      if (start < weekDay.end && end > weekDay.start)
        items.push({
          type: "event",
          event,
          at: Math.max(start, weekDay.start),
          startsBefore: start < weekDay.start,
          endsAfter: end > weekDay.end,
        });
    }
    for (const task of deadlines) {
      if (!task.due_at) continue;
      const due = Date.parse(task.due_at);
      if (due >= weekDay.start && due < weekDay.end)
        items.push({ type: "deadline", task, at: due });
    }
    items.sort(
      (a, b) =>
        a.at - b.at ||
        (a.type === b.type ? 0 : a.type === "event" ? -1 : 1) ||
        (a.type === "event" ? a.event.title : (a.task.title ?? "")).localeCompare(
          b.type === "event" ? b.event.title : (b.task.title ?? ""),
        ),
    );
    return { ...weekDay, items };
  });
}

/** "9:00 AM–11:00 AM" on one day, or how the event runs over its midnights. */
export function eventTimeLabel(
  { event, startsBefore, endsAfter }: Extract<DayItem, { type: "event" }>,
  timeZone: string,
) {
  const start = clockTime(event.starts_at, timeZone);
  const end = clockTime(event.ends_at, timeZone);
  if (startsBefore && endsAfter) return "All day, continues";
  if (startsBefore) return `Continues until ${end}`;
  return endsAfter ? `${start}, continues` : `${start}–${end}`;
}

/** Formats a YYYY-MM-DD local date for headings, independent of any timezone. */
export function dayLabel(date: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options }).format(
    new Date(date + "T00:00:00Z"),
  );
}
