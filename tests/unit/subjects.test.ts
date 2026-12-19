import { expect, it } from "vitest";
import { subjectName, subjectStatistics, subjectRemovalNote } from "@/lib/subjects";
import type { Task } from "@/lib/tasks";

it("normalizes names to the database length and trimming rules", () => {
  expect(subjectName("  Fictional Chemistry  ")).toBe("Fictional Chemistry");
  expect(subjectName("   ")).toBeNull();
  expect(subjectName(null)).toBeNull();
  expect(subjectName("a".repeat(120))).toBe("a".repeat(120));
  expect(subjectName("a".repeat(121))).toBeNull();
  // The database counts characters, not UTF-16 code units.
  expect(subjectName("📘".repeat(120))).toBe("📘".repeat(120));
  expect(subjectName("📘".repeat(121))).toBeNull();
});

it("counts live tasks per subject and rounds completion progress", () => {
  const base: Task = {
    id: "t",
    owner_id: "owner",
    subject_id: "s1",
    title: "Fictional task",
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
    { ...base, id: "1", status: "completed" },
    { ...base, id: "2", status: "in_progress" },
    { ...base, id: "3" },
    { ...base, id: "4", subject_id: "s2", status: "completed" },
    { ...base, id: "5", subject_id: null, status: "completed" },
  ];
  expect(
    subjectStatistics(
      [
        { id: "s1", name: "Fictional Physics" },
        { id: "s2", name: "Fictional History" },
        { id: "s3", name: "Fictional Art" },
      ],
      tasks,
    ),
  ).toEqual([
    { id: "s1", name: "Fictional Physics", total: 3, open: 2, completed: 1, percent: 33 },
    {
      id: "s2",
      name: "Fictional History",
      total: 1,
      open: 0,
      completed: 1,
      percent: 100,
    },
    { id: "s3", name: "Fictional Art", total: 0, open: 0, completed: 0, percent: 0 },
  ]);
});

it("says what removing a subject leaves behind", () => {
  expect(subjectRemovalNote(0, 0)).toBe(
    "It has no tasks or planner events. Task history is kept.",
  );
  expect(subjectRemovalNote(1, 0)).toBe(
    "Its 1 task will stay in your task list without a subject. Task history is kept.",
  );
  expect(subjectRemovalNote(0, 3)).toBe(
    "Its 3 planner events will stay in your planner without a subject. Task history is kept.",
  );
  expect(subjectRemovalNote(2, 1)).toBe(
    "Its 2 tasks and 1 planner event will stay without a subject. Task history is kept.",
  );
  // An unread planner is never reported as empty.
  for (const tasks of [0, 2])
    expect(subjectRemovalNote(tasks, null)).toContain(
      "Any planner events will stay without a subject.",
    );
});
