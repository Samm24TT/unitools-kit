const subjectActivity = [
  {
    name: "Database Systems",
    target: 6,
    daily: [1, 1, 1, 1, 1, 0, 0],
  },
  {
    name: "Software Development",
    target: 5,
    daily: [1, 1, 0, 1, 1, 0, 0],
  },
  {
    name: "Academic Communication",
    target: 4,
    daily: [0, 1, 1, 1, 0, 0, 0],
  },
] as const;

export const demoSubjects = subjectActivity.map(({ name, target, daily }) => ({
  name,
  target,
  completed: daily.reduce<number>((total, count) => total + count, 0),
}));

export const weeklyActivity = [
  { day: "Monday", short: "Mon" },
  { day: "Tuesday", short: "Tue" },
  { day: "Wednesday", short: "Wed" },
  { day: "Thursday", short: "Thu" },
  { day: "Friday", short: "Fri", today: true },
  { day: "Saturday", short: "Sat" },
  { day: "Sunday", short: "Sun" },
].map(({ day, short, today }, index) => ({
  day,
  short,
  today,
  count: subjectActivity.reduce((total, subject) => total + subject.daily[index], 0),
}));

export const completedThisWeek = demoSubjects.reduce(
  (total, { completed }) => total + completed,
  0,
);
export const weeklyTarget = demoSubjects.reduce((total, { target }) => total + target, 0);

const pendingTasks = [
  { title: "Database assignment", subject: 0, due: "Today", priority: "High" },
  { title: "Review programming notes", subject: 1, due: "Tomorrow", priority: "Medium" },
  { title: "Group presentation", subject: 2, due: "Monday", priority: "Low" },
  { title: "Practice SQL queries", subject: 0, due: "Today", priority: "Medium" },
  { title: "Refactor the sample module", subject: 1, due: "Today", priority: "Low" },
  { title: "Draft presentation notes", subject: 2, due: "Today", priority: "Medium" },
  { title: "Review schema feedback", subject: 0, due: "Today", priority: "Low" },
  { title: "Write lab notes", subject: 1, due: "Overdue", priority: "High" },
  { title: "Submit reading summary", subject: 2, due: "Overdue", priority: "High" },
] as const;

const priorityTone = { High: "error", Medium: "warning", Low: "info" } as const;

export const dueToday = pendingTasks.filter(({ due }) => due === "Today").length;
export const overdue = pendingTasks.filter(({ due }) => due === "Overdue").length;
export const demoTasks = pendingTasks
  .slice(0, 3)
  .map(({ title, subject, due, priority }) => ({
    title,
    subject: subjectActivity[subject].name,
    due,
    priority,
    kind: priorityTone[priority],
  }));
