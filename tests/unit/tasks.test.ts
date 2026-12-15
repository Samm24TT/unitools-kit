import { expect, it } from "vitest";
import {
  deadlineInstant,
  filterTasks,
  taskInput,
  taskSummary,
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
  expect(taskSummary(tasks, "Asia/Kuala_Lumpur", new Date("2026-12-15T00:00Z"))).toEqual({
    active: 3,
    inProgress: 1,
    completed: 1,
    overdue: 1,
    upcoming: [row],
  });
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
