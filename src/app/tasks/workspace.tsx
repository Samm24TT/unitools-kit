"use client";

import { useActionState, useState } from "react";
import { ListTodo } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  filterTasks,
  localMinute,
  priorityLabels,
  statusLabels,
  type Task,
} from "@/lib/tasks";
import { mutateTask, type TaskActionState } from "./actions";

const control =
  "min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
type Subjects = { id: string; name: string }[];
type FormValues = Partial<Record<string, string>>;
type FormState = TaskActionState & { values?: FormValues; attempt?: number };

// React resets a form after its action settles. Correctable failures return the
// submitted values so the reset restores them instead of clearing the input.
async function submitTask(previous: FormState, form: FormData): Promise<FormState> {
  const result = await mutateTask({}, form);
  if (!result.retain) return result;
  const values: FormValues = {};
  for (const [name, value] of form) if (typeof value === "string") values[name] = value;
  // A new key remounts the form so selects also adopt the retained values.
  return { ...result, values, attempt: (previous.attempt ?? 0) + 1 };
}

function Feedback({ message, success }: { message?: string; success?: boolean }) {
  return <p role={success ? "status" : "alert"}>{message}</p>;
}

function TaskForm({
  task,
  timezone,
  subjects,
}: {
  task?: Task;
  timezone: string;
  subjects: Subjects;
}) {
  const [state, action, pending] = useActionState(submitTask, {});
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
          defaultValue={values?.title ?? task?.title ?? ""}
        />
      </label>
      <label className="grid gap-1">
        Description (optional)
        <textarea
          className={control}
          name="description"
          maxLength={4000}
          defaultValue={values?.description ?? task?.description ?? ""}
        />
      </label>
      <div className="grid min-w-0 gap-3 sm:grid-cols-3">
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
          Deadline ({timezone})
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
      </div>
      <Button className="min-h-11 w-fit" disabled={pending}>
        {pending ? "Saving…" : task ? "Save changes" : "Create task"}
      </Button>
      <Feedback {...state} />
    </form>
  );
}

function TaskControls({ task }: { task: Task }) {
  const [state, action, pending] = useActionState(mutateTask, {});
  const [confirm, setConfirm] = useState(false);
  const targets =
    task.status === "completed"
      ? [["pending", "Reopen"]]
      : [
          [
            task.status === "pending" ? "in_progress" : "pending",
            task.status === "pending" ? "Start" : "Mark pending",
          ],
          ["completed", "Complete"],
        ];
  return (
    <div className="grid gap-2">
      <form action={action} aria-busy={pending} className="flex flex-wrap gap-2">
        <input type="hidden" name="operation" value="transition" />
        <input type="hidden" name="id" value={task.id} />
        <input type="hidden" name="revision" value={task.revision} />
        {targets.map(([value, label]) => (
          <Button
            key={value}
            className="min-h-11"
            variant="outline"
            name="status"
            value={value}
            disabled={pending}
          >
            {label}
          </Button>
        ))}
        <Button
          className="min-h-11"
          type="button"
          variant="ghost"
          disabled={pending}
          aria-expanded={confirm}
          onClick={() => setConfirm(!confirm)}
        >
          Remove
        </Button>
      </form>
      {confirm && (
        <form action={action} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="operation" value="remove" />
          <input type="hidden" name="id" value={task.id} />
          <p className="basis-full">Remove this task from your workspace?</p>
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
      {pending && <p role="status">Saving…</p>}
      <Feedback {...state} />
    </div>
  );
}

export function TaskWorkspace({
  tasks,
  subjects,
  timezone,
  initialSubject = "",
}: {
  tasks: Task[];
  subjects: Subjects;
  timezone: string;
  initialSubject?: string;
}) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [priority, setPriority] = useState("");
  const [sort, setSort] = useState("deadline");
  const [subject, setSubject] = useState(initialSubject);
  const visible = filterTasks(tasks, search, status, priority, sort, subject);
  const subjectName = (id: string | null) =>
    subjects.find((entry) => entry.id === id)?.name;
  return (
    <div className="grid min-w-0 gap-4">
      <Card className="min-w-0 gap-3 p-4">
        <h2 className="flex items-center gap-2 font-semibold">
          <ListTodo size={18} aria-hidden /> Add task
        </h2>
        <TaskForm timezone={timezone} subjects={subjects} />
      </Card>
      <div className="grid min-w-0 gap-2 sm:grid-cols-2 xl:grid-cols-5">
        <label className="grid gap-1">
          Search titles
          <input
            type="search"
            className={control}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <label className="grid gap-1">
          Status
          <select
            className={control}
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="">All statuses</option>
            {Object.entries(statusLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1">
          Priority filter
          <select
            className={control}
            value={priority}
            onChange={(event) => setPriority(event.target.value)}
          >
            <option value="">All priorities</option>
            {[1, 2, 3].map((value) => (
              <option key={value} value={value}>
                {priorityLabels[value]}
              </option>
            ))}
          </select>
        </label>
        {subjects.length > 0 && (
          <label className="grid gap-1">
            Subject filter
            <select
              className={control}
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
            >
              <option value="">All subjects</option>
              <option value="none">No subject</option>
              {subjects.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="grid gap-1">
          Sort by
          <select
            className={control}
            value={sort}
            onChange={(event) => setSort(event.target.value)}
          >
            <option value="deadline">Deadline</option>
            <option value="priority">Priority</option>
            <option value="created">Newest first</option>
          </select>
        </label>
      </div>
      {visible.length === 0 ? (
        <p role="status">
          {tasks.length ? "No tasks match these filters." : "No tasks yet."}
        </p>
      ) : (
        <ul className="grid min-w-0 gap-3">
          {visible.map((task) => (
            <li key={task.id} className="min-w-0">
              <Card className="min-w-0 gap-3 p-4">
                <h2 className="break-words font-semibold">{task.title}</h2>
                {task.description && (
                  <p className="whitespace-pre-wrap break-words text-muted-foreground">
                    {task.description}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Badge variant="secondary">
                    {statusLabels[task.status as keyof typeof statusLabels]}
                  </Badge>
                  <Badge variant="outline">
                    {priorityLabels[task.priority]} priority
                  </Badge>
                </div>
                {subjectName(task.subject_id) && (
                  <p className="break-words">Subject: {subjectName(task.subject_id)}</p>
                )}
                {task.due_at ? (
                  <time dateTime={task.due_at}>
                    {localMinute(new Date(task.due_at), timezone).replace("T", " ")} (
                    {timezone})
                  </time>
                ) : (
                  <p>No deadline</p>
                )}
                <TaskControls task={task} />
                <details>
                  <summary className="cursor-pointer rounded-sm py-2 focus-visible:outline-2 focus-visible:outline-ring">
                    Edit task
                  </summary>
                  <TaskForm task={task} subjects={subjects} timezone={timezone} />
                </details>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
