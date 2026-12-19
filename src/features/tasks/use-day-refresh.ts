"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { localDate } from "@/lib/dates";

/**
 * "Today" is fixed when the page renders. Reload the data when the student
 * returns to a tab that was left open past midnight in their timezone.
 */
export function useDayRefresh(now: string, timezone: string) {
  const router = useRouter();
  useEffect(() => {
    const rendered = localDate(new Date(now), timezone);
    const onVisible = () => {
      if (
        document.visibilityState === "visible" &&
        localDate(new Date(), timezone) !== rendered
      )
        router.refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [now, timezone, router]);
}
