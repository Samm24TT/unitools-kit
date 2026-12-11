"use client";
import { ChevronRight, Ellipsis, PanelLeft } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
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
import { product } from "@/lib/product";
import { destinations, previewHref, type Destination } from "./navigation";
import { AccountSummary } from "./presentation";

function DesktopSidebar({
  active,
  collapsed,
}: {
  active: Destination;
  collapsed: boolean;
}) {
  return (
    <Sidebar aria-label="Workspace sidebar" id="workspace-sidebar">
      <div className="workspace-brand">
        <span className="brand-initials" aria-hidden>
          U
        </span>
        <span className="sidebar-copy">{product.name}</span>
      </div>
      <Separator />
      <nav aria-label="Workspace navigation" className="sidebar-navigation">
        <p className="sidebar-copy supporting">Workspace</p>
        {destinations.map(({ id, label, icon: Icon }) => (
          <SidebarMenuButton
            key={id}
            tooltip={label}
            collapsed={collapsed}
            href={previewHref(id)}
            aria-current={active.id === id ? "page" : undefined}
          >
            <Icon aria-hidden size={20} />
            <span className="sidebar-copy">{label}</span>
          </SidebarMenuButton>
        ))}
      </nav>
      <div className="sidebar-footer">
        <Separator />
        <AccountSummary />
      </div>
    </Sidebar>
  );
}

function ApplicationHeader({
  active,
  collapsed,
  toggle,
}: {
  active: Destination;
  collapsed: boolean;
  toggle: () => void;
}) {
  return (
    <header className="workspace-header">
      <div className="header-start">
        <div className="mobile-brand">{product.name}</div>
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
          <Link href="/preview" prefetch={false}>
            Workspace
          </Link>
          <ChevronRight aria-hidden size={14} />
          <span aria-current="page">{active.label}</span>
        </nav>
      </div>
      <div className="header-actions">
        <Badge variant="outline" className="demo-badge">
          Demo account
        </Badge>
        <ThemeSelector />
      </div>
    </header>
  );
}

function MobileMore({ active }: { active: Destination }) {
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
          {destinations
            .filter(({ mobile }) => !mobile)
            .map(({ id, label, icon: Icon }) => (
              <SheetClose asChild key={id}>
                <Link
                  prefetch={false}
                  href={previewHref(id)}
                  aria-current={active.id === id ? "page" : undefined}
                >
                  <Icon aria-hidden size={20} />
                  {label}
                </Link>
              </SheetClose>
            ))}
          <Separator />
          <ThemeSelector showLabel />
        </div>
      </SheetContent>
    </Sheet>
  );
}

function MobileNavigation({ active }: { active: Destination }) {
  return (
    <nav aria-label="Mobile navigation" className="mobile-nav">
      {destinations
        .filter(({ mobile }) => mobile)
        .map(({ id, mobileLabel, icon: Icon }) => (
          <Link
            prefetch={false}
            key={id}
            href={previewHref(id)}
            aria-current={active.id === id ? "page" : undefined}
          >
            <Icon aria-hidden size={20} />
            <span>{mobileLabel}</span>
          </Link>
        ))}
      <MobileMore active={active} />
    </nav>
  );
}

export function ApplicationShell({
  activeId,
  children,
}: {
  activeId: Destination["id"];
  children: ReactNode;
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
        <DesktopSidebar active={active} collapsed={collapsed} />
        <div className="workspace-content">
          <ApplicationHeader active={active} collapsed={collapsed} toggle={toggle} />
          <main
            id="workspace-main"
            aria-labelledby="workspace-title"
            className="workspace-main"
            tabIndex={-1}
          >
            {children}
          </main>
        </div>
        <MobileNavigation active={active} />
      </div>
    </TooltipProvider>
  );
}
