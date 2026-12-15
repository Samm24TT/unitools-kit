import { expect, test } from "@playwright/test";
test("preview and its nested pages return 404 on the default server", async ({
  request,
}) => {
  for (const path of ["/preview", "/preview/tasks", "/preview/settings"]) {
    expect((await request.get(path)).status()).toBe(404);
  }
  const tasks = await request.get("/tasks", { maxRedirects: 0 });
  expect(tasks.status()).toBe(307);
  expect(tasks.headers().location).toBe("/login");
  for (const path of ["/planner", "/subjects", "/reports", "/settings"]) {
    expect((await request.get(path)).status()).toBe(404);
  }
});
