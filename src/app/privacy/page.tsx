import type { Metadata } from "next";
import Link from "next/link";
import { Brand } from "@/components/brand/brand";
import { ThemeSelector } from "@/components/theme/theme-selector";
import {
  authEmailRetentionDays,
  backupRetentionDays,
  dataCopyHref,
  deletionDays,
  deletionHref,
  operator,
  product,
  securityLogHours,
  shown,
  unconfirmed,
} from "@/lib/product";

export const metadata: Metadata = {
  title: "Privacy notice",
  description: `What ${product.name} stores, why, and how to have it deleted.`,
  alternates: { canonical: "/privacy" },
};

const link = "underline underline-offset-4";

/** Describes what the application actually stores. Keep it in step with the code. */
export default function Privacy() {
  return (
    <div className="site-shell mx-auto flex min-h-dvh flex-col">
      <header className="site-header flex items-center justify-between gap-4">
        <Link href="/" className="rounded-sm text-lg">
          <Brand />
        </Link>
        <ThemeSelector />
      </header>
      <main className="prose">
        <h1>Privacy notice</h1>
        {unconfirmed.length > 0 && (
          <p role="note" className="rounded-md border p-3">
            <strong>Draft.</strong> This notice is not in effect yet. Details marked “to
            be confirmed” are planned and may change.
          </p>
        )}
        <p>
          {product.name} is a student productivity app in a small, invite-only beta. It is
          run by {operator.name}, who is responsible for your information.
          {unconfirmed.length === 0 &&
            ` This notice took effect on ${operator.privacyDate}.`}
        </p>

        <h2>What we store</h2>
        <ul>
          <li>Your email address. Your password is stored only in hashed form.</li>
          <li>
            What you add: tasks, subjects and planner events, including titles,
            descriptions, deadlines and priorities.
          </li>
          <li>
            A history of changes to your tasks, which your weekly reports are calculated
            from, and the finished reports themselves.
          </li>
          <li>Your timezone and whether you want weekly report emails.</li>
        </ul>
        <p>
          We use this only to run {product.name} for you. We do not sell it, show
          advertising or use analytics trackers. Please do not put sensitive information,
          such as health details or other people&apos;s personal data, in your tasks.
        </p>

        <h2>Cookies and browser storage</h2>
        <p>
          Cookies keep you signed in. Your browser also remembers your theme, the sidebar
          and whether you closed the getting-started list. None of these track you on
          other sites.
        </p>

        <h2>Who can see it</h2>
        <p>
          Other students cannot see your tasks, subjects, events or reports. The people
          who run {product.name} can reach the database to fix problems or answer your
          request, and do so only for those reasons. These companies process data for us:
        </p>
        <ul>
          <li>
            Supabase stores accounts and app data in {shown("dataRegion")}. It also keeps
            sign-in records, such as the time, IP address and browser.
          </li>
          <li>
            {shown("host")} hosts the website and receives technical details of each
            visit, such as your IP address and browser.
          </li>
          <li>
            {shown("emailProvider")} sends invitation and password reset emails, so it
            receives your email address. It also holds any email you send us. Each month
            we delete sent invitation and password reset emails that are more than{" "}
            {authEmailRetentionDays} days old.
          </li>
          <li>
            Google Drive holds a copy of our database backups. We encrypt them before we
            upload them, and we do not give Google the passphrase.
          </li>
        </ul>
        <p>
          These companies may handle your data outside Malaysia. Weekly report emails are
          not sent during the beta.
        </p>

        <h2 id="deletion">Seeing, correcting or deleting your data</h2>
        <p>
          You can view, edit and remove your tasks, subjects and events in the app. For
          anything else, write to {shown("contactEmail")} from the address you sign in
          with, and we reply to that address to confirm it was you. You can{" "}
          <a className={link} href={dataCopyHref}>
            ask for a copy of your data
          </a>{" "}
          or{" "}
          <a className={link} href={deletionHref}>
            ask us to delete your account
          </a>
          . We then delete the account within {deletionDays} days. Deletion cannot be
          undone. What happens to your data depends on where it is:
        </p>
        <ul>
          <li>
            <strong>Account data.</strong> Your sign-in details, profile, tasks, subjects,
            events, task history and reports are deleted with the account. If you ever
            asked for a password reset, a technical record of it can remain. It holds an
            internal account number. That is not your email address or anything you added,
            but it is not anonymous either: it could be linked to you through other
            records, such as a backup made before the deletion.
          </li>
          <li>
            <strong>Security logs.</strong> Supabase logs sign-ins and account changes,
            including the deletion, with details such as your email address. These logs
            are not deleted with the account. We can see them for about {securityLogHours}{" "}
            hours. That is not when they are deleted: Supabase may keep them for longer,
            and we have not confirmed for how long.
          </li>
          <li>
            <strong>Encrypted backups.</strong> We keep encrypted backup copies of the
            database for up to {backupRetentionDays} days so that we can recover from a
            failure, on our own computer and in Google Drive. Your data stays in them
            until they expire, and if we ever restore one, we delete your account again.
            After we delete a backup from Google Drive, Google can take up to about six
            months to clear it from its own systems, where it stays encrypted.
          </li>
        </ul>
        <p>Otherwise we keep your data for as long as your account exists.</p>

        <h2>Questions and changes</h2>
        <p>
          Write to{" "}
          <a className={link} href={`mailto:${operator.contactEmail}`}>
            {operator.contactEmail}
          </a>
          . If this notice changes in a way that affects you, we will tell you before the
          change applies.
        </p>
        <p>
          <Link className={link} href="/">
            Back to {product.name}
          </Link>
        </p>
      </main>
    </div>
  );
}
