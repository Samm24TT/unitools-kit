"use client";
import { Eye, EyeOff } from "lucide-react";
import Link from "next/link";
import { useActionState, useState } from "react";
import { authField, authLink } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";
import { passwordRules, type EmailLinkType } from "@/lib/auth-input";
import { savePasswordFromLink } from "./actions";

export function ConfirmForm({
  type,
  tokenHash,
}: {
  type: EmailLinkType;
  tokenHash: string;
}) {
  const [state, action, pending] = useActionState(savePasswordFromLink, {});
  const [visible, setVisible] = useState(false);
  const inputType = visible ? "text" : "password";
  if (state.saved)
    return (
      <div className="grid gap-4">
        <p role="status">
          Your password was saved and you are signed in
          {state.saved.email ? ` as ${state.saved.email}` : ""}.{" "}
          {state.saved.othersEnded
            ? "Your other sessions were signed out."
            : "Your other sessions could not be signed out; sign out elsewhere if you share a device."}
        </p>
        <p>
          <Link href="/dashboard" className={authLink}>
            Go to your dashboard
          </Link>
        </p>
      </div>
    );
  return (
    <form action={action} noValidate className="grid gap-4" aria-busy={pending}>
      <input type="hidden" name="type" value={type} />
      <input type="hidden" name="token_hash" value={tokenHash} />
      <div className="grid gap-1.5">
        <label htmlFor="password">New password</label>
        <div className="flex gap-2">
          <input
            id="password"
            name="password"
            type={inputType}
            autoComplete="new-password"
            required
            className={authField}
            aria-invalid={!!state.fields?.password}
            aria-describedby={
              state.fields?.password ? "password-hint password-error" : "password-hint"
            }
          />
          <Button
            type="button"
            variant="outline"
            className="size-11"
            aria-label={visible ? "Hide passwords" : "Show passwords"}
            aria-controls="password confirm"
            onClick={() => setVisible(!visible)}
          >
            {visible ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
          </Button>
        </div>
        <p id="password-hint" className="text-muted-foreground">
          At least {passwordRules.minLength} characters.
        </p>
        {state.fields?.password && (
          <p id="password-error" role="alert" className="text-destructive">
            {state.fields.password}
          </p>
        )}
      </div>
      <div className="grid gap-1.5">
        <label htmlFor="confirm">Confirm new password</label>
        <input
          id="confirm"
          name="confirm"
          type={inputType}
          autoComplete="new-password"
          required
          className={authField}
          aria-invalid={!!state.fields?.confirm}
          aria-describedby={state.fields?.confirm ? "confirm-error" : undefined}
        />
        {state.fields?.confirm && (
          <p id="confirm-error" role="alert" className="text-destructive">
            {state.fields.confirm}
          </p>
        )}
      </div>
      {state.error && (
        <div className="grid gap-2">
          <p role="alert" className="text-destructive">
            {state.error}
          </p>
          <p>
            {type === "invite" ? (
              "Ask for a new invitation, or try to sign in if you have already chosen a password."
            ) : (
              <Link href="/forgot-password" className={authLink}>
                Request a new password reset link
              </Link>
            )}
          </p>
        </div>
      )}
      <Button type="submit" className="h-11" disabled={pending}>
        {pending ? "Saving…" : "Save password"}
      </Button>
      <span className="sr-only" role="status">
        {pending ? "Saving your password" : ""}
      </span>
      <p>
        <Link href="/login" className={authLink}>
          Back to sign in
        </Link>
      </p>
    </form>
  );
}
