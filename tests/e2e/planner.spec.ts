import { expect, test, type Locator, type Page } from "@playwright/test";

// The fixture profile uses Asia/Kuala_Lumpur, so local times below are fixed.
const week = "/planner?week=2026-12-14";
const foreignEvent = "5ab1ec70-0000-4000-8000-0000000000e0";
const foreignSubject = "5ab1ec70-0000-4000-8000-0000000000f0";

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill("fictional@example.com");
  await page.getByLabel("Password", { exact: true }).fill("fixture-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

function day(page: Page, label: string) {
  return page.getByRole("region", { name: new RegExp(`^${label}`) });
}

function eventCard(scope: Page | Locator, title: string) {
  // The inner heading locator must come from the page so the filter stays relative.
  const page = "page" in scope ? scope.page() : scope;
  return scope
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: title, exact: true }) });
}

async function fillEvent(
  form: Locator,
  values: {
    title?: string;
    kind?: string;
    start?: string;
    end?: string;
    description?: string;
  },
) {
  if (values.title !== undefined) await form.getByLabel("Title").fill(values.title);
  if (values.kind) await form.getByLabel("Type").selectOption({ label: values.kind });
  if (values.start) await form.getByLabel(/^Starts/).fill(values.start);
  if (values.end) await form.getByLabel(/^Ends/).fill(values.end);
  if (values.description !== undefined)
    await form.getByLabel("Description (optional)").fill(values.description);
}

async function addEvent(
  page: Page,
  values: { title: string; kind: string; start: string; end: string },
) {
  await page.getByRole("button", { name: "Add event" }).click();
  const dialog = page.getByRole("dialog", { name: "Add event" });
  const form = dialog.getByRole("form", { name: "Add event" });
  await fillEvent(form, values);
  await form.getByRole("button", { name: "Add event" }).click();
  await expect(form.getByRole("status")).toHaveText("Event saved.");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
}

async function openEdit(page: Page, title: string) {
  await page
    .getByRole("button", { name: `Edit ${title}` })
    .first()
    .click();
  return page.getByRole("dialog", { name: "Edit event" });
}

async function removeEvent(page: Page, title: string) {
  const dialog = await openEdit(page, title);
  await dialog.getByRole("button", { name: "Remove event" }).click();
  await dialog.getByRole("button", { name: "Confirm removal" }).click();
  await expect(dialog.getByRole("status")).toHaveText(
    "This event was removed or is no longer in this week.",
  );
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("heading", { name: title, exact: true })).toHaveCount(0);
}

async function createTask(page: Page, title: string, deadline: string) {
  const form = page.getByRole("form", { name: "Add task" });
  await form.getByLabel("Title", { exact: true }).fill(title);
  await form.getByLabel(/^Deadline/).fill(deadline);
  await form.getByRole("button", { name: "Create task" }).click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
}

async function removeTask(page: Page, title: string) {
  const item = page
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: title }) });
  await item.getByRole("button", { name: "Remove", exact: true }).click();
  await item.getByRole("button", { name: "Confirm removal" }).click();
  await expect(item).toHaveCount(0);
}

test("planner manages events, deadlines and week navigation", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page);
  await page.goto(week);
  await expect(
    page.getByRole("heading", { name: "Week of 14 Dec – 20 Dec 2026" }),
  ).toBeVisible();
  await expect(page.getByText("No events or deadlines this week.")).toBeVisible();
  await expect(page.getByText("Times are shown in Asia/Kuala_Lumpur.")).toBeVisible();
  await expect(page.getByRole("region")).toHaveCount(7);

  // Validation keeps the submitted values.
  await page.getByRole("button", { name: "Add event" }).click();
  const addForm = page.getByRole("dialog").getByRole("form", { name: "Add event" });
  await fillEvent(addForm, {
    title: "Fictional rejected event",
    kind: "Study",
    start: "2026-12-14T11:00",
    end: "2026-12-14T09:00",
  });
  await addForm.getByRole("button", { name: "Add event" }).click();
  await expect(addForm.getByRole("alert")).toHaveText("The end must be after the start.");
  await expect(addForm.getByLabel("Title")).toHaveValue("Fictional rejected event");
  await expect(addForm.getByLabel("Type")).toHaveValue("study");
  await fillEvent(addForm, { end: "2026-12-21T11:01" });
  await addForm.getByRole("button", { name: "Add event" }).click();
  await expect(addForm.getByRole("alert")).toHaveText(
    "An event can last at most 7 days (168 hours).",
  );
  await page.keyboard.press("Escape");

  await addEvent(page, {
    title: "Fictional lecture",
    kind: "Class",
    start: "2026-12-14T09:00",
    end: "2026-12-14T11:00",
  });
  await addEvent(page, {
    title: "Fictional study group",
    kind: "Study",
    start: "2026-12-14T10:00",
    end: "2026-12-14T12:00",
  });
  await addEvent(page, {
    title: "Fictional field trip",
    kind: "Other",
    start: "2026-12-16T22:00",
    end: "2026-12-17T02:00",
  });

  const monday = day(page, "Mon 14 Dec");
  await expect(monday.getByRole("heading", { level: 4 })).toHaveText([
    "Fictional lecture",
    "Fictional study group",
  ]);
  await expect(eventCard(monday, "Fictional lecture")).toContainText("09:00–11:00");
  await expect(eventCard(monday, "Fictional lecture")).toContainText("Class");
  await expect(eventCard(day(page, "Wed 16 Dec"), "Fictional field trip")).toContainText(
    "22:00, continues",
  );
  await expect(eventCard(day(page, "Thu 17 Dec"), "Fictional field trip")).toContainText(
    "Continues until 02:00",
  );
  await expect(day(page, "Fri 18 Dec")).toContainText("Nothing scheduled");

  // Deadlines come from tasks, including completed ones.
  await page.goto("/tasks");
  await createTask(page, "Fictional planner essay", "2026-12-17T17:30");
  await createTask(page, "Fictional finished reading", "2026-12-15T08:00");
  await createTask(page, "Fictional next week quiz", "2026-12-21T00:00");
  await page
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: "Fictional finished reading" }) })
    .getByRole("button", { name: "Complete", exact: true })
    .click();
  await expect(
    page
      .getByRole("listitem")
      .filter({ has: page.getByRole("heading", { name: "Fictional finished reading" }) })
      .getByRole("button", { name: "Reopen" }),
  ).toBeVisible();
  await page.goto(week);
  const essay = day(page, "Thu 17 Dec").getByRole("link", {
    name: /Fictional planner essay/,
  });
  await expect(essay).toHaveAccessibleName("Fictional planner essay (task deadline)");
  await expect(day(page, "Thu 17 Dec")).toContainText("Due 17:30");
  const finished = day(page, "Tue 15 Dec").getByRole("link", {
    name: /Fictional finished reading/,
  });
  await expect(finished).toHaveAccessibleName(
    "Fictional finished reading (task deadline, completed)",
  );
  await expect(finished).toHaveCSS("text-decoration-line", "underline line-through");
  await expect(day(page, "Tue 15 Dec")).toContainText("Completed");
  await expect(page.getByText("Fictional next week quiz")).toHaveCount(0);

  // Editing moves an event to another day and keeps the UTC instant model.
  const edit = await openEdit(page, "Fictional lecture");
  const editForm = edit.getByRole("form", { name: "Edit Fictional lecture" });
  await expect(editForm.getByLabel(/^Starts/)).toHaveValue("2026-12-14T09:00");
  await fillEvent(editForm, {
    title: "Fictional lecture moved",
    start: "2026-12-15T09:00",
    end: "2026-12-15T10:00",
    description: "Fictional room change",
  });
  await editForm.getByRole("button", { name: "Save changes" }).click();
  await expect(editForm.getByRole("status")).toHaveText("Event saved.");
  // An open sheet hides the page from assistive technology, so close it first.
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Edit Fictional lecture moved" }),
  ).toBeFocused();
  await expect(
    page.getByRole("heading", { name: "Fictional lecture moved", exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    eventCard(day(page, "Tue 15 Dec"), "Fictional lecture moved"),
  ).toContainText("Fictional room change");
  await expect(eventCard(monday, "Fictional lecture moved")).toHaveCount(0);

  // Week navigation.
  await page.getByRole("link", { name: "Next week" }).click();
  await expect(page).toHaveURL(/\/planner\?week=2026-12-21$/);
  await expect(
    page.getByRole("heading", { name: "Week of 21 Dec – 27 Dec 2026" }),
  ).toBeVisible();
  await expect(day(page, "Mon 21 Dec")).toContainText("Fictional next week quiz");
  await page.getByRole("link", { name: "Previous week" }).click();
  await expect(page).toHaveURL(/\/planner\?week=2026-12-14$/);
  await page.getByRole("link", { name: "This week" }).click();
  await expect(page).toHaveURL(/\/planner$/);
  await page.goto("/planner?week=2026-02-30");
  await expect(
    page.getByText("That week is not available. Showing the current week."),
  ).toBeVisible();
  await page.goto("/planner?week=2000-01-03");
  await expect(page.getByRole("link", { name: "Previous week" })).toHaveCount(0);
  await expect(page.getByText("Previous week")).toHaveAttribute("aria-disabled", "true");

  // Deadline links open task management.
  await page.goto(week);
  await day(page, "Thu 17 Dec")
    .getByRole("link", { name: /Fictional planner essay/ })
    .click();
  await expect(page).toHaveURL(/\/tasks$/);
  for (const title of [
    "Fictional planner essay",
    "Fictional finished reading",
    "Fictional next week quiz",
  ])
    await removeTask(page, title);

  await page.goto(week);
  for (const title of [
    "Fictional lecture moved",
    "Fictional study group",
    "Fictional field trip",
  ])
    await removeEvent(page, title);
  await expect(page.getByText("No events or deadlines this week.")).toBeVisible();
});

test("stale planner edits and removals never overwrite newer changes", async ({
  page,
  context,
}) => {
  test.setTimeout(60_000);
  await signIn(page);
  await page.goto(week);
  await addEvent(page, {
    title: "Fictional shared session",
    kind: "Study",
    start: "2026-12-18T14:00",
    end: "2026-12-18T15:00",
  });
  const other = await context.newPage();
  await other.goto(week);
  const staleEdit = await openEdit(other, "Fictional shared session");

  const fresh = await openEdit(page, "Fictional shared session");
  const freshForm = fresh.getByRole("form", { name: "Edit Fictional shared session" });
  await fillEvent(freshForm, { title: "Fictional shared session updated" });
  await freshForm.getByRole("button", { name: "Save changes" }).click();
  await expect(freshForm.getByRole("status")).toHaveText("Event saved.");
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("heading", { name: "Fictional shared session updated" }),
  ).toBeVisible();

  await staleEdit.getByRole("button", { name: "Remove event" }).click();
  await staleEdit.getByRole("button", { name: "Confirm removal" }).click();
  await expect(staleEdit.getByRole("alert").last()).toHaveText(
    "This event changed or is unavailable. The planner has been refreshed.",
  );
  await other.reload();
  await expect(
    other.getByRole("heading", { name: "Fictional shared session updated" }),
  ).toBeVisible();

  // A second stale edit after another change is also rejected.
  const staleAgain = await openEdit(other, "Fictional shared session updated");
  const latest = await openEdit(page, "Fictional shared session updated");
  const latestForm = latest.getByRole("form", {
    name: "Edit Fictional shared session updated",
  });
  await fillEvent(latestForm, { end: "2026-12-18T16:00" });
  await latestForm.getByRole("button", { name: "Save changes" }).click();
  await expect(latestForm.getByRole("status")).toHaveText("Event saved.");
  await page.keyboard.press("Escape");
  const staleForm = staleAgain.getByRole("form", {
    name: "Edit Fictional shared session updated",
  });
  await fillEvent(staleForm, { title: "Fictional stale overwrite" });
  await staleForm.getByRole("button", { name: "Save changes" }).click();
  await expect(staleForm.getByRole("alert")).toHaveText(
    "This event changed or is unavailable. The planner has been refreshed.",
  );
  await other.close();
  await page.reload();
  await expect(page.getByText("Fictional stale overwrite")).toHaveCount(0);
  await expect(
    eventCard(day(page, "Fri 18 Dec"), "Fictional shared session updated"),
  ).toContainText("14:00–16:00");
  await removeEvent(page, "Fictional shared session updated");
});

test("planner operations reject another account's event and subject", async ({
  page,
}) => {
  await signIn(page);
  await page.goto(week);
  await expect(page.getByText("Fictional foreign event")).toHaveCount(0);
  await addEvent(page, {
    title: "Fictional own event",
    kind: "Class",
    start: "2026-12-15T09:00",
    end: "2026-12-15T10:00",
  });

  const dialog = await openEdit(page, "Fictional own event");
  const form = dialog.getByRole("form", { name: "Edit Fictional own event" });
  await form.locator("input[name=id]").evaluate((input, id) => {
    (input as HTMLInputElement).value = id;
  }, foreignEvent);
  await fillEvent(form, { title: "Fictional takeover" });
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(form.getByRole("alert")).toHaveText(
    "This event changed or is unavailable. The planner has been refreshed.",
  );
  await dialog.getByRole("button", { name: "Remove event" }).click();
  const confirm = dialog.getByRole("form", {
    name: "Confirm removal of Fictional own event",
  });
  await confirm.locator("input[name=id]").evaluate((input, id) => {
    (input as HTMLInputElement).value = id;
  }, foreignEvent);
  await confirm.getByRole("button", { name: "Confirm removal" }).click();
  await expect(dialog.getByRole("alert").filter({ hasText: "changed" })).toHaveCount(2);
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Add event" }).click();
  const add = page.getByRole("dialog").getByRole("form", { name: "Add event" });
  await fillEvent(add, {
    title: "Fictional borrowed subject",
    kind: "Study",
    start: "2026-12-16T09:00",
    end: "2026-12-16T10:00",
  });
  await add.locator("select[name=subject_id]").evaluate((select, id) => {
    const option = document.createElement("option");
    option.value = id;
    select.append(option);
    (select as HTMLSelectElement).value = id;
  }, foreignSubject);
  await add.getByRole("button", { name: "Add event" }).click();
  await expect(add.getByRole("alert")).toHaveText(
    "That subject is unavailable. Choose another subject or leave it blank.",
  );
  await expect(add.getByLabel("Title")).toHaveValue("Fictional borrowed subject");
  await page.keyboard.press("Escape");

  await page.reload();
  await expect(page.getByText("Fictional takeover")).toHaveCount(0);
  await expect(page.getByText("Fictional borrowed subject")).toHaveCount(0);
  await removeEvent(page, "Fictional own event");
});

test("planner layout, navigation, keyboard and themes work across widths", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await signIn(page);
  await page.goto(week);
  await addEvent(page, {
    title: "Fictional responsive lecture with a deliberately long descriptive title",
    kind: "Class",
    start: "2026-12-17T08:00",
    end: "2026-12-17T09:30",
  });
  await expect(
    page
      .getByRole("navigation", { name: "Workspace navigation" })
      .getByRole("link", { name: "Planner" }),
  ).toHaveAttribute("aria-current", "page");
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await expect(page.locator(`html.${colorScheme}`)).toBeVisible();
    for (const width of [320, 360, 375, 390, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(day(page, "Thu 17 Dec")).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    }
  }

  const tops = () =>
    page
      .getByRole("region")
      .evaluateAll((regions) =>
        regions.map((region) => Math.round(region.getBoundingClientRect().top)),
      );
  await page.setViewportSize({ width: 1280, height: 900 });
  expect(new Set(await tops()).size).toBe(1);
  await page.setViewportSize({ width: 375, height: 900 });
  const agenda = await tops();
  expect(agenda).toEqual([...agenda].sort((a, b) => a - b));
  expect(new Set(agenda).size).toBe(7);

  const mobile = page.getByRole("navigation", { name: "Mobile navigation" });
  await expect(mobile.getByRole("link", { name: "Planner" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  const barTops = await mobile
    .locator(":scope > a, :scope > button")
    .evaluateAll((items) => items.map((item) => item.getBoundingClientRect().top));
  // Home, Tasks, Planner, Reports and More.
  expect(barTops).toHaveLength(5);
  expect(new Set(barTops).size).toBe(1);

  // Keyboard: open and close the add sheet, and move between weeks.
  const trigger = page.getByRole("button", { name: "Add event" });
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Add event" })).toBeVisible();
  await expect(page.getByRole("dialog").getByLabel("Title")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await page.getByRole("link", { name: "Next week" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/week=2026-12-21$/);

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(week);
  await removeEvent(
    page,
    "Fictional responsive lecture with a deliberately long descriptive title",
  );
});
