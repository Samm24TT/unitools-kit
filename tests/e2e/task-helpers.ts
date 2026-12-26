import { expect, type Locator, type Page } from "@playwright/test";

/** Shared steps for the fictional student's task workspace. */

export const widths = [320, 360, 375, 390, 768, 1024, 1280];

export async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill("fictional@example.com");
  await page.getByLabel("Password", { exact: true }).fill("fixture-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

/** A local Asia/Kuala_Lumpur minute. The zone has a fixed UTC+8 offset. */
export function klLocal(offsetMs: number) {
  return new Date(Date.now() + 8 * 3600000 + offsetMs).toISOString().slice(0, 16);
}

/** Fills an event form's date and times from local minutes (YYYY-MM-DDTHH:MM). */
export async function fillEventTimes(form: Locator, start?: string, end?: string) {
  const startDate = form.getByLabel(/^(Start date|Date)$/);
  if (start) {
    await startDate.fill(start.slice(0, 10));
    await form.getByLabel("Starts", { exact: true }).fill(start.slice(11));
  }
  if (end) {
    const otherDay = end.slice(0, 10) !== (await startDate.inputValue());
    await form.getByLabel("Ends on another day").setChecked(otherDay);
    if (otherDay) await form.getByLabel("End date").fill(end.slice(0, 10));
    await form.getByLabel("Ends", { exact: true }).fill(end.slice(11));
  }
}

export function taskItem(page: Page, title: string) {
  return page
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: title }) });
}

export async function openAddTask(page: Page) {
  await page.getByRole("button", { name: "Add task", exact: true }).click();
  return page.getByRole("dialog").getByRole("form", { name: "Add task" });
}

export async function createTask(
  page: Page,
  title: string,
  options: { deadline?: string; subject?: string; priority?: string } = {},
) {
  const form = await openAddTask(page);
  await form.getByLabel("Title", { exact: true }).fill(title);
  if (options.deadline) await form.getByLabel(/^Deadline/).fill(options.deadline);
  if (options.subject)
    await form.getByLabel("Subject (optional)").selectOption({ label: options.subject });
  if (options.priority) await form.getByLabel("Priority").selectOption(options.priority);
  await form.getByRole("button", { name: "Create task" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

/** Opens the collapsed completed section when the task is inside it. */
export async function revealTask(page: Page, title: string) {
  const section = page
    .locator("details.completed-tasks:not([open])")
    .filter({ has: page.locator(".task-title", { hasText: title }) });
  if (await section.count()) await section.locator("summary").click();
  await expect(taskItem(page, title)).toBeVisible();
  return taskItem(page, title);
}

export const taskCheckbox = (page: Page, title: string) =>
  page.getByRole("checkbox", { name: `Complete ${title}`, exact: true });

/** Ticks or unticks a task and waits for the server to accept it. */
export async function setCompleted(page: Page, title: string, completed: boolean) {
  // A row accepts its next change once the previous one is saved.
  await expect(taskItem(page, title)).not.toHaveAttribute("aria-busy", "true");
  await taskCheckbox(page, title).setChecked(completed);
  await expect(taskItem(page, title)).not.toHaveAttribute("aria-busy", "true");
  await expect(taskCheckbox(page, title)).toBeChecked({ checked: completed });
  await expect(taskItem(page, title).getByRole("alert")).toHaveCount(0);
}

export async function chooseTaskAction(page: Page, title: string, action: string) {
  await page.getByRole("button", { name: `Actions for ${title}`, exact: true }).click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

export async function removeTask(page: Page, title: string) {
  await revealTask(page, title);
  await chooseTaskAction(page, title, "Remove");
  const dialog = page.getByRole("alertdialog", { name: "Remove task?" });
  await expect(dialog).toContainText(title);
  await dialog.getByRole("button", { name: "Confirm removal" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".task-title", { hasText: title })).toHaveCount(0);
}
