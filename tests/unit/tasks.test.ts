import { describe, expect, it } from "vitest";
import {
  deadlineInstant,
  dueTasks,
  filterTasks,
  taskInput,
  type Task,
} from "@/lib/tasks";

it("maps local deadlines explicitly and rejects calendar and DST ambiguities", () => {
  expect(deadlineInstant("2026-12-15T09:00", "Asia/Kuala_Lumpur")).toBe(
    "2026-12-15T01:00:00.000Z",
  );
  expect(deadlineInstant("2026-02-30T09:00", "Asia/Kuala_Lumpur")).toBeNull();
  expect(deadlineInstant("2026-11-01T01:30", "America/New_York")).toBeNull();
  expect(deadlineInstant("2026-03-08T02:30", "America/New_York")).toBeNull();
});

it("validates and normalizes the writable input fields", () => {
  const form = new FormData();
  for (const [name, value] of Object.entries({
    title: " Assignment ",
    description: "",
    priority: "2",
    subject_id: "",
    deadline: "",
  }))
    form.set(name, value);
  expect(taskInput(form, "Asia/Kuala_Lumpur")).toEqual({
    title: "Assignment",
    description: null,
    priority: 2,
    subject_id: null,
    due_at: null,
  });
  form.set("priority", "4");
  expect(taskInput(form, "Asia/Kuala_Lumpur")).toBeNull();
});

it("filters, sorts and counts against seven local calendar days", () => {
  const row: Task = {
    id: "a",
    owner_id: "owner",
    subject_id: null,
    title: "Assignment",
    description: null,
    priority: 2,
    status: "pending",
    revision: 1,
    due_at: "2026-12-21T15:59:00Z",
    completed_at: null,
    deleted_at: null,
    created_at: "2026-12-01T00:00Z",
    updated_at: "2026-12-01T00:00Z",
  };
  const tasks = [
    row,
    {
      ...row,
      id: "b",
      priority: 3,
      status: "in_progress",
      due_at: "2026-12-21T16:00:00Z",
    },
    { ...row, id: "c", status: "completed", due_at: "2026-12-14T00:00Z" },
    { ...row, id: "d", due_at: "2026-12-14T23:00Z" },
  ];
  expect(filterTasks(tasks, "assign", "", "", "priority").map((task) => task.id)).toEqual(
    ["b", "a", "c", "d"],
  );
  expect(filterTasks(tasks, "", "completed", "2", "deadline")).toEqual([tasks[2]]);
  const due = dueTasks(tasks, "Asia/Kuala_Lumpur", new Date("2026-12-15T00:00Z"));
  expect(due.open).toEqual({ overdue: 1, today: 0, upcoming: 1 });
  expect(due.upcoming).toEqual([row]);
});

it("filters by subject association", () => {
  const base = {
    owner_id: "owner",
    title: "Lab report",
    description: null,
    priority: 2,
    status: "pending",
    revision: 1,
    due_at: null,
    completed_at: null,
    deleted_at: null,
    created_at: "2026-12-01T00:00Z",
    updated_at: "2026-12-01T00:00Z",
  };
  const tasks: Task[] = [
    { ...base, id: "a", subject_id: "s1" },
    { ...base, id: "b", subject_id: null },
    { ...base, id: "c", subject_id: "s2" },
  ];
  const ids = (subject: string) =>
    filterTasks(tasks, "", "", "", "created", subject).map((task) => task.id);
  expect(ids("s1")).toEqual(["a"]);
  expect(ids("none")).toEqual(["b"]);
  expect(ids("")).toEqual(["a", "b", "c"]);
});

describe("dashboard deadline groups", () => {
  const timezone = "Asia/Kuala_Lumpur";
  // Saturday 19 December 2026, 14:00 in Kuala Lumpur.
  const now = new Date("2026-12-19T06:00:00Z");
  const task = (id: string, local: string | null, status = "pending"): Task => ({
    id,
    owner_id: "owner",
    subject_id: null,
    title: id,
    description: null,
    priority: 2,
    status,
    revision: 1,
    due_at: local && deadlineInstant(local, timezone),
    completed_at: null,
    deleted_at: null,
    created_at: "2026-12-01T00:00Z",
    updated_at: "2026-12-01T00:00Z",
  });
  const ids = (tasks: Task[]) => tasks.map(({ id }) => id);

  it("splits overdue, today and the rest of seven local calendar days", () => {
    const due = dueTasks(
      [
        task("last day", "2026-12-25T23:59"),
        task("eighth day", "2026-12-26T00:00"),
        task("tomorrow", "2026-12-20T00:00"),
        task("tonight", "2026-12-19T23:59"),
        task("this morning", "2026-12-19T09:00"),
        task("last week", "2026-12-12T09:00", "in_progress"),
        task("undated", null),
        task("finished", "2026-12-19T23:00", "completed"),
      ],
      timezone,
      now,
    );
    expect(ids(due.overdue)).toEqual(["last week", "this morning"]);
    expect(ids(due.today)).toEqual(["tonight"]);
    expect(ids(due.upcoming)).toEqual(["tomorrow", "last day"]);
    expect(due.open).toEqual({ overdue: 2, today: 1, upcoming: 2 });
    expect([due.firstUpcomingDay, due.lastUpcomingDay]).toEqual([
      "2026-12-20",
      "2026-12-25",
    ]);
  });

  it("keeps a task ticked a moment ago in place without counting it as open", () => {
    const tasks = [
      task("tonight", "2026-12-19T23:59", "completed"),
      task("older", "2026-12-19T20:00", "completed"),
    ];
    const due = dueTasks(tasks, timezone, now, new Set(["tonight"]));
    expect(ids(due.today)).toEqual(["tonight"]);
    expect(due.open.today).toBe(0);
  });

  it("uses a rolling window rather than the Monday reporting week", () => {
    // Monday 21 December starts a new reporting week but is two days away.
    const due = dueTasks([task("monday", "2026-12-21T09:00")], timezone, now);
    expect(ids(due.upcoming)).toEqual(["monday"]);
  });
});
