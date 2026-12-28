"use client";

import { useEffect, useRef, useTransition } from "react";
import { mutatePlannerEvent, type PlannerActionState } from "@/app/planner/actions";

/**
 * Sends one planner change at a time. A second press does nothing until the
 * first answer is on screen. The form keeps its values whatever the answer is.
 */
export function usePlannerSave(onResult: (result: PlannerActionState) => void) {
  const [pending, startTransition] = useTransition();
  const busy = useRef(false);
  useEffect(() => {
    if (!pending) busy.current = false;
  }, [pending]);
  const send = (form: FormData) => {
    if (busy.current) return;
    busy.current = true;
    startTransition(async () => {
      const result = await mutatePlannerEvent({}, form).catch((): PlannerActionState => ({
        message:
          "The connection was lost, so this may already be saved. Reload the planner and check before trying again.",
      }));
      startTransition(() => onResult(result));
    });
  };
  return { pending, send };
}
