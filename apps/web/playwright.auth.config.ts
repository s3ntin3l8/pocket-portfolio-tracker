import { defineConfig, devices } from "@playwright/test";
import { apiPort, stackEnv, webPort, webUrl } from "./e2e/stack-env-auth.mjs";

/**
 * The auth e2e suite: the path a real deployment depends on (first-run setup, local sign-in,
 * the Auth.js session cookie and its forwarding by /api/backend, sign-out), against a second
 * stack with AUTH_LOCAL_SECRET, no DEV_AUTH_TOKEN and an empty database. Run with
 * `npm run e2e:auth --workspace @portfolio/web`; see playwright.config.ts for the main suite.
 */
export default defineConfig({
  testDir: "./e2e-auth",
  testMatch: "**/*.spec.ts",
  globalSetup: "./e2e-auth/global-setup.ts",
  // Subfolders, so this run does not wipe the main suite's traces and report in CI.
  outputDir: "test-results/auth",
  workers: 1,
  fullyParallel: false,
  retries: 0,
  // One long flow, on a `next dev` that may still be compiling.
  timeout: 180_000,
  expect: { timeout: 30_000 },
  reporter: process.env.CI
    ? [["list"], ["html", { open: "never", outputFolder: "playwright-report/auth" }]]
    : [["list"]],
  use: {
    baseURL: webUrl,
    trace: "retain-on-failure",
    ...devices["Desktop Chrome"],
  },
  webServer: [
    {
      command: "node e2e/start-api-auth.mjs",
      url: `http://localhost:${apiPort}/health`,
      timeout: 180_000,
      reuseExistingServer: false,
      stdout: "ignore",
      stderr: "pipe",
    },
    {
      command: `npx next dev -p ${webPort}`,
      url: `${webUrl}/en`,
      timeout: 240_000,
      reuseExistingServer: false,
      env: { ...stackEnv, NEXT_TELEMETRY_DISABLED: "1" },
      stdout: "ignore",
      stderr: "pipe",
    },
  ],
});
