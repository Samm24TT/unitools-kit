import type { Metadata } from "next";
import { emailLinkTypes } from "@/lib/auth-input";
import { EmailLink, UnusableLink } from "./email-link";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Continue",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/**
 * The page an emailed invitation or recovery link opens. Only the link type is
 * in the query. The token is in the fragment, which never reaches the server,
 * so this page cannot use it or log it: mail scanners and previews follow links
 * with GET, and only submitting a password, a POST, verifies the link and saves
 * it. No sign-in is needed.
 */
export default async function ConfirmPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const requested = (await searchParams).type;
  const type = emailLinkTypes.find((candidate) => candidate === requested);
  return type ? <EmailLink type={type} /> : <UnusableLink />;
}
