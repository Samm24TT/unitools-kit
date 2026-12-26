"use client";

import { ChevronDown, ChevronUp } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { clockTime } from "@/lib/dates";
import { eventKindLabels, eventTimeLabel, type EventKind } from "@/lib/planner";
import { nextScheduleChange, todaySchedule, type ScheduledEvent } from "@/lib/schedule";
import type { Subject } from "@/lib/subjects";

const listLimit = 5;

export type TodayEvents = {
  timezone: string;
  events: ScheduledEvent[];
  /** The instant the student's local day ends. */
  dayEnd: number;
  hasAnyEvent: boolean;
};

/**
 * The current instant, starting from the one the server rendered so both sides
 * agree. It moves on when an event starts or ends and when the student returns
 * to the tab. The page heading loads the new day at midnight.
 */
function useScheduleClock({ events, dayEnd }: TodayEvents, now: string) {
  const [instant, setInstant] = useState(() => Date.parse(now));
  useEffect(() => {
    let timer: number | undefined;
    const update = () => {
      window.clearTimeout(timer);
      const current = Date.now();
      setInstant(current);
      const change = nextScheduleChange(events, current, dayEnd);
      if (change !== null) timer = window.setTimeout(update, change - current);
    };
    // Browsers slow or stop timers in a hidden tab, so catch up on return.
    const onVisible = () => {
      if (document.visibilityState === "visible") update();
    };
    update();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [events, dayEnd, now]);
  return instant;
}

const kindLabel = (item: ScheduledEvent) => eventKindLabels[item.event.kind as EventKind];

function EventList({
  title,
  items,
  timezone,
  finished,
}: {
  title: string;
  items: ScheduledEvent[];
  timezone: string;
  finished?: boolean;
}) {
  if (!items.length) return null;
  return (
    <div className="schedule-group" data-finished={finished || undefined}>
      <h3>
        {title} ({items.length})
      </h3>
      <ul>
        {items.slice(0, listLimit).map((item) => (
          <li key={item.event.id}>
            <p>{item.event.title}</p>
            <p className="supporting">
              {eventTimeLabel(item, timezone)} · {kindLabel(item)}
            </p>
          </li>
        ))}
      </ul>
      {items.length > listLimit && (
        <Link className="schedule-link" href="/planner">
          View all {items.length}
          <span className="sr-only"> in the planner: {title}</span>
        </Link>
      )}
    </div>
  );
}

function Schedule({
  today,
  subjects,
  now,
}: {
  today: TodayEvents;
  subjects: Subject[];
  now: string;
}) {
  const { events, timezone, hasAnyEvent } = today;
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const { ongoing, next, later, finished } = todaySchedule(
    events,
    useScheduleClock(today, now),
  );
  // Phones start with one event under way and the next one.
  const hidden = Math.max(ongoing.length - 1, 0) + later.length + finished.length;
  const details = next && [
    subjects.find(({ id }) => id === next.event.subject_id)?.name,
    next.event.description,
  ];
  return (
    <section
      aria-labelledby="today-schedule"
      className="today-schedule"
      data-open={open || undefined}
    >
      <div className="schedule-heading">
        <h2 id="today-schedule" className="text-lg font-semibold">
          Today’s schedule
        </h2>
        {hidden > 0 && (
          <button
            ref={toggle}
            type="button"
            className="schedule-link schedule-toggle"
            aria-expanded={open}
            aria-controls="today-schedule-events"
            onClick={() => setOpen(!open)}
          >
            {open ? "Show less" : `Show all (${events.length})`}
            <span className="sr-only"> of today’s events</span>
            {open ? (
              <ChevronUp aria-hidden size={16} />
            ) : (
              <ChevronDown aria-hidden size={16} />
            )}
          </button>
        )}
        <Link
          className="schedule-link"
          data-beside-toggle={hidden > 0 || undefined}
          href="/planner"
        >
          Open planner
        </Link>
      </div>
      <div id="today-schedule-events" className="schedule-body">
        <div className="schedule-lead">
          {ongoing.length > 0 && (
            <ul className="schedule-ongoing" aria-label="Happening now">
              {ongoing.map((item, index) => (
                <li key={item.event.id} data-kind={item.event.kind}>
                  <span className="schedule-tag">Now</span>
                  <span className="schedule-current">
                    <span className="schedule-title">{item.event.title}</span>
                    <span className="supporting">
                      {item.endsAfter
                        ? eventTimeLabel(item, timezone)
                        : `until ${clockTime(item.event.ends_at, timezone)}`}
                    </span>
                  </span>
                  {index === 0 && ongoing.length > 1 && (
                    <button
                      type="button"
                      className="schedule-link schedule-more"
                      aria-expanded={open}
                      aria-controls="today-schedule-events"
                      onClick={() => {
                        setOpen(true);
                        // This button goes away, so focus moves to "Show less".
                        toggle.current?.focus();
                      }}
                    >
                      +{ongoing.length - 1} more
                      <span className="sr-only"> happening now</span>
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {next && details ? (
            <div className="schedule-next">
              <p className="schedule-when">
                <span>{next.event.kind === "class" ? "Next class" : "Next"}</span>
                <span>{eventTimeLabel(next, timezone)}</span>
              </p>
              <h3>{next.event.title}</h3>
              <p className="schedule-details supporting">
                {(next.event.kind === "class" ? details : [kindLabel(next), ...details])
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
          ) : (
            <p className="text-muted-foreground">
              {events.length
                ? "Nothing else today."
                : hasAnyEvent
                  ? "Nothing scheduled today."
                  : "Nothing scheduled today. Add your classes in the planner to see them here."}
            </p>
          )}
        </div>
        {later.length + finished.length > 0 && (
          <div className="schedule-rest">
            <EventList title="Later today" items={later} timezone={timezone} />
            <EventList title="Finished" items={finished} timezone={timezone} finished />
          </div>
        )}
      </div>
    </section>
  );
}

/** Today's planner events by what is happening now, next, later and finished. */
export function TodaySchedule({
  today,
  subjects = [],
  now,
}: {
  /** Null when the planner could not be read. */
  today: TodayEvents | null;
  subjects?: Subject[];
  /** The instant the server rendered. */
  now: string;
}) {
  if (today) return <Schedule today={today} subjects={subjects} now={now} />;
  return (
    <section aria-labelledby="today-schedule" className="today-schedule">
      <div className="schedule-heading">
        <h2 id="today-schedule" className="text-lg font-semibold">
          Today’s schedule
        </h2>
        <Link className="schedule-link" href="/dashboard" prefetch={false}>
          Retry
        </Link>
      </div>
      <p role="alert">Today’s schedule is temporarily unavailable.</p>
    </section>
  );
}
