"use client";

import Link from "next/link";
import { useActionState, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  dayLabel,
  eventKindLabels,
  eventKinds,
  type DayItem,
  type PlannerEvent,
  shownDay,
  type WeekDay,
} from "@/lib/planner";
import { calendarDay, clockTime, localDate } from "@/lib/dates";
import { focusFirst } from "@/components/ui/status-toast";
import { DayStrip } from "@/features/planner/day-strip";
import { localMinute, statusLabels } from "@/lib/tasks";
import { mutatePlannerEvent, type PlannerActionState } from "./actions";

const control =
  "min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

type Subjects = { id: string; name: string }[];
type PlacedDay = WeekDay & { items: DayItem[] };
type FormValues = Partial<Record<string, string>>;
type FormState = PlannerActionState & { values?: FormValues; attempt?: number };

function Feedback({ message, success }: { message?: string; success?: boolean }) {
  return message ? <p role={success ? "status" : "alert"}>{message}</p> : null;
}

function EventForm({
  event,
  subjects,
  timezone,
  onSaved,
}: {
  event?: PlannerEvent;
  subjects: Subjects;
  timezone: string;
  /** Receives the local day the saved event starts on. */
  onSaved: (date: string) => void;
}) {
  // React resets a form after its action settles. Correctable failures return
  // the submitted values, and a new key remounts the form so the reset restores
  // them.
  async function submit(previous: FormState, form: FormData): Promise<FormState> {
    const result = await mutatePlannerEvent({}, form);
    const start = form.get("starts_at");
    if (result.success && typeof start === "string") onSaved(start.slice(0, 10));
    if (!result.retain) return result;
    const values: FormValues = {};
    for (const [name, value] of form) if (typeof value === "string") values[name] = value;
    return { ...result, values, attempt: (previous.attempt ?? 0) + 1 };
  }
  const [state, action, pending] = useActionState(submit, {});
  const values = state.values;
  const local = (instant?: string) =>
    instant ? localMinute(new Date(instant), timezone) : "";
  return (
    <form
      key={state.attempt ?? 0}
      action={action}
      className="grid min-w-0 gap-3"
      aria-busy={pending}
      aria-label={event ? `Edit ${event.title}` : "Add event"}
    >
      <input type="hidden" name="operation" value={event ? "edit" : "create"} />
      {event && (
        <>
          <input type="hidden" name="id" value={event.id} />
          <input type="hidden" name="revision" value={event.revision} />
        </>
      )}
      <label className="grid gap-1">
        Title
        <input
          className={control}
          name="title"
          required
          maxLength={200}
          defaultValue={values?.title ?? event?.title ?? ""}
        />
      </label>
      <label className="grid gap-1">
        Type
        <select
          className={control}
          name="kind"
          defaultValue={values?.kind ?? event?.kind ?? "class"}
        >
          {eventKinds.map((kind) => (
            <option key={kind} value={kind}>
              {eventKindLabels[kind]}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1">
        Starts ({timezone})
        <input
          className={control}
          type="datetime-local"
          name="starts_at"
          required
          defaultValue={values?.starts_at ?? local(event?.starts_at)}
        />
      </label>
      <label className="grid gap-1">
        Ends ({timezone})
        <input
          className={control}
          type="datetime-local"
          name="ends_at"
          required
          defaultValue={values?.ends_at ?? local(event?.ends_at)}
        />
      </label>
      <label className="grid gap-1">
        Subject (optional)
        <select
          className={control}
          name="subject_id"
          defaultValue={values?.subject_id ?? event?.subject_id ?? ""}
        >
          <option value="">No subject</option>
          {subjects.map((subject) => (
            <option key={subject.id} value={subject.id}>
              {subject.name}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1">
        Description (optional)
        <textarea
          className={control}
          name="description"
          maxLength={4000}
          defaultValue={values?.description ?? event?.description ?? ""}
        />
      </label>
      <Button className="min-h-11 w-fit" disabled={pending}>
        {pending ? "Saving…" : event ? "Save changes" : "Add event"}
      </Button>
      <Feedback {...state} />
    </form>
  );
}

function RemoveEvent({ event }: { event: PlannerEvent }) {
  const [state, action, pending] = useActionState(mutatePlannerEvent, {});
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="grid gap-2">
      <Button
        className="min-h-11 w-fit"
        type="button"
        variant="ghost"
        disabled={pending}
        aria-expanded={confirm}
        onClick={() => setConfirm(!confirm)}
      >
        Remove event
      </Button>
      {confirm && (
        <form
          action={action}
          aria-label={`Confirm removal of ${event.title}`}
          className="flex flex-wrap items-center gap-2"
        >
          <input type="hidden" name="operation" value="remove" />
          <input type="hidden" name="id" value={event.id} />
          <input type="hidden" name="revision" value={event.revision} />
          <p className="basis-full">Remove this event? This cannot be undone.</p>
          <Button disabled={pending} variant="destructive" className="min-h-11">
            Confirm removal
          </Button>
          <Button
            disabled={pending}
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={() => setConfirm(false)}
          >
            Cancel
          </Button>
        </form>
      )}
      {pending && <p role="status">Removing…</p>}
      <Feedback {...state} />
    </div>
  );
}

function EventItem({
  item,
  subjects,
  timezone,
  onEdit,
}: {
  item: Extract<DayItem, { type: "event" }>;
  subjects: Subjects;
  timezone: string;
  onEdit: (id: string, opener: HTMLElement) => void;
}) {
  const { event, startsBefore, endsAfter } = item;
  const start = clockTime(event.starts_at, timezone);
  const end = clockTime(event.ends_at, timezone);
  const time =
    startsBefore && endsAfter
      ? "All day, continues"
      : startsBefore
        ? `Continues until ${end}`
        : endsAfter
          ? `${start}, continues`
          : `${start}–${end}`;
  const full = (instant: string) =>
    `${calendarDay(localDate(new Date(instant), timezone))}, ${clockTime(instant, timezone)}`;
  const subject = subjects.find(({ id }) => id === event.subject_id)?.name;
  return (
    <div className="event-item" data-kind={event.kind}>
      <p className="supporting">
        {time}
        <span className="sr-only">
          {" "}
          (from {full(event.starts_at)} to {full(event.ends_at)})
        </span>
      </p>
      <h4 className="break-words font-medium">
        <button
          type="button"
          className="event-open"
          data-edit-event={event.id}
          aria-haspopup="dialog"
          onClick={({ currentTarget }) => onEdit(event.id, currentTarget)}
        >
          {event.title}
        </button>
      </h4>
      <p className="supporting break-words">
        {eventKindLabels[event.kind as keyof typeof eventKindLabels]}
        {subject && ` · ${subject}`}
      </p>
      {event.description && (
        <p className="supporting whitespace-pre-wrap break-words">{event.description}</p>
      )}
    </div>
  );
}

function DeadlineItem({
  item,
  timezone,
}: {
  item: Extract<DayItem, { type: "deadline" }>;
  timezone: string;
}) {
  const { task } = item;
  const completed = task.status === "completed";
  return (
    <div className="event-item" data-kind="deadline" data-status={task.status}>
      <p className="supporting">Due {clockTime(item.at, timezone)}</p>
      <Link
        href="/tasks"
        className={
          completed
            ? "break-words text-muted-foreground [text-decoration-line:underline_line-through]"
            : "break-words font-medium underline"
        }
      >
        {task.title}
        <span className="sr-only"> (task deadline{completed ? ", completed" : ""})</span>
      </Link>
      <Badge variant={completed ? "outline" : "secondary"}>
        {statusLabels[task.status as keyof typeof statusLabels]}
      </Badge>
    </div>
  );
}

export function PlannerWorkspace({
  timezone,
  monday,
  isCurrentWeek,
  rejected,
  previous,
  next,
  today,
  days,
  subjects,
}: {
  timezone: string;
  monday: string;
  isCurrentWeek: boolean;
  rejected: boolean;
  previous: string | null;
  next: string | null;
  today: string;
  days: PlacedDay[];
  subjects: Subjects;
}) {
  const sunday = days[6]?.date ?? monday;
  const weekLabel = `${dayLabel(monday, { day: "numeric", month: "short" })} – ${dayLabel(sunday, { day: "numeric", month: "short", year: "numeric" })}`;
  const empty = days.every((weekDay) => weekDay.items.length === 0);
  // One edit sheet for the workspace, keyed by event, so it stays open when a
  // save moves the event to another day.
  const [editing, setEditing] = useState<string | null>(null);
  // Phones show one day at a time, starting with today. Wider screens ignore it.
  const [chosenDay, setChosenDay] = useState<string | null>(null);
  const dates = days.map(({ date }) => date);
  const day = shownDay(dates, chosenDay, today);
  const showDay = (date: string) => {
    if (dates.includes(date)) setChosenDay(date);
  };
  const lastEdited = useRef<{ id: string; opener: HTMLElement } | null>(null);
  const editingEvent = days
    .flatMap((weekDay) => weekDay.items)
    .find((item) => item.type === "event" && item.event.id === editing);
  const startEditing = (id: string, opener: HTMLElement) => {
    lastEdited.current = { id, opener };
    setEditing(id);
  };
  const navLink =
    "inline-flex min-h-11 items-center gap-1 rounded-md border border-input px-3 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
  return (
    <div className="grid min-w-0 gap-4">
      {rejected && (
        <p role="status">That week is not available. Showing the current week.</p>
      )}
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <CalendarDays size={18} aria-hidden /> Week of {weekLabel}
          </h2>
          <p className="text-sm text-muted-foreground">Times are shown in {timezone}.</p>
        </div>
        <Sheet>
          <SheetTrigger asChild>
            <Button className="min-h-11" data-add-event>
              <Plus aria-hidden size={18} /> Add event
            </Button>
          </SheetTrigger>
          <SheetContent className="overflow-y-auto">
            <SheetHeader>
              <SheetTitle>Add event</SheetTitle>
              <SheetDescription>Times are in {timezone}.</SheetDescription>
            </SheetHeader>
            <div className="px-4 pb-6">
              <EventForm subjects={subjects} timezone={timezone} onSaved={showDay} />
            </div>
          </SheetContent>
        </Sheet>
      </div>
      <nav aria-label="Week navigation" className="flex flex-wrap gap-2">
        {previous ? (
          <Link className={navLink} href={`/planner?week=${previous}`}>
            <ChevronLeft aria-hidden size={16} /> Previous
            <span className="max-sm:sr-only"> week</span>
          </Link>
        ) : (
          <span className={`${navLink} text-muted-foreground`} aria-disabled="true">
            <ChevronLeft aria-hidden size={16} /> Previous
            <span className="max-sm:sr-only"> week</span>
          </span>
        )}
        <Link
          className={navLink}
          href="/planner"
          aria-current={isCurrentWeek ? "page" : undefined}
        >
          This week
        </Link>
        {next ? (
          <Link className={navLink} href={`/planner?week=${next}`}>
            Next<span className="max-sm:sr-only"> week</span>{" "}
            <ChevronRight aria-hidden size={16} />
          </Link>
        ) : (
          <span className={`${navLink} text-muted-foreground`} aria-disabled="true">
            Next<span className="max-sm:sr-only"> week</span>{" "}
            <ChevronRight aria-hidden size={16} />
          </span>
        )}
      </nav>
      <div className="md:hidden">
        <DayStrip
          days={days.map(({ date, items }) => ({
            key: date,
            weekday: dayLabel(date, { weekday: "short" }),
            date: String(Number(date.slice(8))),
            label: dayLabel(date, { weekday: "short", day: "numeric", month: "short" }),
            items: items.length,
            today: date === today,
          }))}
          selected={day}
          onSelect={setChosenDay}
        />
      </div>
      {empty && <p role="status">No events or deadlines this week.</p>}
      <ol
        className="grid min-w-0 gap-3 xl:grid-cols-7"
        aria-label={`Week of ${weekLabel}`}
      >
        {days.map((weekDay) => {
          const isToday = weekDay.date === today;
          return (
            <li
              key={weekDay.date}
              className={weekDay.date === day ? "min-w-0" : "min-w-0 max-md:hidden"}
            >
              <section
                aria-labelledby={`day-${weekDay.date}`}
                className={
                  isToday
                    ? "grid min-w-0 gap-2 rounded-lg border-2 border-(--current-day) p-2"
                    : "grid min-w-0 gap-2 rounded-lg border p-2"
                }
              >
                <h3
                  id={`day-${weekDay.date}`}
                  className={
                    isToday
                      ? "font-semibold underline underline-offset-4"
                      : "font-semibold"
                  }
                  aria-current={isToday ? "date" : undefined}
                >
                  {dayLabel(weekDay.date, {
                    weekday: "short",
                    day: "numeric",
                    month: "short",
                  })}
                  {isToday && <span className="sr-only"> (today)</span>}
                </h3>
                {weekDay.items.length ? (
                  <ul className="grid min-w-0 gap-2">
                    {weekDay.items.map((item) => (
                      <li
                        key={`${item.type}-${item.type === "event" ? item.event.id : item.task.id}`}
                        className="min-w-0"
                      >
                        {item.type === "event" ? (
                          <EventItem
                            item={item}
                            subjects={subjects}
                            timezone={timezone}
                            onEdit={startEditing}
                          />
                        ) : (
                          <DeadlineItem item={item} timezone={timezone} />
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">Nothing scheduled</p>
                )}
              </section>
            </li>
          );
        })}
      </ol>
      <Sheet open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <SheetContent
          className="overflow-y-auto"
          onCloseAutoFocus={(event) => {
            // Return focus to the entry that was opened, or to the event wherever
            // it now appears, or to Add event when it was removed or left this week.
            event.preventDefault();
            focusFirst([
              lastEdited.current?.opener ?? null,
              `[data-edit-event="${lastEdited.current?.id}"]`,
              "[data-add-event]",
            ]);
          }}
        >
          <SheetHeader>
            <SheetTitle>Edit event</SheetTitle>
            <SheetDescription>Times are in {timezone}.</SheetDescription>
          </SheetHeader>
          <div className="grid gap-4 px-4 pb-6">
            {editingEvent?.type === "event" ? (
              <>
                <EventForm
                  key={editingEvent.event.id}
                  event={editingEvent.event}
                  subjects={subjects}
                  timezone={timezone}
                  onSaved={showDay}
                />
                <RemoveEvent
                  key={`remove-${editingEvent.event.id}`}
                  event={editingEvent.event}
                />
              </>
            ) : (
              <p role="status">This event was removed or is no longer in this week.</p>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
