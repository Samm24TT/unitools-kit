"use client";
import { Eye, EyeOff } from "lucide-react";
import { useActionState, useState } from "react";
import { authField } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";
import { passwordRules } from "@/lib/auth-input";
import { setPassword } from "./actions";

export function SetPasswordForm({ email }: { email: string | null }) {
  const [state, action, pending] = useActionState(setPassword, {});
  const [visible, setVisible] = useState(false);
  const type = visible ? "text" : "password";
  return (
    <form action={action} noValidate className="grid gap-4" aria-busy={pending}>
      {email && (
        <p>
          Account: <strong>{email}</strong>
        </p>
      )}
      {/* Lets password managers save the password against the right account. */}
      <input
        type="text"
        name="username"
        autoComplete="username"
        defaultValue={email ?? ""}
        readOnly
        tabIndex={-1}
        aria-hidden
        className="sr-only"
      />
      <div className="grid gap-1.5">
        <label htmlFor="password">New password</label>
        <div className="flex gap-2">
          <input
            id="password"
            name="password"
            type={type}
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
          type={type}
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
        <p role="alert" className="text-destructive">
          {state.error}
        </p>
      )}
      <Button type="submit" className="h-11" disabled={pending}>
        {pending ? "Saving…" : "Save password"}
      </Button>
      <span className="sr-only" role="status">
        {pending ? "Saving your password" : ""}
      </span>
    </form>
  );
}
