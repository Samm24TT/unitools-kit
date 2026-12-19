export type ActivityBar = {
  key: string;
  label: string;
  value: number;
  current?: boolean;
};

/**
 * A small bar chart of tasks completed per day. The drawing is hidden from
 * assistive technology, so always give the same figures as text: pass
 * `caption`, or put a list beside the chart.
 */
export function ActivityChart({
  bars,
  caption,
}: {
  bars: ActivityBar[];
  caption?: string;
}) {
  const most = Math.max(1, ...bars.map(({ value }) => value));
  // At most four steps, so a busy week does not crowd the axis.
  const step = Math.ceil(most / 4);
  const top = Math.ceil(most / step) * step;
  const ticks = Array.from({ length: top / step + 1 }, (_, index) => top - index * step);
  return (
    <figure className="activity-chart" aria-hidden={caption ? undefined : true}>
      {caption && <figcaption className="sr-only">{caption}</figcaption>}
      <div className="activity-axis" aria-hidden>
        {ticks.map((value) => (
          <span key={value}>{value}</span>
        ))}
      </div>
      <div
        className="activity-bars"
        aria-hidden
        style={{ gridTemplateColumns: `repeat(${bars.length}, minmax(0, 1fr))` }}
      >
        {bars.map(({ key, label, value, current }) => (
          <div className="activity-day" key={key} data-today={current}>
            <div className="bar-track">
              <span
                className="activity-bar"
                data-zero={value === 0 || undefined}
                style={{ height: `${(value / top) * 100}%` }}
              />
            </div>
            <span>{label}</span>
          </div>
        ))}
      </div>
    </figure>
  );
}
