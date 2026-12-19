"use client";
import { CircleUser, LogOut, MessageSquare, Settings, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useTransition } from "react";
import { signOut } from "@/app/dashboard/actions";
import { ThemeChoices } from "@/components/theme/theme-selector";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { feedbackHref } from "@/lib/product";

/** Settings, appearance and sign-out for wide screens. Phones use More. */
export function AccountMenu() {
  const [pending, startTransition] = useTransition();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="account-menu size-11"
          aria-label="Account menu"
          aria-busy={pending}
        >
          <CircleUser aria-hidden className="size-5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48">
        <DropdownMenuItem asChild className="min-h-11">
          <Link href="/settings" prefetch={false}>
            <Settings aria-hidden /> Settings
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild className="min-h-11">
          <a href={feedbackHref}>
            <MessageSquare aria-hidden /> Send feedback
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem asChild className="min-h-11">
          <Link href="/privacy" prefetch={false}>
            <ShieldCheck aria-hidden /> Privacy
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs text-muted-foreground">
          Appearance
        </DropdownMenuLabel>
        <ThemeChoices />
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="min-h-11"
          disabled={pending}
          onSelect={() => startTransition(() => signOut())}
        >
          <LogOut aria-hidden /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
