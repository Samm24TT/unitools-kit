import {
  AlertCircle,
  CalendarDays,
  Check,
  CheckCircle2,
  Target,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { PageHeading } from "@/components/layout/presentation";
import { AddTaskPreview } from "./add-task-preview";
import {
  completedThisWeek,
  demoSubjects,
  demoTasks,
  dueToday,
  overdue,
  weeklyActivity,
  weeklyTarget,
} from "./demo-data";

function StatisticCard({
  label,
  value,
  detail,
  Icon,
  tone,
  progress,
}: {
  label: string;
  value: string | number;
  detail: string;
  Icon: LucideIcon;
  tone?: "info" | "error" | "success";
  progress?: { completed: number; target: number };
}) {
  return (
    <Card className="stat-card" data-tone={tone}>
      <div className="stat-label">
        <h2>{label}</h2>
        <span className="stat-icon">
          <Icon size={18} aria-hidden />
        </span>
      </div>
      <p className="stat-value">{value}</p>
      <p className="supporting">{detail}</p>
      {progress && (
        <progress
          className="dashboard-progress"
          aria-label={label}
          aria-valuetext={detail}
          value={progress.completed}
          max={progress.target}
        />
      )}
    </Card>
  );
}

function TaskPreviewRow({ task }: { task: (typeof demoTasks)[number] }) {
  return (
    <li className="task-preview-row">
      <label className="task-completion">
        <input
          type="checkbox"
          aria-label={`Complete ${task.title}`}
          aria-describedby="preview-data-notice"
          autoComplete="off"
        />
        <span className="task-marker" aria-hidden>
          <Check size={16} />
        </span>
      </label>
      <div className="task-copy">
        <p>{task.title}</p>
        <p className="supporting">{task.subject}</p>
      </div>
      <span
        className="task-due supporting"
        data-tone={task.due === "Today" ? "warning" : undefined}
      >
        {task.due}
      </span>
      <Badge variant="outline" className="priority" data-tone={task.kind}>
        {task.priority}
      </Badge>
    </li>
  );
}

function WeeklyActivity() {
  const maximum = Math.max(1, ...weeklyActivity.map(({ count }) => count));
  const ticks = Array.from({ length: maximum + 1 }, (_, index) => maximum - index);

  return (
    <Card className="panel activity-panel">
      <div className="panel-heading">
        <h2>Weekly activity</h2>
        <p className="supporting">Tasks completed by day</p>
      </div>
      <figure className="activity-chart">
        <figcaption className="sr-only">
          Weekly activity:{" "}
          {weeklyActivity
            .map(({ day, count, today }) => `${day}${today ? " (today)" : ""} ${count}`)
            .join(", ")}
          . Total: {completedThisWeek}.
        </figcaption>
        <div className="activity-axis" aria-hidden>
          {ticks.map((value) => (
            <span key={value}>{value}</span>
          ))}
        </div>
        <div className="activity-bars" aria-hidden>
          {weeklyActivity.map(({ day, short, count, today }) => (
            <div className="activity-day" key={day} data-today={today}>
              <div className="bar-track">
                <span
                  className="activity-bar"
                  data-zero={count === 0 || undefined}
                  style={{ height: `${(count / maximum) * 100}%` }}
                />
              </div>
              <span>{short}</span>
            </div>
          ))}
        </div>
      </figure>
      <p className="activity-footer supporting">
        {completedThisWeek} tasks completed this week
      </p>
    </Card>
  );
}

function SubjectsProgress() {
  return (
    <Card className="panel">
      <div className="panel-heading">
        <h2>Subjects progress</h2>
        <p className="supporting">Tasks completed toward this week’s goals</p>
      </div>
      <ul className="subject-progress-list">
        {demoSubjects.map(({ name, completed, target }) => (
          <li key={name}>
            <div className="subject-progress-label">
              <span>{name}</span>
              <span className="supporting">
                {completed} of {target}
              </span>
            </div>
            <progress
              className="dashboard-progress"
              aria-label={`${name} weekly progress`}
              aria-valuetext={`${completed} of ${target} tasks`}
              value={completed}
              max={target}
            />
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function DashboardPreview() {
  return (
    <>
      <PageHeading
        title="Welcome back, student"
        description="Here’s what’s happening in your workspace this week."
        aside={<AddTaskPreview />}
      />
      <section className="stat-grid" aria-label="Dashboard statistics">
        <StatisticCard
          label="Due today"
          value={dueToday}
          detail="Tasks that need attention"
          Icon={CalendarDays}
          tone="info"
        />
        <StatisticCard
          label="Overdue"
          value={overdue}
          detail="Tasks past their deadline"
          Icon={AlertCircle}
          tone="error"
        />
        <StatisticCard
          label="Completed this week"
          value={completedThisWeek}
          detail="Tasks marked complete"
          Icon={CheckCircle2}
          tone="success"
        />
        <StatisticCard
          label="Weekly progress"
          value={`${Math.round((completedThisWeek / weeklyTarget) * 100)}%`}
          detail={`${completedThisWeek} of ${weeklyTarget} tasks`}
          progress={{ completed: completedThisWeek, target: weeklyTarget }}
          Icon={Target}
        />
      </section>
      <div className="dashboard-panels">
        <Card className="panel tasks-panel">
          <div className="panel-heading">
            <h2>Upcoming tasks</h2>
            <p id="preview-data-notice" className="supporting">
              Fictional data. Trying the controls does not change the sample statistics.
            </p>
          </div>
          <ul>
            {demoTasks.map((task) => (
              <TaskPreviewRow task={task} key={task.title} />
            ))}
          </ul>
        </Card>
        <div className="dashboard-progress-panels">
          <WeeklyActivity />
          <SubjectsProgress />
        </div>
      </div>
    </>
  );
}
