"use client";
import { useActionState } from "react";
import { mutateTask, type TaskActionState } from "@/app/tasks/actions";
import { Button } from "@/components/ui/button";
import type { Subject } from "@/lib/subjects";
import { localMinute, priorityLabels, type Task } from "@/lib/tasks";

export const control =
  "min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

type FormValues = Partial<Record<string, string>>;
type FormState = TaskActionState & { values?: FormValues; attempt?: number };

/** Adds or edits a task. Calls `onSaved` only after the server accepts it. */
export function TaskForm({
  task,
  timezone,
  subjects,
  onSaved,
}: {
  task?: Task;
  timezone: string;
  subjects: Subject[];
  onSaved: () => void;
}) {
  // React resets a form after its action settles. Correctable failures return
  // the submitted values so the reset restores them instead of clearing them.
  async function submit(previous: FormState, form: FormData): Promise<FormState> {
    const result = await mutateTask({}, form);
    if (result.success) onSaved();
    if (!result.retain) return result;
    const values: FormValues = {};
    for (const [name, value] of form) if (typeof value === "string") values[name] = value;
    // A new key remounts the form so selects also adopt the retained values.
    return { ...result, values, attempt: (previous.attempt ?? 0) + 1 };
  }
  const [state, action, pending] = useActionState(submit, {});
  const values = state.values;
  return (
    <form
      key={state.attempt ?? 0}
      action={action}
      className="grid min-w-0 gap-3"
      aria-busy={pending}
      aria-label={task ? `Edit ${task.title}` : "Add task"}
    >
      <input type="hidden" name="operation" value={task ? "edit" : "create"} />
      {task && (
        <>
          <input type="hidden" name="id" value={task.id} />
          <input type="hidden" name="revision" value={task.revision} />
        </>
      )}
      <label className="grid gap-1">
        Title
        <input
          className={control}
          name="title"
          required
          maxLength={200}
          autoComplete="off"
          defaultValue={values?.title ?? task?.title ?? ""}
        />
      </label>
      <label className="grid gap-1">
        Deadline (optional)
        <input
          className={control}
          type="datetime-local"
          name="deadline"
          defaultValue={
            values?.deadline ??
            (task?.due_at ? localMinute(new Date(task.due_at), timezone) : "")
          }
        />
      </label>
      <label className="grid min-w-0 gap-1">
        Subject (optional)
        <select
          className={control}
          name="subject_id"
          defaultValue={values?.subject_id ?? task?.subject_id ?? ""}
        >
          <option value="">No subject</option>
          {subjects.map((subject) => (
            <option key={subject.id} value={subject.id}>
              {subject.name}
            </option>
          ))}
        </select>
      </label>
      <label className="grid min-w-0 gap-1">
        Priority
        <select
          className={control}
          name="priority"
          defaultValue={values?.priority ?? task?.priority ?? 2}
        >
          {[1, 2, 3].map((value) => (
            <option key={value} value={value}>
              {priorityLabels[value]}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1">
        Description (optional)
        <textarea
          className={control}
          name="description"
          rows={3}
          maxLength={4000}
          defaultValue={values?.description ?? task?.description ?? ""}
        />
      </label>
      {state.message && !state.success && (
        <p role="alert" className="text-destructive">
          {state.message}
        </p>
      )}
      <Button className="min-h-11 w-full sm:w-fit" disabled={pending}>
        {pending ? "Saving…" : task ? "Save changes" : "Create task"}
      </Button>
    </form>
  );
}
