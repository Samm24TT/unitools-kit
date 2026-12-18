import { expect, test } from "@playwright/test";
test("preview and its nested pages return 404 on the default server", async ({
  request,
  page,
}) => {
  for (const path of [
    "/preview",
    "/preview/tasks",
    "/preview/settings",
    "/preview/email",
  ]) {
    expect((await request.get(path)).status()).toBe(404);
  }
  const tasks = await request.get("/tasks", { maxRedirects: 0 });
  expect(tasks.status()).toBe(307);
  expect(tasks.headers().location).toBe("/login");
  expect(tasks.headers()["cache-control"]).toContain("no-store");
  await page.goto("/tasks");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("settings require a verified session on the default server", async ({ request }) => {
  const response = await request.get("/settings", { maxRedirects: 0 });
  expect(response.status()).toBe(307);
  expect(response.headers().location).toBe("/login");
  expect(response.headers()["cache-control"]).toContain("no-store");
});

test("subjects require a verified session on the default server", async ({ request }) => {
  const response = await request.get("/subjects", { maxRedirects: 0 });
  expect(response.status()).toBe(307);
  expect(response.headers().location).toBe("/login");
  expect(response.headers()["cache-control"]).toContain("no-store");
});

test("reports require a verified session on the default server", async ({ request }) => {
  for (const path of ["/reports", "/reports?period=2026-12-13T16:00:00.000Z"]) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status()).toBe(307);
    expect(response.headers().location).toBe("/login");
    expect(response.headers()["cache-control"]).toContain("no-store");
  }
});

test("planner requires a verified session on the default server", async ({ request }) => {
  for (const path of ["/planner", "/planner?week=2026-12-14"]) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status()).toBe(307);
    expect(response.headers().location).toBe("/login");
    expect(response.headers()["cache-control"]).toContain("no-store");
  }
});

test("repeated query parameters never bypass the session check", async ({ request }) => {
  for (const path of [
    "/dashboard?view=a&view=b",
    "/tasks?filter=open&filter=done",
    "/planner?week=2026-12-14&week=2026-12-21",
    "/reports?period=2026-12-13T16:00:00.000Z&period=2026-12-06T16:00:00.000Z",
    "/settings?tab=a&tab=b",
  ]) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(307);
    expect(response.headers().location, path).toBe("/login");
    expect(response.headers()["cache-control"], path).toContain("no-store");
  }
});

test("the image optimizer refuses remote sources", async ({ request }) => {
  const response = await request.get(
    "/_next/image?url=https%3A%2F%2Fexample.com%2Fphoto.png&w=64&q=75",
  );
  expect(response.status()).toBe(400);
});
