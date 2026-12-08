import { defineConfig } from "@playwright/test";

const host = "127.0.0.1";
const port = 41731;

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/*.spec.ts",
  forbidOnly: true,
  workers: 1,
  outputDir: "test-results/playwright",
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    browserName: "chromium",
    baseURL: `http://${host}:${port}`,
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium-320",
      use: { viewport: { width: 320, height: 800 }, isMobile: true, hasTouch: true },
    },
    {
      name: "chromium-360",
      use: { viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true },
    },
    {
      name: "chromium-1280",
      use: { viewport: { width: 1280, height: 900 } },
    },
  ],
  webServer: {
    command: `pnpm start --hostname ${host} --port ${port}`,
    port,
    reuseExistingServer: false,
    env: { NEXT_TELEMETRY_DISABLED: "1" },
  },
});
