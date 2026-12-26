import type { DayItem } from "./planner.ts";

/** One of today's planner events, with whether it runs over either midnight. */
export type ScheduledEvent = Extract<DayItem, { type: "event" }>;

const starts = ({ event }: ScheduledEvent) => Date.parse(event.starts_at);
const ends = ({ event }: ScheduledEvent) => Date.parse(event.ends_at);
const isClass = ({ event }: ScheduledEvent) => event.kind === "class";
const inOrder = (a: ScheduledEvent, b: ScheduledEvent) =>
  starts(a) - starts(b) ||
  ends(a) - ends(b) ||
  a.event.title.localeCompare(b.event.title) ||
  a.event.id.localeCompare(b.event.id);

/**
 * Splits today's events at an instant. Every event is in exactly one group: it
 * is under way from its exact start and finished from its exact end. `next` is
 * the first class still to come, or the first other event when no class is left.
 */
export function todaySchedule(events: ScheduledEvent[], now: number) {
  const ordered = [...events].sort(inOrder);
  const upcoming = ordered.filter((item) => starts(item) > now);
  const next = upcoming.find(isClass) ?? upcoming[0] ?? null;
  return {
    // Phones show only the first of these, so a class comes before the rest.
    ongoing: ordered
      .filter((item) => starts(item) <= now && ends(item) > now)
      .sort((a, b) => Number(isClass(b)) - Number(isClass(a))),
    next,
    later: upcoming.filter((item) => item !== next),
    finished: ordered.filter((item) => ends(item) <= now),
  };
}

/** The first instant after `now` when a group changes or the day ends. */
export function nextScheduleChange(
  events: ScheduledEvent[],
  now: number,
  dayEnd: number,
) {
  const changes = events.flatMap((item) => [starts(item), ends(item)]);
  const upcoming = [...changes, dayEnd].filter((at) => at > now && at <= dayEnd);
  return upcoming.length ? Math.min(...upcoming) : null;
}
