import { allPayments, fillBuyIn } from "./room-helpers";
import { expect, test, type Browser } from "@playwright/test";
import { createDeviceContext } from "./device-context";
import { captureCopyAudit } from "./copy-audit";
import { signInByCode } from "./sign-in-by-code";

/**
 * Covers the hosted account polish path against the local Supabase stack.
 * Suite ownership stays with realtime.spec.ts so this remains reusable there.
 */
export async function runAccountPolishFlow(browser: Browser, baseURL: string) {
  const context = await createDeviceContext(browser, { baseURL });
  const page = await context.newPage();
  const profileName = `casey-${crypto.randomUUID().slice(0, 8)}`;
  const email = `${profileName}@example.com`;
  let primaryError: unknown;

  try {
    const initialViewport = page.viewportSize();
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/");
    const signInLink = page.getByRole("main").getByRole("link", { name: "Sign in", exact: true });
    await expect(signInLink.getByText("Sign in", { exact: true })).toBeInViewport();
    expect((await signInLink.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await signInLink.press("Enter");
    await expect(page).toHaveURL(/\/signin$/);
    await expect(page.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
    await expect(page.locator("header.app-site-nav").getByRole("link", { name: "Sign in", exact: true })).toHaveCount(0);
    if (initialViewport) await page.setViewportSize(initialViewport);
    await captureCopyAudit(page, "signin");
    await signInByCode(page, email);
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByRole("heading", { name: profileName, exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "New game", exact: true })).toHaveCount(1);
    await captureCopyAudit(page, "dashboard-first-use");

    await page.goto("/create");
    await page.locator("#create-name").fill("Account Casey");
    await page.locator("#create-game-name").fill("Account polish game");
    await fillBuyIn(page, "20");
    await page.getByRole("button", { name: "Start game", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Account polish game", exact: true })).toBeVisible({ timeout: 15_000 });

    await page.getByRole("button", { name: "End game", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Start cash-outs", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Count chips", exact: true })).toBeVisible();
    const cashOut = page.getByRole("spinbutton", { name: "Cash-out amount for Account Casey" });
    await cashOut.fill("20");
    await cashOut.blur();
    await expect(page.getByText(/^All \$[\d,.]+ counted\.$/)).toBeVisible();
    await page.getByRole("button", { name: "See who pays", exact: true }).click();
    await page.getByRole("button", { name: "Looks right" }).click();
    await expect(allPayments(page)).toContainText("Nobody owes anything.", { timeout: 15_000 });

    const paymentBatch = (url: URL) => url.pathname.endsWith("/rest/v1/games")
      && !!url.searchParams.get("select")?.includes("payments:settlement_payments");
    await page.route(paymentBatch, (route) => route.fulfill({ status: 400, json: { message: "Temporary error" } }), { times: 1 });
    await page.goto("/dashboard");
    const gameTitle = page.getByRole("link", { name: "Account polish game", exact: true });
    await expect(gameTitle).toBeVisible();
    await expect(page.getByText("Payment status unavailable")).toBeVisible();
    await page.getByRole("button", { name: /Retry payment check for/ }).click();
    const noTransfers = page.getByRole("link", { name: /No transfers required/ });
    await expect(noTransfers).toBeVisible();
    const originalViewport = page.viewportSize();
    await page.setViewportSize({ width: 320, height: 568 });
    const textSize = await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
    await expect(page.locator("html")).toHaveCSS("font-size", "32px");
    await expect(page.locator("html")).toHaveJSProperty("scrollWidth", 320);
    expect(await gameTitle.evaluate((el) => el.clientWidth > 0 && el.scrollWidth <= el.clientWidth)).toBe(true);
    const accountHeader = page.locator("header.app-site-nav");
    await expect(accountHeader).toHaveCSS("position", "relative");
    await accountHeader.scrollIntoViewIfNeeded();
    const accountNav = page.getByRole("navigation", { name: "Main navigation" });
    await expect(accountNav.getByRole("link", { name: "Dashboard", exact: true })).toHaveAttribute("aria-current", "page");
    await expect(accountNav.getByRole("link", { name: "Friends", exact: true }).getByText("Friends", { exact: true })).toBeInViewport();
    await expect(accountNav.getByRole("link", { name: "New game", exact: true })).toHaveCount(0);
    await expect(accountNav.getByRole("button", { name: "Sign out", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Sign out", exact: true })).toBeInViewport();
    await expect(page.getByText(/Best win/)).toHaveCount(0);
    await page.getByRole("button", { name: "Edit profile" }).click();
    await expect(page.locator("#profile-display-name")).toBeFocused();
    await expect(page.locator("#profile-zelle")).toHaveAccessibleDescription(/555-1234/);
    await page.locator("#profile-display-name").fill("Aleksandra Wiśniewska-Kowalczyk");
    await expect(page.locator("html")).toHaveJSProperty("scrollWidth", 320);
    await page.getByRole("button", { name: "Save profile" }).click({ trial: true });
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.getByRole("button", { name: "Edit profile" })).toBeFocused();
    await expect(gameTitle).toBeVisible();
    await textSize.evaluate((node) => node.parentNode?.removeChild(node));
    if (originalViewport) await page.setViewportSize(originalViewport);
    await captureCopyAudit(page, "dashboard-history");
    await page.screenshot({ path: `docs/audits/2026-09-26/evidence/account-payments-${test.info().project.name}.png`, fullPage: true });
    await noTransfers.click();
    await expect(page).toHaveURL(/#payment-ledger$/);
    await expect(allPayments(page)).toContainText("Nobody owes anything.");

    await page.goto("/dashboard");
    await page.getByText("Account data and deletion", { exact: true }).click();
    await captureCopyAudit(page, "account-data");
    await page.getByRole("button", { name: "Request account deletion", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Request deletion", exact: true }).click();
    await expect(page.getByText(/Your deletion request is/)).toContainText("pending");
    await page.getByRole("button", { name: "Cancel deletion request", exact: true }).click();
    await expect(page.getByText(/Your deletion request is/)).toContainText("cancelled");
    await page.getByRole("button", { name: "Request account deletion", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Request deletion", exact: true }).click();
    await expect(page.getByText(/Your deletion request is/)).toContainText("pending");
    await page.reload();
    await page.getByText("Account data and deletion", { exact: true }).click();
    await expect(page.getByText(/Your deletion request is/)).toContainText("pending");

  } catch (error) {
    primaryError = error;
    throw error;
  } finally {
    let closeTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        context.close(),
        new Promise<never>((_, reject) => {
          closeTimer = setTimeout(() => reject(new Error("Account-flow context did not close within 10 seconds.")), 10_000);
        }),
      ]);
    } catch (closeError) {
      // A teardown failure must not replace the triggering assertion/capture error.
      if (primaryError === undefined) throw closeError;
    } finally {
      if (closeTimer) clearTimeout(closeTimer);
    }
  }
}
