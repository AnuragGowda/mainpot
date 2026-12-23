import { defineConfig } from "@playwright/test";

export default defineConfig({
  testMatch: "poker-night-planner.spec.ts",
  outputDir: "../../test-results/poker-night-planner-runs",
  timeout: 30_000,
  use: { baseURL: "http://127.0.0.1:4322", browserName: "chromium", serviceWorkers: "block" },
});
