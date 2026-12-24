export const product = {
  name: "AnyWeek",
  /** Lowercase only inside the logo. Running text uses `name`. */
  wordmark: "anyweek",
  headline: "Your whole university week, in one place.",
  tagline: "Less stress. More progress.",
  description:
    "Plan your classes, track assignments, and see what you’ve finished each week.",
} as const;

/**
 * Details of the service, here and nowhere else. All of them are public: they
 * appear on the site. A value that starts with TODO- is a placeholder.
 */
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
  /** When the privacy notice takes effect, for example "28 December 2026". */
  privacyDate: "TODO-PRIVACY-DATE",
} as const;

type Detail = keyof typeof operator;

/**
 * Planned details that nobody has checked against a real account or service
 * yet. Public pages mark them, and the privacy notice stays a draft until this
 * is empty. Remove one only after its check in docs/DEPLOYMENT.md.
 */
export const unconfirmed: readonly Detail[] = [
  "contactEmail",
  "host",
  "emailProvider",
  "privacyDate",
];

/** A detail as public pages show it, marked while it is unconfirmed. */
export const shown = (detail: Detail) =>
  unconfirmed.includes(detail)
    ? `${operator[detail]} (to be confirmed)`
    : operator[detail];

/** The longest a verified account deletion request may take. */
export const deletionDays = 7;

/** How long encrypted database backups are kept before they are deleted. */
export const backupRetentionDays = 28;

/** How long Supabase shows us sign-in and account logs, not when it deletes them. */
export const securityLogHours = 24;

/** Sent invitation and password reset emails older than this are deleted each month. */
export const authEmailRetentionDays = 30;

const mailto = (subject: string) =>
  `mailto:${operator.contactEmail}?subject=${encodeURIComponent(subject)}`;

export const feedbackHref = mailto(`${product.name} feedback`);
export const dataCopyHref = mailto(`Copy of my ${product.name} data`);
export const deletionHref = mailto(`Delete my ${product.name} account`);
