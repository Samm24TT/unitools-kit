"use client";

// Adapted from the shadcn/ui New York Sidebar. See SHADCN-LICENSE.md.
import { useSyncExternalStore, type ComponentProps } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";

const preferenceKey = "unitools-sidebar";
const changeEvent = "unitools-sidebar-change";
const compactQuery = "(max-width: 1023px)";

function readPreference() {
  try {
    return window.localStorage.getItem(preferenceKey);
  } catch {
    return null;
  }
}

let sessionPreference: "collapsed" | "expanded" | undefined;
function currentState() {
  const preference = sessionPreference ?? readPreference();
  if (preference === "collapsed" || preference === "expanded") return preference;
  return window.matchMedia(compactQuery).matches ? "collapsed" : "expanded";
}

function subscribe(update: () => void) {
  const media = window.matchMedia(compactQuery);
  const onStorage = () => {
    sessionPreference = undefined;
    update();
  };
  window.addEventListener(changeEvent, update);
  window.addEventListener("storage", onStorage);
  media.addEventListener("change", update);
  return () => {
    window.removeEventListener(changeEvent, update);
    window.removeEventListener("storage", onStorage);
    media.removeEventListener("change", update);
  };
}

export function useSidebar() {
  const state = useSyncExternalStore(subscribe, currentState, () => "auto");
  function toggle() {
    sessionPreference = currentState() === "collapsed" ? "expanded" : "collapsed";
    try {
      window.localStorage.setItem(preferenceKey, sessionPreference);
    } catch {
      /* In-memory preference remains available. */
    }
    window.dispatchEvent(new Event(changeEvent));
  }
  return { state, toggle };
}

export function Sidebar({ className, ...props }: ComponentProps<"aside">) {
  return (
    <aside
      data-slot="sidebar"
      className={cn("workspace-sidebar", className)}
      {...props}
    />
  );
}

export function SidebarMenuButton({
  tooltip,
  collapsed,
  ...props
}: ComponentProps<typeof Link> & { tooltip: string; collapsed: boolean }) {
  const link = <Link prefetch={false} {...props} aria-label={tooltip} />;
  return collapsed ? (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right">{tooltip}</TooltipContent>
    </Tooltip>
  ) : (
    link
  );
}
