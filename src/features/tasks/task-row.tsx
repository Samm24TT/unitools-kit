"use client";
import { Check, Ellipsis, NotebookText, Pencil, Play, Trash2, Undo2 } from "lucide-react";
import { startTransition, useActionState, useRef, useState } from "react";
import { mutateTask, type TaskActionState } from "@/app/tasks/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { deadlineLabel } from "@/lib/dates";
import { priorityLabels, statusLabels, type Task } from "@/lib/tasks";
import { useTaskManager } from "./task-manager";

const priorityTones = [undefined, "info", "warning", "error"] as const;

/**
 * One task: tick to complete, open the title to edit, or use the menu. Status
 * changes go through the same revision-checked server action as every other
 * task change, so a stale row is refused and refreshed, never overwritten.
 */
export function TaskRow({
  task,
  subject,
  timezone,
  now,
  heading: Heading = "h2",
  labelOverdue = true,
  onTransition,
}: {
  task: Task;
  subject?: string;
  timezone: string;
  now: Date;
  heading?: "h2" | "h3";
  /** Off where a heading already says the tasks are overdue. */
  labelOverdue?: boolean;
  /** Called as a status change starts, so the list can keep this row in place. */
  onTransition: (id: string) => void;
}) {
  const { edit, remove, announce } = useTaskManager();
  const [state, dispatch, pending] = useActionState(
    async (_: TaskActionState, form: FormData) => {
      const result = await mutateTask({}, form);
      if (result.success)
        announce(
          form.get("status") === "completed" ? "Task completed." : "Task status updated.",
        );
      return result;
    },
    {},
  );
  // The requested status shows at once and gives way to the server's answer.
  const [requested, setRequested] = useState(task.status);
  const status = pending ? requested : task.status;
  const completed = status === "completed";
  const overdue = !completed && !!task.due_at && Date.parse(task.due_at) < +now;
  // Edit and Remove open a panel that takes focus, so the closing menu must not.
  const opensPanel = useRef(false);

  function transition(target: string) {
    if (pending) return;
    const form = new FormData();
    form.set("operation", "transition");
    form.set("id", task.id);
    form.set("revision", String(task.revision));
    form.set("status", target);
    setRequested(target);
    onTransition(task.id);
    startTransition(() => dispatch(form));
  }

  return (
    <li
      className="task-row"
      data-completed={completed || undefined}
      aria-busy={pending || undefined}
    >
      <label className="task-completion">
        <input
          type="checkbox"
          aria-label={`Complete ${task.title}`}
          checked={completed}
          onChange={() => transition(completed ? "pending" : "completed")}
        />
        <span className="task-marker" aria-hidden>
          <Check size={16} />
        </span>
      </label>
      <Heading className="task-title">
        <button
          type="button"
          data-task-open={task.id}
          aria-haspopup="dialog"
          onClick={() => edit(task.id, "title")}
        >
          {task.title}
        </button>
      </Heading>
      <div className="task-details">
        {subject && (
          <span className="min-w-0 break-words">
            <span className="sr-only">Subject: </span>
            {subject}
          </span>
        )}
        {task.due_at ? (
          <time dateTime={task.due_at} data-overdue={overdue || undefined}>
            {overdue && labelOverdue && "Overdue: "}
            {deadlineLabel(task.due_at, timezone, now)}
          </time>
        ) : (
          <span>No deadline</span>
        )}
        {task.description && (
          <span className="inline-flex">
            <NotebookText aria-hidden size={14} />
            <span className="sr-only">Has a description</span>
          </span>
        )}
        {status === "in_progress" && (
          <Badge variant="secondary">{statusLabels.in_progress}</Badge>
        )}
        <Badge
          variant="outline"
          className="priority"
          data-tone={priorityTones[task.priority]}
        >
          {priorityLabels[task.priority]}
          <span className="sr-only"> priority</span>
        </Badge>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="task-menu size-11"
            aria-label={`Actions for ${task.title}`}
            data-task-menu={task.id}
          >
            <Ellipsis aria-hidden className="size-5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="min-w-44"
          onCloseAutoFocus={(event) => {
            if (opensPanel.current) event.preventDefault();
            opensPanel.current = false;
          }}
        >
          <DropdownMenuItem
            className="min-h-11"
            onSelect={() => {
              opensPanel.current = true;
              edit(task.id, "menu");
            }}
          >
            <Pencil aria-hidden /> Edit
          </DropdownMenuItem>
          {status === "pending" && (
            <DropdownMenuItem
              className="min-h-11"
              onSelect={() => transition("in_progress")}
            >
              <Play aria-hidden /> Start
            </DropdownMenuItem>
          )}
          {status === "in_progress" && (
            <DropdownMenuItem className="min-h-11" onSelect={() => transition("pending")}>
              <Undo2 aria-hidden /> Mark pending
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            className="min-h-11"
            variant="destructive"
            onSelect={() => {
              opensPanel.current = true;
              remove(task.id);
            }}
          >
            <Trash2 aria-hidden /> Remove
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {!pending && state.message && !state.success && (
        <p role="alert" className="task-alert">
          {state.message}
        </p>
      )}
    </li>
  );
}
