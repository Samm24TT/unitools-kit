"use client";

import { Ellipsis, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useActionState, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog, ConfirmRemoval } from "@/components/ui/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { focusFirst, useStatusToast } from "@/components/ui/status-toast";
import { control } from "@/features/tasks/task-form";
import {
  subjectNameLimit,
  subjectRemovalNote,
  type SubjectStatistics,
} from "@/lib/subjects";
import { mutateSubject, type SubjectActionState } from "./actions";

type FormState = SubjectActionState & { name?: string; attempt?: number };
type Panel = { kind: "rename" | "remove"; id: string };

function SubjectForm({
  subject,
  onSaved,
}: {
  subject?: SubjectStatistics;
  onSaved: () => void;
}) {
  // React resets a form after its action settles. Correctable failures return
  // the submitted name, and a new key remounts the form so the reset restores it.
  async function submit(previous: FormState, form: FormData): Promise<FormState> {
    const result = await mutateSubject({}, form);
    if (result.success) onSaved();
    if (!result.retain) return result;
    const name = form.get("name");
    return {
      ...result,
      name: typeof name === "string" ? name : undefined,
      attempt: (previous.attempt ?? 0) + 1,
    };
  }
  const [state, action, pending] = useActionState(submit, {});
  return (
    <form
      key={state.attempt ?? 0}
      action={action}
      className="grid min-w-0 gap-2"
      aria-busy={pending}
      aria-label={subject ? `Rename ${subject.name}` : "Add subject"}
    >
      <input type="hidden" name="operation" value={subject ? "rename" : "create"} />
      {subject && <input type="hidden" name="id" value={subject.id} />}
      <div className="flex min-w-0 flex-wrap items-end gap-2">
        <label className="grid min-w-0 flex-1 basis-40 gap-1">
          {subject ? "New name" : "Subject name"}
          <input
            className={control}
            name="name"
            required
            autoComplete="off"
            maxLength={subjectNameLimit}
            defaultValue={state.name ?? subject?.name ?? ""}
          />
        </label>
        <Button className="min-h-11" disabled={pending}>
          {pending ? "Saving…" : subject ? "Save name" : "Add subject"}
        </Button>
      </div>
      {state.message && !state.success && (
        <p role="alert" className="text-destructive">
          {state.message}
        </p>
      )}
    </form>
  );
}

function RemoveSubject({
  subject,
  onRemoved,
}: {
  subject: SubjectStatistics;
  onRemoved: () => void;
}) {
  const [state, action, pending] = useActionState(
    async (_: SubjectActionState, form: FormData) => {
      const result = await mutateSubject({}, form);
      if (result.success) onRemoved();
      return result;
    },
    {},
  );
  return (
    <form
      action={action}
      aria-busy={pending}
      aria-label={`Confirm removal of ${subject.name}`}
      className="grid gap-3"
    >
      <input type="hidden" name="operation" value="remove" />
      <input type="hidden" name="id" value={subject.id} />
      {state.message && !state.success && (
        <p role="alert" className="text-destructive">
          {state.message}
        </p>
      )}
      <ConfirmRemoval pending={pending} />
    </form>
  );
}

export function SubjectProgress({
  subject,
  showName = true,
}: {
  subject: SubjectStatistics;
  /** Off where a heading already names the subject. */
  showName?: boolean;
}) {
  return (
    <div className="grid min-w-0 gap-1">
      <div className="subject-progress-label">
        {showName && <span className="min-w-0 break-words">{subject.name}</span>}
        <span className="supporting">
          {subject.total ? `${subject.percent}% complete` : "No tasks yet"}
        </span>
      </div>
      <progress
        className="dashboard-progress"
        aria-label={`${subject.name} completion`}
        aria-valuetext={
          subject.total
            ? `${subject.completed} of ${subject.total} ${subject.total === 1 ? "task" : "tasks"} completed`
            : "No tasks yet"
        }
        value={subject.completed}
        max={Math.max(subject.total, 1)}
      />
    </div>
  );
}

function SubjectMenu({
  subject,
  onChoose,
}: {
  subject: SubjectStatistics;
  onChoose: (panel: Panel) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="-my-2 -mr-2 size-11"
          aria-label={`Actions for ${subject.name}`}
          data-subject-menu={subject.id}
        >
          <Ellipsis aria-hidden className="size-5" />
        </Button>
      </DropdownMenuTrigger>
      {/* Both choices open a panel that takes focus, so the closing menu must not. */}
      <DropdownMenuContent
        align="end"
        className="min-w-44"
        onCloseAutoFocus={(event) => {
          if (document.querySelector('[role="dialog"], [role="alertdialog"]'))
            event.preventDefault();
        }}
      >
        <DropdownMenuItem
          className="min-h-11"
          onSelect={() => onChoose({ kind: "rename", id: subject.id })}
        >
          <Pencil aria-hidden /> Rename
        </DropdownMenuItem>
        <DropdownMenuItem
          className="min-h-11"
          variant="destructive"
          onSelect={() => onChoose({ kind: "remove", id: subject.id })}
        >
          <Trash2 aria-hidden /> Remove
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function SubjectWorkspace({
  subjects,
  eventCounts,
}: {
  subjects: SubjectStatistics[];
  /** Planner events per subject id, or null when they could not be counted. */
  eventCounts: Record<string, number> | null;
}) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const { announce, toast } = useStatusToast();
  const returnTo = useRef<string | null>(null);
  const selected = panel ? subjects.find(({ id }) => id === panel.id) : undefined;
  const close = () => {
    returnTo.current = panel && `[data-subject-menu="${panel.id}"]`;
    setPanel(null);
  };
  const restoreFocus = (event: Event) => {
    event.preventDefault();
    focusFirst([returnTo.current, "#workspace-main input[name=name]"]);
  };
  const gone = "This subject was removed or is no longer available.";
  return (
    <div className="grid min-w-0 gap-4">
      <Card className="min-w-0 p-4">
        <SubjectForm onSaved={() => announce("Subject added.")} />
      </Card>
      {subjects.length === 0 ? (
        <p role="status">No subjects yet. Add one to organize your tasks.</p>
      ) : (
        <ul className="grid min-w-0 gap-3 lg:grid-cols-2" aria-label="Subjects">
          {subjects.map((subject) => (
            <li key={subject.id} className="min-w-0">
              <Card className="h-full min-w-0 gap-3 p-4">
                <div className="flex min-w-0 items-start justify-between gap-2">
                  <h2 className="min-w-0 break-words font-semibold">{subject.name}</h2>
                  <SubjectMenu subject={subject} onChoose={setPanel} />
                </div>
                <SubjectProgress subject={subject} showName={false} />
                <dl className="grid grid-cols-3 gap-2 text-sm">
                  {(
                    [
                      ["Total", subject.total],
                      ["Open", subject.open],
                      ["Completed", subject.completed],
                    ] as const
                  ).map(([label, value]) => (
                    <div key={label} className="grid">
                      <dt className="text-muted-foreground">{label}</dt>
                      <dd className="text-lg font-semibold">{value}</dd>
                    </div>
                  ))}
                </dl>
                <Link
                  className="flex min-h-11 w-fit items-center underline"
                  href={`/tasks?subject=${subject.id}`}
                >
                  View tasks
                  <span className="sr-only"> for {subject.name}</span>
                </Link>
              </Card>
            </li>
          ))}
        </ul>
      )}
      <Sheet open={panel?.kind === "rename"} onOpenChange={(open) => !open && close()}>
        <SheetContent
          className="w-full overflow-y-auto sm:max-w-md"
          onCloseAutoFocus={restoreFocus}
        >
          <SheetHeader className="pr-14">
            <SheetTitle>Rename subject</SheetTitle>
            <SheetDescription className="break-words">
              {selected ? `Now called ${selected.name}.` : gone}
            </SheetDescription>
          </SheetHeader>
          <div className="px-4 pb-6">
            {selected && (
              <SubjectForm
                key={selected.id}
                subject={selected}
                onSaved={() => {
                  announce("Subject renamed.");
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
        title={selected ? `Remove ${selected.name}?` : "Remove subject?"}
        description={
          selected
            ? subjectRemovalNote(
                selected.total,
                eventCounts && (eventCounts[selected.id] ?? 0),
              )
            : gone
        }
      >
        {selected && (
          <RemoveSubject
            subject={selected}
            onRemoved={() => {
              announce("Subject removed.");
              // Its card is about to disappear, so focus must not go there.
              returnTo.current = null;
              setPanel(null);
            }}
          />
        )}
      </ConfirmDialog>
      {toast}
    </div>
  );
}
