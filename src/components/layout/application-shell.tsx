"use client";
import {
  ChevronRight,
  Ellipsis,
  LogOut,
  MessageSquare,
  PanelLeft,
  ShieldCheck,
} from "lucide-react";
import { feedbackHref } from "@/lib/product";
import Link from "next/link";
import type { ReactNode } from "react";
import { signOut } from "@/app/dashboard/actions";
import { Brand } from "@/components/brand/brand";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Sidebar, SidebarMenuButton, useSidebar } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeSelector } from "@/components/theme/theme-selector";
import { AccountMenu } from "./account-menu";
import { destinations, previewHref, type Destination } from "./navigation";
import { AccountSummary } from "./presentation";

type ShellMode = "preview" | "authenticated";

// Routes that exist for signed-in students. Other destinations stay preview-only.
const authenticatedRoutes: Partial<Record<Destination["id"], string>> = {
  overview: "/dashboard",
  tasks: "/tasks",
  planner: "/planner",
  subjects: "/subjects",
  reports: "/reports",
  settings: "/settings",
};

function shellDestinations(mode: ShellMode) {
  return mode === "preview"
    ? destinations
    : destinations.filter(({ id }) => id in authenticatedRoutes);
}

function shellHref(mode: ShellMode, id: Destination["id"]) {
  return mode === "preview" ? previewHref(id) : (authenticatedRoutes[id] ?? "/dashboard");
}

function DesktopSidebar({
  mode,
  active,
  collapsed,
}: {
  mode: ShellMode;
  active: Destination;
  collapsed: boolean;
}) {
  return (
    <Sidebar aria-label="Workspace sidebar" id="workspace-sidebar">
      <div className="workspace-brand">
        <Brand wordmarkClassName="sidebar-copy" />
      </div>
      <Separator />
      <nav aria-label="Workspace navigation" className="sidebar-navigation">
        <p className="sidebar-copy supporting">Workspace</p>
        {shellDestinations(mode).map(({ id, label, icon: Icon }) => (
          <SidebarMenuButton
            key={id}
            tooltip={label}
            collapsed={collapsed}
            href={shellHref(mode, id)}
            aria-current={active.id === id ? "page" : undefined}
          >
            <Icon aria-hidden size={20} />
            <span className="sidebar-copy">{label}</span>
          </SidebarMenuButton>
        ))}
      </nav>
      {mode === "preview" && (
        <div className="sidebar-footer">
          <Separator />
          <AccountSummary />
        </div>
      )}
    </Sidebar>
  );
}

function ApplicationHeader({
  mode,
  active,
  collapsed,
  toggle,
}: {
  active: Destination;
  collapsed: boolean;
  toggle: () => void;
  mode: ShellMode;
}) {
  return (
    <header className="workspace-header">
      <div className="header-start">
        <div className="mobile-brand">
          <Brand />
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="sidebar-toggle"
          onClick={toggle}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-controls="workspace-sidebar"
          aria-expanded={!collapsed}
        >
          <PanelLeft aria-hidden size={18} />
        </Button>
        <nav className="breadcrumb" aria-label="Breadcrumb">
          <Link href={shellHref(mode, "overview")} prefetch={false}>
            Workspace
          </Link>
          <ChevronRight aria-hidden size={14} />
          <span aria-current="page">{active.label}</span>
        </nav>
      </div>
      <div className="header-actions">
        {mode === "preview" ? (
          <>
            <Badge variant="outline" className="demo-badge">
              Demo account
            </Badge>
            <ThemeSelector />
          </>
        ) : (
          <AccountMenu />
        )}
      </div>
    </header>
  );
}

function MobileMore({ active, mode }: { active: Destination; mode: ShellMode }) {
  return (
    <Sheet>
      <SheetTrigger asChild>
        <button type="button" data-current={!active.mobile || undefined}>
          <Ellipsis aria-hidden size={20} />
          <span>More</span>
        </button>
      </SheetTrigger>
      <SheetContent side="bottom" className="more-sheet">
        <SheetHeader>
          <SheetTitle>More</SheetTitle>
          <SheetDescription>Workspace navigation and appearance</SheetDescription>
        </SheetHeader>
        <div className="more-options">
          {shellDestinations(mode)
            .filter(({ mobile }) => !mobile)
            .map(({ id, label, icon: Icon }) => (
              <SheetClose asChild key={id}>
                <Link
                  prefetch={false}
                  href={shellHref(mode, id)}
                  aria-current={active.id === id ? "page" : undefined}
                >
                  <Icon aria-hidden size={20} />
                  {label}
                </Link>
              </SheetClose>
            ))}
          {mode === "authenticated" && (
            <>
              <a href={feedbackHref}>
                <MessageSquare aria-hidden size={20} />
                Send feedback
              </a>
              <SheetClose asChild>
                <Link prefetch={false} href="/privacy">
                  <ShieldCheck aria-hidden size={20} />
                  Privacy
                </Link>
              </SheetClose>
            </>
          )}
          <Separator />
          <ThemeSelector showLabel />
          {mode === "authenticated" && (
            <form action={signOut}>
              <Button variant="outline" className="min-h-11">
                <LogOut aria-hidden /> Sign out
              </Button>
            </form>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function MobileNavigation({ active, mode }: { active: Destination; mode: ShellMode }) {
  const items = shellDestinations(mode).filter(({ mobile }) => mobile);
  return (
    <nav
      aria-label="Mobile navigation"
      className="mobile-nav"
      // One column per primary destination plus the More menu.
      style={{ gridTemplateColumns: `repeat(${items.length + 1}, minmax(0, 1fr))` }}
    >
      {items.map(({ id, mobileLabel, icon: Icon }) => (
        <Link
          prefetch={false}
          key={id}
          href={shellHref(mode, id)}
          aria-current={active.id === id ? "page" : undefined}
        >
          <Icon aria-hidden size={20} />
          <span>{mobileLabel}</span>
        </Link>
      ))}
      <MobileMore active={active} mode={mode} />
    </nav>
  );
}

export function ApplicationShell({
  activeId,
  children,
  mode = "preview",
}: {
  activeId: Destination["id"];
  children: ReactNode;
  mode?: ShellMode;
}) {
  const active = destinations.find(({ id }) => id === activeId) ?? destinations[0];
  const { state, toggle } = useSidebar();
  const collapsed = state === "collapsed";
  return (
    <TooltipProvider delayDuration={250}>
      <div className="workspace" data-sidebar={state}>
        <a className="skip-link" href="#workspace-main">
          Skip to content
        </a>
        <DesktopSidebar mode={mode} active={active} collapsed={collapsed} />
        <div className="workspace-content">
          <ApplicationHeader
            mode={mode}
            active={active}
            collapsed={collapsed}
            toggle={toggle}
          />
          <main
            id="workspace-main"
            aria-labelledby="workspace-title"
            className="workspace-main"
            tabIndex={-1}
          >
            {children}
          </main>
        </div>
        <MobileNavigation mode={mode} active={active} />
      </div>
    </TooltipProvider>
  );
}
