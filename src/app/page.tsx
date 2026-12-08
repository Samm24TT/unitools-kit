const features = [
  {
    icon: "tasks",
    title: "Manage tasks",
    description: "Keep coursework, deadlines and priorities together.",
  },
  {
    icon: "calendar",
    title: "Plan your week",
    description: "See what’s due alongside the rest of your weekly schedule.",
  },
  {
    icon: "progress",
    title: "Track progress",
    description: "Review what you finished and how each week went.",
  },
];

export default function Home() {
  return (
    <div className="site-shell mx-auto flex min-h-dvh flex-col">
      <header className="site-header flex items-center justify-between gap-4">
        <span className="wordmark">
          <span className="brand-mark" aria-hidden="true" />
          UniTools Kit
        </span>
        <span className="beta-label">Private beta</span>
      </header>

      <main className="flex-1">
        <section className="hero" aria-labelledby="hero-heading">
          <div className="hero-copy">
            <h1 id="hero-heading">
              Less stress. <span>More progress.</span>
            </h1>
            <p className="hero-description">
              Organize your tasks, plan your week and stay on top of university
              life — all in one place.
            </p>
            <p className="development-status">
              <span aria-hidden="true" />
              In development. Beta access is by invitation.
            </p>
          </div>

          <div className="hero-art" aria-hidden="true">
            <div className="calendar-sheet">
              <div className="calendar-grid">
                <span className="calendar-block calendar-block-first" />
                <span className="calendar-block calendar-block-second" />
                <span className="calendar-block calendar-block-third" />
              </div>
            </div>
            <div className="calendar-check" />
          </div>
        </section>

        <ul className="feature-grid" role="list">
          {features.map(({ icon, title, description }) => (
            <li className="feature-card" key={title}>
              <span className={`feature-icon feature-icon-${icon}`} aria-hidden="true">
                <span />
              </span>
              <h2>{title}</h2>
              <p>{description}</p>
            </li>
          ))}
        </ul>
      </main>

      <footer className="site-footer">
        <span>UniTools Kit</span>
        <span>For INTI university students</span>
      </footer>
    </div>
  );
}
