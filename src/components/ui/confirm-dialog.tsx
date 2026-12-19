"use client";
import * as Dialog from "@radix-ui/react-dialog";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";

/** Asks before something is removed. Focus starts on the safe choice. */
export function ConfirmDialog({
  open,
  onClose,
  title,
  description,
  children,
  onCloseAutoFocus,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description: string;
  children?: ReactNode;
  onCloseAutoFocus: (event: Event) => void;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-overlay" />
        <Dialog.Content
          role="alertdialog"
          className="fixed top-1/2 left-1/2 z-50 grid w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 gap-3 rounded-lg border bg-popover p-5 text-popover-foreground shadow-md"
          onCloseAutoFocus={onCloseAutoFocus}
        >
          <Dialog.Title className="text-lg font-semibold break-words">
            {title}
          </Dialog.Title>
          <Dialog.Description className="break-words text-muted-foreground">
            {description}
          </Dialog.Description>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** The two buttons of a removal form inside a `ConfirmDialog`. */
export function ConfirmRemoval({ pending }: { pending: boolean }) {
  return (
    <div className="flex flex-wrap justify-end gap-2">
      <Dialog.Close asChild>
        <Button type="button" variant="outline" className="min-h-11">
          Cancel
        </Button>
      </Dialog.Close>
      <Button variant="destructive" className="min-h-11" disabled={pending}>
        {pending ? "Removing…" : "Confirm removal"}
      </Button>
    </div>
  );
}
