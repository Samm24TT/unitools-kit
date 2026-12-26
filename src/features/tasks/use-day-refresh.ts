"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { addDays, localDate } from "@/lib/dates";
import { localDayStart } from "@/lib/planner";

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

/** Also loads the new day's data when midnight passes on an open page. */
export function useMidnightRefresh(now: string, timezone: string) {
  const router = useRouter();
  // Loads each day once: a device clock that runs ahead must not reload forever.
  const refreshed = useRef<number | null>(null);
  useEffect(() => {
    const tomorrow = addDays(localDate(new Date(now), timezone), 1);
    const midnight = localDayStart(tomorrow, timezone);
    let timer: number | undefined;
    const check = () => {
      const wait = midnight - Date.now();
      if (wait > 0) timer = window.setTimeout(check, wait);
      else if (refreshed.current !== midnight) {
        refreshed.current = midnight;
        router.refresh();
      }
    };
    check();
    return () => window.clearTimeout(timer);
  }, [now, timezone, router]);
}
