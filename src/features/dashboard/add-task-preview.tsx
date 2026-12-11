"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";

export function AddTaskPreview() {
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>
        <Button type="button" className="h-11">
          <Plus aria-hidden />
          Add task
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-overlay" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 grid max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 gap-3 overflow-auto rounded-lg border bg-popover p-5 text-popover-foreground shadow-md">
          <Dialog.Title className="text-lg font-semibold">Add task preview</Dialog.Title>
          <Dialog.Description className="text-sm text-muted-foreground">
            Task creation is unavailable in this preview. You can try the completion
            controls on the dashboard.
          </Dialog.Description>
          <Dialog.Close asChild>
            <Button type="button" className="h-11 justify-self-end">
              Close
            </Button>
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
