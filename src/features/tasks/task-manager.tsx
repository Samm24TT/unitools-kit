"use client";
import { Plus } from "lucide-react";
import {
  createContext,
  useActionState,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { mutateTask, type TaskActionState } from "@/app/tasks/actions";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, ConfirmRemoval } from "@/components/ui/confirm-dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { focusFirst, useStatusToast } from "@/components/ui/status-toast";
import type { Subject } from "@/lib/subjects";
import type { Task } from "@/lib/tasks";
import { TaskForm } from "./task-form";

/** `from` is the control to focus again when the panel closes. */
type Panel = { kind: "add" } | { kind: "edit" | "remove"; id: string; from: string };
type Manager = {
  add: () => void;
  edit: (id: string, from: "title" | "menu") => void;
  remove: (id: string) => void;
  announce: (message: string) => void;
};

const ManagerContext = createContext<Manager | null>(null);

export function useTaskManager() {
  const manager = useContext(ManagerContext);
  if (!manager) throw new Error("useTaskManager needs a TaskManager");
  return manager;
}

function RemoveTask({ task, onRemoved }: { task: Task; onRemoved: () => void }) {
  const [state, action, pending] = useActionState(
    async (_: TaskActionState, form: FormData) => {
      const result = await mutateTask({}, form);
      if (result.success) onRemoved();
      return result;
    },
    {},
  );
  return (
    <form action={action} aria-busy={pending} className="grid gap-3">
      <input type="hidden" name="operation" value="remove" />
      <input type="hidden" name="id" value={task.id} />
      {state.message && !state.success && (
        <p role="alert" className="text-destructive">
          {state.message}
        </p>
      )}
      <ConfirmRemoval pending={pending} />
    </form>
  );
}

/**
 * Owns the add and edit sheet, the removal confirmation and the status message
 * for every task row inside it, so a panel survives its row moving or leaving
 * the list and focus always returns somewhere useful.
 */
export function TaskManager({
  tasks,
  subjects,
  timezone,
  children,
}: {
  tasks: Task[];
  subjects: Subject[];
  timezone: string;
  children: ReactNode;
}) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const { announce, toast } = useStatusToast();
  const returnTo = useRef<string | null>(null);
  const manager = useMemo<Manager>(
    () => ({
      add: () => setPanel({ kind: "add" }),
      edit: (id, from) =>
        setPanel({ kind: "edit", id, from: from === "title" ? "open" : "menu" }),
      remove: (id) => setPanel({ kind: "remove", id, from: "menu" }),
      announce,
    }),
    [announce],
  );

  const close = () => {
    returnTo.current =
      panel && panel.kind !== "add" ? `[data-task-${panel.from}="${panel.id}"]` : null;
    setPanel(null);
  };
  const restoreFocus = (event: Event) => {
    event.preventDefault();
    focusFirst([returnTo.current, "[data-add-task]", "#workspace-main"]);
  };

  const editing = panel?.kind === "edit";
  const selected =
    panel && panel.kind !== "add" ? tasks.find(({ id }) => id === panel.id) : undefined;
  return (
    <ManagerContext.Provider value={manager}>
      {children}
      <Sheet
        open={panel?.kind === "add" || editing}
        onOpenChange={(open) => !open && close()}
      >
        <SheetContent
          className="w-full overflow-y-auto sm:max-w-md"
          onCloseAutoFocus={restoreFocus}
        >
          <SheetHeader className="pr-14">
            <SheetTitle>{editing ? "Edit task" : "Add task"}</SheetTitle>
            <SheetDescription>Times are in {timezone}.</SheetDescription>
          </SheetHeader>
          <div className="px-4 pb-6">
            {editing && !selected ? (
              <p role="status">This task was removed or is no longer available.</p>
            ) : (
              <TaskForm
                key={selected?.id ?? "add"}
                task={selected}
                subjects={subjects}
                timezone={timezone}
                onSaved={() => {
                  manager.announce(editing ? "Task saved." : "Task added.");
                  close();
                }}
              />
            )}
          </div>
        </SheetContent>
      </Sheet>
      <ConfirmDialog
        open={panel?.kind === "remove"}
        onClose={close}
        onCloseAutoFocus={restoreFocus}
        title="Remove task?"
        description={
          selected
            ? `“${selected.title}” will leave your workspace. Finished weekly reports stay the same.`
            : "This task was removed or is no longer available."
        }
      >
        {selected && (
          <RemoveTask
            task={selected}
            onRemoved={() => {
              manager.announce("Task removed.");
              // Its row is about to disappear, so focus must not go there.
              returnTo.current = null;
              setPanel(null);
            }}
          />
        )}
      </ConfirmDialog>
      {toast}
    </ManagerContext.Provider>
  );
}

export function AddTaskButton() {
  const { add } = useTaskManager();
  return (
    <Button
      type="button"
      className="min-h-11"
      data-add-task
      aria-haspopup="dialog"
      onClick={add}
    >
      <Plus aria-hidden size={18} /> Add task
    </Button>
  );
}
