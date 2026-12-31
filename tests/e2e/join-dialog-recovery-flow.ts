import { fillBuyIn } from "./room-helpers";
import { expect, test, type Browser } from "@playwright/test";

/**
 * Checks the short-viewport direct-link join screen and its safe exit
 * without submitting a join request or creating a second seat.
 */
export async function runJoinDialogRecoveryFlow(browser: Browser, baseURL: string) {
  const context = await browser.newContext({
    viewport: { width: 568, height: 320 },
    serviceWorkers: "block",
  });
  const page = await context.newPage();
  const hostName = "Aleksandra Wiśniewska-Kowalczyk";

  try {
    await page.goto(new URL("/create", baseURL).toString());
    await page.locator("#create-name").fill(hostName);
    await page.locator("#create-game-name").fill("Short-screen table");
    await fillBuyIn(page, "20");
    await page.getByRole("button", { name: "Start game" }).click();
    await expect(page).toHaveURL(/\/game\/[A-Z0-9]+$/);
    const code = page.url().split("/").at(-1)!;
    const hostSession = await page.evaluate(() => localStorage.getItem("ante_session_id"));
    expect(hostSession).toBeTruthy();

    await page.evaluate(() => localStorage.setItem("ante_session_id", crypto.randomUUID()));
    await page.reload();
    const heading = page.getByRole("heading", { name: "Join Short-screen table" });
    await expect(heading).toBeVisible();
    await page.locator("#join-prompt-name").fill("Jordan");

    for (const viewport of [{ width: 568, height: 320 }, { width: 320, height: 300 }]) {
      await page.setViewportSize(viewport);
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(heading).toBeInViewport();
      await page.screenshot({ path: test.info().outputPath(`join-${viewport.width}x${viewport.height}-top.png`) });
      const host = page.getByText(`${hostName} is hosting`);
      await expect(host).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
      const join = page.getByRole("button", { name: "Join for $20" });
      await join.scrollIntoViewIfNeeded();
      await expect(join).toBeInViewport();
      await page.screenshot({ path: test.info().outputPath(`join-${viewport.width}x${viewport.height}-bottom.png`) });
    }

    await page.getByRole("link", { name: "Cancel" }).click();
    await expect(page).toHaveURL(new URL("/", baseURL).toString());

    await page.evaluate((sessionId) => localStorage.setItem("ante_session_id", sessionId!), hostSession);
    await page.goto(new URL(`/game/${code}`, baseURL).toString());
    const table = page.getByRole("list", { name: "Players" });
    await expect(table.getByRole("listitem")).toHaveCount(1);
    await expect(table).toContainText(hostName);
  } finally {
    await context.close();
  }
}
