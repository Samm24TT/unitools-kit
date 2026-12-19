import { CalendarDays, ChartNoAxesCombined, ListTodo } from "lucide-react";
import { Brand } from "@/components/brand/brand";
import { product } from "@/lib/product";

const features = [
  {
    Icon: ListTodo,
    title: "Manage tasks",
    description: "Keep coursework, deadlines and priorities together.",
  },
  {
    Icon: CalendarDays,
    title: "Plan your week",
    description: "See what’s due alongside the rest of your weekly schedule.",
  },
  {
    Icon: ChartNoAxesCombined,
    title: "Track progress",
    description: "Review what you finished and how each week went.",
  },
];

export default function Home() {
  return (
    <div className="site-shell mx-auto flex min-h-dvh flex-col">
      <header className="site-header flex items-center justify-between gap-4">
        <Brand />
        <span className="beta-label">Private beta</span>
      </header>
      <main className="flex-1">
        <section className="hero" aria-labelledby="hero-heading">
          <h1 id="hero-heading">{product.tagline}</h1>
          <p className="hero-description">{product.description}</p>
          <p className="development-status">
            In development. Beta access is by invitation.
          </p>
        </section>
        <ul className="feature-grid" role="list">
          {features.map(({ Icon, title, description }) => (
            <li className="feature-card" key={title}>
              <span className="stat-icon">
                <Icon size={18} aria-hidden />
              </span>
              <h2>{title}</h2>
              <p>{description}</p>
            </li>
          ))}
        </ul>
      </main>
      <footer className="site-footer">
        <span>{product.name}</span>
        <span>For INTI university students</span>
      </footer>
    </div>
  );
}
