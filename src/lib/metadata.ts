import type { Metadata } from "next";

/** Titles a signed-in page and keeps it out of search indexes. */
export const privatePage = (title: string): Metadata => ({
  title,
  robots: { index: false, follow: false },
});
