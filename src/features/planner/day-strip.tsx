"use client";

export type StripDay = {
  key: string;
  /** "Wed" */
  weekday: string;
  /** "16", left out where a week has no dates. */
  date?: string;
  /** The full name for assistive technology, such as "Wed 16 Dec". */
  label: string;
  items: number;
  today: boolean;
};

/** Picks one day of a week on phones. Wider screens show every day instead. */
export function DayStrip({
  days,
  selected,
  onSelect,
}: {
  days: StripDay[];
  selected: string;
  onSelect: (key: string) => void;
}) {
  return (
    <div role="group" aria-label="Choose a day" className="day-strip">
      {days.map(({ key, weekday, date, label, items, today }) => (
        <button
          key={key}
          type="button"
          aria-pressed={key === selected}
          aria-label={`${label}${today ? " (today)" : ""}, ${items === 1 ? "1 item" : `${items} items`}`}
          data-today={today || undefined}
          onClick={() => onSelect(key)}
        >
          <span>{weekday}</span>
          {date && <span className="day-strip-date">{date}</span>}
          <span className="day-strip-dot" data-empty={items === 0 || undefined} />
        </button>
      ))}
    </div>
  );
}
