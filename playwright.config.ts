import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 30_000,
  use: {
    baseURL: process.env.PLAYWRIGHT_TEST_BASE_URL || "http://127.0.0.1:8787",
    trace: "on-first-retry",
    headless: true,
  },
  webServer: {
    command: "npm run dev",
    port: 8787,
    timeout: 120_000,
    reuseExistingServer: true,
  },
});