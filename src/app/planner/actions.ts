"use server";

import { revalidatePath } from "next/cache";
import {
  eventInput,
  isCalendarDate,
  type EventValues,
  type PlannerEvent,
} from "@/lib/planner";
import { overlapConfirmation } from "@/lib/planner-confirmation";
import {
  changedSince,
  findOverlaps,
  maxSeriesEvents,
  moveSeries,
  newSeries,
  selectLater,
  seriesProblem,
  seriesRow,
  type Placed,
  type Seen,
  type SeriesEvent,
  type Span,
  type When,
} from "@/lib/planner-series";
import { signedOut } from "@/lib/supabase/errors";
import {
  eventColumns,
  loadEventAndSeries,
  loadEvents,
  taskClient,
  taskTimezone,
  type Session,
} from "@/lib/task-data";
import { localMinute, uuidPattern } from "@/lib/tasks";

/** A stored event with its series, as the form needs it for the next save. */
export type StoredEvent = { event: PlannerEvent | null; series: SeriesEvent[] };
export type Overlap = Span & {
  key: string;
  title: string;
  /** Set when both events belong to this save: the time of the other one. */
  own?: Span;
};
export type PlannerActionState = {
  message?: string;
  success?: boolean;
  /** Nothing was saved. Every overlap, and what "Save anyway" sends back. */
  overlaps?: { items: Overlap[]; confirm: string; changed: boolean };
  /** Nothing was saved, because the stored events differ from the ones shown. */
  conflict?: StoredEvent;
  saved?: StoredEvent;
};
type Proposed = Placed & { title: string; moved: boolean };

const errorState = {
  message: "Event could not be saved. Try again in a moment.",
};
const alreadySaved = { success: true, message: "These events were already saved." };

function writeProblem(code: string | undefined): PlannerActionState {
  // Refreshing the page now could take the open form, and its text, with it.
  if (!code || !["23503", "23514", "22008"].includes(code)) return errorState;
  revalidatePath("/planner");
  if (code === "23503")
    return {
      message: "That subject is unavailable. Choose another subject or leave it blank.",
    };
  return { message: "Check the title, type and times, then try again." };
}

const text = (form: FormData, name: string) => {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
};
const isRevision = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 1;

/** The events the form showed as "this and later ones", with their revisions. */
function readSeen(value: string): Seen[] | null {
  let list: unknown;
  try {
    list = JSON.parse(value);
  } catch {
    return null;
  }
  if (!Array.isArray(list) || !list.length || list.length > maxSeriesEvents) return null;
  const seen: Seen[] = [];
  for (const item of list as unknown[]) {
    if (typeof item !== "object" || item === null) return null;
    const { id, revision } = item as Record<string, unknown>;
    if (typeof id !== "string" || !uuidPattern.test(id) || !isRevision(revision))
      return null;
    seen.push({ id, revision });
  }
  return seen;
}

type Target = {
  id: string;
  revision: number;
  seriesId: string | null;
  /** Null for "only this event". */
  later: Seen[] | null;
};

function readTarget(form: FormData): Target | null {
  const id = text(form, "id");
  const seriesId = text(form, "series_id") || null;
  const revision = /^\d+$/.test(text(form, "revision")) && Number(form.get("revision"));
  if (!uuidPattern.test(id) || !isRevision(revision)) return null;
  if (seriesId && !uuidPattern.test(seriesId)) return null;
  if (text(form, "scope") !== "later") return { id, revision, seriesId, later: null };
  const later = readSeen(text(form, "seen"));
  return seriesId && later ? { id, revision, seriesId, later } : null;
}

type Loaded = Awaited<ReturnType<typeof loadEventAndSeries>>;

function storedEvent({ event, events }: Loaded): StoredEvent {
  if (!event?.series_id) return { event, series: [] };
  const series = events.map(
    ({
      id,
      series_id,
      series_index,
      series_starts_at,
      series_ends_at,
      starts_at,
      ends_at,
      revision,
    }) => ({
      id,
      series_id,
      series_index,
      series_starts_at,
      series_ends_at,
      starts_at,
      ends_at,
      revision,
    }),
  );
  return { event, series };
}

const conflictWith = (loaded: Loaded): PlannerActionState => ({
  message: loaded.event
    ? "This event changed somewhere else. Nothing was saved."
    : "This event is no longer available. Nothing was saved.",
  conflict: storedEvent(loaded),
});

/**
 * Compares what the student saw with the stored events. Returns the later
 * events in their original order, or null when anything differs.
 */
function reviewLater({ events }: Loaded, target: Target) {
  const later = selectLater(events.map(seriesRow), target.id);
  if (!later || !target.later) return null;
  const { changed, removed, added } = changedSince(target.later, later.affected);
  return changed.length || removed.length || added.length ? null : later;
}

/**
 * Finds every overlap the save would create, with one bounded read however
 * many events are written. Returns the warning, unless the student confirmed
 * exactly these times and overlaps.
 */
async function overlapWarning(
  session: Session,
  proposed: Proposed[],
  form: FormData,
): Promise<{ warning?: PlannerActionState; saved: PlannerEvent[] }> {
  const moved = proposed.filter((event) => event.moved);
  if (!moved.length) return { saved: [] };
  const saved = await loadEvents(
    session,
    Math.min(...moved.map(({ start }) => start)),
    Math.max(...moved.map(({ end }) => end)),
  );
  const stored = saved.map((event) => ({
    key: event.id,
    title: event.title,
    start: Date.parse(event.starts_at),
    end: Date.parse(event.ends_at),
  }));
  const pairs = findOverlaps(proposed, stored);
  if (!pairs.length) return { saved };
  const confirm = overlapConfirmation(proposed, stored, pairs);
  const given = text(form, "confirm");
  if (given === confirm) return { saved };
  const written = new Map(proposed.map((event) => [event.key, event]));
  const others = new Map(stored.map((event) => [event.key, event]));
  const items = pairs.flatMap(([first, second]): Overlap[] => {
    const own = written.get(second);
    const { key, title, start, end } = own ?? others.get(second) ?? {};
    if (!key || title === undefined || start === undefined || end === undefined)
      return [];
    const one = written.get(first);
    return [
      {
        key: `${first} ${key}`,
        title,
        start,
        end,
        ...(own && one && { own: { start: one.start, end: one.end } }),
      },
    ];
  });
  items.sort((a, b) => a.start - b.start || a.title.localeCompare(b.title));
  return { saved, warning: { overlaps: { items, confirm, changed: given !== "" } } };
}

const iso = (instant: number) => new Date(instant).toISOString();
function enteredTimes(form: FormData): When {
  const [startDate, startTime] = text(form, "starts_at").split("T");
  const [endDate, endTime] = text(form, "ends_at").split("T");
  return { startDate, startTime, endDate, endTime };
}

async function createEvents(
  session: Session,
  form: FormData,
): Promise<PlannerActionState> {
  const timezone = await taskTimezone(session);
  const input = eventInput(form, timezone);
  if ("error" in input) return { message: input.error };
  // Explicit allowlist: generated types list managed columns, but only these
  // editable fields are ever sent.
  const { kind, title, description, subject_id, starts_at, ends_at } = input.values;
  const fields = { kind, title, description, subject_id };
  const weekly = form.get("repeat") === "on";
  let slots: Span[] = [{ start: Date.parse(starts_at), end: Date.parse(ends_at) }];
  const seriesId = text(form, "series_id");
  if (weekly) {
    if (!uuidPattern.test(seriesId)) return errorState;
    const lastDate = text(form, "last_date");
    if (!isCalendarDate(lastDate)) return { message: "Enter a valid last date." };
    const planned = newSeries(enteredTimes(form), lastDate, timezone);
    if ("error" in planned) return { message: seriesProblem(planned, timezone) };
    slots = planned.slots;
  }
  const { saved, warning } = await overlapWarning(
    session,
    slots.map((slot, position) => ({
      key: `new-${position + 1}`,
      title,
      moved: true,
      ...slot,
    })),
    form,
  );
  // A repeated submission finds its own events: it is a success, not an overlap.
  if (weekly && saved.some((event) => event.series_id === seriesId)) return alreadySaved;
  if (warning) return warning;
  if (!weekly) {
    const { error } = await session.client
      .from("planner_events")
      .insert({ ...fields, starts_at, ends_at });
    return error ? writeProblem(error.code) : { success: true, message: "Event saved." };
  }
  const { data, error } = await session.client.rpc("create_planner_series", {
    new_series_id: seriesId,
    occurrences: slots.map(({ start, end }) => ({
      ...fields,
      starts_at: iso(start),
      ends_at: iso(end),
    })),
  });
  if (error?.code === "23505") return alreadySaved;
  return error
    ? writeProblem(error.code)
    : { success: true, message: `${data} events saved.` };
}

/** The fields a student changed. Later events receive only these. */
function changedFields(event: PlannerEvent, values: EventValues) {
  const { kind, title, description, subject_id } = values;
  return {
    ...(kind !== event.kind && { kind }),
    ...(title !== event.title && { title }),
    ...(description !== event.description && { description }),
    ...(subject_id !== event.subject_id && { subject_id }),
  };
}

async function editEvents(
  session: Session,
  form: FormData,
  target: Target,
): Promise<PlannerActionState> {
  const timezone = await taskTimezone(session);
  const input = eventInput(form, timezone);
  if ("error" in input) return { message: input.error };
  const load = () => loadEventAndSeries(session, target.id, target.seriesId);
  const loaded = await load();
  const { event, events } = loaded;
  if (!event || event.revision !== target.revision) return conflictWith(loaded);
  // The form shows whole minutes. An untouched time keeps its stored instant.
  const same = (stored: string, name: string) =>
    localMinute(new Date(stored), timezone) === text(form, name);
  const timeChanged = !(
    same(event.starts_at, "starts_at") && same(event.ends_at, "ends_at")
  );

  if (!target.later) {
    const { kind, title, description, subject_id } = input.values;
    const { starts_at, ends_at } = timeChanged ? input.values : event;
    const { warning } = await overlapWarning(
      session,
      [
        {
          key: event.id,
          title,
          start: Date.parse(starts_at),
          end: Date.parse(ends_at),
          moved: timeChanged,
        },
      ],
      form,
    );
    if (warning) return warning;
    const { data, error } = await session.client
      .from("planner_events")
      .update({ kind, title, description, subject_id, starts_at, ends_at })
      .eq("id", event.id)
      .eq("owner_id", session.owner)
      .eq("revision", target.revision)
      .select(eventColumns)
      .maybeSingle();
    if (error) return writeProblem(error.code);
    if (!data) return conflictWith(await load());
    return {
      success: true,
      message: "Event saved.",
      saved: storedEvent({
        event: data,
        events: events.map((other) => (other.id === data.id ? data : other)),
      }),
    };
  }

  const later = reviewLater(loaded, target);
  if (!later) return conflictWith(loaded);
  let rows = later.affected;
  if (timeChanged) {
    const planned = moveSeries(rows, event.id, enteredTimes(form), timezone);
    if ("error" in planned) return { message: seriesProblem(planned, timezone) };
    rows = planned.rows;
  }
  const byId = new Map(events.map((stored) => [stored.id, stored]));
  const fields = changedFields(event, input.values);
  // Keeps a stored instant that does not change exactly as it is.
  const instant = (at: number, stored: string | null) =>
    stored && Date.parse(stored) === at ? stored : iso(at);
  const planned = rows.flatMap((row) => {
    const stored = byId.get(row.id);
    if (!stored) return [];
    const { kind, title, description, subject_id } = { ...stored, ...fields };
    const change = {
      id: row.id,
      revision: row.revision,
      kind,
      title,
      description,
      subject_id,
      starts_at: instant(row.start, stored.starts_at),
      ends_at: instant(row.end, stored.ends_at),
      series_starts_at: instant(row.slotStart, stored.series_starts_at),
      series_ends_at: instant(row.slotEnd, stored.series_ends_at),
    };
    const moved =
      change.starts_at !== stored.starts_at || change.ends_at !== stored.ends_at;
    return [{ change, moved, key: row.id, title, start: row.start, end: row.end }];
  });
  const { warning } = await overlapWarning(session, planned, form);
  if (warning) return warning;
  const { data, error } = await session.client.rpc("update_planner_series", {
    target_series_id: target.seriesId as string,
    changes: planned.map(({ change }) => change),
  });
  if (error?.code === "PT409") return conflictWith(await load());
  if (error) return writeProblem(error.code);
  return {
    success: true,
    message: `${data} events saved.`,
    saved: storedEvent(await load()),
  };
}

async function removeEvents(
  session: Session,
  target: Target,
): Promise<PlannerActionState> {
  const load = () => loadEventAndSeries(session, target.id, target.seriesId);
  if (!target.later) {
    const { data, error } = await session.client
      .from("planner_events")
      .delete()
      .eq("id", target.id)
      .eq("owner_id", session.owner)
      .eq("revision", target.revision)
      .select("id");
    if (error) return writeProblem(error.code);
    return data.length
      ? { success: true, message: "Event removed." }
      : conflictWith(await load());
  }
  const loaded = await load();
  const later = reviewLater(loaded, target);
  if (!later) return conflictWith(loaded);
  const { data, error } = await session.client.rpc("remove_planner_series", {
    target_series_id: target.seriesId as string,
    targets: later.affected.map(({ id, revision }) => ({ id, revision })),
  });
  if (error?.code === "PT409") return conflictWith(await load());
  return error
    ? writeProblem(error.code)
    : { success: true, message: `${data} events removed.` };
}

export async function mutatePlannerEvent(
  _: PlannerActionState,
  form: FormData,
): Promise<PlannerActionState> {
  try {
    // Identity comes from verified Auth claims, never from submitted fields.
    const session = await taskClient(true);
    if (!session) return { message: signedOut };
    const operation = form.get("operation");
    let result: PlannerActionState;
    if (operation === "create") result = await createEvents(session, form);
    else {
      const target = readTarget(form);
      if (!target || (operation !== "edit" && operation !== "remove")) return errorState;
      result =
        operation === "edit"
          ? await editEvents(session, form, target)
          : await removeEvents(session, target);
    }
    if (result.success || result.conflict) revalidatePath("/planner");
    return result;
  } catch {
    return errorState;
  }
}
