"use client";

import { Check, X } from "lucide-react";
import Link from "next/link";
import { useSyncExternalStore, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useTaskManager } from "@/features/tasks/task-manager";

const dismissedKey = "anyweek-getting-started";
const changeEvent = "anyweek-getting-started-change";
// Keeps the list closed for this visit when storage is blocked.
let closedThisVisit = false;

function isDismissed() {
  if (closedThisVisit) return true;
  try {
    return window.localStorage.getItem(dismissedKey) === "dismissed";
  } catch {
    return false;
  }
}

function subscribe(update: () => void) {
  window.addEventListener(changeEvent, update);
  window.addEventListener("storage", update);
  return () => {
    window.removeEventListener(changeEvent, update);
    window.removeEventListener("storage", update);
  };
}

export type SetupProgress = { subject: boolean; task: boolean; event: boolean };

/** Whether the getting-started list should show. False until the browser says. */
export function useGettingStarted(progress: SetupProgress | null) {
  const dismissed = useSyncExternalStore(subscribe, isDismissed, () => true);
  return (
    !dismissed && !!progress && !(progress.subject && progress.task && progress.event)
  );
}

function Step({
  done,
  title,
  detail,
  children,
}: {
  done: boolean;
  title: string;
  detail: string;
  children: ReactNode;
}) {
  return (
    <li className="getting-started-step" data-done={done || undefined}>
      <span className="task-marker" aria-hidden>
        <Check size={16} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-medium">
          {title}
          <span className="sr-only">{done ? " (done)" : " (to do)"}</span>
        </p>
        <p className="supporting">{detail}</p>
      </div>
      {!done && children}
    </li>
  );
}

/**
 * Three first steps, ticked from the student's real data. Closing the list is
 * remembered in this browser only, so it needs no account change.
 */
export function GettingStarted({ progress }: { progress: SetupProgress }) {
  const { add } = useTaskManager();
  const dismiss = () => {
    closedThisVisit = true;
    try {
      window.localStorage.setItem(dismissedKey, "dismissed");
    } catch {
      /* Closed for this visit only. */
    }
    window.dispatchEvent(new Event(changeEvent));
    document.querySelector<HTMLElement>("[data-add-task]")?.focus();
  };
  return (
    <Card className="gap-2 p-4" role="region" aria-labelledby="getting-started-heading">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 id="getting-started-heading" className="text-lg font-semibold">
            Set up your week
          </h2>
          <p className="text-muted-foreground">Three quick steps to get started.</p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="-mt-2 -mr-2 size-11"
          aria-label="Dismiss getting started"
          onClick={dismiss}
        >
          <X aria-hidden />
        </Button>
      </div>
      <ol>
        <Step
          done={progress.subject}
          title="Add a subject"
          detail="Subjects group your tasks by course."
        >
          <Button asChild variant="outline" className="min-h-11">
            <Link href="/subjects">Add subject</Link>
          </Button>
        </Step>
        <Step
          done={progress.task}
          title="Add a task"
          detail="Give it a deadline to see it on this page."
        >
          <Button type="button" variant="outline" className="min-h-11" onClick={add}>
            Add a task
          </Button>
        </Step>
        <Step
          done={progress.event}
          title="Plan an event"
          detail="Put a class or study session in your planner."
        >
          <Button asChild variant="outline" className="min-h-11">
            <Link href="/planner">Open planner</Link>
          </Button>
        </Step>
      </ol>
    </Card>
  );
}
