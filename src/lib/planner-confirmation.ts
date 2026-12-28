import { createHash } from "node:crypto";
import type { Placed } from "./planner-series.ts";

/**
 * What "Save anyway" confirms: every time being saved and every overlap found,
 * also those the page folds away. The server makes it again before saving, so a
 * difference in either asks the student again.
 */
export function overlapConfirmation(
  proposed: Placed[],
  saved: Placed[],
  overlaps: [string, string][],
) {
  const times = new Map(
    [...saved, ...proposed].map(({ key, start, end }) => [key, `${key}@${start}-${end}`]),
  );
  const text = JSON.stringify([
    proposed.map(({ key }) => times.get(key)).sort(),
    overlaps
      .map((pair) =>
        pair
          .map((key) => times.get(key))
          .sort()
          .join("|"),
      )
      .sort(),
  ]);
  return createHash("sha256").update(text).digest("hex");
}
