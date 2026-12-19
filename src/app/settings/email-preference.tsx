"use client";
import Link from "next/link";
import { useActionState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { updateWeeklyEmail } from "./actions";

export function EmailPreference({
  enabled,
  configured,
  since,
}: {
  enabled: boolean;
  configured: boolean;
  /** When the student last opted in, already formatted for display. */
  since: string | null;
}) {
  const [state, action, pending] = useActionState(updateWeeklyEmail, {});
  // Opting in needs configured delivery, which stays off during the beta.
  // Opting out is always available.
  const closed = !enabled && !configured;
  return (
    <div className="grid gap-3">
      {closed ? (
        <p>
          Not available during the beta. Your reports are always on the{" "}
          <Link className="underline underline-offset-4" href="/reports">
            Reports page
          </Link>
          .
        </p>
      ) : (
        <>
          <p className="flex flex-wrap items-center gap-2">
            <span>Weekly report emails:</span>
            <Badge variant={enabled ? "default" : "outline"}>
              {enabled ? "On" : "Off"}
            </Badge>
            {enabled && since && <span className="supporting">Turned on {since}</span>}
          </p>
          {!configured && (
            <p className="rounded-md border p-3">
              Email delivery is not set up yet, so no emails will be sent. You can still
              turn weekly emails off.
            </p>
          )}
          <form action={action}>
            <input type="hidden" name="weekly_email" value={enabled ? "off" : "on"} />
            <Button
              type="submit"
              variant={enabled ? "outline" : "default"}
              className="min-h-11"
              disabled={pending}
              aria-describedby="email-terms"
            >
              {enabled ? "Turn off weekly emails" : "Turn on weekly emails"}
            </Button>
          </form>
        </>
      )}
      {pending ? (
        <p role="status">Saving…</p>
      ) : state.message ? (
        state.success ? (
          <p role="status">{state.message}</p>
        ) : (
          <p role="alert">{state.message}</p>
        )
      ) : null}
    </div>
  );
}
