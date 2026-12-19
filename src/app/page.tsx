import { CalendarDays, ChartNoAxesCombined, ListTodo } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Brand } from "@/components/brand/brand";
import { ThemeSelector } from "@/components/theme/theme-selector";
import { Button } from "@/components/ui/button";
import { SampleWeek } from "@/features/landing/sample-week";
import { deletionDays, operator, product, shown } from "@/lib/product";

export const metadata: Metadata = { alternates: { canonical: "/" } };

const features = [
  {
    Icon: CalendarDays,
    title: "See your week",
    description:
      "Classes and study sessions sit next to the deadlines on your task list.",
  },
  {
    Icon: ListTodo,
    title: "Pick your next task",
    description: "Filter by subject or priority when you have a gap between classes.",
  },
  {
    Icon: ChartNoAxesCombined,
    title: "Review your progress",
    description: "A weekly report shows what you finished and what was on time.",
  },
];

const questions = [
  {
    question: `How do I join ${product.name}?`,
    answer:
      "We’re starting with a small group of INTI students. If you’ve been invited, follow the link in your invitation to set a password. Public sign-up is closed.",
  },
  {
    question: "Does it cost anything?",
    answer: "No. The private beta is free.",
  },
  {
    question: "Where do I find my weekly report?",
    answer:
      "Open Reports after you sign in. The numbers update during the week, and once the week ends you can look back at its final totals. Weekly emails are off during the beta.",
  },
  {
    question: "Can I delete my account?",
    answer: `Yes. Email ${shown("contactEmail")} from the address you sign in with. Once we confirm it was you, your account and data are deleted within ${deletionDays} days.`,
  },
];

export default function Home() {
  return (
    <div className="site-shell mx-auto flex min-h-dvh flex-col">
      <header className="site-header flex items-center justify-between gap-4">
        <span className="text-lg">
          <Brand />
        </span>
        <div className="flex items-center gap-2">
          <ThemeSelector />
          <Button asChild className="min-h-11">
            <Link href="/login" prefetch={false}>
              Sign in
            </Link>
          </Button>
        </div>
      </header>
      <main className="flex-1">
        <section className="hero" aria-labelledby="hero-heading">
          <p className="beta-label">Invite-only beta</p>
          <h1 id="hero-heading">{product.headline}</h1>
          <p className="hero-description">{product.description}</p>
          <div className="hero-actions">
            <Button asChild className="min-h-12 px-6">
              <a href="#sample">Try a sample week</a>
            </Button>
            <p>
              Invited?{" "}
              <Link href="/login" prefetch={false}>
                Sign in
              </Link>
            </p>
          </div>
        </section>
        <SampleWeek />
        <section aria-labelledby="features-heading" className="site-section">
          <h2 id="features-heading">From Monday’s lecture to Friday’s deadline</h2>
          <ul className="feature-grid" role="list">
            {features.map(({ Icon, title, description }) => (
              <li key={title}>
                <Icon size={22} aria-hidden />
                <h3>{title}</h3>
                <p>{description}</p>
              </li>
            ))}
          </ul>
        </section>
        <section aria-labelledby="faq-heading" className="site-section faq">
          <h2 id="faq-heading">Questions about the beta</h2>
          {questions.map(({ question, answer }) => (
            <details key={question}>
              <summary>{question}</summary>
              <p>{answer}</p>
            </details>
          ))}
        </section>
      </main>
      <footer className="site-footer">
        <span>
          {product.name}. {product.tagline}
        </span>
        <nav aria-label="Footer">
          <Link href="/privacy" prefetch={false}>
            Privacy
          </Link>
          <a href={`mailto:${operator.contactEmail}`}>Contact</a>
        </nav>
      </footer>
    </div>
  );
}
