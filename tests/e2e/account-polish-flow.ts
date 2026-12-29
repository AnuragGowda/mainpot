import { expect, test, type Browser } from "@playwright/test";
import { createDeviceContext } from "./device-context";
import { captureCopyAudit } from "./copy-audit";

/**
 * Covers the hosted account polish path against the local Supabase stack.
 * Suite ownership stays with realtime.spec.ts so this remains reusable there.
 */
export async function runAccountPolishFlow(browser: Browser, baseURL: string) {
  const context = await createDeviceContext(browser, { baseURL });
  const page = await context.newPage();
  const suffix = crypto.randomUUID();
  const email = `account-polish-${suffix}@example.com`;
  const password = `AccountPolish-${suffix}`;
  const originalTemplateName = "Friday regulars";
  const updatedTemplateName = "Saturday Night Home Game for the East Village and Lower East Side Poker Regulars";
  let primaryError: unknown;

  try {
    const initialViewport = page.viewportSize();
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/");
    const signInLink = page.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "Sign in", exact: true });
    await expect(signInLink.getByText("Sign in", { exact: true })).toBeInViewport();
    expect((await signInLink.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await signInLink.press("Enter");
    await expect(page).toHaveURL(/\/signin$/);
    await expect(page.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
    await expect(page.locator("header.app-site-nav").getByRole("link", { name: "Sign in", exact: true })).toHaveCount(0);
    if (initialViewport) await page.setViewportSize(initialViewport);
    await page.getByRole("button", { name: "Create an account", exact: true }).click();
    await page.getByLabel("Display name", { exact: true }).fill("Account Casey");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await captureCopyAudit(page, "signin-signup");
    await page.getByRole("button", { name: "Create account", exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByRole("heading", { name: "Account Casey", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "New game", exact: true })).toHaveCount(1);
    await captureCopyAudit(page, "dashboard-first-use");

    await page.goto("/create");
    await page.locator("#create-name").fill("Account Casey");
    await page.locator("#create-game-name").fill("Account polish game");
    await page.locator("#create-buy-in").fill("20");
    await page.getByRole("checkbox", { name: "Save as a game template" }).check();
    await page.getByLabel("Template name", { exact: true }).fill(originalTemplateName);
    await page.getByLabel("Roster player 1", { exact: true }).fill("Alex");
    await page.getByLabel("Roster player 1", { exact: true }).press("End");
    await page.getByLabel("Roster player 1", { exact: true }).press("Enter");
    await expect(page.getByLabel("Roster player 2", { exact: true })).toBeFocused();
    await page.getByLabel("Roster player 2", { exact: true }).fill("Jordan");
    await page.getByRole("button", { name: "Create game", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Account polish game", exact: true })).toBeVisible({ timeout: 15_000 });

    await page.getByRole("button", { name: "End game", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Start cash-outs", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Cash-outs", exact: true })).toBeVisible();
    const cashOut = page.getByRole("spinbutton", { name: "Cash-out amount for Account Casey" });
    await cashOut.fill("20");
    await cashOut.blur();
    await expect(page.getByText("Totals match", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Review settlement", exact: true }).click();
    await page.getByRole("button", { name: "Lock settlement", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Lock settlement", exact: true }).click();
    await expect(page.locator('[data-testid="payment-ledger"]')).toBeVisible({ timeout: 15_000 });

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
    await expect(page.locator('#payment-ledger[open]')).toBeVisible();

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

    await page.goto("/create");
    await expect(page.locator("#create-template")).toBeVisible();
    await page.locator("#create-template").click();
    await page.getByRole("option", { name: originalTemplateName, exact: true }).click();
    await expect(page.getByRole("checkbox", { name: "Alex", exact: true })).toBeVisible();
    await expect(page.getByRole("checkbox", { name: "Jordan", exact: true })).toBeVisible();

    const manageTemplates = page.locator("summary").filter({ hasText: "Manage saved templates" });
    const createGame = page.getByRole("button", { name: "Create game", exact: true });
    const editTemplate = page.getByRole("button", { name: "Edit", exact: true });
    const templateName = page.getByLabel("Template name", { exact: true });
    await manageTemplates.press("Enter");
    await expect(createGame).toBeHidden();
    await editTemplate.press("Enter");
    await expect(templateName).toBeFocused();
    await page.getByRole("button", { name: "Cancel", exact: true }).press("Enter");
    await expect(editTemplate).toBeFocused();
    await page.locator("summary").filter({ hasText: "Back to game setup" }).press("Enter");
    await expect(createGame).toBeVisible();
    await expect(page.getByRole("checkbox", { name: "Alex", exact: true })).toBeChecked();
    await manageTemplates.press("Enter");
    await editTemplate.press("Enter");
    await page.getByLabel("Template name", { exact: true }).fill(updatedTemplateName);
    await page.getByLabel("Saved game name", { exact: true }).fill("Saturday account game");
    await page.getByLabel("Saved buy-in", { exact: true }).fill("25");
    const secondPlayer = page.getByLabel("Roster player 2", { exact: true });
    await secondPlayer.press("End");
    await secondPlayer.press("Enter");
    const thirdPlayer = page.getByLabel("Roster player 3", { exact: true });
    await expect(thirdPlayer).toBeFocused();
    await thirdPlayer.fill("Sam, Jr.");
    await thirdPlayer.evaluate((element) => {
      const field = element as HTMLTextAreaElement;
      field.setSelectionRange(field.value.length, field.value.length);
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", "\n王秀英");
      field.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
    });
    const fourthPlayer = page.getByLabel("Roster player 4", { exact: true });
    await expect(fourthPlayer).toBeFocused();
    await expect(fourthPlayer).toHaveValue("王秀英");
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `docs/audits/2026-09-26/evidence/template-edit-${test.info().project.name}.png`, fullPage: true });
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Edit template" })).toHaveCount(0);
    await expect(page.getByRole("listitem").filter({ hasText: updatedTemplateName })).toBeVisible();

    await page.reload();
    await expect(page.locator("#create-template")).toBeVisible();
    await page.locator("#create-template").click();
    await page.getByRole("option", { name: updatedTemplateName, exact: true }).click();
    await expect(page.locator("#create-game-name")).toHaveValue("Saturday account game");
    await expect(page.locator("#create-buy-in")).toHaveValue("25");
    await expect(page.getByRole("checkbox", { name: "Sam, Jr.", exact: true })).toBeChecked();
    await expect(page.getByRole("checkbox", { name: "王秀英", exact: true })).toBeChecked();

    await page.getByText("Manage saved templates", { exact: true }).click();
    await page.getByRole("button", { name: "Remove", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Remove template", exact: true }).click();
    await expect(page.locator("#create-template")).toHaveCount(0);
    await page.reload();
    await expect(page.locator("#create-template")).toHaveCount(0);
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
