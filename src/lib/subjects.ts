import type { Task } from "./tasks";

export type Subject = { id: string; name: string };

export type SubjectStatistics = Subject & {
  total: number;
  open: number;
  completed: number;
  /** Whole-number completion percentage, or 0 when the subject has no tasks. */
  percent: number;
};

export const subjectNameLimit = 120;

/**
 * Normalizes a submitted subject name to satisfy the database check:
 * a trimmed name of 1 to 120 characters. Returns null when invalid.
 */
export function subjectName(value: FormDataEntryValue | null) {
  if (typeof value !== "string") return null;
  const name = value.trim();
  const length = [...name].length;
  return length >= 1 && length <= subjectNameLimit ? name : null;
}

/** Counts live tasks per subject. Removed tasks never reach this function. */
export function subjectStatistics(
  subjects: Subject[],
  tasks: Task[],
): SubjectStatistics[] {
  return subjects.map((subject) => {
    const owned = tasks.filter((task) => task.subject_id === subject.id);
    const completed = owned.filter((task) => task.status === "completed").length;
    return {
      ...subject,
      total: owned.length,
      open: owned.length - completed,
      completed,
      percent: owned.length ? Math.round((completed / owned.length) * 100) : 0,
    };
  });
}

const counted = (count: number, singular: string, plural: string) =>
  `${count} ${count === 1 ? singular : plural}`;

/**
 * What removing a subject leaves behind. `events` is null when the planner
 * could not be read, so the note never claims there are none.
 */
export function subjectRemovalNote(tasks: number, events: number | null) {
  const tasked = tasks ? counted(tasks, "task", "tasks") : "";
  const planned = events ? counted(events, "planner event", "planner events") : "";
  const kept =
    tasked && planned
      ? `Its ${tasked} and ${planned} will stay without a subject.`
      : tasked
        ? `Its ${tasked} will stay in your task list without a subject.`
        : planned
          ? `Its ${planned} will stay in your planner without a subject.`
          : events === null
            ? "It has no tasks."
            : "It has no tasks or planner events.";
  return `${kept}${events === null ? " Any planner events will stay without a subject." : ""} Task history is kept.`;
}
