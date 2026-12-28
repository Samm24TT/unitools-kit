"use client";

import { Repeat } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { calendarDay, localDate, spanLabel, weekdayName } from "@/lib/dates";
import { dayLabel } from "@/lib/planner";
import {
  isException,
  moveSeries,
  selectLater,
  seriesProblem,
  seriesRow,
  seriesSummary,
  type SeriesEvent,
  type SeriesRow,
} from "@/lib/planner-series";
import {
  draftFields,
  draftWhen,
  eventDraft,
  type Draft,
  type DraftField,
} from "./event-draft";
import type { PlannerEvent } from "@/lib/planner";

const events = (count: number) => (count === 1 ? "1 event" : `${count} events`);
const day = (row: SeriesRow, timezone: string) => {
  const date = localDate(new Date(row.start), timezone);
  return calendarDay(date, date);
};

/** "Weekly" or "Weekly, moved" on an entry. One event left is no series. */
export function WeeklyLabel({
  event,
  series,
}: {
  event: PlannerEvent;
  series: SeriesEvent[];
}) {
  if (series.length < 2) return null;
  return (
    <p className="flex items-start gap-1 text-xs">
      <Repeat aria-hidden size={12} className="mt-0.5 shrink-0" />
      {isException(seriesRow(event)) ? "Weekly, moved" : "Weekly"}
    </p>
  );
}

/** How many events the series has now, their dates, and this event's usual time. */
export function SeriesLine({
  event,
  series,
  timezone,
}: {
  event: PlannerEvent;
  series: SeriesEvent[];
  timezone: string;
}) {
  if (series.length < 2) return null;
  const { count, first, last } = seriesSummary(series.map(seriesRow), timezone);
  const row = seriesRow(event);
  const short = { day: "numeric", month: "short" } as const;
  const full = { ...short, year: "numeric" } as const;
  return (
    <div className="supporting grid gap-1">
      <p className="flex items-start gap-2">
        <Repeat aria-hidden size={14} className="mt-0.5 shrink-0" />
        <span>
          Weekly series: {events(count)},{" "}
          {dayLabel(first, first.slice(0, 4) === last.slice(0, 4) ? short : full)} to{" "}
          {dayLabel(last, full)}
        </span>
      </p>
      {isException(row) && (
        <p className="ps-5.5">
          Moved. Usually {spanLabel({ start: row.slotStart, end: row.slotEnd }, timezone)}
        </p>
      )}
    </div>
  );
}

const names: Record<Exclude<DraftField, "when">, string> = {
  title: "title",
  kind: "type",
  subject_id: "subject",
  description: "description",
};

/** The two choices for an event with later ones. */
export function ScopeChoice({
  legend,
  later,
  onLater,
  thisEvent,
  laterEvents,
}: {
  legend: string;
  later: boolean;
  onLater: (later: boolean) => void;
  thisEvent?: string;
  laterEvents: string;
}) {
  const name = useId();
  return (
    <fieldset className="grid min-w-0 gap-1">
      <legend className="font-semibold">{legend}</legend>
      {[
        { value: false, label: "Only this event", detail: thisEvent },
        { value: true, label: "This and later ones in the series", detail: laterEvents },
      ].map(({ value, label, detail }) => (
        <label key={label} className="flex min-h-11 items-start gap-3 py-2.5">
          <input
            type="radio"
            name={name}
            className="mt-0.5 size-5 shrink-0 accent-(--brand)"
            checked={later === value}
            onChange={() => onLater(value)}
          />
          <span className="grid min-w-0">
            {label}
            {detail && <span className="supporting">{detail}</span>}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** What "this and later ones" would do with the current form, in words. */
export function LaterSummary({
  event,
  series,
  draft,
  timezone,
}: {
  event: PlannerEvent;
  series: SeriesEvent[];
  draft: Draft;
  timezone: string;
}) {
  const [all, setAll] = useState(false);
  const list = useId();
  const selection = selectLater(series.map(seriesRow), event.id);
  if (!selection) return null;
  const { affected, movedBefore, movedAfter } = selection;
  const opened = draftFields(eventDraft(event, timezone));
  const typed = draftFields(draft);
  const fields = (Object.keys(names) as (keyof typeof names)[]).filter(
    (field) => typed[field] !== opened[field],
  );
  const timeChanged = typed.when !== opened.when;
  const when = draftWhen(draft);
  const complete = Object.values(when).every(Boolean);
  const planned =
    timeChanged && complete ? moveSeries(affected, event.id, when, timezone) : null;
  const rows = planned && "rows" in planned ? planned.rows : affected;
  const before = new Map(affected.map((row) => [row.id, row]));
  const keeps = (row: SeriesRow) => {
    const old = before.get(row.id);
    return !timeChanged || (old?.start === row.start && old.end === row.end);
  };
  const moving = rows.filter((row) => !keeps(row));
  const sentences: string[] = [];
  if (planned && "error" in planned) sentences.push(seriesProblem(planned, timezone));
  else if (timeChanged && !complete)
    sentences.push("Enter the date and both times to see what moves.");
  else if (planned && moving.length) {
    const span = spanLabel(rows.find(({ id }) => id === event.id) ?? rows[0], timezone);
    const weeks = Math.abs(planned.weeks);
    const shift = weeks
      ? `, ${weeks === 1 ? "1 week" : `${weeks} weeks`} ${planned.weeks > 0 ? "later" : "earlier"}`
      : "";
    sentences.push(
      `Moves ${events(moving.length)} to ${weekdayName(when.startDate)}s, ${span.slice(span.indexOf(", ") + 2)}${shift}.`,
    );
  }
  if (fields.length)
    sentences.push(
      `Changes the ${fields
        .map((field) => names[field])
        .join(", ")
        .replace(/, ([^,]*)$/, " and $1")} of ${events(affected.length)}.`,
    );
  if (fields.length && !timeChanged) sentences.push("All times stay as they are.");
  if (!sentences.length)
    sentences.push("Nothing has changed yet. Later events get only what you change.");
  const crossed = new Set(movedBefore.map(({ id }) => id));
  const others = rows.filter(
    (row) =>
      timeChanged && row.id !== event.id && isException(row) && !crossed.has(row.id),
  ).length;
  if (others)
    sentences.push(
      others === 1
        ? "1 other event you moved on its own keeps its time."
        : `${others} other events you moved on their own keep their time.`,
    );
  return (
    <div className="grid min-w-0 gap-2 rounded-md bg-secondary p-3">
      <p aria-live="polite">{sentences.join(" ")}</p>
      {movedBefore.map((row) => (
        <p key={row.id}>
          <span className="block font-medium">
            {day(row, timezone)} {timeChanged ? "keeps its time" : "is included"}
          </span>
          Later in the series, but you moved it before this event.
        </p>
      ))}
      {movedAfter.map((row) => (
        <p key={row.id}>
          <span className="block font-medium">{day(row, timezone)} is not changed</span>
          Earlier in the series, but you moved it after this event.
        </p>
      ))}
      <Button
        type="button"
        variant="outline"
        className="min-h-11 w-fit"
        aria-expanded={all}
        aria-controls={list}
        onClick={() => setAll(!all)}
      >
        {all ? "Hide the events" : `Show all ${events(affected.length)}`}
      </Button>
      <ol id={list} hidden={!all} className="grid min-w-0 gap-1">
        {rows.map((row) => (
          <li key={row.id}>
            {spanLabel(row, timezone)}
            {isException(row) && row.id !== event.id && (
              <span className="supporting block">
                Moved on its own{timeChanged && ", keeps its time"}
              </span>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** The same choice for a removal, naming every event that was moved. */
export function removalNote(
  selection: NonNullable<ReturnType<typeof selectLater>>,
  timezone: string,
) {
  const { affected, movedAfter, opened } = selection;
  const list = (rows: SeriesRow[]) => rows.map((row) => day(row, timezone)).join(", ");
  const moved = affected.filter((row) => row !== opened && isException(row));
  return [
    `${events(affected.length)}.`,
    moved.length && `Includes ${list(moved)}, which you moved.`,
    movedAfter.length &&
      `${list(movedAfter)} ${movedAfter.length === 1 ? "stays" : "stay"}.`,
  ]
    .filter(Boolean)
    .join(" ");
}
