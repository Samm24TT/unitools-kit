import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  Target,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { PageHeading } from "@/components/layout/presentation";
import { completedThisWeek, demoTasks, weeklyActivity, weeklyTarget } from "./demo-data";

export function StatisticCard({
  label,
  value,
  detail,
  Icon,
  tone,
}: {
  label: string;
  value: string | number;
  detail: string;
  Icon: LucideIcon;
  tone?: string;
}) {
  return (
    <Card className="stat-card">
      <div className="stat-label">
        <h2>{label}</h2>
        <span className="stat-icon" data-tone={tone}>
          <Icon size={18} aria-hidden />
        </span>
      </div>
      <p className="stat-value">{value}</p>
      <p className="supporting">{detail}</p>
    </Card>
  );
}

export function TaskPreviewRow({ task }: { task: (typeof demoTasks)[number] }) {
  return (
    <li className="task-preview-row">
      <span className="task-marker" aria-hidden />
      <div className="task-copy">
        <p>{task.title}</p>
        <p className="supporting">{task.subject}</p>
      </div>
      <span className="task-due supporting">{task.due}</span>
      <Badge variant="outline" className="priority" data-tone={task.kind}>
        {task.priority}
      </Badge>
    </li>
  );
}

function WeeklyActivity() {
  return (
    <Card className="panel activity-panel">
      <div className="panel-heading">
        <h2>Weekly activity</h2>
        <p className="supporting">Tasks completed by day</p>
      </div>
      <figure className="activity-chart">
        <figcaption className="sr-only">
          Weekly activity:{" "}
          {weeklyActivity.map(({ day, count }) => `${day} ${count}`).join(", ")}. Total:{" "}
          {completedThisWeek}.
        </figcaption>
        <div className="activity-axis" aria-hidden>
          {[3, 2, 1, 0].map((value) => (
            <span key={value}>{value}</span>
          ))}
        </div>
        <div className="activity-bars" aria-hidden>
          {weeklyActivity.map(({ day, short, count }) => (
            <div className="activity-day" key={day}>
              <div className="bar-track">
                <span
                  className="activity-bar"
                  data-zero={count === 0 || undefined}
                  style={{ height: `${(count / 3) * 100}%` }}
                />
              </div>
              <span>{short}</span>
            </div>
          ))}
        </div>
      </figure>
      <p className="activity-footer supporting">
        <span className="chart-dot" aria-hidden />
        {completedThisWeek} tasks completed this week
      </p>
    </Card>
  );
}

export function DashboardPreview() {
  return (
    <>
      <PageHeading
        title="Welcome back, student"
        description="Here’s what’s happening in your workspace this week."
        aside={
          <Badge variant="secondary" className="preview-badge">
            Fictional preview
          </Badge>
        }
      />
      <section className="stat-grid" aria-label="Dashboard statistics">
        <StatisticCard
          label="Due today"
          value={5}
          detail="Tasks that need attention"
          Icon={CalendarDays}
          tone="info"
        />
        <StatisticCard
          label="Overdue"
          value={2}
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
          detail={`${completedThisWeek} of ${weeklyTarget} weekly goal`}
          Icon={Target}
        />
      </section>
      <div className="dashboard-panels">
        <Card className="panel tasks-panel">
          <div className="panel-heading">
            <h2>Upcoming tasks</h2>
            <p className="supporting">A sample of what’s due next</p>
          </div>
          <ul>
            {demoTasks.map((task) => (
              <TaskPreviewRow task={task} key={task.title} />
            ))}
          </ul>
        </Card>
        <WeeklyActivity />
      </div>
    </>
  );
}
