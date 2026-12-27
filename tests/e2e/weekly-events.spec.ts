import { expect, test, type Locator, type Page } from "@playwright/test";
import { fillEventTimes, signIn, widths } from "./task-helpers";

// The fixture profile uses Asia/Kuala_Lumpur, which has no daylight saving.
const fixture = "http://127.0.0.1:31733";
const hour = 3600000;
const dayMs = 24 * hour;
const monday = Date.parse("2027-01-11T09:00+08:00");
const seriesId = "0c3e0000-0000-4000-8000-0000000000a1";
const title = "Fictional data structures";

type Seeded = {
  title: string;
  starts_at: string;
  ends_at: string;
  kind?: string;
  series_id?: string;
  series_index?: number;
  series_starts_at?: string;
  series_ends_at?: string;
};
const iso = (instant: number) => new Date(instant).toISOString();
const span = (start: number, hours = 2) => ({
  starts_at: iso(start),
  ends_at: iso(start + hours * hour),
});

/** Weekly events on Mondays, 9 to 11 AM. `moved` shifts some places by days. */
function weekly(
  places: number[],
  moved: Record<number, number> = {},
  name = title,
): Seeded[] {
  return places.map((place) => {
    const slot = monday + (place - 1) * 7 * dayMs;
    return {
      title: name,
      ...span(slot + (moved[place] ?? 0) * dayMs),
      series_id: seriesId,
      series_index: place,
      series_starts_at: iso(slot),
      series_ends_at: iso(slot + 2 * hour),
    };
  });
}
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, position) => from + position);
/** 2 and 14 removed, 4 moved after 5, and 9 moved before 5: the approved example. */
const example = () =>
  weekly(
    range(1, 13).filter((place) => place !== 2),
    { 4: 11, 9: -31 },
  );

async function seed(page: Page, events: Seeded[]) {
  const response = await page.request.post(`${fixture}/__fixture/workspace`, {
    data: { timezone: "Asia/Kuala_Lumpur", events },
  });
  expect(response.ok()).toBe(true);
}
async function open(page: Page, week = "2027-01-11") {
  await page.goto(`/planner?week=${week}`);
}
const region = (page: Page, day: string) =>
  page.getByRole("region", { name: new RegExp(`^${day}`) });
async function openEdit(page: Page, day: string, name = title) {
  await region(page, day).getByRole("button", { name, exact: true }).click();
  return page.getByRole("dialog", { name: "Edit event" });
}
async function openAdd(page: Page) {
  await page.getByRole("button", { name: "Add event" }).click();
  return page.getByRole("dialog").getByRole("form", { name: "Add event" });
}
async function fillWeekly(form: Locator, last: string, name = title) {
  await form.getByLabel("Title").fill(name);
  await fillEventTimes(form, "2027-01-11T09:00", "2027-01-11T11:00");
  await form.getByLabel("Repeat weekly").check();
  await form.getByLabel("Last date").fill(last);
}
const later = (scope: Locator) =>
  scope.getByRole("radio", { name: /This and later ones/ });
/** The number of events with this title in the given weeks. */
async function countIn(page: Page, weeks: string[], name = title) {
  let count = 0;
  for (const week of weeks) {
    await open(page, week);
    await expect(page.getByRole("heading", { name: /^Week of/ })).toBeVisible();
    count += await page.getByRole("button", { name, exact: true }).count();
  }
  return count;
}

test.beforeEach(async ({ page }) => {
  await seed(page, []);
  await signIn(page);
});
test.afterEach(async ({ page }) => {
  // The fixture is shared, so nothing here may reach another spec.
  await seed(page, []);
});

test("a weekly series is counted, limited, saved once and labelled", async ({ page }) => {
  await open(page);
  const form = await openAdd(page);
  const last = form.getByLabel("Last date");
  await expect(last).toHaveCount(0);
  await fillWeekly(form, "2027-04-15");
  await expect(last).toHaveAccessibleDescription(
    "14 events: every Monday from 11 Jan to 12 Apr 2027.",
  );
  await expect(form.getByRole("button", { name: "Add 14 events" })).toBeVisible();

  // 26 fit. One more week is refused without a request, and nothing is lost.
  await last.fill("2027-07-05");
  await expect(form.getByRole("button", { name: "Add 26 events" })).toBeVisible();
  await last.fill("2027-07-12");
  await expect(last).toHaveAccessibleDescription(
    "A series can have at most 26 events. The latest last date is Mon 5 Jul 2027.",
  );
  await expect(last).toHaveAttribute("aria-invalid", "true");
  await form.getByLabel("Title").focus();
  await page.keyboard.press("Enter");
  await expect(last).toBeFocused();
  await last.fill("2027-01-17");
  await expect(last).toHaveAccessibleDescription(/at least one week after/);

  await last.fill("2027-04-12");
  await form.getByRole("button", { name: "Add 14 events" }).dblclick();
  await expect(form.getByRole("status")).toHaveText("14 events saved.");
  await expect(form.getByLabel("Repeat weekly")).not.toBeChecked();
  await expect(form.getByLabel("Title")).toHaveValue("");
  await page.keyboard.press("Escape");
  const entry = region(page, "Mon 11 Jan").getByRole("listitem");
  await expect(entry).toHaveCount(1);
  await expect(entry).toContainText("Weekly");
  const weeks = ["2027-01-18", "2027-04-12", "2027-04-19"];
  expect(await countIn(page, weeks)).toBe(2);
});

test("a repeated submission after a lost answer saves nothing twice", async ({
  page,
}) => {
  await open(page);
  const form = await openAdd(page);
  await fillWeekly(form, "2027-02-01");
  // The server saves the events, but its answer never arrives.
  let lost = 0;
  await page.route("**/planner**", async (route) => {
    if (route.request().method() !== "POST" || lost++) return route.fallback();
    await route.fetch();
    await route.abort("connectionreset");
  });
  await form.getByRole("button", { name: "Add 4 events" }).click();
  await expect(form.getByRole("alert")).toContainText("The connection was lost");
  await expect(form.getByLabel("Title")).toHaveValue(title);
  await form.getByRole("button", { name: "Add 4 events" }).click();
  await expect(form.getByRole("status")).toHaveText("These events were already saved.");
  await page.keyboard.press("Escape");
  expect(await countIn(page, ["2027-01-11", "2027-01-18", "2027-02-01"])).toBe(3);

  // The same for an edit: the stored event already matches, so it is no conflict.
  lost = 0;
  const dialog = await openEdit(page, "Mon 1 Feb");
  await dialog.getByLabel("Title").fill("Fictional renamed");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog.getByRole("alert")).toContainText("The connection was lost");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog.getByRole("status")).toHaveText("Event saved.");
});

test("two quick presses add one single event", async ({ page }) => {
  await open(page);
  const form = await openAdd(page);
  await form.getByLabel("Title").fill(title);
  await fillEventTimes(form, "2027-01-11T09:00", "2027-01-11T11:00");
  let requests = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().includes("/planner")) requests++;
  });
  // Two submissions in the same moment, before the button can be disabled.
  await form.evaluate((element: HTMLFormElement) => {
    element.requestSubmit();
    element.requestSubmit();
  });
  await expect(form.getByRole("status")).toHaveText("Event saved.");
  expect(requests).toBe(1);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: title, exact: true })).toHaveCount(1);
});

test("overlaps are listed in full and confirmed as a whole", async ({ page }) => {
  const others = range(0, 7).map((week) => ({
    title: `Fictional study ${week + 1}`,
    kind: "study",
    ...span(monday + week * 7 * dayMs + hour, 1),
  }));
  await seed(page, others);
  await open(page);
  const form = await openAdd(page);
  await fillWeekly(form, "2027-03-01");
  await form.getByRole("button", { name: "Add 8 events" }).click();
  const warning = form.getByRole("group", { name: "8 overlaps" });
  await expect(warning).toBeFocused();
  await expect(warning.getByRole("listitem")).toHaveCount(5);
  await expect(warning).toContainText("Mon 11 Jan, 10:00 AM–11:00 AM");
  await expect(warning).toContainText("Saving accepts all 8, including the 3 not shown.");
  // Enter on the warning confirms nothing.
  await page.keyboard.press("Enter");
  await warning.getByRole("button", { name: "Show all 8" }).click();
  await expect(warning.getByRole("listitem")).toHaveCount(8);
  await warning.getByRole("button", { name: "Show fewer" }).click();

  // An event that was not shown gets longer on another device.
  await seed(page, [
    ...others.slice(0, 7),
    { ...others[7], ends_at: iso(monday + 49 * dayMs + 3 * hour) },
  ]);
  await form.getByRole("button", { name: "Save anyway" }).click();
  await expect(warning).toContainText("The overlaps changed since you checked them.");
  await expect(warning).toBeFocused();
  await expect(warning.getByRole("listitem")).toHaveCount(5);

  // A changed title keeps the warning; a changed time needs a new check.
  await form.getByLabel("Title").fill("Fictional renamed");
  await expect(warning).toBeVisible();
  await form.getByRole("button", { name: "Change the time" }).click();
  await expect(form.getByLabel("Starts", { exact: true })).toBeFocused();
  await form.getByLabel("Ends", { exact: true }).fill("10:00");
  await expect(warning).toHaveCount(0);
  await form.getByLabel("Ends", { exact: true }).fill("11:00");
  await form.getByRole("button", { name: "Add 8 events" }).click();
  await form.getByRole("button", { name: "Save anyway" }).click();
  await expect(form.getByRole("status")).toHaveText("8 events saved.");
});

test("another account's events never cause a warning", async ({ page }) => {
  // The fixture's other student has a class on Tue 15 Dec 2026, 9 to 10 AM.
  await open(page, "2026-12-14");
  const form = await openAdd(page);
  await form.getByLabel("Title").fill(title);
  await fillEventTimes(form, "2026-12-15T09:00", "2026-12-15T10:00");
  await form.getByLabel("Repeat weekly").check();
  await form.getByLabel("Last date").fill("2026-12-29");
  await form.getByRole("button", { name: "Add 3 events" }).click();
  await expect(form.getByRole("status")).toHaveText("3 events saved.");
  await expect(page.getByText("Fictional foreign event")).toHaveCount(0);
});

test("later ones follow the original order and moved events are explained", async ({
  page,
}) => {
  await seed(page, example());
  await open(page, "2027-02-08");
  await expect(region(page, "Mon 8 Feb").getByRole("listitem")).toContainText("Weekly");
  await expect(region(page, "Fri 12 Feb").getByRole("listitem")).toContainText(
    "Weekly, moved",
  );
  const dialog = await openEdit(page, "Mon 8 Feb");
  await expect(dialog).toContainText("Weekly series: 12 events, 11 Jan to 5 Apr 2027");
  await expect(dialog.getByRole("radio", { name: "Only this event" })).toBeChecked();
  await later(dialog).check();
  await expect(dialog).toContainText("Nothing has changed yet.");
  await fillEventTimes(dialog, "2027-02-08T10:00", "2027-02-08T12:00");
  await expect(dialog).toContainText("Moves 8 events to Mondays, 10:00 AM–12:00 PM.");
  await expect(dialog).toContainText(
    "Fri 5 Feb keeps its timeLater in the series, but you moved it before this event.",
  );
  await expect(dialog).toContainText(
    "Fri 12 Feb is not changedEarlier in the series, but you moved it after this event.",
  );
  await dialog.getByRole("button", { name: "Show all 9 events" }).click();
  await expect(dialog.getByRole("listitem")).toHaveCount(9);
  await dialog.getByRole("button", { name: "Save 9 events" }).click();
  await expect(dialog.getByRole("status")).toHaveText("9 events saved.");
  await expect(dialog.getByRole("radio", { name: "Only this event" })).toBeChecked();

  // The same choice for a removal names the moved events.
  await dialog.getByRole("button", { name: "Remove event" }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm.getByRole("button", { name: "Cancel" })).toBeFocused();
  await expect(confirm).toContainText(
    "9 events. Includes Fri 5 Feb, which you moved. Fri 12 Feb stays.",
  );
  await later(confirm).check();
  await confirm.getByRole("button", { name: "Remove 9 events" }).click();
  await expect(dialog.getByRole("status")).toHaveText("9 events removed.");
  await page.keyboard.press("Escape");
  await expect(region(page, "Mon 8 Feb")).toContainText("Nothing scheduled");
  const rest = await openEdit(page, "Fri 12 Feb");
  await expect(rest).toContainText("Weekly series: 3 events, 11 Jan to 12 Feb 2027");
  await expect(rest).toContainText("Moved. Usually Mon 1 Feb, 9:00 AM–11:00 AM");
  // It is the last one of its series now, so there is nothing to choose.
  await expect(rest.getByRole("radio")).toHaveCount(0);
});

test("a moved event keeps every time when only its text changes", async ({ page }) => {
  await seed(page, example());
  await open(page, "2027-02-01");
  const dialog = await openEdit(page, "Fri 5 Feb");
  await expect(dialog).toContainText("Moved. Usually Mon 8 Mar, 9:00 AM–11:00 AM");
  await dialog.getByLabel("Title").fill("Fictional room B2");
  await later(dialog).check();
  await expect(dialog).toContainText(
    "Changes the title of 5 events. All times stay as they are.",
  );
  await dialog.getByRole("button", { name: "Save 5 events" }).click();
  await expect(dialog.getByRole("status")).toHaveText("5 events saved.");
  await page.keyboard.press("Escape");
  await expect(region(page, "Fri 5 Feb")).toContainText("9:00 AM–11:00 AM");
  await open(page, "2027-04-05");
  await expect(region(page, "Mon 5 Apr")).toContainText("Fictional room B2");
  await expect(region(page, "Mon 5 Apr")).toContainText("9:00 AM–11:00 AM");
  await open(page, "2027-02-08");
  await expect(region(page, "Mon 8 Feb")).toContainText(title);
});

test("counts and dates stay right after middle and final events are removed", async ({
  page,
}) => {
  await seed(page, weekly(range(1, 4)));
  const remove = async (week: string, day: string) => {
    await open(page, week);
    const dialog = await openEdit(page, day);
    await dialog.getByRole("button", { name: "Remove event" }).click();
    await page.getByRole("button", { name: "Confirm removal" }).click();
    await expect(dialog.getByRole("status")).toHaveText("Event removed.");
  };
  const summary = async (text: string) => {
    await open(page);
    const dialog = await openEdit(page, "Mon 11 Jan");
    await expect(dialog).toContainText(text);
    return dialog;
  };
  await remove("2027-01-18", "Mon 18 Jan");
  await summary("Weekly series: 3 events, 11 Jan to 1 Feb 2027");
  await remove("2027-02-01", "Mon 1 Feb");
  const dialog = await summary("Weekly series: 2 events, 11 Jan to 25 Jan 2027");
  await later(dialog).check();
  await expect(dialog.getByRole("button", { name: "Save 2 events" })).toBeVisible();
  await remove("2027-01-25", "Mon 25 Jan");
  // One event left behaves like any other.
  await open(page);
  await expect(region(page, "Mon 11 Jan")).not.toContainText("Weekly");
  await expect(await openEdit(page, "Mon 11 Jan")).not.toContainText("Weekly series");
});

test("unsaved input survives a conflict and never overwrites unseen changes", async ({
  page,
  context,
}) => {
  test.setTimeout(60_000);
  await seed(page, weekly(range(1, 5)));
  await open(page);
  const dialog = await openEdit(page, "Mon 11 Jan");
  await later(dialog).check();
  await dialog.getByLabel("Title").fill("Fictional room B2");
  await dialog.getByLabel("Description (optional)").fill("Bring the fictional reader");

  // Elsewhere, this event gets another title and time, and a later one goes.
  const other = await context.newPage();
  await open(other);
  const elsewhere = await openEdit(other, "Mon 11 Jan");
  await elsewhere.getByLabel("Title").fill("Fictional renamed elsewhere");
  await fillEventTimes(elsewhere, "2027-01-11T13:00", "2027-01-11T15:00");
  await elsewhere.getByRole("button", { name: "Save changes" }).click();
  await expect(elsewhere.getByRole("status")).toHaveText("Event saved.");
  await open(other, "2027-01-25");
  const third = await openEdit(other, "Mon 25 Jan");
  await third.getByRole("button", { name: "Remove event" }).click();
  await other.getByRole("button", { name: "Confirm removal" }).click();
  await expect(third.getByRole("status")).toHaveText("Event removed.");

  await dialog.getByRole("button", { name: "Save 5 events" }).click();
  const conflict = dialog.getByRole("group", { name: "Nothing was saved" });
  await expect(conflict).toBeFocused();
  await expect(conflict).toContainText("This event changed somewhere else.");
  await expect(conflict).toContainText("Removed from the series: Mon 25 Jan.");
  const field = (name: string) => dialog.getByLabel(name, { exact: true });
  await expect(field("Title")).toHaveValue("Fictional room B2");
  await expect(field("Title")).toHaveAccessibleDescription(
    "Changed somewhere else to “Fictional renamed elsewhere”. Saving replaces it with yours.",
  );
  await expect(dialog.getByRole("textbox", { name: /^Description/ })).toHaveValue(
    "Bring the fictional reader",
  );
  await expect(field("Starts")).toHaveValue("13:00");
  await expect(field("Date")).toHaveAccessibleDescription(
    "Changed somewhere else. It was Mon 11 Jan, 9:00 AM–11:00 AM.",
  );
  await expect(later(dialog)).toBeChecked();
  await expect(dialog).toContainText("Weekly series: 4 events");

  // Saving again uses what is on screen now.
  await dialog.getByRole("button", { name: "Save 4 events" }).click();
  await expect(dialog.getByRole("status")).toHaveText("4 events saved.");
  await expect(conflict).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(region(page, "Mon 11 Jan")).toContainText("1:00 PM–3:00 PM");
  await expect(region(page, "Mon 11 Jan")).toContainText("Fictional room B2");

  // A conflict found while removing keeps typed text as well.
  const typed = await openEdit(page, "Mon 11 Jan", "Fictional room B2");
  await typed.getByLabel("Title").fill("Fictional unsaved title");
  await open(other);
  const again = await openEdit(other, "Mon 11 Jan", "Fictional room B2");
  await again.getByLabel("Type").selectOption("study");
  await again.getByRole("button", { name: "Save changes" }).click();
  await expect(again.getByRole("status")).toHaveText("Event saved.");
  await typed.getByRole("button", { name: "Remove event" }).click();
  const confirm = page.getByRole("alertdialog");
  await confirm.getByRole("button", { name: "Confirm removal" }).click();
  await expect(confirm.getByRole("alert")).toContainText("Nothing was removed");
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(typed.getByLabel("Title")).toHaveValue("Fictional unsaved title");
  await expect(typed.getByLabel("Type")).toHaveValue("study");
  await typed.getByRole("button", { name: "Discard my changes" }).click();
  await expect(typed.getByLabel("Title")).toHaveValue("Fictional room B2");

  // An event removed elsewhere leaves the text to copy, and nothing to save.
  await typed.getByLabel("Title").fill("Fictional text to copy");
  await again.getByRole("button", { name: "Remove event" }).click();
  await other.getByRole("button", { name: "Confirm removal" }).click();
  await expect(again.getByRole("status")).toHaveText("Event removed.");
  await typed.getByRole("button", { name: "Save changes" }).click();
  await expect(typed.getByRole("group", { name: "Nothing was saved" })).toContainText(
    "This event is no longer available.",
  );
  await expect(typed.getByLabel("Title")).toHaveValue("Fictional text to copy");
  await expect(typed.getByRole("button", { name: "Save changes" })).toHaveCount(0);
  await other.close();
});

test("forms fit every width in both themes with readable text and large controls", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const long = "Fictional interdisciplinary-electroencephalography-laboratory session";
  await seed(page, [
    ...example(),
    ...range(4, 9).map((week) => ({
      title: `${long} ${week}`,
      ...span(monday + week * 7 * dayMs + 3 * hour, 1),
    })),
  ]);
  /** Everything wrong with the text, controls and width of an open panel. */
  const problems = (panel: Locator) =>
    panel.evaluate((root) => {
      const canvas = document.createElement("canvas").getContext("2d", {
        willReadFrequently: true,
      })!;
      const rgb = (color: string) => {
        canvas.clearRect(0, 0, 1, 1);
        canvas.fillStyle = color;
        canvas.fillRect(0, 0, 1, 1);
        return [...canvas.getImageData(0, 0, 1, 1).data];
      };
      const background = (node: Element | null): number[] => {
        const color = node ? rgb(getComputedStyle(node).backgroundColor) : [0, 0, 0, 255];
        if (color[3] === 255) return color;
        const under = background(node!.parentElement);
        const alpha = color[3] / 255;
        return [0, 1, 2].map((i) => color[i] * alpha + under[i] * (1 - alpha));
      };
      const luminance = (color: number[]) => {
        const [r, g, b] = color.map((value) => {
          const part = value / 255;
          return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const found: string[] = [];
      const box = root.getBoundingClientRect();
      if (root.scrollWidth > root.clientWidth) found.push("scrolls sideways");
      for (const node of root.querySelectorAll<HTMLElement>("*")) {
        if (!node.getClientRects().length || node.closest(".sr-only")) continue;
        const own = [...node.childNodes].some(
          (child) => child.nodeType === Node.TEXT_NODE && child.textContent?.trim(),
        );
        const rect = node.getBoundingClientRect();
        if (rect.right > box.right + 1) found.push(`too wide: ${node.textContent}`);
        const disabled = node.closest("[disabled]");
        if (own && !disabled) {
          const pair = [
            luminance(rgb(getComputedStyle(node).color)),
            luminance(background(node)),
          ].sort((a, b) => b - a);
          const ratio = (pair[0] + 0.05) / (pair[1] + 0.05);
          if (ratio < 4.5) found.push(`${ratio.toFixed(2)}: ${node.textContent}`);
        }
        if (node.matches("button, input:not([type=hidden]), select, textarea")) {
          const target = node.closest("label")?.getBoundingClientRect() ?? rect;
          if (target.height < 44) found.push(`${target.height} px: ${node.outerHTML}`);
        }
      }
      return found;
    });

  await open(page, "2027-02-08");
  const edit = await openEdit(page, "Mon 8 Feb");
  await later(edit).check();
  await fillEventTimes(edit, "2027-02-08T12:00", "2027-02-08T14:00");
  await edit.getByRole("button", { name: "Show all 9 events" }).click();
  await edit.getByRole("button", { name: "Save 9 events" }).click();
  await expect(edit.getByRole("group", { name: /overlaps$/ })).toBeVisible();
  const everywhere = async (panel: Locator) => {
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await expect(page.locator(`html.${colorScheme}`)).toBeVisible();
      for (const width of widths) {
        await page.setViewportSize({ width, height: 900 });
        await expect
          .poll(() => problems(panel), { message: `${colorScheme} ${width}` })
          .toEqual([]);
      }
    }
  };
  await everywhere(edit);
  await edit.getByRole("button", { name: "Remove event" }).click();
  const confirm = page.getByRole("alertdialog");
  await later(confirm).check();
  await everywhere(confirm);

  // Keyboard only: arrow keys choose, Escape closes, and focus goes back.
  await later(confirm).focus();
  await page.keyboard.press("ArrowUp");
  await expect(confirm.getByRole("radio", { name: /Only this event/ })).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(edit.getByRole("button", { name: "Remove event" })).toBeFocused();
});
