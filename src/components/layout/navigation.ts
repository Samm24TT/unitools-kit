import {
  LayoutDashboard,
  ListTodo,
  CalendarDays,
  BookOpen,
  ChartNoAxesCombined,
  Settings,
} from "lucide-react";

export const destinations = [
  {
    id: "overview",
    label: "Overview",
    mobileLabel: "Home",
    icon: LayoutDashboard,
    mobile: true,
    description: "See what needs your attention this week.",
  },
  {
    id: "tasks",
    label: "Tasks",
    mobileLabel: "Tasks",
    icon: ListTodo,
    mobile: true,
    description: "Keep assignments, deadlines, and priorities together.",
  },
  {
    id: "planner",
    label: "Planner",
    mobileLabel: "Planner",
    icon: CalendarDays,
    mobile: true,
    description: "See how deadlines fit into your week.",
  },
  {
    id: "subjects",
    label: "Subjects",
    mobileLabel: "Subjects",
    icon: BookOpen,
    mobile: false,
    description: "Organize coursework by subject.",
  },
  {
    id: "reports",
    label: "Reports",
    mobileLabel: "Reports",
    icon: ChartNoAxesCombined,
    mobile: true,
    description: "Review your progress week by week.",
  },
  {
    id: "settings",
    label: "Settings",
    mobileLabel: "Settings",
    icon: Settings,
    mobile: false,
    description: "Manage workspace preferences.",
  },
] as const;

export type Destination = (typeof destinations)[number];

export function previewHref(id: Destination["id"]) {
  return id === "overview" ? "/preview" : `/preview/${id}`;
}

export function resolveDestination(segments: readonly string[] = []) {
  if (segments.length === 0) return destinations[0];
  if (segments.length !== 1) return undefined;
  return destinations.find(({ id }) => id !== "overview" && id === segments[0]);
}
