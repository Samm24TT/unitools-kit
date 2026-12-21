import { expect, test, type Page } from "@playwright/test";
import {
  chooseTaskAction,
  createTask,
  klLocal,
  openAddTask,
  removeTask,
  revealTask,
  setCompleted,
  signIn,
  taskCheckbox,
  taskItem,
  widths,
} from "./task-helpers";

const day = 86400000;
/** 23:59 today in Kuala Lumpur, the latest deadline that is still today. */
const tonight = () => `${klLocal(0).slice(0, 10)}T23:59`;

const region = (page: Page, name: string) =>
  page.getByRole("region", { name, exact: true });
const count = (page: Page, label: string) =>
  page
    .locator('dl[aria-label="Task statistics"] dt', { hasText: label })
    .locator("xpath=following-sibling::dd")
    .locator(".stat-value");

async function pageWidth(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth);
}

test("pages carry the AnyWeek brand, soft borders and no empty alerts", async ({
  page,
  request,
}) => {
  const icon = await request.get("/icon.svg");
  expect(icon.status()).toBe(200);
  expect(await icon.text()).toContain("#4F46E5");
  expect((await request.get("/apple-icon.png")).headers()["content-type"]).toBe(
    "image/png",
  );

  await signIn(page);
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const path of [
      "dashboard",
      "tasks",
      "planner",
      "subjects",
      "reports",
      "settings",
    ]) {
      await page.goto(`/${path}`);
      await expect(page.locator("main .skeleton")).toHaveCount(0);
      await expect(page).toHaveTitle(/ · AnyWeek$/);
      await expect(page.locator(".workspace-brand")).toContainText("AnyWeek");
      await expect(page.locator("main")).not.toContainText("UniTools");
      // Cards use the decorative border token, not the text color.
      const borders = await page
        .locator('main [data-slot="card"], main .task-list')
        .evaluateAll((items) => [
          ...new Set(items.map((item) => getComputedStyle(item).borderTopColor)),
        ]);
      for (const border of borders)
        expect(border).toBe(
          scheme === "light" ? "rgb(229, 229, 229)" : "rgb(35, 39, 51)",
        );
      const empty = await page
        .locator('main [role="alert"]')
        .evaluateAll((items) => items.filter((item) => !item.textContent?.trim()).length);
      expect(empty, `${path} empty alerts`).toBe(0);
    }
  }
});

test("unknown pages show the branded not-found page", async ({ page }) => {
  expect((await page.goto("/no-such-page"))?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await expect(page.getByRole("main")).toContainText("AnyWeek");
  await expect(page.getByRole("link", { name: "Go to your dashboard" })).toHaveAttribute(
    "href",
    "/dashboard",
  );
});

test("the first task starts near the top of a phone screen at every width and theme", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await signIn(page);
  await page.goto("/tasks");
  await createTask(page, "Fictional layout essay with a deliberately long title", {
    deadline: klLocal(day),
    priority: "High",
  });
  await createTask(page, "Fictional layout quiz", { deadline: klLocal(2 * day) });

  for (const path of ["/tasks", "/dashboard"]) {
    await page.goto(path);
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await expect(page.locator(`html.${colorScheme}`)).toBeVisible();
      for (const width of widths) {
        await page.setViewportSize({ width, height: 844 });
        const first = page.locator(".task-row").first();
        await expect(first).toBeVisible();
        expect(await pageWidth(page), `${path} at ${width}px`).toBeLessThanOrEqual(width);
        if (width === 390)
          expect((await first.boundingBox())!.y, path).toBeLessThanOrEqual(360);
      }
    }
  }

  // Touch targets on a phone, including the panel's own close button.
  await page.goto("/tasks");
  await page.setViewportSize({ width: 390, height: 844 });
  const targets = [
    page.getByRole("button", { name: "Add task", exact: true }),
    page.getByRole("button", { name: "Filters" }),
    page.getByLabel("Search titles"),
    taskCheckbox(page, "Fictional layout quiz"),
    page.getByRole("button", { name: "Actions for Fictional layout quiz" }),
    page.getByRole("button", { name: "More", exact: true }),
  ];
  for (const target of targets) {
    const box = (await target.boundingBox())!;
    expect(Math.min(box.width, box.height), String(target)).toBeGreaterThanOrEqual(44);
  }
  await openAddTask(page);
  for (const control of [
    page.getByRole("button", { name: "Close" }),
    page.getByRole("button", { name: "Create task" }),
  ])
    expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  // Smaller text in a focused field makes iOS zoom the page.
  await expect(page.getByRole("dialog").getByLabel("Title", { exact: true })).toHaveCSS(
    "font-size",
    "16px",
  );
  await page.keyboard.press("Escape");

  await page.setViewportSize({ width: 1280, height: 844 });
  await removeTask(page, "Fictional layout essay with a deliberately long title");
  await removeTask(page, "Fictional layout quiz");
});

test("text on task rows keeps readable contrast in both themes", async ({ page }) => {
  await signIn(page);
  await page.goto("/tasks");
  await createTask(page, "Fictional contrast high", {
    deadline: klLocal(-day),
    priority: "High",
  });
  await createTask(page, "Fictional contrast medium", { priority: "Medium" });
  await createTask(page, "Fictional contrast low", { priority: "Low" });
  await setCompleted(page, "Fictional contrast low", true);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await expect(page.locator(`html.${colorScheme}`)).toBeVisible();
    // Compares each text color with the nearest opaque background behind it.
    const ratios = await page
      .locator(".task-title button, .task-details time, .task-details .priority")
      .evaluateAll((items) => {
        const channels = (color: string) => color.match(/[\d.]+/g)!.map(Number);
        const luminance = (color: string) => {
          const [r, g, b] = channels(color).map((value) => {
            const channel = value / 255;
            return channel <= 0.04045
              ? channel / 12.92
              : ((channel + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        return items.map((item) => {
          let behind: Element | null = item;
          let background = "";
          while (behind) {
            background = getComputedStyle(behind).backgroundColor;
            const alpha = channels(background)[3];
            if (alpha === undefined || alpha === 1) break;
            behind = behind.parentElement;
          }
          const text = luminance(getComputedStyle(item).color) + 0.05;
          const surface = luminance(background) + 0.05;
          return {
            text: item.textContent,
            ratio: Math.max(text, surface) / Math.min(text, surface),
          };
        });
      });
    expect(ratios.length).toBeGreaterThanOrEqual(7);
    for (const { text, ratio } of ratios)
      expect(ratio, `${text} in ${colorScheme}`).toBeGreaterThanOrEqual(4.5);
  }
  for (const title of [
    "Fictional contrast high",
    "Fictional contrast medium",
    "Fictional contrast low",
  ])
    await removeTask(page, title);
});

test("the dashboard groups deadlines and ticks tasks in place", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page);
  await expect(region(page, "Set up your week")).toBeVisible();
  await createTask(page, "Fictional late essay", { deadline: klLocal(-day) });
  await createTask(page, "Fictional tonight quiz", { deadline: tonight() });
  await createTask(page, "Fictional tomorrow lab", {
    deadline: `${klLocal(day).slice(0, 10)}T09:05`,
  });
  // The rolling window ends on the sixth day from today, not on Sunday.
  await createTask(page, "Fictional last day reading", {
    deadline: `${klLocal(6 * day).slice(0, 10)}T23:59`,
  });
  await createTask(page, "Fictional distant project", {
    deadline: `${klLocal(7 * day).slice(0, 10)}T00:00`,
  });
  await createTask(page, "Fictional undated note");

  const overdue = region(page, "Overdue");
  const today = region(page, "Today");
  const upcoming = region(page, "Next 7 days");
  await expect(overdue.getByRole("heading", { level: 3 })).toHaveText([
    "Fictional late essay",
  ]);
  await expect(today.getByRole("heading", { level: 3 })).toHaveText([
    "Fictional tonight quiz",
  ]);
  await expect(today).toContainText("Today, 11:59 PM");
  await expect(upcoming.getByRole("heading", { level: 3 })).toHaveText([
    "Fictional tomorrow lab",
    "Fictional last day reading",
  ]);
  await expect(upcoming).toContainText("Tomorrow, 9:05 AM");
  await expect(page.getByText("Fictional distant project")).toHaveCount(0);
  await expect(page.getByText("Fictional undated note")).toHaveCount(0);
  await expect(page.getByText("Times are in Asia/Kuala_Lumpur.")).toHaveCount(1);
  await expect(count(page, "Due today")).toHaveText("1");
  await expect(count(page, "Overdue")).toHaveText("1");

  // Ticking with the keyboard keeps the row, its focus and the way back.
  const quiz = taskCheckbox(page, "Fictional tonight quiz");
  await quiz.focus();
  await page.keyboard.press("Space");
  await expect(quiz).toBeChecked();
  await expect(count(page, "Due today")).toHaveText("0");
  await expect(quiz).toBeFocused();
  await expect(page.getByText("Task completed.")).toBeVisible();
  await expect(taskItem(page, "Fictional tonight quiz")).not.toHaveAttribute(
    "aria-busy",
    "true",
  );
  await page.keyboard.press("Space");
  await expect(count(page, "Due today")).toHaveText("1");
  await expect(quiz).not.toBeChecked();

  await setCompleted(page, "Fictional tonight quiz", true);
  await page.reload();
  await expect(region(page, "Today")).toContainText("Nothing else is due today.");

  // The same change is on Tasks, where completed work is collapsed.
  await page.goto("/tasks");
  await expect(page.getByText("Completed (1)")).toBeVisible();
  await expect(taskItem(page, "Fictional tonight quiz")).toHaveCount(0);
  await revealTask(page, "Fictional tonight quiz");
  // Reopening there keeps the row in place, with its focus, until filters change.
  await setCompleted(page, "Fictional tonight quiz", false);
  await expect(page.getByText("Completed (0)")).toBeVisible();
  await expect(taskCheckbox(page, "Fictional tonight quiz")).toBeFocused();
  await page.getByLabel("Status").selectOption("Pending");
  await page.getByLabel("Status").selectOption("All statuses");
  await expect(page.locator("details.completed-tasks")).toHaveCount(0);
  await expect(taskItem(page, "Fictional tonight quiz")).toBeVisible();
  // Ticking an open task on Tasks also keeps it in the open list, by design,
  // and it moves to Completed once the page reloads.
  const openList = page.getByRole("list", { name: "Open tasks" });
  await setCompleted(page, "Fictional tonight quiz", true);
  await expect(page.getByText("Task completed.")).toBeVisible();
  await expect(taskItem(page, "Fictional tonight quiz")).toHaveCount(1);
  await expect(openList).toContainText("Fictional tonight quiz");
  await expect(page.locator("details.completed-tasks")).toHaveCount(0);
  await page.reload();
  await expect(page.getByText("Completed (1)")).toBeVisible();
  await expect(openList).not.toContainText("Fictional tonight quiz");

  for (const title of [
    "Fictional late essay",
    "Fictional tonight quiz",
    "Fictional tomorrow lab",
    "Fictional last day reading",
    "Fictional distant project",
    "Fictional undated note",
  ])
    await removeTask(page, title);
});

test("dashboard groups show five tasks and link to the rest", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page);
  const titles = [1, 2, 3, 4, 5, 6].map((number) => `Fictional crowded ${number}`);
  for (const [index, title] of titles.entries())
    await createTask(page, title, { deadline: klLocal(day + index * 60000) });
  const upcoming = region(page, "Next 7 days");
  await expect(upcoming.getByRole("heading", { level: 3 })).toHaveText(
    titles.slice(0, 5),
  );
  await upcoming.getByRole("link", { name: "View all 6" }).click();
  await expect(page).toHaveURL(/\/tasks$/);
  for (const title of titles) await removeTask(page, title);
});

test("a stale dashboard tick is refused and shows the newer state", async ({
  page,
  context,
}) => {
  await signIn(page);
  await createTask(page, "Fictional shared deadline", { deadline: klLocal(day) });
  const other = await context.newPage();
  await other.goto("/dashboard");
  await expect(taskItem(other, "Fictional shared deadline")).toBeVisible();
  // The first tab moves the task on, so the second tab's revision is old.
  await chooseTaskAction(page, "Fictional shared deadline", "Start");
  await expect(taskItem(page, "Fictional shared deadline")).toContainText("In progress");
  await taskCheckbox(other, "Fictional shared deadline").click();
  const stale = taskItem(other, "Fictional shared deadline");
  await expect(stale.getByRole("alert")).toContainText("This task changed");
  await expect(taskCheckbox(other, "Fictional shared deadline")).not.toBeChecked();
  await expect(stale).toContainText("In progress");
  // With the refreshed revision the same tick succeeds.
  await setCompleted(other, "Fictional shared deadline", true);
  await other.close();
  await page.goto("/tasks");
  await removeTask(page, "Fictional shared deadline");
});

test("task panels open from the keyboard and return focus", async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page);
  await page.goto("/tasks");
  const add = page.getByRole("button", { name: "Add task", exact: true });
  await add.focus();
  await page.keyboard.press("Enter");
  const form = page.getByRole("dialog", { name: "Add task" }).getByRole("form");
  await expect(form.getByLabel("Title", { exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(add).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.type("Fictional keyboard task");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("Task added.")).toBeVisible();
  await expect(add).toBeFocused();

  // The title opens the editor and gets focus back, also after saving.
  const open = page.getByRole("heading").getByRole("button", {
    name: "Fictional keyboard task",
  });
  await open.focus();
  await page.keyboard.press("Enter");
  const edit = page.getByRole("dialog", { name: "Edit task" });
  await edit.getByLabel("Description (optional)").fill("Fictional notes");
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(edit).toHaveCount(0);
  await expect(open).toBeFocused();
  await expect(taskItem(page, "Fictional keyboard task")).toContainText(
    "Has a description",
  );

  // The menu hands focus to the panel, then takes it back.
  const menu = page.getByRole("button", { name: "Actions for Fictional keyboard task" });
  await menu.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem", { name: "Edit" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(edit.getByLabel("Title", { exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();

  await chooseTaskAction(page, "Fictional keyboard task", "Remove");
  const confirm = page.getByRole("alertdialog", { name: "Remove task?" });
  await expect(confirm.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  await removeTask(page, "Fictional keyboard task");
  // The row is gone, so focus goes to the next useful control.
  await expect(add).toBeFocused();
});

test("phones collapse the filters and say when they hide tasks", async ({ page }) => {
  await signIn(page);
  await page.goto("/tasks");
  await createTask(page, "Fictional filter essay", { priority: "High" });
  await createTask(page, "Fictional filter notes", { priority: "Low" });
  await page.setViewportSize({ width: 390, height: 844 });
  const toggle = page.getByRole("button", { name: "Filters" });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByLabel("Priority filter")).toBeHidden();
  await toggle.click();
  await page.getByLabel("Priority filter").selectOption("High");
  await expect(page.getByRole("button", { name: "Filters (1)" })).toBeVisible();
  await expect(page.getByText("Showing 1 of 2 tasks.")).toBeVisible();
  await expect(taskItem(page, "Fictional filter notes")).toHaveCount(0);
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(taskItem(page, "Fictional filter notes")).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 844 });
  await removeTask(page, "Fictional filter essay");
  await removeTask(page, "Fictional filter notes");
});

test("the account menu keeps saved themes, links to Settings and signs out", async ({
  page,
}) => {
  await signIn(page);
  const menu = page.getByRole("button", { name: "Account menu" });
  const choose = async (name: string) => {
    await menu.focus();
    await page.keyboard.press("Enter");
    const item = page.getByRole("menuitemradio", { name });
    await item.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(menu).toBeFocused();
  };
  await choose("Dark");
  await expect(page.locator("html.dark")).toBeVisible();
  // The preference key predates the rename and must not change.
  expect(await page.evaluate(() => localStorage.getItem("unitools-theme"))).toBe("dark");
  await page.reload();
  await expect(page.locator("html.dark")).toBeVisible();
  await choose("System");

  await menu.click();
  await page.getByRole("menuitem", { name: "Settings" }).click();
  await expect(page).toHaveURL(/\/settings$/);

  // Phones use More instead of the header menu.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(menu).toBeHidden();
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login$/);
});
