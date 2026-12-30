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
    await expect(page.getByText("No games yet. Finished games land here.")).toBeVisible();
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
    const gameTitle = page.getByRole("region", { name: "Past games" }).getByRole("link", { name: /Account polish game/ });
    await expect(gameTitle).toBeVisible();
    await expect(page.getByText("Payment status unavailable")).toBeVisible();
    await page.getByRole("button", { name: /Retry payment check for/ }).click();
    // Nobody owes anything, so the line goes once the check answers.
    await expect(page.getByRole("group", { name: /Payment status for/ })).toHaveCount(0);
    const originalViewport = page.viewportSize();
    await page.setViewportSize({ width: 320, height: 568 });
    const textSize = await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
    await expect(page.locator("html")).toHaveCSS("font-size", "32px");
    await expect(page.locator("html")).toHaveJSProperty("scrollWidth", 320);
    expect(await gameTitle.evaluate((el) => el.clientWidth > 0 && el.scrollWidth <= el.clientWidth)).toBe(true);
    const signOut = page.getByRole("button", { name: "Sign out", exact: true });
    await signOut.scrollIntoViewIfNeeded();
    await expect(signOut).toBeInViewport();
    const edit = page.getByRole("button", { name: "Edit", exact: true });
    await edit.click();
    await expect(page.locator("#profile-display-name")).toBeFocused();
    await expect(page.getByText("Shown to people who owe you")).toBeVisible();
    await page.locator("#profile-display-name").fill("Aleksandra Wiśniewska-Kowalczyk");
    await expect(page.locator("html")).toHaveJSProperty("scrollWidth", 320);
    await page.getByRole("button", { name: "Save", exact: true }).click({ trial: true });
    await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
    await expect(edit).toBeFocused();
    await expect(gameTitle).toBeVisible();
    await textSize.evaluate((node) => node.parentNode?.removeChild(node));
    if (originalViewport) await page.setViewportSize(originalViewport);
    await captureCopyAudit(page, "dashboard-history");
    await page.screenshot({ path: `docs/audits/2026-09-26/evidence/account-payments-${test.info().project.name}.png`, fullPage: true });
    await gameTitle.click();
    await expect(page).toHaveURL(/\/game\/[A-HJ-NP-Z2-9]{6}$/);
    await expect(allPayments(page)).toContainText("Nobody owes anything.");

    await page.goto("/dashboard");
    await page.getByRole("button", { name: "Delete account", exact: true }).click();
    await captureCopyAudit(page, "account-data");
    await page.getByRole("button", { name: "Request deletion", exact: true }).click();
    await expect(page.getByText(/Your deletion request is/)).toContainText("pending");
    await page.getByRole("button", { name: "Cancel deletion request", exact: true }).click();
    await expect(page.getByText(/Your deletion request is/)).toContainText("cancelled");
    await page.getByRole("button", { name: "Request deletion", exact: true }).click();
    await expect(page.getByText(/Your deletion request is/)).toContainText("pending");
    await page.reload();
    await page.getByRole("button", { name: "Delete account", exact: true }).click();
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
