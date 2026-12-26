import { expect, test, type Page } from "@playwright/test";
import {
  createTask,
  fillEventTimes,
  klLocal,
  removeTask,
  signIn,
  taskCheckbox,
  widths,
} from "./task-helpers";

const fixture = "http://127.0.0.1:31733";
const minute = 60000;
type SeededEvent = {
  title: string;
  /** Minutes from now. */
  start: number;
  end: number;
  kind?: "class" | "study" | "other";
  description?: string;
};

/**
 * A fixed-offset timezone in which it is about midday, so events a few hours
 * either side of now are always on the same local day, whenever the test runs.
 */
function middayZone() {
  const offset = 12 - new Date().getUTCHours();
  return offset === 0 ? "Etc/UTC" : `Etc/GMT${offset > 0 ? "-" : "+"}${Math.abs(offset)}`;
}

/** Whole minutes keep the times shown and the exact boundaries the same. */
const wholeMinute = () => Math.floor(Date.now() / minute) * minute;

async function setWorkspace(page: Page, data: Record<string, unknown>) {
  expect((await page.request.post(`${fixture}/__fixture/workspace`, { data })).ok()).toBe(
    true,
  );
}

async function seed(page: Page, events: SeededEvent[], base = wholeMinute()) {
  await setWorkspace(page, {
    events: events.map(({ start, end, ...event }) => ({
      ...event,
      starts_at: new Date(base + start * minute).toISOString(),
      ends_at: new Date(base + end * minute).toISOString(),
    })),
  });
}

const schedule = (page: Page) => page.getByRole("region", { name: "Today’s schedule" });
const now = (page: Page) =>
  schedule(page).getByRole("list", { name: "Happening now" }).getByRole("listitem");
const next = (page: Page) => schedule(page).locator(".schedule-next");
const group = (page: Page, title: string) =>
  schedule(page).locator(".schedule-group").filter({ hasText: title });

/** A class under way, the next one, and events of every kind around them. */
const busy: SeededEvent[] = [
  { title: "Fictional morning lecture", start: -180, end: -120 },
  { title: "Fictional reading hour", start: -110, end: -60, kind: "study" },
  { title: "Fictional database lab", start: -30, end: 45 },
  { title: "Fictional library visit", start: 50, end: 60, kind: "study" },
  {
    title: "Fictional software tutorial",
    start: 75,
    end: 165,
    description: "Block C, Room 2.04",
  },
  { title: "Fictional badminton", start: 240, end: 300, kind: "other" },
];

test.beforeEach(async ({ page }) => {
  await setWorkspace(page, { timezone: middayZone(), events: [] });
});
test.afterEach(async ({ page }) => {
  // The fixture is shared, so nothing here may reach another spec.
  await setWorkspace(page, {
    timezone: "Asia/Kuala_Lumpur",
    failPlanner: false,
    failTasks: false,
    events: [],
  });
});

test("the dashboard sorts today's events and puts the next class first", async ({
  page,
}) => {
  await seed(page, busy);
  await signIn(page);
  await expect(now(page)).toHaveCount(1);
  await expect(now(page)).toContainText("Now");
  await expect(now(page)).toContainText("Fictional database lab");
  await expect(now(page)).toContainText(/until \d{1,2}:\d{2} [AP]M/);
  // The study session comes sooner, but the class keeps the emphasis.
  await expect(next(page)).toHaveCount(1);
  await expect(next(page)).toContainText("Next class");
  await expect(next(page).getByRole("heading", { level: 3 })).toHaveText(
    "Fictional software tutorial",
  );
  await expect(next(page)).toContainText("Block C, Room 2.04");
  await expect(group(page, "Later today (2)").locator("li > p:first-child")).toHaveText([
    "Fictional library visit",
    "Fictional badminton",
  ]);
  await expect(group(page, "Finished (2)").locator("li > p:first-child")).toHaveText([
    "Fictional morning lecture",
    "Fictional reading hour",
  ]);
  await expect(group(page, "Later today (2)")).toContainText("· Study");
  await expect(schedule(page).getByRole("link", { name: "Open planner" })).toBeVisible();

  // With no class left, the next other event takes the block.
  await seed(page, [
    { title: "Fictional past class", start: -90, end: -30 },
    { title: "Fictional study circle", start: 30, end: 60, kind: "study" },
  ]);
  await page.reload();
  await expect(next(page)).toContainText("Next");
  await expect(next(page)).not.toContainText("Next class");
  await expect(next(page)).toContainText("Fictional study circle");
  await expect(next(page)).toContainText("Study");
  await expect(now(page)).toHaveCount(0);
});

test("empty, finished and failed schedules stay short and never hide tasks", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await signIn(page);
  await expect(schedule(page)).toContainText(
    "Nothing scheduled today. Add your classes in the planner to see them here.",
  );
  await expect(schedule(page).getByRole("button")).toHaveCount(0);
  await createTask(page, "Fictional steady task", { deadline: klLocal(2 * 86400000) });
  try {
    // A student with events on other days does not need the hint.
    await seed(page, [{ title: "Fictional tomorrow class", start: 1440, end: 1500 }]);
    await page.reload();
    await expect(schedule(page)).toContainText("Nothing scheduled today.");
    await expect(schedule(page)).not.toContainText("Add your classes");
    await page.setViewportSize({ width: 390, height: 844 });
    expect((await schedule(page).boundingBox())!.height).toBeLessThanOrEqual(80);

    await seed(page, [{ title: "Fictional done class", start: -90, end: -30 }]);
    await page.reload();
    await expect(schedule(page)).toContainText("Nothing else today.");
    await schedule(page)
      .getByRole("button", { name: /^Show all \(1\)/ })
      .click();
    await expect(group(page, "Finished (1)")).toContainText("Fictional done class");

    await setWorkspace(page, { failPlanner: true });
    const began = Date.now();
    await page.reload();
    await expect(schedule(page).getByRole("alert")).toHaveText(
      "Today’s schedule is temporarily unavailable.",
    );
    await expect(taskCheckbox(page, "Fictional steady task")).toBeVisible();
    // The client's own retries would hold the tasks back for about 7 seconds.
    expect(Date.now() - began).toBeLessThan(5000);

    await setWorkspace(page, { failPlanner: false, failTasks: true });
    await schedule(page).getByRole("link", { name: "Retry" }).click();
    await page.reload();
    await expect(page.getByText("Your tasks are temporarily unavailable.")).toBeVisible();
    await expect(schedule(page)).toContainText("Nothing else today.");
  } finally {
    await setWorkspace(page, { failPlanner: false, failTasks: false });
    await page.setViewportSize({ width: 1280, height: 844 });
    await page.goto("/tasks");
    await removeTask(page, "Fictional steady task");
  }
});

test("the groups follow the clock, a sleeping tab and midnight without a reload", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const base = wholeMinute();
  await page.clock.install();
  await seed(
    page,
    [
      { title: "Fictional early class", start: 30, end: 60 },
      { title: "Fictional later class", start: 90, end: 120 },
    ],
    base,
  );
  await signIn(page);
  await expect(next(page)).toContainText("Fictional early class");
  await page.evaluate(() => Object.assign(window, { sameDocument: true }));
  const link = schedule(page).getByRole("link", { name: "Open planner" });
  await link.focus();
  const to = async (minutes: number) =>
    page.clock.runFor(base + minutes * minute - (await page.evaluate(() => Date.now())));

  // One second before the start nothing has changed; at the start it is on now.
  await to(30 - 1 / 60);
  await expect(now(page)).toHaveCount(0);
  await to(30);
  await expect(now(page)).toContainText("Fictional early class");
  await expect(next(page)).toContainText("Fictional later class");
  await to(60);
  await expect(now(page)).toHaveCount(0);
  await expect(group(page, "Finished (1)")).toContainText("Fictional early class");
  // Nothing moved focus or announced the change.
  await expect(link).toBeFocused();
  await expect(schedule(page).locator("[aria-live], [role=status]")).toHaveCount(0);

  // A sleeping tab's timers do not run. The clock moves on without them.
  await page.clock.setSystemTime(base + 100 * minute);
  await expect(next(page)).toContainText("Fictional later class");
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(now(page)).toContainText("Fictional later class");
  await expect(schedule(page)).toContainText("Nothing else today.");

  // Midnight loads the new day's events once, even though the real day, and so
  // the server's answer, has not changed.
  let loads = 0;
  page.on("request", (request) => {
    if (request.url().includes("/dashboard") && request.headers()["rsc"]) loads += 1;
  });
  await seed(page, [{ title: "Fictional new day class", start: 200, end: 260 }], base);
  await page.clock.runFor(14 * 60 * minute);
  await expect(group(page, "Finished (1)")).toContainText("Fictional new day class");
  await page.clock.runFor(60 * minute);
  expect(loads).toBe(1);
  expect(await page.evaluate(() => "sameDocument" in window)).toBe(true);
});

test("the date under the title follows the workspace's day, even without a planner", async ({
  page,
}) => {
  const day = (offsetHours: number) =>
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "UTC",
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    })
      .format(Date.now() + offsetHours * 3600000)
      // Some versions write "Saturday 26 December", others "Saturday, 26 December".
      .replace(/^(\w+),? /, "$1, ");
  await page.clock.install();
  await setWorkspace(page, { failPlanner: true });
  await signIn(page);
  const heading = page.locator(".page-heading");
  await expect(heading.locator("p")).toHaveText(day(12 - new Date().getUTCHours()));
  await expect(page.getByText("What needs your attention.")).toHaveCount(0);

  // The server's real clock cannot be moved, so move the workspace to a timezone
  // where it is already another day. Only a new load can show that date.
  const ahead = new Date().getUTCHours() >= 10;
  await setWorkspace(page, { timezone: ahead ? "Etc/GMT-14" : "Etc/GMT+12" });
  await page.evaluate(() => Object.assign(window, { sameDocument: true }));
  await page.clock.runFor(11 * 60 * minute);
  await expect(heading.locator("p")).toHaveText(day(12 - new Date().getUTCHours()));
  await page.clock.runFor(2 * 60 * minute);
  await expect(heading.locator("p")).toHaveText(day(ahead ? 14 : -12));
  expect(await page.evaluate(() => "sameDocument" in window)).toBe(true);
});

test("phones say how many more events are on now and open them", async ({ page }) => {
  const at = (title: string, end: number, kind: SeededEvent["kind"] = "class") => ({
    title,
    start: -30,
    end,
    kind,
  });
  const others = [
    at("Fictional career fair", 90, "other"),
    at("Fictional call", 15, "study"),
  ];
  await seed(page, [at("Fictional lab", 45), ...others]);
  await signIn(page);
  const more = schedule(page).getByRole("button", { name: "+2 more happening now" });
  const toggle = schedule(page).getByRole("button", { name: /of today’s events$/ });
  const time = now(page)
    .first()
    .getByText(/^until /);
  // Whether the row shows the end time, which wraps out of sight without room.
  const timeShown = () =>
    time.evaluate((node) => {
      const box = node.getBoundingClientRect();
      const row = node.parentElement!.getBoundingClientRect();
      return box.top < row.bottom - 2 && box.right <= row.right + 1;
    });
  // Wide screens list every event, so they need no count.
  await expect(now(page).filter({ visible: true })).toHaveCount(3);
  await expect(more).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(more).toBeVisible();
  await expect(more).toHaveAttribute("aria-expanded", "false");
  const box = (await more.boundingBox())!;
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  expect(await timeShown()).toBe(true);
  expect((await now(page).first().boundingBox())!.height).toBeLessThanOrEqual(36);

  // The button leaves when the list opens, so focus moves to the way back.
  await more.focus();
  await page.keyboard.press("Enter");
  await expect(now(page).filter({ visible: true })).toHaveCount(3);
  await expect(more).toHaveCount(0);
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAccessibleName("Show less of today’s events");
  await page.keyboard.press("Enter");
  await expect(more).toBeVisible();

  // A long title keeps the count and a readable part of itself at every width.
  await seed(page, [
    at("Fictional interdisciplinary seminar on responsible engineering", 45),
    ...others,
  ]);
  await page.reload();
  for (const width of widths.filter((value) => value < 768)) {
    await page.setViewportSize({ width, height: 844 });
    await expect(more).toBeVisible();
    const row = (await now(page).first().boundingBox())!;
    const count = (await more.boundingBox())!;
    const title = (await now(page).first().locator(".schedule-title").boundingBox())!;
    expect(row.height, `${width}px`).toBeLessThanOrEqual(36);
    expect(count.x + count.width, `${width}px`).toBeLessThanOrEqual(row.x + row.width);
    expect(title.x + title.width, `${width}px`).toBeLessThanOrEqual(count.x);
    expect(title.width, `${width}px`).toBeGreaterThanOrEqual(110);
    if (width === 390) expect(await timeShown()).toBe(true);
  }

  // One event on now has nothing more to count.
  await seed(page, [at("Fictional lab", 45)]);
  await page.reload();
  await expect(now(page)).toHaveCount(1);
  await expect(schedule(page).getByText(/more/)).toHaveCount(0);
});

test("events that cross midnight say how they continue", async ({ page }) => {
  await seed(page, [
    { title: "Fictional camp", start: -2880, end: 2880, kind: "other" },
    { title: "Fictional night shift", start: -900, end: 30, kind: "other" },
    { title: "Fictional observatory", start: 180, end: 1080, kind: "other" },
  ]);
  await signIn(page);
  await expect(now(page).filter({ hasText: "Fictional camp" })).toContainText(
    "All day, continues",
  );
  await expect(now(page).filter({ hasText: "Fictional night shift" })).toContainText(
    /until \d/,
  );
  await expect(next(page)).toContainText(/\d [AP]M, continues/);
});

test("phones keep tasks near the top however busy or long the day is", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const long = "Fictional interdisciplinary seminar on responsible software engineering ";
  await signIn(page);
  await createTask(page, "Fictional visible task", { deadline: klLocal(2 * 86400000) });
  const firstTask = async () =>
    (await page.locator(".task-row").first().boundingBox())!.y;
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await seed(page, busy);
    await page.reload();
    await expect(next(page)).toBeVisible();
    // The usual day meets the target; the hard limit holds for any day. Nothing
    // is due today here, which stays readable to assistive technology.
    expect(await firstTask()).toBeLessThanOrEqual(340);
    await expect(page.getByRole("region", { name: "Today", exact: true })).toContainText(
      "Nothing else is due today.",
    );
    await createTask(page, "Fictional overdue task", { deadline: klLocal(-86400000) });
    await expect(page.getByRole("region", { name: "Overdue" })).toBeVisible();
    expect(await firstTask()).toBeLessThanOrEqual(340);

    const crowded: SeededEvent[] = [
      ...[0, 1, 2].map((index) => ({
        title: `${long}${index}`,
        start: -60 + index,
        end: 60 + index,
        description: long.repeat(8),
      })),
      {
        title: `${long.repeat(2)}finale`,
        start: 90,
        end: 150,
        description: `${"x".repeat(300)}\n${long.repeat(8)}`,
      },
      { title: "x".repeat(200), start: 90, end: 150 },
      ...Array.from({ length: 6 }, (_, index) => ({
        title: `Fictional short session ${index + 1}`,
        start: 160 + index * 10,
        end: 170 + index * 10,
        kind: "study" as const,
      })),
    ];
    await seed(page, crowded);
    await page.reload();
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await expect(page.locator(`html.${colorScheme}`)).toBeVisible();
      for (const width of widths) {
        await page.setViewportSize({ width, height: 844 });
        await expect(next(page)).toBeVisible();
        const sizes = await page.evaluate(() => ({
          page: document.documentElement.scrollWidth,
          cut: [...document.querySelectorAll(".schedule-next, .schedule-rest")].filter(
            (block) => block.scrollWidth > block.clientWidth + 1,
          ).length,
        }));
        expect(sizes.page, `${width}px in ${colorScheme}`).toBeLessThanOrEqual(width);
        expect(sizes.cut, `${width}px in ${colorScheme}`).toBe(0);
        if (width === 390) expect(await firstTask()).toBeLessThanOrEqual(360);
        // Phones start with one row; wider screens list everything at once.
        await expect(now(page).filter({ visible: true })).toHaveCount(
          width < 768 ? 1 : 3,
        );
      }
    }

    // The rest opens from the keyboard, says so, and shows whole titles.
    await page.setViewportSize({ width: 390, height: 844 });
    const toggle = schedule(page).getByRole("button", { name: /of today’s events$/ });
    await expect(toggle).toHaveAccessibleName("Show all (11) of today’s events");
    await expect(toggle.locator("svg.lucide-chevron-down")).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect((await toggle.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await toggle.focus();
    await page.keyboard.press("Enter");
    await expect(toggle).toBeFocused();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(toggle).toHaveAccessibleName("Show less of today’s events");
    await expect(toggle.locator("svg.lucide-chevron-up")).toBeVisible();
    await expect(now(page).filter({ visible: true })).toHaveCount(3);
    const title = next(page).getByRole("heading", { level: 3 });
    expect(await title.evaluate((node) => node.scrollHeight - node.clientHeight)).toBe(0);
    await expect(group(page, "Later today (7)").getByRole("listitem")).toHaveCount(5);
    await expect(
      schedule(page).getByRole("link", {
        name: "View all 7 in the planner: Later today",
      }),
    ).toBeVisible();
    await page.keyboard.press("Space");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(group(page, "Later today (7)")).toBeHidden();
    await expect(page.locator(".task-row").first()).toBeVisible();
  } finally {
    await page.setViewportSize({ width: 1280, height: 844 });
    await page.goto("/tasks");
    await removeTask(page, "Fictional visible task");
    await removeTask(page, "Fictional overdue task");
  }
});

test("schedule text keeps readable contrast in both themes", async ({ page }) => {
  await seed(page, busy);
  await signIn(page);
  await expect(next(page)).toBeVisible();
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await expect(page.locator(`html.${colorScheme}`)).toBeVisible();
    const ratios = await schedule(page).evaluate((section) => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 1;
      const context = canvas.getContext("2d", { willReadFrequently: true })!;
      const luminance = (color: string) => {
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
        const [red, green, blue] = [...context.getImageData(0, 0, 1, 1).data].map(
          (value) => {
            const part = value / 255;
            return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
          },
        );
        return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
      };
      const background = (node: Element | null): string => {
        const color = node ? getComputedStyle(node).backgroundColor : "white";
        return node && /^(transparent|rgba\(0, 0, 0, 0\))$/.test(color)
          ? background(node.parentElement)
          : color;
      };
      return [...section.querySelectorAll("h2, h3, p, span, a")]
        .filter((node) => node.textContent?.trim() && node.getClientRects().length)
        .map((node) => {
          const [light, dark] = [
            luminance(getComputedStyle(node).color),
            luminance(background(node)),
          ].sort((a, b) => b - a);
          return { text: node.textContent, ratio: (light + 0.05) / (dark + 0.05) };
        });
    });
    expect(ratios.length).toBeGreaterThan(15);
    expect(ratios.filter(({ ratio }) => ratio < 4.5)).toEqual([]);
  }
});

test("a new event needs one date, keeps it for the next, and can span days", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await setWorkspace(page, { timezone: "Asia/Kuala_Lumpur" });
  await signIn(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/planner?week=2026-12-14");
  await page.getByRole("button", { name: /^Wed 16 Dec/ }).click();
  await page.getByRole("button", { name: "Add event" }).click();
  const form = page.getByRole("dialog").getByRole("form", { name: "Add event" });
  const date = form.getByLabel(/^(Start date|Date)$/);
  const starts = form.getByLabel("Starts", { exact: true });
  const ends = form.getByLabel("Ends", { exact: true });
  const otherDay = form.getByLabel("Ends on another day");
  const save = form.getByRole("button", { name: "Add event" });

  // The chosen day is filled in, and no time is guessed.
  await expect(date).toHaveValue("2026-12-16");
  await expect(starts).toHaveValue("");
  await expect(ends).toHaveValue("");
  await expect(form.getByLabel("End date")).toHaveCount(0);

  // An end before the start points to the other-day choice and keeps everything.
  await form.getByLabel("Title").fill("Fictional night study");
  await form.getByLabel("Type").selectOption("study");
  await starts.fill("22:00");
  await ends.fill("01:30");
  await save.click();
  await expect(form.getByRole("alert")).toHaveText("The end must be after the start.");
  await expect(otherDay).toHaveAccessibleDescription(
    "Tick this if the event ends on a later day.",
  );
  await expect(form.getByLabel("Title")).toHaveValue("Fictional night study");
  await expect(starts).toHaveValue("22:00");
  await expect(ends).toHaveValue("01:30");
  await otherDay.focus();
  await page.keyboard.press("Space");
  await expect(form.getByLabel("End date")).toHaveValue("2026-12-17");
  // An error with the box ticked keeps the end date as well.
  await form.getByLabel("End date").fill("2026-12-30");
  await save.click();
  await expect(form.getByRole("alert")).toHaveText(
    "An event can last at most 7 days (168 hours).",
  );
  await expect(otherDay).toBeChecked();
  await expect(form.getByLabel("End date")).toHaveValue("2026-12-30");
  await form.getByLabel("End date").fill("2026-12-17");
  await save.click();
  await expect(form.getByRole("status")).toHaveText("Event saved.");

  // The next event starts on the same date, on one day again.
  await expect(date).toHaveValue("2026-12-16");
  await expect(form.getByLabel("Title")).toHaveValue("");
  await expect(starts).toHaveValue("");
  await expect(otherDay).not.toBeChecked();
  await expect(form.getByLabel("End date")).toHaveCount(0);
  await form.getByLabel("Title").fill("Fictional same-day class");
  await fillEventTimes(form, "2026-12-16T09:00", "2026-12-16T11:00");
  await save.click();
  await expect(form.getByLabel("Title")).toHaveValue("");
  // Even a date outside the week on show is kept.
  await form.getByLabel("Title").fill("Fictional distant class");
  await fillEventTimes(form, "2026-12-29T09:00", "2026-12-29T10:00");
  await save.click();
  await expect(form.getByLabel("Title")).toHaveValue("");
  await expect(date).toHaveValue("2026-12-29");
  await expect(starts).toHaveValue("");

  // Touch sizes, and nothing cut off on the narrowest phone.
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    for (const control of [date, starts, ends, otherDay.locator("..")]) {
      const box = (await control.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
    expect((await starts.boundingBox())!.width).toBeGreaterThanOrEqual(150);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.keyboard.press("Escape");

  // Saving a multi-day event without changes keeps its exact times.
  await page.getByRole("button", { name: "Fictional night study", exact: true }).click();
  const edit = page.getByRole("dialog").getByRole("form", {
    name: "Edit Fictional night study",
  });
  await expect(edit.getByLabel("Start date")).toHaveValue("2026-12-16");
  await expect(edit.getByLabel("Ends on another day")).toBeChecked();
  await expect(edit.getByLabel("End date")).toHaveValue("2026-12-17");
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(edit.getByRole("status")).toHaveText("Event saved.");
  await expect(edit.getByLabel("Ends on another day")).toBeChecked();
  await expect(edit.getByLabel("End date")).toHaveValue("2026-12-17");
  // Bringing it back to one day removes the end date.
  await fillEventTimes(edit, undefined, "2026-12-16T23:00");
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(edit.getByRole("status")).toHaveText("Event saved.");
  await expect(edit.getByLabel("Ends on another day")).not.toBeChecked();
  await page.keyboard.press("Escape");
  await expect(page.getByText("10:00 PM–11:00 PM")).toBeVisible();
});
