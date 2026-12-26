"use client";

import { ListTodo } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { EmptyState, PageHeading } from "@/components/layout/presentation";
import { Card } from "@/components/ui/card";
import { Statistic } from "@/features/dashboard/statistic";
import { AddTaskButton, TaskManager } from "@/features/tasks/task-manager";
import { TaskRow } from "@/features/tasks/task-row";
import { useDayRefresh } from "@/features/tasks/use-day-refresh";
import { calendarDay } from "@/lib/dates";
import type { Subject } from "@/lib/subjects";
import { dueTasks, type Task } from "@/lib/tasks";
import { GettingStarted, useGettingStarted, type SetupProgress } from "./getting-started";

const groupLimit = 5;

/**
 * The dashboard's live task lists and deadline counts. The counts come from the
 * same groups as the lists, so they always agree. `children` is the weekly
 * report and subject progress, rendered on the server.
 */
export function DueTasks({
  tasks,
  subjects,
  timezone,
  now,
  schedule,
  progress,
  children,
}: {
  tasks: Task[];
  subjects: Subject[];
  timezone: string;
  /** The instant the server rendered, so both sides agree on "Today". */
  now: string;
  /** Today's planner events, above the task lists. */
  schedule: ReactNode;
  /** The first steps already taken, or null when unknown. */
  progress: SetupProgress | null;
  children: ReactNode;
}) {
  // Rows ticked in this view stay in place so they can be unticked.
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
  useDayRefresh(now, timezone);
  const gettingStarted = useGettingStarted(progress) && progress && (
    <GettingStarted progress={progress} />
  );
  const renderedAt = new Date(now);
  const due = dueTasks(tasks, timezone, renderedAt, kept);

  const group = (
    id: string,
    title: string,
    list: Task[],
    open: number,
    note?: string,
  ) => (
    <section aria-labelledby={id} className="grid min-w-0 gap-2">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h2 id={id} className="text-lg font-semibold">
          {title}
        </h2>
        {note && <span className="supporting">{note}</span>}
      </div>
      <ul className="task-list" aria-labelledby={id}>
        {list.slice(0, groupLimit).map((task) => (
          <TaskRow
            key={task.id}
            task={task}
            subject={subjects.find(({ id }) => id === task.subject_id)?.name}
            timezone={timezone}
            now={renderedAt}
            heading="h3"
            labelOverdue={false}
            onTransition={(changed) =>
              setKept((previous) => new Set(previous).add(changed))
            }
          />
        ))}
      </ul>
      {list.length > groupLimit && (
        <Link className="flex min-h-11 w-fit items-center underline" href="/tasks">
          View all {open}
          <span className="sr-only"> tasks: {title}</span>
        </Link>
      )}
    </section>
  );
  const nothingDue = !due.overdue.length && !due.today.length && !due.upcoming.length;

  return (
    <TaskManager tasks={tasks} subjects={subjects} timezone={timezone}>
      <PageHeading
        title="Dashboard"
        description="What needs your attention."
        aside={<AddTaskButton />}
      />
      {schedule}
      <div className="dashboard-panels">
        <div className="grid min-w-0 gap-5">
          {tasks.length === 0 ? (
            gettingStarted || (
              <Card className="p-4">
                <EmptyState
                  title="No tasks yet."
                  description="Add an assignment with a deadline and it will show up here."
                  icon={<ListTodo aria-hidden size={18} />}
                />
              </Card>
            )
          ) : nothingDue ? (
            <Card className="gap-1 p-4">
              <h2 className="font-semibold">Nothing due in the next 7 days</h2>
              <p className="text-muted-foreground">
                Tasks without a deadline are on the{" "}
                <Link className="underline" href="/tasks">
                  Tasks page
                </Link>
                .
              </p>
            </Card>
          ) : (
            <>
              {due.overdue.length > 0 &&
                group("due-overdue", "Overdue", due.overdue, due.open.overdue)}
              {due.today.length > 0 ? (
                group("due-today", "Today", due.today, due.open.today)
              ) : (
                <section
                  aria-labelledby="due-today"
                  className="grid gap-1"
                  data-nothing-today
                >
                  <h2 id="due-today" className="text-lg font-semibold">
                    Today
                  </h2>
                  <p className="text-muted-foreground">Nothing else is due today.</p>
                </section>
              )}
              {due.upcoming.length > 0 &&
                group(
                  "due-upcoming",
                  "Next 7 days",
                  due.upcoming,
                  due.open.upcoming,
                  `Tomorrow to ${calendarDay(due.lastUpcomingDay, due.firstUpcomingDay)}`,
                )}
            </>
          )}
          {tasks.length > 0 && gettingStarted}
          <p className="supporting">Times are in {timezone}.</p>
        </div>
        <div className="grid min-w-0 gap-5">
          <section aria-labelledby="deadline-counts" className="grid gap-2">
            <h2 id="deadline-counts" className="text-lg font-semibold">
              Right now
            </h2>
            <dl className="grid grid-cols-2 gap-3" aria-label="Task statistics">
              <Statistic
                label="Due today"
                value={due.open.today}
                detail="Still to come today"
              />
              <Statistic
                label="Overdue"
                value={due.open.overdue}
                detail="Past their deadline"
                tone={due.open.overdue ? "error" : undefined}
              />
            </dl>
          </section>
          {children}
        </div>
      </div>
    </TaskManager>
  );
}
