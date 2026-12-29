export const product = {
  name: "AnyWeek",
  /** Lowercase only inside the logo. Running text uses `name`. */
  wordmark: "anyweek",
  headline: "Your whole university week, in one place.",
  tagline: "Less stress. More progress.",
  description:
    "Plan your classes, track assignments, and see what you’ve finished each week.",
} as const;

/** Details of the service, here and nowhere else. All of them are public. */
export const operator = {
  /** One address for feedback, privacy questions and deletion requests. */
  contactEmail: "anyweek.support@gmail.com",
  /** The person or team responsible for AnyWeek, as named in the privacy notice. */
  name: "Samuel",
  /** The production domain, without https:// or a trailing slash. */
  domain: "anyweek-app.vercel.app",
  /** The company that hosts the website. */
  host: "Vercel",
  /** Where the database is. */
  dataRegion: "Singapore",
  /** The company that sends invitation and password reset emails. */
  emailProvider: "Google (Gmail)",
} as const;

/** The longest a verified account deletion request may take. */
export const deletionDays = 7;

/** How long encrypted database backups are kept before they are deleted. */
export const backupRetentionDays = 28;

/** How long Supabase shows us sign-in and account logs, not when it deletes them. */
export const securityLogHours = 24;

/** Emails with or about a student are deleted this long after their account. */
export const emailRetentionDays = 30;

/** The longest a request for a copy or a correction may take. */
export const copyDays = 21;

/** Change this whenever the text of the privacy notice changes. */
export const privacyUpdated = { en: "29 December 2026", ms: "29 Disember 2026" };

const mailto = (subject: string) =>
  `mailto:${operator.contactEmail}?subject=${encodeURIComponent(subject)}`;

export const feedbackHref = mailto(`${product.name} feedback`);
export const dataCopyHref = mailto(`Copy of my ${product.name} data`);
export const deletionHref = mailto(`Delete my ${product.name} account`);
