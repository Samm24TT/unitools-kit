import Link from "next/link";
import { MessagePage } from "@/components/layout/message-page";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <MessagePage
      title="Page not found"
      description="This page does not exist or has moved. Check the address, or go back to your dashboard."
    >
      <Button asChild className="min-h-11">
        <Link href="/dashboard" prefetch={false}>
          Go to your dashboard
        </Link>
      </Button>
    </MessagePage>
  );
}
