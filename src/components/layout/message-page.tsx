import Link from "next/link";
import type { ReactNode } from "react";
import { Brand } from "@/components/brand/brand";
import { Card } from "@/components/ui/card";

/** The branded frame for pages that only explain what happened. */
export function MessagePage({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-md content-center gap-4 px-4 py-6">
      <Link href="/" className="w-fit rounded-sm text-lg">
        <Brand />
      </Link>
      <Card className="gap-4 p-5">
        <div className="grid gap-1">
          <h1 className="text-2xl font-semibold">{title}</h1>
          <p className="text-muted-foreground">{description}</p>
        </div>
        <div className="flex flex-wrap gap-2">{children}</div>
      </Card>
    </main>
  );
}
