import { expect, test } from "@playwright/test";
test("preview and its nested pages return 404 on the default server", async ({
  request,
}) => {
  for (const path of ["/preview", "/preview/tasks", "/preview/settings"]) {
    expect((await request.get(path)).status()).toBe(404);
  }
  for (const path of [
    "/dashboard",
    "/tasks",
    "/planner",
    "/subjects",
    "/reports",
    "/settings",
  ]) {
    expect((await request.get(path)).status()).toBe(404);
  }
});
