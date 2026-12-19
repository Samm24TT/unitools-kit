"use client";
import { MessagePage } from "@/components/layout/message-page";
import { Button } from "@/components/ui/button";
import "./globals.css";

/** Replaces the root layout when it fails, so it renders its own document. */
export default function GlobalError({ retry }: { error: Error; retry: () => void }) {
  return (
    <html lang="en">
      <body>
        <title>Something went wrong</title>
        <MessagePage
          title="Something went wrong"
          description="The app could not be shown. Your saved work is not affected. Try again in a moment."
        >
          <Button type="button" className="min-h-11" onClick={retry}>
            Try again
          </Button>
        </MessagePage>
      </body>
    </html>
  );
}
