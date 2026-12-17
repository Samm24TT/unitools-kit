"use client";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { confirmUnsubscribe } from "./actions";

export function UnsubscribeForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(confirmUnsubscribe, {});
  return (
    <div className="grid gap-3">
      {!state.success && (
        <form action={action}>
          <input type="hidden" name="token" value={token} />
          <Button type="submit" className="min-h-11" disabled={pending}>
            Unsubscribe
          </Button>
        </form>
      )}
      {pending ? (
        <p role="status">Unsubscribing…</p>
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
