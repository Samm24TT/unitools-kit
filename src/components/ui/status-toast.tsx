"use client";
import { useCallback, useEffect, useState } from "react";

/**
 * One short status message for a workspace. Render `toast` once; its live
 * region stays in the page, so screen readers announce each new message.
 */
export function useStatusToast() {
  const [status, setStatus] = useState<{ message: string; key: number } | null>(null);
  const announce = useCallback(
    (message: string) =>
      setStatus((previous) => ({ message, key: (previous?.key ?? 0) + 1 })),
    [],
  );
  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => setStatus(null), 6000);
    return () => clearTimeout(timer);
  }, [status]);
  const toast = (
    <div role="status" className="toast-region">
      {status && (
        <p key={status.key} className="toast">
          {status.message}
        </p>
      )}
    </div>
  );
  return { announce, toast };
}

/**
 * Focuses the first listed control that is visible. A selector can match
 * several, such as an event shown on two days, so hidden matches are skipped.
 */
export function focusFirst(targets: (HTMLElement | string | null)[]) {
  for (const target of targets) {
    const matches =
      typeof target === "string"
        ? [...document.querySelectorAll<HTMLElement>(target)]
        : target
          ? [target]
          : [];
    const visible = matches.find((element) => element.getClientRects().length);
    if (visible) return visible.focus();
  }
}
