import { expect, test } from "@playwright/test";

test("renders the private beta landing page without browser or layout errors", async ({
  page,
  baseURL,
}) => {
  const browserErrors: string[] = [];
  const failedRequests: string[] = [];
  const sameOrigin = (url: string) => new URL(url).origin === baseURL;

  page.on("pageerror", (error) => browserErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") {
      browserErrors.push(message.text());
    }
  });
  page.on("requestfailed", (request) => {
    if (sameOrigin(request.url())) {
      failedRequests.push(
        `${request.method()} ${request.url()}: ${request.failure()?.errorText}`,
      );
    }
  });
  page.on("response", (response) => {
    if (sameOrigin(response.url()) && response.status() >= 400) {
      failedRequests.push(`HTTP ${response.status()} ${response.url()}`);
    }
  });

  const response = await page.goto("/", { waitUntil: "load" });
  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle(/UniTools Kit/);

  const main = page.getByRole("main");
  await expect(
    main.getByRole("heading", { level: 1, name: "Less stress. More progress." }),
  ).toBeVisible();
  await expect(
    page.getByRole("banner").getByText("Private beta", { exact: true }),
  ).toBeVisible();
  await expect(
    main.getByText("In development. Beta access is by invitation."),
  ).toBeVisible();
  for (const [name, description] of [
    ["Manage tasks", "Keep coursework, deadlines and priorities together."],
    ["Plan your week", "See what’s due alongside the rest of your weekly schedule."],
    ["Track progress", "Review what you finished and how each week went."],
  ]) {
    await expect(
      main.getByRole("heading", { level: 2, name, exact: true }),
    ).toBeVisible();
    await expect(main.getByText(description, { exact: true })).toBeVisible();
  }

  const layout = await page.evaluate(() => ({
    viewport: window.innerWidth,
    availableWidth: document.documentElement.clientWidth,
    contentWidth: Math.max(
      document.documentElement.scrollWidth,
      document.body.scrollWidth,
    ),
  }));
  expect(layout.viewport).toBe(page.viewportSize()?.width);
  expect(layout.contentWidth).toBeLessThanOrEqual(layout.availableWidth);
  expect(browserErrors, "browser runtime and console errors").toEqual([]);
  expect(failedRequests, "failed same-origin requests").toEqual([]);
});
