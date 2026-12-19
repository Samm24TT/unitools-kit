"use client";
import Link from "next/link";
import { MessagePage } from "@/components/layout/message-page";
import { Button } from "@/components/ui/button";

/** Shown when a page fails to render. It never shows the error itself. */
export default function ErrorPage({ retry }: { error: Error; retry: () => void }) {
  return (
    <MessagePage
      title="Something went wrong"
      description="This page could not be shown. Your saved work is not affected. Try again in a moment."
    >
      <Button type="button" className="min-h-11" onClick={retry}>
        Try again
      </Button>
      <Button asChild variant="outline" className="min-h-11">
        <Link href="/dashboard" prefetch={false}>
          Go to your dashboard
        </Link>
      </Button>
    </MessagePage>
  );
}
