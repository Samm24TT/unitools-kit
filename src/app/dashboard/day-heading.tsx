"use client";

import type { ReactNode } from "react";
import { PageHeading } from "@/components/layout/presentation";
import { useDayRefresh, useMidnightRefresh } from "@/features/tasks/use-day-refresh";
import { fullDay, localDate } from "@/lib/dates";

/**
 * The dashboard's title with today's date in the workspace timezone. The date
 * is the server's, so it changes together with the day's tasks and events.
 */
export function DayHeading({
  now,
  timezone,
  aside,
}: {
  /** The instant the server rendered. */
  now: string;
  timezone: string;
  aside?: ReactNode;
}) {
  useDayRefresh(now, timezone);
  useMidnightRefresh(now, timezone);
  return (
    <PageHeading
      title="Dashboard"
      description={fullDay(localDate(new Date(now), timezone))}
      aside={aside}
    />
  );
}
