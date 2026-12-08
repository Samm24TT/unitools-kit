import { defineConfig } from "@playwright/test";

const host = "127.0.0.1";
const defaultPort = 41731;
const previewPort = 41732;

function server(port: number, preview: boolean) {
  return {
    command: `pnpm start --hostname ${host} --port ${port}`,
    port,
    reuseExistingServer: false,
    env: { NEXT_TELEMETRY_DISABLED: "1", ENABLE_UI_PREVIEW: preview ? "true" : "false" },
  };
}

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/*.spec.ts",
  forbidOnly: true,
  workers: 1,
  outputDir: "test-results/playwright",
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    browserName: "chromium",
    baseURL: `http://${host}:${defaultPort}`,
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium-320",
      testMatch: "landing.spec.ts",
      use: { viewport: { width: 320, height: 800 }, isMobile: true, hasTouch: true },
    },
    {
      name: "chromium-360",
      testMatch: "landing.spec.ts",
      use: { viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true },
    },
    {
      name: "chromium-1280",
      testMatch: ["landing.spec.ts", "preview-disabled.spec.ts"],
      use: { viewport: { width: 1280, height: 900 } },
    },
    {
      name: "chromium-preview",
      testMatch: "preview.spec.ts",
      use: {
        baseURL: `http://${host}:${previewPort}`,
        viewport: { width: 1280, height: 900 },
      },
    },
  ],
  webServer: [server(defaultPort, false), server(previewPort, true)],
});
