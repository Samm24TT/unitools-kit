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
 * Details the owner fills in once, here and nowhere else. Every value that
 * still starts with TODO- is a placeholder and must be replaced before this
 * reaches students. All of them are public: they appear on the site, so use a
 * dedicated address rather than a personal one.
 */
export const operator = {
  /** One address for feedback, privacy questions and deletion requests. */
  contactEmail: "TODO-CONTACT-EMAIL",
  /** The person or team responsible for AnyWeek, as named in the privacy notice. */
  name: "TODO-OPERATOR-NAME",
  /** The production domain, without https:// or a trailing slash. */
  domain: "TODO-DOMAIN",
  /** The company that hosts the website, for example "Example Host, Inc.". */
  host: "TODO-HOST",
  /** Where the database is, for example "Singapore". */
  dataRegion: "TODO-DATA-REGION",
  /** The company that sends invitation and password reset emails. */
  emailProvider: "TODO-EMAIL-PROVIDER",
  /** When the privacy notice took effect, for example "28 December 2026". */
  privacyDate: "TODO-PRIVACY-DATE",
} as const;

/** The longest a verified account deletion request may take. */
export const deletionDays = 7;

const mailto = (subject: string) =>
  `mailto:${operator.contactEmail}?subject=${encodeURIComponent(subject)}`;

export const feedbackHref = mailto(`${product.name} feedback`);
export const dataCopyHref = mailto(`Copy of my ${product.name} data`);
export const deletionHref = mailto(`Delete my ${product.name} account`);
