import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: ["account-recovery.spec.ts", "account-pages.spec.ts"],
  workers: 1,
  use: { baseURL: "http://127.0.0.1:3199", ...devices["Desktop Chrome"] },
  webServer: [
    { command: "node tests/e2e/fake-auth.mjs", port: 3198, reuseExistingServer: false },
    {
      command: "npm run dev:app -- --webpack --hostname 127.0.0.1 --port 3199",
      url: "http://127.0.0.1:3199",
      timeout: 120_000,
      reuseExistingServer: false,
      env: { NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:3198", NEXT_PUBLIC_SUPABASE_ANON_KEY: "fake-test-key" },
    },
  ],
});
