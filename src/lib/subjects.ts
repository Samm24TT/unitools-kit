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
