"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { BookOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { subjectNameLimit, type SubjectStatistics } from "@/lib/subjects";
import { mutateSubject, type SubjectActionState } from "./actions";

const control =
  "min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

type FormState = SubjectActionState & { name?: string; attempt?: number };

// React resets a form after its action settles. Correctable failures return the
// submitted name, and a new key remounts the form so the reset restores it.
async function submitSubject(previous: FormState, form: FormData): Promise<FormState> {
  const result = await mutateSubject({}, form);
  if (!result.retain) return result;
  const name = form.get("name");
  return {
    ...result,
    name: typeof name === "string" ? name : undefined,
    attempt: (previous.attempt ?? 0) + 1,
  };
}

function Feedback({ message, success }: { message?: string; success?: boolean }) {
  return message ? <p role={success ? "status" : "alert"}>{message}</p> : null;
}

function taskCount(count: number) {
  return `${count} ${count === 1 ? "task" : "tasks"}`;
}

function SubjectForm({ subject }: { subject?: SubjectStatistics }) {
  const [state, action, pending] = useActionState(submitSubject, {});
  return (
    <form
      key={state.attempt ?? 0}
      action={action}
      className="grid min-w-0 gap-3"
      aria-busy={pending}
      aria-label={subject ? `Rename ${subject.name}` : "Add subject"}
    >
      <input type="hidden" name="operation" value={subject ? "rename" : "create"} />
      {subject && <input type="hidden" name="id" value={subject.id} />}
      <label className="grid gap-1">
        {subject ? "New name" : "Subject name"}
        <input
          className={control}
          name="name"
          required
          maxLength={subjectNameLimit}
          defaultValue={state.name ?? subject?.name ?? ""}
        />
      </label>
      <Button className="min-h-11 w-fit" disabled={pending}>
        {pending ? "Saving…" : subject ? "Save name" : "Add subject"}
      </Button>
      <Feedback {...state} />
    </form>
  );
}

function RemoveSubject({ subject }: { subject: SubjectStatistics }) {
  const [state, action, pending] = useActionState(mutateSubject, {});
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="grid gap-2">
      <Button
        className="min-h-11 w-fit"
        type="button"
        variant="ghost"
        disabled={pending}
        aria-expanded={confirm}
        onClick={() => setConfirm(!confirm)}
      >
        Remove subject
      </Button>
      {confirm && (
        <form
          action={action}
          aria-busy={pending}
          aria-label={`Confirm removal of ${subject.name}`}
          className="flex flex-wrap items-center gap-2"
        >
          <input type="hidden" name="operation" value="remove" />
          <input type="hidden" name="id" value={subject.id} />
          <p className="basis-full break-words">
            {subject.total
              ? `Remove ${subject.name}? Its ${taskCount(subject.total)} will stay in your task list without a subject.`
              : `Remove ${subject.name}? It has no tasks.`}{" "}
            Task history is kept.
          </p>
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
      {pending && <p role="status">Removing…</p>}
      <Feedback {...state} />
    </div>
  );
}

export function SubjectProgress({ subject }: { subject: SubjectStatistics }) {
  return (
    <div className="grid min-w-0 gap-1">
      <div className="subject-progress-label">
        <span className="min-w-0 break-words">{subject.name}</span>
        <span className="supporting">
          {subject.total ? `${subject.percent}% complete` : "No tasks yet"}
        </span>
      </div>
      <progress
        className="dashboard-progress"
        aria-label={`${subject.name} completion`}
        aria-valuetext={
          subject.total
            ? `${subject.completed} of ${taskCount(subject.total)} completed`
            : "No tasks yet"
        }
        value={subject.completed}
        max={Math.max(subject.total, 1)}
      />
    </div>
  );
}

export function SubjectWorkspace({ subjects }: { subjects: SubjectStatistics[] }) {
  return (
    <div className="grid min-w-0 gap-4">
      <Card className="min-w-0 gap-3 p-4">
        <h2 className="flex items-center gap-2 font-semibold">
          <BookOpen size={18} aria-hidden /> Add subject
        </h2>
        <SubjectForm />
      </Card>
      {subjects.length === 0 ? (
        <p role="status">No subjects yet. Add one to organize your tasks.</p>
      ) : (
        <ul className="grid min-w-0 gap-3 lg:grid-cols-2" aria-label="Subjects">
          {subjects.map((subject) => (
            <li key={subject.id} className="min-w-0">
              <Card className="min-w-0 gap-3 p-4">
                <h2 className="break-words font-semibold">{subject.name}</h2>
                <SubjectProgress subject={subject} />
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
                <details>
                  <summary className="cursor-pointer rounded-sm py-2 focus-visible:outline-2 focus-visible:outline-ring">
                    Rename subject
                  </summary>
                  <SubjectForm subject={subject} />
                </details>
                <RemoveSubject subject={subject} />
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
