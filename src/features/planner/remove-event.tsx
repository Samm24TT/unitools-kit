"use client";

import { useRef, useState } from "react";
import type { PlannerActionState, StoredEvent } from "@/app/planner/actions";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, ConfirmRemoval } from "@/components/ui/confirm-dialog";
import { focusFirst } from "@/components/ui/status-toast";
import { spanLabel } from "@/lib/dates";
import type { PlannerEvent } from "@/lib/planner";
import { seriesRow, type selectLater } from "@/lib/planner-series";
import { removalNote, ScopeChoice } from "./series-notes";
import { usePlannerSave } from "./use-planner-save";

export function RemoveEvent({
  event,
  selection,
  timezone,
  onConflict,
  onRemoved,
}: {
  event: PlannerEvent;
  selection: ReturnType<typeof selectLater>;
  timezone: string;
  onConflict: (current: StoredEvent) => void;
  onRemoved: (message: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [later, setLater] = useState(false);
  const [result, setResult] = useState<PlannerActionState>({});
  const opener = useRef<HTMLButtonElement>(null);
  const { pending, send } = usePlannerSave((next) => {
    if (next.success) {
      setOpen(false);
      return onRemoved(next.message ?? "Event removed.");
    }
    setResult(next);
    if (!next.conflict) return;
    onConflict(next.conflict);
    if (!next.conflict.event) setOpen(false);
  });
  const affected = selection?.affected ?? [];
  const withLater = later && affected.length > 1;
  return (
    <>
      <Button
        ref={opener}
        className="min-h-11 w-fit"
        type="button"
        variant="ghost"
        aria-haspopup="dialog"
        onClick={() => {
          setLater(false);
          setResult({});
          setOpen(true);
        }}
      >
        Remove event
      </Button>
      <ConfirmDialog
        open={open}
        onClose={() => !pending && setOpen(false)}
        title={`Remove ${event.title}?`}
        description="This cannot be undone."
        onCloseAutoFocus={(closing) => {
          closing.preventDefault();
          // The opener is gone after a removal; the panel's close button is not.
          focusFirst([
            opener.current,
            '[role="dialog"] [role="group"]',
            '[data-slot="sheet-content"] > button',
          ]);
        }}
      >
        <form
          className="grid min-w-0 gap-3"
          aria-busy={pending}
          aria-label={`Confirm removal of ${event.title}`}
          onSubmit={(submitted) => {
            submitted.preventDefault();
            send(new FormData(submitted.currentTarget));
          }}
        >
          <input type="hidden" name="operation" value="remove" />
          <input type="hidden" name="id" value={event.id} />
          <input type="hidden" name="revision" value={event.revision} />
          <input type="hidden" name="series_id" value={event.series_id ?? ""} />
          {withLater && (
            <>
              <input type="hidden" name="scope" value="later" />
              <input
                type="hidden"
                name="seen"
                value={JSON.stringify(
                  affected.map(({ id, revision }) => ({ id, revision })),
                )}
              />
            </>
          )}
          {selection && affected.length > 1 && (
            <ScopeChoice
              legend="Remove"
              later={later}
              onLater={setLater}
              thisEvent={spanLabel(seriesRow(event), timezone)}
              laterEvents={removalNote(selection, timezone)}
            />
          )}
          {result.message && (
            <p role="alert">
              {result.conflict
                ? "Nothing was removed, because this changed somewhere else. Check it and confirm again."
                : result.message}
            </p>
          )}
          <ConfirmRemoval
            pending={pending}
            label={withLater ? `Remove ${affected.length} events` : undefined}
          />
        </form>
      </ConfirmDialog>
    </>
  );
}
