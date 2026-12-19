"use client";
import { CalendarDays, ChartNoAxesCombined, Check, ListTodo } from "lucide-react";
import { useState } from "react";
import { ActivityChart } from "@/components/charts/activity-chart";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DayStrip } from "@/features/planner/day-strip";
import { formatRate } from "@/lib/reports";

/**
 * A fictional week for visitors. Everything lives in this component's memory:
 * it reads no account, stores nothing and makes no request. The week has no
 * dates, so it never goes stale. "Now" is Wednesday at 10 AM.
 */

const weekdays = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];
const today = 2;
const now = { day: today, hour: 10 };

const events = [
  { day: 0, hour: 9, time: "9:00 AM–10:30 AM", title: "Calculus", kind: "class" },
  { day: 0, hour: 14, time: "2:00 PM–3:00 PM", title: "Study group", kind: "study" },
  { day: 1, hour: 10, time: "10:00 AM–11:30 AM", title: "Web design", kind: "class" },
  { day: 2, hour: 9, time: "9:00 AM–10:30 AM", title: "Databases", kind: "class" },
  { day: 2, hour: 14, time: "2:00 PM–4:00 PM", title: "Java lab", kind: "class" },
  { day: 3, hour: 10, time: "10:00 AM–12:00 PM", title: "Study group", kind: "study" },
  { day: 4, hour: 11, time: "11:00 AM–12:30 PM", title: "Web design", kind: "class" },
  { day: 5, hour: 10.5, time: "10:30 AM–12:00 PM", title: "Revision", kind: "study" },
] as const;

type SampleTask = {
  title: string;
  subject: string;
  day: number;
  hour: number;
  due: string;
  priority: "High" | "Medium" | "Low";
};
const tasks: SampleTask[] = [
  {
    title: "Lab notes",
    subject: "Databases",
    day: 0,
    hour: 16,
    due: "4:00 PM",
    priority: "Medium",
  },
  {
    title: "Layout review",
    subject: "Web design",
    day: 1,
    hour: 17,
    due: "5:00 PM",
    priority: "Low",
  },
  {
    title: "SQL quiz",
    subject: "Databases",
    day: 2,
    hour: 12,
    due: "12:00 PM",
    priority: "High",
  },
  {
    title: "Problem set",
    subject: "Calculus",
    day: 3,
    hour: 17,
    due: "5:00 PM",
    priority: "Medium",
  },
  {
    title: "Essay draft",
    subject: "Academic writing",
    day: 4,
    hour: 10,
    due: "10:00 AM",
    priority: "High",
  },
];
const tones = { High: "error", Medium: "warning", Low: "info" } as const;

/**
 * Whether each task is finished now, and the weekday it was last completed on.
 * Reopening a task keeps that day, because reports count completion activity.
 */
type Progress = { finished: boolean; completedOn: number | null };
const initial: Progress[] = [
  { finished: true, completedOn: 0 },
  { finished: true, completedOn: 1 },
  { finished: false, completedOn: null },
  { finished: false, completedOn: null },
  { finished: false, completedOn: null },
];
const passed = (task: SampleTask) =>
  task.day < now.day || (task.day === now.day && task.hour < now.hour);

const views = [
  { id: "planner", label: "Planner", Icon: CalendarDays },
  { id: "tasks", label: "Tasks", Icon: ListTodo },
  { id: "report", label: "Report", Icon: ChartNoAxesCombined },
] as const;

export function SampleWeek() {
  const [view, setView] = useState<(typeof views)[number]["id"]>("planner");
  const [day, setDay] = useState(today);
  const [progress, setProgress] = useState(initial);

  const toggle = (index: number) =>
    setProgress((previous) =>
      previous.map((item, position) =>
        position !== index
          ? item
          : item.finished
            ? { ...item, finished: false }
            : { finished: true, completedOn: now.day },
      ),
    );

  // The same rules as a real weekly report. Activity counts each task completed
  // at least once, on its latest completion day, even if it is open again. Rates
  // cover every task due in the week and use its current status, and a task is on
  // time when it was finished before its deadline.
  const activity = weekdays.map(
    (_, day) => progress.filter((item) => item.completedOn === day).length,
  );
  const completedActivity = activity.reduce((total, count) => total + count, 0);
  const dueCompleted = progress.filter((item) => item.finished).length;
  const onTime = tasks.filter((task, index) => {
    const { finished, completedOn } = progress[index];
    return finished && completedOn !== null && (completedOn < now.day || !passed(task));
  }).length;
  const overdue = tasks.filter(
    (task, index) => !progress[index].finished && passed(task),
  ).length;

  return (
    <section id="sample" aria-labelledby="sample-heading" className="sample">
      <div className="sample-header">
        <h2 id="sample-heading" tabIndex={-1}>
          A sample week
        </h2>
        <div role="group" aria-label="Sample views" className="segmented">
          {views.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              aria-pressed={view === id}
              onClick={() => setView(id)}
            >
              <Icon aria-hidden size={16} />
              {label}
            </button>
          ))}
        </div>
      </div>

      {view === "planner" && (
        <>
          <div className="md:hidden">
            <DayStrip
              days={weekdays.map((name, index) => ({
                key: String(index),
                weekday: name.slice(0, 3),
                label: name,
                items:
                  events.filter((event) => event.day === index).length +
                  tasks.filter((task) => task.day === index).length,
                today: index === today,
              }))}
              selected={String(day)}
              onSelect={(key) => setDay(Number(key))}
            />
          </div>
          <ol className="sample-days" aria-label="Sample planner">
            {weekdays.map((name, index) => (
              <li
                key={name}
                className={index === day ? undefined : "sample-day-hidden"}
                data-today={index === today || undefined}
              >
                <h3>
                  {name}
                  {index === today && <span className="sr-only"> (today)</span>}
                </h3>
                <ul>
                  {[
                    ...events.map((event) => ({ ...event, position: -1 })),
                    ...tasks.map((task, position) => ({ ...task, position })),
                  ]
                    .filter((item) => item.day === index)
                    .sort((a, b) => a.hour - b.hour)
                    .map((item) => {
                      const finished =
                        item.position >= 0 && progress[item.position].finished;
                      return (
                        <li
                          key={`${item.title}-${item.hour}`}
                          className="event-item"
                          data-kind={"kind" in item ? item.kind : "deadline"}
                          data-completed={finished || undefined}
                        >
                          <p className="font-medium">{item.title}</p>
                          <p className="supporting">
                            {"kind" in item
                              ? `${item.kind === "class" ? "Class" : "Study"}, ${item.time}`
                              : finished
                                ? "Completed"
                                : `Due ${item.due}`}
                          </p>
                        </li>
                      );
                    })}
                </ul>
                {![...events, ...tasks].some((item) => item.day === index) && (
                  <p className="supporting">Nothing scheduled</p>
                )}
              </li>
            ))}
          </ol>
        </>
      )}

      {view === "tasks" && (
        <>
          <p className="text-muted-foreground">
            Tick a task, then open Report to see the week change.
          </p>
          <ul className="task-list" aria-label="Sample tasks">
            {tasks.map((task, index) => {
              const { finished } = progress[index];
              return (
                <li
                  key={task.title}
                  className="task-row sample-task"
                  data-completed={finished || undefined}
                >
                  <label className="task-completion">
                    <input
                      type="checkbox"
                      aria-label={`Complete ${task.title}`}
                      checked={finished}
                      onChange={() => toggle(index)}
                    />
                    <span className="task-marker" aria-hidden>
                      <Check size={16} />
                    </span>
                  </label>
                  <h3 className="task-title">{task.title}</h3>
                  <div className="task-details">
                    <span>{task.subject}</span>
                    <span data-overdue={(!finished && passed(task)) || undefined}>
                      {!finished && passed(task) && "Overdue: "}
                      {task.day === today
                        ? "Today"
                        : weekdays[task.day].slice(0, 3)}, {task.due}
                    </span>
                    <Badge
                      variant="outline"
                      className="priority"
                      data-tone={tones[task.priority]}
                    >
                      {task.priority}
                      <span className="sr-only"> priority</span>
                    </Badge>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {view === "report" && (
        <div className="sample-report">
          <dl aria-label="Sample report">
            {[
              ["Tasks completed", String(completedActivity)],
              ["Completion rate", formatRate(dueCompleted / tasks.length)],
              ["On-time rate", formatRate(onTime / tasks.length)],
              ["Overdue now", String(overdue)],
            ].map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <div>
            <h3 className="font-medium">Tasks completed by day</h3>
            <ActivityChart
              caption={weekdays
                .map((name, index) => `${name} ${activity[index]}`)
                .join(", ")}
              bars={weekdays.map((name, index) => ({
                key: name,
                label: name.slice(0, 3),
                value: activity[index],
                current: index === today,
              }))}
            />
          </div>
          <p className="supporting">
            It is Wednesday, 10 AM. Rates cover all five tasks due this week.
          </p>
        </div>
      )}

      <div className="sample-footer">
        <p className="supporting">Fictional data. Nothing you change is saved.</p>
        <Button
          type="button"
          variant="ghost"
          className="min-h-11"
          onClick={() => {
            setProgress(initial);
            setDay(today);
          }}
        >
          Reset
        </Button>
      </div>
    </section>
  );
}
