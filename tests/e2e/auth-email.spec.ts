import { fillBuyIn } from "./room-helpers";
import { expect, test } from "@playwright/test";
import { captureCopyAudit } from "./copy-audit";
import { signInByCode } from "./sign-in-by-code";

// Auth fault interception must reach the page in WebKit. Installed-app
// service-worker behavior is exercised independently in pwa-flow.ts.
test.use({ serviceWorkers: "block" });

test("signs up and back in by emailed code, keeping the guest game", async ({ page }) => {
  test.setTimeout(90_000);
  const email = `email-assurance-${crypto.randomUUID()}@example.com`;
  const messages = new Set<string>();
  await page.goto("/create");
  await page.locator("#create-name").fill("Email Casey");
  await page.locator("#create-game-name").fill("Confirmed email recovery");
  await fillBuyIn(page, "20");
  await page.getByRole("button", { name: "Start game", exact: true }).click();
  await expect(page).toHaveURL(/\/game\/[A-HJ-NP-Z2-9]{6}$/);
  const gameUrl = page.url();
  const dashboardUrl = new URL("/dashboard", gameUrl).href;
  const homepageUrl = new URL("/", gameUrl).href;
  await page.goto("/signin");
  await signInByCode(page, email, messages);
  await expect(page).toHaveURL(dashboardUrl, { timeout: 20_000 });
  await expect(page.getByRole("region", { name: "Your unfinished games" })).toBeVisible({ timeout: 20_000 });
  await page.getByRole("region", { name: "Your unfinished games" }).getByRole("button", { name: /^Return to table / }).click();
  await expect(page).toHaveURL(gameUrl);
  await expect(page.getByRole("button", { name: "End game", exact: true })).toBeEnabled();
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL(homepageUrl);
  await page.waitForLoadState("networkidle");
  await page.goto("/signin");
  await signInByCode(page, email, messages);
  await expect(page).toHaveURL(dashboardUrl, { timeout: 20_000 });
  await expect(page.getByRole("region", { name: "Your unfinished games" })).toBeVisible({ timeout: 20_000 });
  await page.getByRole("region", { name: "Your unfinished games" }).getByRole("button", { name: /^Return to table / }).click();
  await expect(page).toHaveURL(gameUrl);
  await expect(page.getByRole("list", { name: "Players" }).getByRole("listitem")).toHaveCount(1);
  await expect(page.getByText(/\$20 in play/)).toBeVisible();
});

test("handles invalid authentication callbacks without forwarding outside the app", async ({ page }) => {
  await page.goto("/auth/callback?next=https%3A%2F%2Fexample.com");
  await expect(page).toHaveURL(/\/signin\?error=missing_code$/);
  await page.goto("/auth/callback?code=invalid-one-time-code&next=https%3A%2F%2Fexample.com");
  await expect(page).toHaveURL(/\/signin\?error=/);
  await expect(page.getByRole("alert").filter({ hasText: "Sign-in could not be completed" })).toBeVisible();
});

test("leaves the account page and reports unconfirmed remote sign-out after a server error", async ({ page }) => {
  test.setTimeout(90_000);
  const name = `signout-${crypto.randomUUID().slice(0, 8)}`;
  const email = `${name}@example.com`;
  await page.goto("/signin");
  await signInByCode(page, email);
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible({ timeout: 20_000 });
  const dashboardUrl = page.url();
  const homepageUrl = new URL("/", dashboardUrl).href;
  const logoutPath = "**/auth/v1/logout**";
  let failedLogoutRequests = 0;
  await page.route(logoutPath, route => {
    failedLogoutRequests += 1;
    return route.fulfill({
      status: 500, contentType: "application/json",
      body: JSON.stringify({ code: "unexpected_failure", msg: "Controlled sign-out failure" }),
    });
  });
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL(new URL("/signin?signout=unconfirmed", homepageUrl).href);
  expect(failedLogoutRequests).toBeGreaterThan(0);
  await expect(page.getByRole("alert").filter({ hasText: "Sign-out on other devices could not be confirmed" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign out", exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name, exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await captureCopyAudit(page, "unconfirmed-signout");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/signin\?next=\/dashboard$/);
});
