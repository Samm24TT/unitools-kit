export const demoTasks = [
  {
    title: "Database assignment",
    subject: "Database Systems",
    due: "Today",
    priority: "High",
    kind: "error",
  },
  {
    title: "Review programming notes",
    subject: "Software Development",
    due: "Tomorrow",
    priority: "Medium",
    kind: "warning",
  },
  {
    title: "Group presentation",
    subject: "Academic Communication",
    due: "Friday",
    priority: "Low",
    kind: "info",
  },
] as const;

export const weeklyActivity = [
  { day: "Monday", short: "M", count: 2 },
  { day: "Tuesday", short: "T", count: 3 },
  { day: "Wednesday", short: "W", count: 1 },
  { day: "Thursday", short: "T", count: 3 },
  { day: "Friday", short: "F", count: 2 },
  { day: "Saturday", short: "S", count: 1 },
  { day: "Sunday", short: "S", count: 0 },
] as const;

export const completedThisWeek = weeklyActivity.reduce(
  (total, { count }) => total + count,
  0,
);
export const weeklyTarget = 15;
