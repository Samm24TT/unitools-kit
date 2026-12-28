import { localMinute } from "./tasks.ts";

/**
 * Dates and times as students read them. Everything is computed from the
 * workspace timezone with fixed English names, so the server and the browser
 * always render the same text.
 */

const fullWeekdays = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
const fullMonths = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const months = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const dayMs = 86400000;
const dayStart = (date: string) => Date.parse(`${date}T00:00:00Z`);

/** The YYYY-MM-DD calendar date of an instant in the timezone. */
export const localDate = (instant: Date, timeZone: string) =>
  localMinute(instant, timeZone).slice(0, 10);

/** Adds whole calendar days to a YYYY-MM-DD date, independent of any timezone. */
export const addDays = (date: string, days: number) =>
  new Date(dayStart(date) + days * dayMs).toISOString().slice(0, 10);

/** "Wed 23 Dec", with the year only when it differs from today's. */
export function calendarDay(date: string, today?: string) {
  const value = new Date(dayStart(date));
  const label = `${weekdays[value.getUTCDay()]} ${value.getUTCDate()} ${months[value.getUTCMonth()]}`;
  return today?.slice(0, 4) === date.slice(0, 4) ? label : `${label} ${date.slice(0, 4)}`;
}

/** "Saturday, 26 December 2026". */
export function fullDay(date: string) {
  const value = new Date(dayStart(date));
  return `${fullWeekdays[value.getUTCDay()]}, ${value.getUTCDate()} ${fullMonths[value.getUTCMonth()]} ${date.slice(0, 4)}`;
}

/** "Monday". */
export const weekdayName = (date: string) =>
  fullWeekdays[new Date(dayStart(date)).getUTCDay()];

/** "Today", "Tomorrow" or "Yesterday", otherwise the calendar day. */
export function relativeDay(date: string, today: string) {
  const distance = Math.round((dayStart(date) - dayStart(today)) / dayMs);
  if (distance === 0) return "Today";
  if (distance === 1) return "Tomorrow";
  if (distance === -1) return "Yesterday";
  return calendarDay(date, today);
}

/** "11:59 PM" in the timezone. */
export function clockTime(instant: string | number, timeZone: string) {
  const [hour, minute] = localMinute(new Date(instant), timeZone).slice(11).split(":");
  return `${Number(hour) % 12 || 12}:${minute} ${Number(hour) < 12 ? "AM" : "PM"}`;
}

/** "Mon 25 Jan, 9:00 AM–11:00 AM", with the end date when it differs. */
export function spanLabel({ start, end }: { start: number; end: number }, zone: string) {
  const day = (instant: number) => {
    const date = localDate(new Date(instant), zone);
    // Lists cover at most half a year, so no year is needed.
    return calendarDay(date, date);
  };
  const [first, last] = [day(start), day(end)];
  return `${first}, ${clockTime(start, zone)}–${last === first ? "" : `${last}, `}${clockTime(end, zone)}`;
}

/** "Tomorrow, 11:59 PM" in the timezone. */
export function deadlineLabel(due: string, timeZone: string, now: Date) {
  return `${relativeDay(localDate(new Date(due), timeZone), localDate(now, timeZone))}, ${clockTime(due, timeZone)}`;
}
