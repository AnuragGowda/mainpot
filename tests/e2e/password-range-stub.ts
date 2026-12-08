import type { BrowserContext } from "@playwright/test";

// Unrelated account flows must not depend on the external breach service.
// A padded zero-count entry is valid for every synthetic test password.
export async function stubPasswordRange(context: BrowserContext) {
  await context.route("**/api/password-range", route => route.fulfill({
    status: 200,
    contentType: "text/plain",
    body: `${"0".repeat(35)}:0\r\n`,
    headers: { "cache-control": "no-store" },
  }));
}
