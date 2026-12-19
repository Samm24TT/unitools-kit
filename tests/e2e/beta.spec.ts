import { expect, test } from "@playwright/test";
import { feedbackHref } from "../../src/lib/product";
import {
  chooseTaskAction,
  createTask,
  klLocal,
  removeTask,
  signIn,
  widths,
} from "./task-helpers";

const fixture = "http://127.0.0.1:31733";
const today = () => klLocal(0).slice(0, 10);

test("getting started ticks off real progress and closes for good", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page);
  const list = page.getByRole("region", { name: "Set up your week" });
  const step = (title: string) => list.getByRole("listitem").filter({ hasText: title });
  await expect(list).toBeVisible();
  for (const title of ["Add a subject", "Add a task", "Plan an event"])
    await expect(step(title)).toContainText("(to do)");

  // The task step opens the same panel as the page's own button.
  await step("Add a task").getByRole("button", { name: "Add a task" }).click();
  const form = page.getByRole("dialog").getByRole("form", { name: "Add task" });
  await form.getByLabel("Title", { exact: true }).fill("Fictional first task");
  await form.getByRole("button", { name: "Create task" }).click();
  await expect(step("Add a task")).toContainText("(done)");
  await expect(step("Add a task").getByRole("button")).toHaveCount(0);

  await step("Add a subject").getByRole("link", { name: "Add subject" }).click();
  await expect(page).toHaveURL(/\/subjects$/);
  await page.getByLabel("Subject name").fill("Fictional first subject");
  await page.getByRole("button", { name: "Add subject" }).click();
  await expect(
    page.getByRole("heading", { name: "Fictional first subject" }),
  ).toBeVisible();

  await page.goto("/dashboard");
  await expect(step("Add a subject")).toContainText("(done)");
  await step("Plan an event").getByRole("link", { name: "Open planner" }).click();
  await page.getByRole("button", { name: "Add event" }).click();
  const event = page.getByRole("dialog").getByRole("form", { name: "Add event" });
  await event.getByLabel("Title").fill("Fictional first event");
  await event.getByLabel(/^Starts/).fill(`${today()}T09:00`);
  await event.getByLabel(/^Ends/).fill(`${today()}T10:00`);
  await event
    .getByLabel("Subject (optional)")
    .selectOption({ label: "Fictional first subject" });
  await event.getByRole("button", { name: "Add event" }).click();
  await expect(event.getByRole("status")).toHaveText("Event saved.");
  await page.keyboard.press("Escape");

  // With all three done the list is gone.
  await page.goto("/dashboard");
  await expect(page.getByRole("button", { name: "Add task", exact: true })).toBeVisible();
  await expect(list).toHaveCount(0);

  // Removing a subject says what stays, counting planner events as well.
  await page.goto("/subjects");
  await page.getByRole("button", { name: "Actions for Fictional first subject" }).click();
  await page.getByRole("menuitem", { name: "Remove" }).click();
  const confirm = page.getByRole("alertdialog", {
    name: "Remove Fictional first subject?",
  });
  await expect(confirm).toContainText(
    "Its 1 planner event will stay in your planner without a subject. Task history is kept.",
  );
  await confirm.getByRole("button", { name: "Confirm removal" }).click();
  await expect(confirm).toHaveCount(0);
  await expect(page.getByText("Subject removed.")).toBeVisible();

  // Closing it is remembered by this browser, and focus moves somewhere useful.
  await page.goto("/dashboard");
  await expect(list).toBeVisible();
  await list.getByRole("button", { name: "Dismiss getting started" }).click();
  await expect(list).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add task", exact: true })).toBeFocused();
  await page.reload();
  await expect(page.getByRole("button", { name: "Add task", exact: true })).toBeVisible();
  await expect(list).toHaveCount(0);

  await page.goto("/tasks");
  await removeTask(page, "Fictional first task");
  await page.goto("/planner");
  await page.getByRole("button", { name: "Fictional first event", exact: true }).click();
  const edit = page.getByRole("dialog", { name: "Edit event" });
  await edit.getByRole("button", { name: "Remove event" }).click();
  await edit.getByRole("button", { name: "Confirm removal" }).click();
  await expect(edit.getByRole("status")).toContainText("This event was removed");
});

test("phones plan one day at a time, starting today", async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/planner");
  const strip = page.getByRole("group", { name: "Choose a day" });
  await expect(strip.getByRole("button")).toHaveCount(7);
  await expect(strip.locator('[aria-pressed="true"]')).toHaveAccessibleName(
    /\(today\), 0 items$/,
  );
  await expect(page.getByRole("region")).toHaveCount(1);
  for (const button of await strip.getByRole("button").all()) {
    const box = (await button.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  }

  // Saving an event shows the day it lands on, even if another was open.
  await strip.getByRole("button").first().click();
  await page.getByRole("button", { name: "Add event" }).click();
  const form = page.getByRole("dialog").getByRole("form", { name: "Add event" });
  await form.getByLabel("Title").fill("Fictional phone session");
  await form.getByLabel("Type").selectOption({ label: "Study" });
  await form.getByLabel(/^Starts/).fill(`${today()}T18:00`);
  await form.getByLabel(/^Ends/).fill(`${today()}T19:00`);
  await form.getByRole("button", { name: "Add event" }).click();
  await expect(form.getByRole("status")).toHaveText("Event saved.");
  await page.keyboard.press("Escape");
  await expect(strip.locator('[aria-pressed="true"]')).toHaveAccessibleName(
    /\(today\), 1 item$/,
  );
  const event = page.getByRole("button", {
    name: "Fictional phone session",
    exact: true,
  });
  await expect(page.getByText("6:00 PM–7:00 PM", { exact: false }).first()).toBeVisible();

  // The entry itself opens the editor and gets focus back.
  await event.focus();
  await page.keyboard.press("Enter");
  const edit = page.getByRole("dialog", { name: "Edit event" });
  await expect(edit).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(event).toBeFocused();

  // Another week starts on its Monday, and this week opens on today again.
  await page.getByRole("link", { name: "Next week" }).click();
  await expect(strip.getByRole("button").first()).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("region")).toHaveCount(1);
  await page.getByRole("link", { name: "This week" }).click();
  await expect(strip.locator('[aria-pressed="true"]')).toHaveAccessibleName(
    /\(today\), 1 item$/,
  );

  // Wider screens show all seven days without the strip.
  await page.setViewportSize({ width: 1280, height: 844 });
  await expect(strip).toBeHidden();
  await expect(page.getByRole("region")).toHaveCount(7);
  await event.click();
  await edit.getByRole("button", { name: "Remove event" }).click();
  await edit.getByRole("button", { name: "Confirm removal" }).click();
  await expect(edit.getByRole("status")).toContainText("This event was removed");
});

test("closing an event that spans days returns focus to the day it was opened from", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const title = "Fictional overnight study";
  await signIn(page);
  await page.goto("/planner?week=2026-12-14");
  await page.getByRole("button", { name: "Add event" }).click();
  const form = page.getByRole("dialog").getByRole("form", { name: "Add event" });
  await form.getByLabel("Title").fill(title);
  await form.getByLabel(/^Starts/).fill("2026-12-15T22:00");
  await form.getByLabel(/^Ends/).fill("2026-12-16T01:00");
  await form.getByRole("button", { name: "Add event" }).click();
  await expect(form.getByRole("status")).toHaveText("Event saved.");
  await page.keyboard.press("Escape");
  const edit = page.getByRole("dialog", { name: "Edit event" });
  const entry = page
    .getByRole("region", { name: /^Wed 16 Dec/ })
    .getByRole("button", { name: title, exact: true });
  try {
    // Phones hide the first day's entry; wide screens show both.
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      if (width < 768) await page.getByRole("button", { name: /^Wed 16 Dec/ }).click();
      await entry.focus();
      await page.keyboard.press("Enter");
      await expect(edit).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(edit).toHaveCount(0);
      await expect(entry).toBeFocused();
    }
  } finally {
    await page.setViewportSize({ width: 1280, height: 844 });
    await entry.click();
    await edit.getByRole("button", { name: "Remove event" }).click();
    await edit.getByRole("button", { name: "Confirm removal" }).click();
    await expect(edit.getByRole("status")).toContainText("This event was removed");
  }
});

test("feedback and privacy are reachable from every place that promises them", async ({
  page,
}) => {
  await page.goto("/login");
  await expect(page).toHaveTitle("Sign in · AnyWeek");
  await page.getByRole("link", { name: "Privacy" }).click();
  await expect(page).toHaveURL(/\/privacy$/);
  await page.goBack();
  await page.getByRole("link", { name: "AnyWeek" }).click();
  await expect(page).toHaveURL(/127\.0\.0\.1:31734\/$/);

  await signIn(page);
  await page.getByRole("button", { name: "Account menu" }).click();
  await expect(page.getByRole("menuitem", { name: "Send feedback" })).toHaveAttribute(
    "href",
    feedbackHref,
  );
  await page.getByRole("menuitem", { name: "Privacy" }).click();
  await expect(page).toHaveURL(/\/privacy$/);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/settings");
  await expect(
    page.getByRole("main").getByRole("link", { name: "Send feedback" }),
  ).toHaveAttribute("href", feedbackHref);
  await expect(
    page.getByRole("link", { name: "Ask to delete my account" }),
  ).toHaveAttribute("href", /^mailto:.+Delete%20my%20AnyWeek%20account$/);
  await page.getByRole("button", { name: "More", exact: true }).click();
  await expect(
    page.getByRole("dialog").getByRole("link", { name: "Send feedback" }),
  ).toHaveAttribute("href", feedbackHref);
});

test("signed-in pages have their own titles and stay out of search", async ({ page }) => {
  await signIn(page);
  for (const name of [
    "Dashboard",
    "Tasks",
    "Planner",
    "Subjects",
    "Reports",
    "Settings",
  ]) {
    await page.goto(`/${name.toLowerCase()}`);
    await expect(page).toHaveTitle(`${name} · AnyWeek`);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      "content",
      "noindex, nofollow",
    );
  }
});

test("email stays closed during the beta, but opting out and its history remain", async ({
  page,
}) => {
  const email = (data: object) =>
    page.request.post(`${fixture}/__fixture/email`, { data });
  const delivery = page.getByRole("heading", { name: "Email delivery" });
  await signIn(page);
  try {
    await email({ enabled: false, delivery: null });
    await page.goto("/settings");
    await expect(page.getByText("Not available during the beta.")).toBeVisible();
    await expect(page.getByRole("button", { name: /weekly emails/ })).toHaveCount(0);
    await expect(page.getByRole("main")).not.toContainText("Resend");
    await page.goto("/reports");
    await expect(page.getByRole("heading", { name: "Finalized reports" })).toBeVisible();
    await expect(delivery).toHaveCount(0);

    // A student who opted in earlier sees the state and can leave.
    await email({ enabled: true });
    await page.goto("/reports");
    await expect(delivery).toBeVisible();
    await page.goto("/settings");
    await page.getByRole("button", { name: "Turn off weekly emails" }).click();
    await expect(page.getByText("Weekly emails turned off.")).toBeVisible();
    await expect(page.getByText("Not available during the beta.")).toBeVisible();
  } finally {
    await email({ enabled: false, delivery: { status: "accepted" } });
  }
});

test("new public and workspace layouts fit every width in both themes", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page);
  await createTask(page, "Fictional fitting task", { deadline: klLocal(86400000) });
  try {
    await chooseTaskAction(page, "Fictional fitting task", "Start");
    for (const path of [
      "/",
      "/privacy",
      "/dashboard",
      "/planner",
      "/reports",
      "/settings",
    ]) {
      await page.goto(path);
      await expect(page.locator("main .skeleton")).toHaveCount(0);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme });
        await expect(page.locator(`html.${colorScheme}`)).toBeVisible();
        for (const width of widths) {
          await page.setViewportSize({ width, height: 844 });
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth),
            `${path} at ${width}px in ${colorScheme}`,
          ).toBeLessThanOrEqual(width);
        }
      }
    }
  } finally {
    // The fixture is shared, so a failure here must not reach later specs.
    await page.setViewportSize({ width: 1280, height: 844 });
    await page.goto("/tasks");
    await removeTask(page, "Fictional fitting task");
  }
});
