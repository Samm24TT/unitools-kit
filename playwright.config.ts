import { defineConfig } from "@playwright/test";

const host = "127.0.0.1";
const defaultPort = 41731;
const previewPort = 41732;

function server(port: number, preview: boolean, auth = false, emailDelivery = false) {
  return {
    command: `pnpm start --hostname ${host} --port ${port}`,
    port,
    reuseExistingServer: false,
    env: {
      NEXT_PUBLIC_SUPABASE_URL: auth ? "http://127.0.0.1:41733" : "",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: auth
        ? "sb_publishable_localFictionalFixtureKey"
        : "",
      NEXT_TELEMETRY_DISABLED: "1",
      ENABLE_UI_PREVIEW: preview ? "true" : "false",
      WEEKLY_EMAIL_DELIVERY: emailDelivery ? "enabled" : "",
    },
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
      testMatch: ["landing.spec.ts", "preview-disabled.spec.ts", "auth.spec.ts"],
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
    {
      name: "chromium-auth",
      testMatch: [
        "auth-configured.spec.ts",
        "planner.spec.ts",
        "reports.spec.ts",
        "settings.spec.ts",
        "unsubscribe.spec.ts",
      ],
      use: { baseURL: "http://127.0.0.1:41734" },
    },
  ],
  webServer: [
    server(defaultPort, false),
    server(previewPort, true),
    {
      command: "pnpm exec node tests/fixtures/auth-server.mjs",
      port: 41733,
      reuseExistingServer: false,
    },
    server(41734, false, true),
    // The same fixture with weekly email delivery configured.
    server(41735, false, true, true),
  ],
});
