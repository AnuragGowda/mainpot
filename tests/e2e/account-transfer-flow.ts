import { addForSeat, requests, fillBuyIn } from "./room-helpers";
import { expect, type Browser } from "@playwright/test";
import { createDeviceContext } from "./device-context";
import { signInByCode } from "./sign-in-by-code";

/** Preserve an authenticated guest host's table when creating an account. */
export async function runGuestAccountTransfer(browser: Browser, baseURL: string) {
  const original = await createDeviceContext(browser, { baseURL });
  const fresh = await createDeviceContext(browser, { baseURL });
  const host = await original.newPage();
  const resumed = await fresh.newPage();
  const email = `guest-transfer-${crypto.randomUUID()}@example.com`;
  const messages = new Set<string>();
  try {
    await host.goto("/create");
    await host.locator("#create-name").fill("Guest Casey");
    await host.locator("#create-game-name").fill("Guest account recovery");
    await fillBuyIn(host, "20");
    await host.getByRole("button", { name: "Start game", exact: true }).click();
    await expect(host.getByRole("heading", { name: "Guest account recovery" })).toBeVisible();
    const gameUrl = host.url();
    await host.goto("/signin");
    await signInByCode(host, email, messages);
    await expect(host).toHaveURL(/dashboard/);
    await host.goto("/");
    await expect(host.getByRole("region", { name: "Guest account recovery" })).toBeVisible();
    await resumed.goto("/signin");
    await signInByCode(resumed, email, messages);
    await expect(resumed).toHaveURL(/dashboard/);
    await resumed.goto("/");
    await resumed.getByRole("region", { name: "Guest account recovery" }).getByRole("button", { name: "Open", exact: true }).click();
    await expect(resumed).toHaveURL(gameUrl);
    await expect(resumed.locator("#join-prompt-name")).toHaveCount(0);
    await expect(resumed.getByRole("button", { name: "End game", exact: true })).toBeEnabled();
    await addForSeat(resumed, "Guest Casey", "5");
    await expect(requests(resumed)).toHaveCount(0);
    await expect(resumed.getByText(/\$25 in play/)).toBeVisible();
  } finally {
    await original.close();
    await fresh.close();
  }
}

/** An expired recovery proof must leave the new account usable without a retry loop. */
export async function runExpiredGuestRecoveryWindowFlow(browser: Browser, baseURL: string) {
  const context = await createDeviceContext(browser, { baseURL });
  const page = await context.newPage();
  const name = `expired-${crypto.randomUUID().slice(0, 8)}`;
  const email = `${name}@example.com`;
  try {
    await page.goto("/signin");
    await signInByCode(page, email);
    await expect(page).toHaveURL(/dashboard/);
    // The dashboard finishes its own account-link read before the expired
    // token is injected, so it cannot consume this test fixture concurrently.
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();

    await page.evaluate(() => window.sessionStorage.setItem("mainpot_account_transfer", "0".repeat(64)));
    await page.goto("/signin?next=%2Fdashboard&account_recovery=failed");
    await expect(page.getByText("Retry recovery from the same browser where you played as a guest.")).toBeVisible();
    await page.getByRole("button", { name: "Retry guest recovery" }).click();
    await expect(page.getByRole("heading", { name: "You're signed in" })).toBeVisible();
    await expect(page.getByRole("alert").filter({ hasText: "Your guest-game recovery window expired." })).toContainText("Your guest-game recovery window expired.");
    await expect(page.getByText("Guest games can only be recovered within one hour after asking for a code, from the same browser.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Retry guest recovery" })).toHaveCount(0);
    await expect(page.getByText("Retry recovery from the same browser where you played as a guest.")).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => window.sessionStorage.getItem("mainpot_account_transfer"))).toBeNull();
    await page.getByRole("button", { name: "Continue to your account" }).click();
    await expect(page).toHaveURL(/dashboard/);
  } finally {
    await context.close();
  }
}
