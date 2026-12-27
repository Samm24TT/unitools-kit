import { addDays, calendarDay, localDate } from "./dates.ts";
import {
  eventFields,
  maxEventDuration,
  mondayOf,
  resolveLocalMinute,
  type PlannerEvent,
} from "./planner.ts";

/**
 * Scheduling rules for weekly events. The database stores the results and
 * guards ownership, limits and revisions; everything about dates, "later ones"
 * and overlaps is decided here, on the server and again in the form's preview.
 */

/** The database allows the same number. */
export const maxSeriesEvents = 26;
/** Overlaps listed before "Show all". A confirmation always covers all of them. */
export const shownOverlaps = 5;

const dayMs = 86400000;
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00Z`) - Date.parse(`${from}T00:00Z`)) / dayMs);

/** Local dates and times as entered. */
export type When = {
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
};
export type Span = { start: number; end: number };
/** One event of a series: when it happens, and when it would without a move. */
export type SeriesRow = Span & {
  id: string;
  /** The original place, 1 to 26. It never changes. */
  index: number;
  revision: number;
  slotStart: number;
  slotEnd: number;
};
export type SeriesEvent = Pick<
  PlannerEvent,
  | "id"
  | "series_id"
  | "series_index"
  | "series_starts_at"
  | "series_ends_at"
  | "starts_at"
  | "ends_at"
  | "revision"
>;

/** The stored series fields are all set or all empty. */
export function seriesRow(event: SeriesEvent): SeriesRow {
  return {
    id: event.id,
    index: event.series_index ?? 0,
    revision: event.revision,
    start: Date.parse(event.starts_at),
    end: Date.parse(event.ends_at),
    slotStart: Date.parse(event.series_starts_at ?? event.starts_at),
    slotEnd: Date.parse(event.series_ends_at ?? event.ends_at),
  };
}

export type SeriesProblem =
  | { error: "too few" }
  | { error: "too many"; latest: string }
  | { error: "format" | "nonexistent" | "ambiguous" | "order" | "length"; date: string };

export function seriesProblem(problem: SeriesProblem, timeZone: string) {
  if (problem.error === "too few")
    return "Choose a last date at least one week after the first date, or turn off Repeat weekly.";
  if (problem.error === "too many")
    return `A series can have at most ${maxSeriesEvents} events. The latest last date is ${calendarDay(problem.latest)}.`;
  if (problem.error === "format") return "Enter valid dates and times.";
  const reason = {
    nonexistent: "does not exist",
    ambiguous: "occurs twice",
    order: "would end before it starts",
    length: "would last more than 7 days",
  }[problem.error];
  return `On ${calendarDay(problem.date)}, this time ${reason} in ${timeZone} because of a daylight-saving change. Choose another time.`;
}

/** The entered times on another local start date, or why that is impossible. */
function place(date: string, when: When, timeZone: string): Span | SeriesProblem {
  const endDate = addDays(date, daysBetween(when.startDate, when.endDate));
  const start = resolveLocalMinute(`${date}T${when.startTime}`, timeZone);
  if (!("instant" in start)) return { error: start.problem, date };
  const end = resolveLocalMinute(`${endDate}T${when.endTime}`, timeZone);
  if (!("instant" in end)) return { error: end.problem, date: endDate };
  if (end.instant <= start.instant) return { error: "order", date };
  if (end.instant - start.instant > maxEventDuration) return { error: "length", date };
  return { start: start.instant, end: end.instant };
}

/** How many weekly events fit, and the date of the final one. */
export function countSeries(
  startDate: string,
  lastDate: string,
): { count: number; lastDate: string } | SeriesProblem {
  const count = Math.floor(daysBetween(startDate, lastDate) / 7) + 1;
  if (count < 2) return { error: "too few" };
  if (count > maxSeriesEvents)
    return { error: "too many", latest: addDays(startDate, (maxSeriesEvents - 1) * 7) };
  return { count, lastDate: addDays(startDate, (count - 1) * 7) };
}

/** Every event of a new series, at the same local time each week. */
export function newSeries(
  when: When,
  lastDate: string,
  timeZone: string,
): { slots: Span[] } | SeriesProblem {
  const fits = countSeries(when.startDate, lastDate);
  if ("error" in fits) return fits;
  const slots: Span[] = [];
  for (let week = 0; week < fits.count; week++) {
    const slot = place(addDays(when.startDate, week * 7), when, timeZone);
    if ("error" in slot) return slot;
    slots.push(slot);
  }
  return { slots };
}

/** Moved on its own, away from its regular time. The database computes the same. */
export const isException = (row: Span & { slotStart: number; slotEnd: number }) =>
  row.start !== row.slotStart || row.end !== row.slotEnd;

export const whenOf = ({ start, end }: Span, timeZone: string): When => {
  const { startDate, startTime, endDate, endTime } = eventFields(
    new Date(start).toISOString(),
    new Date(end).toISOString(),
    timeZone,
  );
  return { startDate, startTime, endDate, endTime };
};

/**
 * What the interface says about a series. It comes only from the events that
 * exist now, so it stays right after any of them is removed or moved.
 */
export function seriesSummary(rows: Span[], timeZone: string) {
  const dates = rows.map(({ start }) => localDate(new Date(start), timeZone)).sort();
  return { count: rows.length, first: dates[0], last: dates[dates.length - 1] };
}

/**
 * "This and later ones": the original order decides, never the date. An event
 * keeps its place wherever it is moved, and removing events renumbers nothing.
 */
export function selectLater<Row extends SeriesRow>(rows: Row[], openedId: string) {
  const opened = rows.find(({ id }) => id === openedId);
  if (!opened) return null;
  const affected = rows
    .filter(({ index }) => index >= opened.index)
    .sort((a, b) => a.index - b.index);
  return {
    opened,
    affected,
    /** Affected although it now happens before the opened event. */
    movedBefore: affected.filter((row) => row.start < opened.start),
    /** Not affected although it now happens after the opened event. */
    movedAfter: rows
      .filter((row) => row.index < opened.index && row.start > opened.start)
      .sort((a, b) => a.start - b.start),
  };
}

/**
 * New times for "this and later ones". Every selected event gets a new regular
 * slot: the entered weekday, start and length, in the event's own week.
 * - If the opened event was regular, moving it by whole weeks moves the later
 *   ones too, as for a semester break.
 * - If it had been moved on its own, its unusual date never drags them along.
 * The opened event takes exactly what was entered. Later events that were moved
 * on their own keep their time and only get the new regular slot.
 */
export function moveSeries<Row extends SeriesRow>(
  rows: Row[],
  openedId: string,
  when: When,
  timeZone: string,
): { rows: Row[]; kept: number; weeks: number } | SeriesProblem {
  const selection = selectLater(rows, openedId);
  if (!selection) return { rows: [], kept: 0, weeks: 0 };
  const { opened, affected } = selection;
  const weekOf = (at: number) => mondayOf(localDate(new Date(at), timeZone));
  const monday = mondayOf(when.startDate);
  const weekday = daysBetween(monday, when.startDate);
  const weeks = isException(opened) ? 0 : daysBetween(weekOf(opened.slotStart), monday);
  const entered = place(when.startDate, when, timeZone);
  if ("error" in entered) return entered;
  const moved: Row[] = [];
  let kept = 0;
  for (const row of affected) {
    const slot = place(addDays(weekOf(row.slotStart), weekday + weeks), when, timeZone);
    if ("error" in slot) return slot;
    const keeps = row !== opened && isException(row);
    if (keeps) kept++;
    const time = row === opened ? entered : keeps ? row : slot;
    moved.push({
      ...row,
      start: time.start,
      end: time.end,
      slotStart: slot.start,
      slotEnd: slot.end,
    });
  }
  return { rows: moved, kept, weeks: weeks / 7 };
}

export type Seen = { id: string; revision: number };

/** What differs between the events a student saw and the stored ones. */
export function changedSince(seen: Seen[], stored: Seen[]) {
  const now = new Map(stored.map(({ id, revision }) => [id, revision]));
  const before = new Set(seen.map(({ id }) => id));
  return {
    changed: seen
      .filter(({ id, revision }) => now.has(id) && now.get(id) !== revision)
      .map(({ id }) => id),
    removed: seen.filter(({ id }) => !now.has(id)).map(({ id }) => id),
    added: stored.filter(({ id }) => !before.has(id)).map(({ id }) => id),
  };
}

/**
 * Brings a form up to date after a conflict. A field the student changed keeps
 * the student's value; every other field takes the stored one.
 */
export function rebase<Field extends string>(
  opened: Record<Field, string>,
  typed: Record<Field, string>,
  stored: Record<Field, string>,
) {
  const fields = Object.keys(opened) as Field[];
  const values = { ...stored };
  const kept: Field[] = [];
  const updated: Field[] = [];
  const replaces: Field[] = [];
  for (const field of fields) {
    const mine = typed[field] !== opened[field];
    const theirs = stored[field] !== opened[field];
    if (mine) values[field] = typed[field];
    if (typed[field] === stored[field]) continue;
    if (mine) kept.push(field);
    if (mine && theirs) replaces.push(field);
    if (!mine && theirs) updated.push(field);
  }
  return {
    values,
    /** Changed by the student and still unsaved. */
    kept,
    /** Changed elsewhere and taken over. */
    updated,
    /** Changed on both sides: saving replaces the other value. */
    replaces,
    alreadySaved: fields.every((field) => typed[field] === stored[field]),
  };
}

export type Placed = Span & { key: string };

/**
 * The overlaps a save would leave, for single events and series alike.
 * `proposed` is every event being written, at its final time; `moved` marks the
 * new ones and those that change time. `saved` are the student's stored events;
 * the ones being written are ignored there, because their old time is given up.
 */
export function findOverlaps(
  proposed: (Placed & { moved: boolean })[],
  saved: Placed[],
): [string, string][] {
  const written = new Set(proposed.map(({ key }) => key));
  const others = saved.filter(({ key }) => !written.has(key));
  const overlap = (a: Span, b: Span) => a.start < b.end && b.start < a.end;
  const found: [string, string][] = [];
  proposed.forEach((event, position) => {
    if (event.moved)
      for (const other of others)
        if (overlap(event, other)) found.push([event.key, other.key]);
    for (const other of proposed.slice(position + 1))
      if ((event.moved || other.moved) && overlap(event, other))
        found.push([event.key, other.key]);
  });
  return found;
}
