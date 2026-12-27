"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import type { PlannerActionState, StoredEvent } from "@/app/planner/actions";
import { Button } from "@/components/ui/button";
import { calendarDay, localDate, weekdayName } from "@/lib/dates";
import {
  addDays,
  dayLabel,
  endNotAfterStart,
  eventKindLabels,
  eventKinds,
  isCalendarDate,
  joinEventTimes,
  type PlannerEvent,
} from "@/lib/planner";
import {
  changedSince,
  countSeries,
  selectLater,
  seriesProblem,
  seriesRow,
} from "@/lib/planner-series";
import { control } from "@/features/tasks/task-form";
import {
  eventDraft,
  fieldLabel,
  newDraft,
  rebaseDraft,
  type Draft,
  type DraftField,
  type Subjects,
} from "./event-draft";
import { Notice, OverlapNotice } from "./event-notices";
import { RemoveEvent } from "./remove-event";
import { LaterSummary, ScopeChoice, SeriesLine } from "./series-notes";
import { usePlannerSave } from "./use-planner-save";

type Hints = Partial<Record<DraftField, string>>;
type Change = (values: Partial<Draft>) => void;

function Feedback({ message, success }: PlannerActionState) {
  return message ? <p role={success ? "status" : "alert"}>{message}</p> : null;
}

/** The form's fields as the server reads them. */
function submittedForm(event: FormEvent<HTMLFormElement>) {
  // The pressed button is included, because "Save anyway" carries what it confirms.
  const { submitter } = event.nativeEvent as SubmitEvent;
  const form = new FormData(event.currentTarget, submitter);
  joinEventTimes(form);
  return form;
}
const withoutOverlaps = (result: PlannerActionState) => ({
  ...result,
  overlaps: undefined,
});

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: (describedBy: string | undefined) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="grid min-w-0 gap-1">
      <label className="grid min-w-0 gap-1">
        {label}
        {children(hint ? id : undefined)}
      </label>
      {hint && (
        <p id={id} className="supporting break-words">
          {hint}
        </p>
      )}
    </div>
  );
}

/**
 * One date and two times, because most events end on the day they start. The
 * end date appears only for an event that ends on another day.
 */
function EventWhen({
  draft,
  onChange,
  endFirst,
  hint,
}: {
  draft: Draft;
  onChange: Change;
  endFirst: boolean;
  hint?: string;
}) {
  const hintId = useId();
  return (
    <>
      <label className="grid min-w-0 gap-1">
        {draft.otherDay ? "Start date" : "Date"}
        <input
          className={control}
          type="date"
          name="start_date"
          required
          aria-describedby={hint ? hintId : undefined}
          value={draft.startDate}
          onChange={({ target }) => onChange({ startDate: target.value })}
        />
      </label>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <label className="grid min-w-0 gap-1">
          Starts
          <input
            className={control}
            type="time"
            name="start_time"
            required
            value={draft.startTime}
            onChange={({ target }) => onChange({ startTime: target.value })}
          />
        </label>
        <label className="grid min-w-0 gap-1">
          Ends
          <input
            className={control}
            type="time"
            name="end_time"
            required
            value={draft.endTime}
            onChange={({ target }) => onChange({ endTime: target.value })}
          />
        </label>
      </div>
      {hint && (
        <p id={hintId} className="supporting break-words">
          {hint}
        </p>
      )}
      <div>
        <label className="flex min-h-11 w-fit items-center gap-3">
          <input
            className="size-5 accent-(--brand)"
            type="checkbox"
            name="other_day"
            checked={draft.otherDay}
            aria-describedby={endFirst ? "event-other-day-hint" : undefined}
            onChange={({ target }) =>
              onChange({
                otherDay: target.checked,
                ...(!draft.endDate &&
                  isCalendarDate(draft.startDate) && {
                    endDate: addDays(draft.startDate, 1),
                  }),
              })
            }
          />
          Ends on another day
        </label>
        {endFirst && (
          <p id="event-other-day-hint" className="supporting">
            Tick this if the event ends on a later day.
          </p>
        )}
      </div>
      {draft.otherDay && (
        <label className="grid min-w-0 gap-1">
          End date
          <input
            className={control}
            type="date"
            name="end_date"
            required
            value={draft.endDate}
            onChange={({ target }) => onChange({ endDate: target.value })}
          />
        </label>
      )}
    </>
  );
}

/** The number of weekly events, or why the last date does not work. */
function plannedSeries(draft: Draft, timezone: string) {
  if (!draft.repeat || !isCalendarDate(draft.startDate)) return null;
  if (!isCalendarDate(draft.lastDate)) return null;
  const planned = countSeries(draft.startDate, draft.lastDate);
  return "error" in planned ? { problem: seriesProblem(planned, timezone) } : planned;
}

function RepeatWeekly({
  draft,
  onChange,
  planned,
}: {
  draft: Draft;
  onChange: Change;
  planned: ReturnType<typeof plannedSeries>;
}) {
  const note = useId();
  const problem = planned && "problem" in planned;
  const sameYear =
    planned && !problem && planned.lastDate.slice(0, 4) === draft.startDate.slice(0, 4);
  return (
    <>
      <label className="flex min-h-11 w-fit items-center gap-3">
        <input
          className="size-5 accent-(--brand)"
          type="checkbox"
          name="repeat"
          checked={draft.repeat}
          onChange={({ target }) => onChange({ repeat: target.checked })}
        />
        Repeat weekly
      </label>
      {draft.repeat && (
        <div className="grid min-w-0 gap-1">
          <label className="grid min-w-0 gap-1">
            Last date
            <input
              className={problem ? `${control} border-destructive` : control}
              type="date"
              name="last_date"
              required
              aria-invalid={problem || undefined}
              aria-describedby={note}
              value={draft.lastDate}
              onChange={({ target }) => onChange({ lastDate: target.value })}
            />
          </label>
          <p
            id={note}
            aria-live="polite"
            className={problem ? "text-xs text-destructive" : "supporting"}
          >
            {!planned
              ? "The final event is on or before this date. At most 26 events."
              : "problem" in planned
                ? planned.problem
                : `${planned.count} events: every ${weekdayName(draft.startDate)} from ${dayLabel(draft.startDate, { day: "numeric", month: "short", ...(!sameYear && { year: "numeric" }) })} to ${dayLabel(planned.lastDate, { day: "numeric", month: "short", year: "numeric" })}.`}
          </p>
        </div>
      )}
    </>
  );
}

function EventFields({
  draft,
  onChange,
  subjects,
  endFirst,
  hints = {},
  children,
}: {
  draft: Draft;
  onChange: Change;
  subjects: Subjects;
  endFirst: boolean;
  hints?: Hints;
  /** Shown after the times. */
  children?: ReactNode;
}) {
  return (
    <>
      <Field label="Title" hint={hints.title}>
        {(describedBy) => (
          <input
            className={control}
            name="title"
            required
            maxLength={200}
            aria-describedby={describedBy}
            value={draft.title}
            onChange={({ target }) => onChange({ title: target.value })}
          />
        )}
      </Field>
      <Field label="Type" hint={hints.kind}>
        {(describedBy) => (
          <select
            className={control}
            name="kind"
            aria-describedby={describedBy}
            value={draft.kind}
            onChange={({ target }) => onChange({ kind: target.value })}
          >
            {eventKinds.map((kind) => (
              <option key={kind} value={kind}>
                {eventKindLabels[kind]}
              </option>
            ))}
          </select>
        )}
      </Field>
      <EventWhen
        draft={draft}
        onChange={onChange}
        endFirst={endFirst}
        hint={hints.when}
      />
      {children}
      <Field label="Subject (optional)" hint={hints.subject_id}>
        {(describedBy) => (
          <select
            className={control}
            name="subject_id"
            aria-describedby={describedBy}
            value={draft.subject_id}
            onChange={({ target }) => onChange({ subject_id: target.value })}
          >
            <option value="">No subject</option>
            {subjects.map((subject) => (
              <option key={subject.id} value={subject.id}>
                {subject.name}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="Description (optional)" hint={hints.description}>
        {(describedBy) => (
          <textarea
            className={control}
            name="description"
            maxLength={4000}
            aria-describedby={describedBy}
            value={draft.description}
            onChange={({ target }) => onChange({ description: target.value })}
          />
        )}
      </Field>
    </>
  );
}

/** A change of these does not affect which overlaps a save creates. */
const textFields = new Set<string>(["title", "kind", "subject_id", "description"]);
const changesTime = (values: Partial<Draft>) =>
  Object.keys(values).some((field) => !textFields.has(field));

/** Save, or "Save anyway" once the overlaps are on screen. */
function SaveButtons({
  label,
  pending,
  overlaps,
}: {
  label: string;
  pending: boolean;
  overlaps: PlannerActionState["overlaps"];
}) {
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        className="min-h-11 w-fit"
        disabled={pending}
        {...(overlaps && { name: "confirm", value: overlaps.confirm })}
      >
        {pending ? "Saving…" : overlaps ? "Save anyway" : label}
      </Button>
      {overlaps && (
        <Button
          type="button"
          variant="ghost"
          className="min-h-11 w-fit"
          disabled={pending}
          onClick={({ currentTarget }) =>
            currentTarget.form
              ?.querySelector<HTMLInputElement>('input[name="start_time"]')
              ?.focus()
          }
        >
          Change the time
        </Button>
      )}
    </div>
  );
}

export function AddEvent({
  date,
  subjects,
  timezone,
  onSaved,
}: {
  /** The day the planner is showing, where a new event starts. */
  date: string;
  subjects: Subjects;
  timezone: string;
  /** Receives the local day the saved event starts on. */
  onSaved: (date: string) => void;
}) {
  const [draft, setDraft] = useState(() => newDraft(date));
  // Names one series, so that sending it twice saves it once. Another series,
  // meaning any change to this one, gets another name.
  const [seriesId, setSeriesId] = useState(() => crypto.randomUUID());
  const [result, setResult] = useState<PlannerActionState>({});
  const { pending, send } = usePlannerSave((next) => {
    setResult(next);
    if (!next.success) return;
    onSaved(draft.startDate);
    // The next event is often on the same day, such as another class.
    setDraft(newDraft(draft.startDate));
    setSeriesId(crypto.randomUUID());
  });
  const planned = plannedSeries(draft, timezone);
  const change: Change = (values) => {
    setDraft((previous) => ({ ...previous, ...values }));
    setSeriesId(crypto.randomUUID());
    if (changesTime(values)) setResult(withoutOverlaps);
  };
  const label = !draft.repeat
    ? "Add event"
    : planned && "count" in planned
      ? `Add ${planned.count} events`
      : "Add events";
  return (
    <form
      className="grid min-w-0 gap-3"
      aria-busy={pending}
      aria-label="Add event"
      onSubmit={(event) => {
        event.preventDefault();
        if (planned && "problem" in planned)
          return event.currentTarget
            .querySelector<HTMLInputElement>('input[name="last_date"]')
            ?.focus();
        send(submittedForm(event));
      }}
    >
      <input type="hidden" name="operation" value="create" />
      <input type="hidden" name="series_id" value={seriesId} />
      <EventFields
        draft={draft}
        onChange={change}
        subjects={subjects}
        endFirst={result.message === endNotAfterStart && !draft.otherDay}
      >
        <RepeatWeekly draft={draft} onChange={change} planned={planned} />
      </EventFields>
      {result.overlaps && (
        <OverlapNotice
          key={result.overlaps.confirm}
          {...result.overlaps}
          timezone={timezone}
        />
      )}
      <SaveButtons label={label} pending={pending} overlaps={result.overlaps} />
      <Feedback {...result} />
    </form>
  );
}

/** What the student has to know after a conflict, beyond the fields' hints. */
type ConflictNote = { key: number; title: string; lines: string[] };

/**
 * Edits or removes one event, or it and the later ones of its series. The panel
 * keeps the version it was opened with, so a newer one is never overwritten
 * before the student has seen it.
 */
export function EditEvent({
  opened,
  subjects,
  timezone,
  onSaved,
}: {
  opened: StoredEvent & { event: PlannerEvent };
  subjects: Subjects;
  timezone: string;
  onSaved: (date: string) => void;
}) {
  const [stored, setStored] = useState(opened);
  const [draft, setDraft] = useState(() => eventDraft(opened.event, timezone));
  const [later, setLater] = useState(false);
  const [result, setResult] = useState<PlannerActionState>({});
  const [conflict, setConflict] = useState<ConflictNote | null>(null);
  const [hints, setHints] = useState<Hints>({});
  const [ended, setEnded] = useState<"removed" | "gone" | null>(null);
  const [removed, setRemoved] = useState("");
  const { event, series } = stored;

  const show = (current: PlannerEvent, others: StoredEvent["series"], next: Draft) => {
    setStored({ event: current, series: others });
    setDraft(next);
  };

  /** Brings the form up to date with a change made somewhere else. */
  const merge = (current: StoredEvent, nothing: "saved" | "removed") => {
    setResult({});
    const key = (conflict?.key ?? 0) + 1;
    if (!current.event) {
      setEnded("gone");
      setHints({});
      setConflict({
        key,
        title: `Nothing was ${nothing}`,
        lines: [
          "This event is no longer available. It may have been removed somewhere else. Your text is still here to copy, but it can’t be saved.",
        ],
      });
      return;
    }
    const before = eventDraft(event, timezone);
    const now = eventDraft(current.event, timezone);
    const merged = rebaseDraft(before, draft, now);
    const value = (field: DraftField, from: Draft) =>
      fieldLabel(field, from, subjects, timezone);
    const next: Hints = {};
    for (const field of merged.kept) next[field] = "Your change, not saved yet.";
    for (const field of merged.replaces)
      next[field] =
        `Changed somewhere else to ${value(field, now)}. Saving replaces it with yours.`;
    for (const field of merged.updated)
      next[field] = `Changed somewhere else. It was ${value(field, before)}.`;
    const difference = changedSince(series, current.series);
    const dates = (ids: string[], list: StoredEvent["series"]) =>
      list
        .filter(({ id }) => id !== event.id && ids.includes(id))
        .map(seriesRow)
        .sort((a, b) => a.start - b.start)
        .map(({ start }) => {
          const date = localDate(new Date(start), timezone);
          return calendarDay(date, date);
        })
        .join(", ");
    const changed = dates([...difference.changed, ...difference.added], current.series);
    const gone = dates(difference.removed, series);
    show(current.event, current.series, merged.draft);
    if (nothing === "saved" && merged.alreadySaved && !changed && !gone) {
      // The first answer was lost, but the change had arrived.
      setConflict(null);
      setHints({});
      setResult({ success: true, message: "Event saved." });
      return;
    }
    setHints(next);
    setConflict({
      key,
      title: `Nothing was ${nothing}`,
      lines: [
        current.event.revision === event.revision
          ? "The series changed somewhere else."
          : "This event changed somewhere else.",
        changed && `Also changed in the series: ${changed}.`,
        gone && `Removed from the series: ${gone}.`,
        merged.kept.length
          ? "What you entered is still here. Check it and save again."
          : "The form shows the newer version.",
      ].filter((line) => line !== ""),
    });
  };

  const { pending, send } = usePlannerSave((next) => {
    if (next.conflict) return merge(next.conflict, "saved");
    setResult(next);
    if (!next.success) return;
    setConflict(null);
    setHints({});
    setLater(false);
    if (next.saved?.event) {
      const saved = eventDraft(next.saved.event, timezone);
      show(next.saved.event, next.saved.series, saved);
      onSaved(saved.startDate);
    }
  });
  const clearOverlaps = () => setResult(withoutOverlaps);
  const change: Change = (values) => {
    setDraft((previous) => ({ ...previous, ...values }));
    if (changesTime(values)) clearOverlaps();
  };

  if (ended === "removed") return <p role="status">{removed}</p>;
  const selection = selectLater(series.map(seriesRow), event.id);
  const affected = selection?.affected ?? [];
  const hasLater = affected.length > 1;
  const withLater = later && hasLater;
  return (
    <div className="grid min-w-0 gap-4">
      <SeriesLine event={event} series={series} timezone={timezone} />
      {conflict && (
        <Notice key={conflict.key} title={conflict.title}>
          {conflict.lines.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </Notice>
      )}
      <form
        className="grid min-w-0 gap-3"
        aria-busy={pending}
        aria-label={`Edit ${event.title}`}
        onSubmit={(submitted) => {
          submitted.preventDefault();
          if (ended) return;
          send(submittedForm(submitted));
        }}
      >
        <input type="hidden" name="operation" value="edit" />
        <input type="hidden" name="id" value={event.id} />
        <input type="hidden" name="revision" value={event.revision} />
        <input type="hidden" name="series_id" value={event.series_id ?? ""} />
        {withLater && (
          <>
            <input type="hidden" name="scope" value="later" />
            <input
              type="hidden"
              name="seen"
              value={JSON.stringify(
                affected.map(({ id, revision }) => ({ id, revision })),
              )}
            />
          </>
        )}
        <EventFields
          draft={draft}
          onChange={change}
          subjects={subjects}
          hints={hints}
          endFirst={result.message === endNotAfterStart && !draft.otherDay}
        />
        {hasLater && !ended && (
          <div className="grid min-w-0 gap-2 border-t pt-3">
            <ScopeChoice
              legend="Apply changes to"
              later={later}
              onLater={(value) => {
                setLater(value);
                clearOverlaps();
              }}
              laterEvents={`${affected.length} events`}
            />
            {later && (
              <LaterSummary
                event={event}
                series={series}
                draft={draft}
                timezone={timezone}
              />
            )}
          </div>
        )}
        {result.overlaps && (
          <OverlapNotice
            key={result.overlaps.confirm}
            {...result.overlaps}
            timezone={timezone}
          />
        )}
        {!ended && (
          <SaveButtons
            label={withLater ? `Save ${affected.length} events` : "Save changes"}
            pending={pending}
            overlaps={result.overlaps}
          />
        )}
        {conflict && !ended && (
          <Button
            type="button"
            variant="ghost"
            className="min-h-11 w-fit"
            disabled={pending}
            onClick={() => {
              setDraft(eventDraft(event, timezone));
              setConflict(null);
              setHints({});
              clearOverlaps();
            }}
          >
            Discard my changes
          </Button>
        )}
        <Feedback {...result} />
      </form>
      {!ended && (
        <RemoveEvent
          event={event}
          selection={selection}
          timezone={timezone}
          onConflict={(current) => merge(current, "removed")}
          onRemoved={(message) => {
            setRemoved(message);
            setEnded("removed");
          }}
        />
      )}
    </div>
  );
}
