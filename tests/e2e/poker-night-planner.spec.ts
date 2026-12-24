import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

const path = "/poker-night-planner";
const evidence = process.env.PLANNER_EVIDENCE_DIR;

test.beforeEach(async ({ context, baseURL }) => {
  await context.route("**/*", (route) => {
    const request = route.request();
    if (new URL(request.url()).origin === new URL(baseURL!).origin && request.method() === "GET") return route.continue();
    return route.abort();
  });
  if (evidence) await mkdir(evidence, { recursive: true });
});

function stackResult(page: Page) {
  return page.getByRole("region", { name: "Starting stack split" });
}

function blindResult(page: Page) {
  return page.getByRole("region", { name: "Level-by-level plan" });
}

async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  for (const table of await page.getByRole("table").all()) {
    expect(await table.evaluate((node) => node.scrollWidth)).toBeLessThanOrEqual((await table.boundingBox())!.width + 1);
  }
}

test.describe("prerendered planner", () => {
  test.use({ javaScriptEnabled: false });

  test("serves the examples and route metadata without JavaScript", async ({ page }) => {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { name: "Poker night planner" })).toBeVisible();
    await expect(stackResult(page)).toContainText("8 equal stacks · 18 chips each");
    await expect(blindResult(page)).toBeHidden();
    await page.locator("#tournament-blinds > summary").click();
    await expect(blindResult(page)).toContainText("12 levels · 3 hr of play · 3 hr 20 min total");
    await expect(page).toHaveTitle(/Poker Night Planner.*Mainpot/);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /equal starting stacks/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `https://mainpot.app${path}`);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "index, follow");
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute("content", `https://mainpot.app${path}`);
    await expect(page.locator('meta[property="og:image"]').first()).toHaveAttribute("content", /\/poker-night-planner\/opengraph-image/);
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute("content", "summary_large_image");
    const image = await page.request.get(`${path}/opengraph-image`);
    expect(image.ok()).toBe(true);
    expect(image.headers()["content-type"]).toBe("image/png");
    await expect(page.getByRole("link", { name: "Host a cash game" })).toHaveAttribute("href", "/create");
    await expect(page.getByRole("link", { name: "Poker settlement calculator" }).first()).toHaveAttribute("href", "/poker-settlement-calculator");
  });
});

for (const [width, height] of [[320, 568], [390, 844], [1440, 900]]) {
  test(`default planner reflows at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(path);
    await expect(stackResult(page).getByRole("row", { name: "Total chips 18 144 181" })).toBeVisible();
    await expect(blindResult(page)).toBeHidden();
    await noHorizontalOverflow(page);
    await page.getByRole("link", { name: "Blind schedule", exact: true }).click();
    await expect(blindResult(page).getByRole("row", { name: "Break 1:00 10 min" })).toBeVisible();
    await expect(page).toHaveURL(/#tournament-blinds$/);
    expect(await page.locator("#tournament-blinds").evaluate((node) => node.getBoundingClientRect().top)).toBeGreaterThan(60);
    if (evidence) {
      await page.evaluate(() => { history.replaceState(null, "", location.pathname); window.scrollTo(0, 0); });
      await page.screenshot({ path: join(evidence, `planner-${width}.png`), fullPage: true });
    }
    expect(errors).toEqual([]);
  });
}

test("keyboard changes formats, recovers row focus, and preserves each draft", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(path);
  const cash = page.getByRole("radio", { name: "Cash game" });
  const tournament = page.getByRole("radio", { name: "Tournament" });
  await cash.focus();
  await page.keyboard.press("ArrowRight");
  await expect(tournament).toBeChecked();
  await expect(tournament).toBeFocused();
  await expect(page.getByRole("status").filter({ hasText: /8 stacks/ })).toHaveText("8 stacks · 10,000 points each");
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Players", { exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Starting stack", { exact: true })).toBeFocused();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("12000");
  await expect(page.getByRole("status").filter({ hasText: /8 stacks/ })).toHaveText("8 stacks · 12,000 points each");

  await page.getByRole("button", { name: "Add chip value" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Denomination 6", { exact: true })).toBeFocused();
  await expect(page.getByLabel("Denomination 6", { exact: true })).toHaveAttribute("aria-invalid", "true");
  await page.keyboard.type("250");
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Available chips 6", { exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Remove denomination 6" })).toBeFocused();
  await page.keyboard.press("Space");
  await expect(page.getByRole("button", { name: "Remove denomination 5" })).toBeFocused();

  await tournament.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByLabel("Buy-in per player")).toHaveValue("40");
  await page.keyboard.press("ArrowRight");
  await expect(page.getByLabel("Starting stack", { exact: true })).toHaveValue("12000");
});

test("rejects impossible and invalid values and displays usable extreme plans at 320px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto(path);
  const buyIn = page.getByLabel("Buy-in per player");
  await buyIn.fill("40.01");
  await expect(page.getByRole("status").filter({ hasText: "can’t make that exact stack" })).toBeVisible();
  await buyIn.fill("10000.00");
  await expect(page.getByRole("status").filter({ hasText: "total value of your chip set is too low" })).toBeVisible();
  await buyIn.fill("10000.01");
  await expect(buyIn).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByRole("button", { name: "Print host sheet" })).toBeDisabled();
  await page.getByRole("button", { name: "Reset example" }).press("Enter");
  await expect(buyIn).toHaveValue("40");
  await page.getByLabel("Denomination 2", { exact: true }).fill(".25");
  await expect(page.getByLabel("Denomination 2", { exact: true })).toHaveAttribute("aria-invalid", "true");

  await page.getByLabel("Players", { exact: true }).fill("30");
  await buyIn.fill("10000.00");
  await page.getByLabel("Denomination 1", { exact: true }).fill("10000.00");
  await page.getByLabel("Available chips 1", { exact: true }).fill("10000");
  await expect(stackResult(page)).toContainText("30 equal stacks · 1 chip each");
  await expect(stackResult(page)).toContainText("$99,701,150.00");

  await page.getByRole("link", { name: "Blind schedule", exact: true }).click();
  await page.getByText("Advanced settings", { exact: true }).click();
  const increment = page.getByLabel("Chip increment", { exact: true });
  await increment.fill("10");
  await expect(increment).toHaveAttribute("aria-invalid", "true");
  await expect(blindResult(page).getByRole("table")).toHaveCount(0);
  await increment.fill("1");
  await page.getByLabel("Opening small blind").fill("1000000");
  await page.getByLabel("Levels", { exact: true }).fill("24");
  await page.getByLabel("Target increase (%)", { exact: true }).fill("75");
  await expect(blindResult(page)).toContainText("Big blinds exceed 100,000,000 points");
  await page.getByLabel("Levels", { exact: true }).fill("7");
  await expect(blindResult(page)).toContainText("57,445,802");
  await noHorizontalOverflow(page);
});

test("prints an edited cash or tournament reference without the interactive controls", async ({ page }) => {
  await page.goto(path);
  await page.evaluate(() => { window.print = () => { document.documentElement.dataset.printRequested = "true"; }; });
  await page.getByLabel("Buy-in per player").fill("45");
  await page.getByRole("button", { name: "Print host sheet" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-print-requested", "true");
  await page.emulateMedia({ media: "print" });
  const sheet = page.getByRole("article", { name: "Poker night host sheet" });
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText("$45.00 each");
  await expect(sheet).not.toContainText("Tournament blind schedule");
  await expect(page.getByRole("navigation", { name: "Main navigation" })).toBeHidden();
  await expect(page.getByLabel("Buy-in per player")).toBeHidden();
  if (evidence) await page.pdf({ path: join(evidence, "cash-host-sheet.pdf"), format: "Letter", margin: { top: "0.45in", right: "0.5in", bottom: "0.45in", left: "0.5in" } });

  await page.emulateMedia({ media: "screen" });
  await page.getByRole("radio", { name: "Tournament" }).check();
  await page.getByLabel("Starting stack", { exact: true }).fill("12000");
  await page.getByLabel("Minutes per level").fill("12");
  await page.emulateMedia({ media: "print" });
  await expect(sheet).toContainText("12,000 points each");
  await expect(sheet).toContainText("12 min per level");
  await expect(sheet.getByRole("row", { name: "Break 0:48 10 min" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Print host sheet" })).toBeHidden();
  if (evidence) await page.pdf({ path: join(evidence, "tournament-host-sheet.pdf"), format: "Letter", margin: { top: "0.45in", right: "0.5in", bottom: "0.45in", left: "0.5in" } });
});

test("keeps tournament printing aligned with available blind chips", async ({ page }) => {
  await page.goto(path);
  await page.getByRole("radio", { name: "Tournament" }).check();
  const print = page.getByRole("button", { name: "Print host sheet" });
  const firstChip = page.getByLabel("Denomination 1", { exact: true });
  await firstChip.fill("200");
  await expect(print).toBeDisabled();
  await expect(blindResult(page)).toContainText("Level 1 needs 25/50 blinds");
  await page.emulateMedia({ media: "print" });
  const sheet = page.getByRole("article", { name: "Poker night host sheet" });
  await expect(sheet).toContainText("Your chips can’t cover both");
  await expect(sheet.getByText("Small blind", { exact: true })).toHaveCount(0);
  await page.emulateMedia({ media: "screen" });
  await firstChip.fill("25");
  await expect(print).toBeEnabled();
  await page.getByLabel("Players", { exact: true }).fill("2");
  await page.getByLabel("Starting stack", { exact: true }).fill("25");
  await page.getByLabel("Denomination 1", { exact: true }).fill("25");
  await page.getByLabel("Available chips 1", { exact: true }).fill("200");
  for (const label of ["Available chips 2", "Available chips 3", "Available chips 4", "Available chips 5"]) {
    await page.getByLabel(label, { exact: true }).fill("0");
  }
  await expect(page.getByRole("button", { name: "Print host sheet" })).toBeEnabled();
  await page.getByLabel("Available chips 1", { exact: true }).fill("4");
  await expect(page.getByRole("button", { name: "Print host sheet" })).toBeDisabled();
  await expect(blindResult(page)).toContainText("Level 2 needs 50/100 blinds");
  await expect(page.getByRole("link", { name: "Correct the blind schedule" })).toHaveAttribute("href", "#tournament-blinds");
});
