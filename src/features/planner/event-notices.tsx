"use client";

import { TriangleAlert } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { Overlap } from "@/app/planner/actions";
import { Button } from "@/components/ui/button";
import { spanLabel } from "@/lib/dates";
import { shownOverlaps } from "@/lib/planner-series";

/** A warning that takes focus, so a second press of Enter cannot confirm it. */
export function Notice({ title, children }: { title: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const heading = useId();
  useEffect(() => {
    // Starts at the top of the warning, so its buttons below are in view too.
    box.current?.focus({ preventScroll: true });
    box.current?.scrollIntoView({ block: "start" });
  }, []);
  return (
    <div
      ref={box}
      role="group"
      tabIndex={-1}
      aria-labelledby={heading}
      data-tone="warning"
      className="grid min-w-0 scroll-mt-4 gap-2 rounded-lg border border-(--tone-border) bg-(--tone-fill) p-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <h3 id={heading} className="flex items-center gap-2 font-semibold text-(--tone)">
        <TriangleAlert aria-hidden size={16} className="shrink-0" />
        {title}
      </h3>
      {children}
    </div>
  );
}

/** Every overlap a save would create. The number always covers all of them. */
export function OverlapNotice({
  items,
  changed,
  timezone,
}: {
  items: Overlap[];
  changed: boolean;
  timezone: string;
}) {
  const [all, setAll] = useState(false);
  const list = useId();
  const total = items.length;
  const hidden = all ? 0 : Math.max(0, total - shownOverlaps);
  return (
    <Notice title={total === 1 ? "1 overlap" : `${total} overlaps`}>
      <p>
        {changed
          ? "The overlaps changed since you checked them. Nothing is saved yet."
          : "Nothing is saved yet. You can still save. Check these first:"}
      </p>
      <ul id={list} className="grid min-w-0 gap-2">
        {(hidden ? items.slice(0, shownOverlaps) : items).map((item) => (
          <li key={item.key} className="min-w-0 break-words">
            <span className="block font-medium">{item.title}</span>
            {spanLabel(item, timezone)}
            {item.own && (
              <span className="block">
                Also in this series: {spanLabel(item.own, timezone)}
              </span>
            )}
          </li>
        ))}
      </ul>
      {total > shownOverlaps && (
        <Button
          type="button"
          variant="outline"
          className="min-h-11 w-fit"
          aria-expanded={all}
          aria-controls={list}
          onClick={() => setAll(!all)}
        >
          {all ? "Show fewer" : `Show all ${total}`}
        </Button>
      )}
      {hidden > 0 && (
        <p>
          Saving accepts all {total}, including the {hidden} not shown.
        </p>
      )}
    </Notice>
  );
}
