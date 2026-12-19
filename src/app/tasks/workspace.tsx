"use client";

import { ListTodo, Search, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { EmptyState, PageHeading } from "@/components/layout/presentation";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { control } from "@/features/tasks/task-form";
import { AddTaskButton, TaskManager } from "@/features/tasks/task-manager";
import { TaskRow } from "@/features/tasks/task-row";
import { useDayRefresh } from "@/features/tasks/use-day-refresh";
import type { Subject } from "@/lib/subjects";
import { filterTasks, priorityLabels, statusLabels, type Task } from "@/lib/tasks";

const noFilters = { search: "", status: "", priority: "", subject: "" };

export function TaskWorkspace({
  tasks,
  subjects,
  timezone,
  now,
  initialSubject = "",
}: {
  tasks: Task[];
  subjects: Subject[];
  timezone: string;
  /** The instant the server rendered, so both sides agree on "Today". */
  now: string;
  initialSubject?: string;
}) {
  const [filters, setFilters] = useState({ ...noFilters, subject: initialSubject });
  const [sort, setSort] = useState("deadline");
  const [showFilters, setShowFilters] = useState(false);
  // Rows changed in this view stay in the section they were in until the
  // filters change. Moving one would rebuild it mid-save, losing its focus, any
  // error message and the way to undo the change.
  const [kept, setKept] = useState<ReadonlyMap<string, "open" | "done">>(new Map());
  useDayRefresh(now, timezone);

  const change = (values: Partial<typeof noFilters>) => {
    setFilters((previous) => ({ ...previous, ...values }));
    setKept(new Map());
  };
  const { search, status, priority, subject } = filters;
  const matches = filterTasks(tasks, search, "", priority, sort, subject);
  const section = (task: Task) =>
    kept.get(task.id) ?? (task.status === "completed" ? "done" : "open");
  const listed = matches.filter((task) =>
    status ? task.status === status || kept.has(task.id) : section(task) === "open",
  );
  const done = status ? [] : matches.filter((task) => section(task) === "done");
  const doneCount = done.filter((task) => task.status === "completed").length;
  const active = [status, priority, subject].filter(Boolean).length;
  const filtering = active > 0 || search.trim() !== "";
  const shown = listed.length + done.length;
  const renderedAt = new Date(now);
  const rows = (list: Task[], label: string) => (
    <ul className="task-list" aria-label={label}>
      {list.map((task) => (
        <TaskRow
          key={task.id}
          task={task}
          subject={subjects.find(({ id }) => id === task.subject_id)?.name}
          timezone={timezone}
          now={renderedAt}
          onTransition={(id) =>
            setKept((previous) =>
              previous.has(id) ? previous : new Map(previous).set(id, section(task)),
            )
          }
        />
      ))}
    </ul>
  );
  const select = (
    label: string,
    value: string,
    onChange: (value: string) => void,
    options: (readonly [string, string])[],
  ) => (
    <label className="grid min-w-0 gap-1">
      {label}
      <select
        className={control}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map(([option, text]) => (
          <option key={option} value={option}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <TaskManager tasks={tasks} subjects={subjects} timezone={timezone}>
      <PageHeading
        title="Tasks"
        description="Your coursework and deadlines."
        aside={<AddTaskButton />}
      />
      {tasks.length === 0 ? (
        <Card className="p-4">
          <EmptyState
            title="No tasks yet."
            description="Add your first assignment, reading or deadline to get started."
            icon={<ListTodo aria-hidden size={18} />}
          />
        </Card>
      ) : (
        <div className="grid min-w-0 gap-3">
          <div className="flex min-w-0 gap-2">
            <label className="relative min-w-0 flex-1">
              <span className="sr-only">Search titles</span>
              <Search
                aria-hidden
                size={16}
                className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground"
              />
              <input
                type="search"
                className={`${control} pl-9`}
                placeholder="Search tasks"
                value={search}
                onChange={(event) => change({ search: event.target.value })}
              />
            </label>
            <Button
              type="button"
              variant="outline"
              className="min-h-11 md:hidden"
              aria-expanded={showFilters}
              aria-controls="task-filters"
              onClick={() => setShowFilters(!showFilters)}
            >
              <SlidersHorizontal aria-hidden /> Filters{active > 0 && ` (${active})`}
            </Button>
          </div>
          <div
            id="task-filters"
            className={`${showFilters ? "grid" : "hidden"} min-w-0 grid-cols-2 gap-2 md:grid md:grid-cols-4`}
          >
            {select("Status", status, (value) => change({ status: value }), [
              ["", "All statuses"],
              ...Object.entries(statusLabels),
            ])}
            {select("Priority filter", priority, (value) => change({ priority: value }), [
              ["", "All priorities"],
              ...[1, 2, 3].map(
                (value) => [String(value), priorityLabels[value]] as const,
              ),
            ])}
            {subjects.length > 0 &&
              select("Subject filter", subject, (value) => change({ subject: value }), [
                ["", "All subjects"],
                ["none", "No subject"],
                ...subjects.map(({ id, name }) => [id, name] as const),
              ])}
            {select("Sort by", sort, setSort, [
              ["deadline", "Deadline"],
              ["priority", "Priority"],
              ["created", "Newest first"],
            ])}
          </div>
          {filtering && (
            <div className="flex flex-wrap items-center gap-x-2">
              <p role="status">
                {shown
                  ? `Showing ${shown} of ${tasks.length} tasks.`
                  : "No tasks match these filters."}
              </p>
              <Button
                type="button"
                variant="link"
                className="min-h-11 px-1 underline"
                onClick={() => change(noFilters)}
              >
                Clear filters
              </Button>
            </div>
          )}
          {listed.length > 0
            ? rows(listed, status === "completed" ? "Completed tasks" : "Open tasks")
            : !filtering && <p>No open tasks. Everything here is done.</p>}
          {done.length > 0 && (
            <details className="completed-tasks" open={listed.length === 0}>
              <summary>Completed ({doneCount})</summary>
              {rows(done, "Completed tasks")}
            </details>
          )}
          <p className="supporting">Times are in {timezone}.</p>
        </div>
      )}
    </TaskManager>
  );
}
