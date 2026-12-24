import { expect, test, type Locator, type Page } from "@playwright/test";

async function openWorksheet(page: Page) {
  await page.goto("/poker-settlement-calculator");
  await page.getByRole("button", { name: "Clear example" }).click();
  await page.locator("#money-in-1").fill("20");
  await page.locator("#money-in-2").fill("20");
  await page.locator("#stacks-out-1").fill("30");
  await page.locator("#stacks-out-2").fill("10");
}

test("matches the room's name rules, including labels generated for blank seats", async ({ page }) => {
  await openWorksheet(page);
  const results = page.locator("#calculator-results");
  const first = page.locator("#player-1");
  const second = page.locator("#player-2");
  await expect(results.getByRole("listitem")).toHaveText(/Player 2 pays Player 1/);
  for (const [a, b] of [["Sam", "Sam"], [" Sam ", "ＳＡＭ"], ["Player 2", ""], ["Sam Lee", "sam   lee"]]) {
    await first.fill(a);
    await second.fill(b);
    await expect(results.getByRole("alert")).toContainText("Payments on hold");
    await expect(results.getByRole("listitem")).toHaveCount(0);
    for (const input of [first, second]) {
      await expect(input).toHaveAttribute("aria-invalid", "true");
      await expect(input).toHaveAccessibleDescription(/Name already in use/);
    }
  }
  await results.getByRole("button", { name: "Review names" }).click();
  await expect(first).toBeFocused();
  await first.fill("Sam");
  await second.fill("Jordan");
  await expect(results.getByRole("alert")).toHaveCount(0);
  await expect(results.getByRole("listitem")).toContainText("Jordan pays Sam");
  await expect(results.getByRole("listitem")).toContainText("$10.00");
});

test("defers discrepancy choices until the players are distinguishable", async ({ page }) => {
  await openWorksheet(page);
  await page.locator("#stacks-out-2").fill("5");
  const results = page.locator("#calculator-results");
  await page.locator("#player-1").fill("Sam");
  await page.locator("#player-2").fill("ＳＡＭ");
  await expect(results.getByRole("alert")).toContainText("Payments on hold");
  await expect(results.getByText("Agreed adjustment")).toHaveCount(0);
  await page.locator("#player-2").fill("Sam B");
  await expect(results.getByText("Agreed adjustment")).toBeVisible();
  await expect(results.getByText(/exceed final stacks by/)).toContainText("$5.00");
});

async function expectContentFits(group: Locator) {
  await expect(group.first()).toBeVisible();
  const overflows = await group.evaluateAll((nodes) => nodes.filter((node) => {
    const box = node.getBoundingClientRect();
    return node.scrollWidth > node.clientWidth + 1 || box.left < -1 || box.right > window.innerWidth + 1;
  }).map((node) => node.textContent));
  expect(overflows).toEqual([]);
}

test("keeps the home tools and hosting action usable with enlarged text", async ({ page }) => {
  await page.goto("/");
  const main = page.getByRole("main");
  const tools = main.getByRole("navigation", { name: "Poker tools" });
  await expect(tools.getByRole("link", { name: "Poker night planner" })).toHaveAttribute("href", "/poker-night-planner");
  await expect(tools.getByRole("link", { name: "Settlement calculator" })).toHaveAttribute("href", "/poker-settlement-calculator");
  const footer = page.getByRole("contentinfo");
  await expect(footer.getByRole("link", { name: "Self-host" })).toHaveAttribute("href", "/self-host");
  await expect(footer.getByRole("link", { name: "Open source" })).toHaveAttribute("href", /github\.com\//);
  await expect(main.locator('a[href="/self-host"]')).toHaveCount(0);
  const question = main.locator("summary").filter({ hasText: "Who can change the ledger?" });
  await question.focus();
  await page.keyboard.press("Enter");
  await expect(main.getByText(/Players can enter their own buy-ins/)).toBeVisible();
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  await expect(page.locator("html")).toHaveCSS("font-size", "32px");
  await page.evaluate(() => document.fonts.ready);
  const closing = main.getByRole("region", { name: "Ready for your next poker night?" });
  const steps = main.locator(".ante-steps");
  for (const width of [320, 768, 844]) {
    await page.setViewportSize({ width, height: 568 });
    await expectContentFits(steps.locator("h3, p"));
    await expectContentFits(tools.getByRole("link"));
    await expectContentFits(closing.locator("h2, a"));
    const host = closing.getByRole("link", { name: "Host a game" });
    await host.scrollIntoViewIfNeeded();
    await host.click({ trial: true });
    const skip = page.getByRole("link", { name: "Skip to content" });
    await skip.focus();
    await expect(skip).toBeInViewport({ ratio: 1 });
  }
});

test("keeps the demo's dollar amounts and the feedback address readable at 320px and 200% text", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  for (const path of ["/", "/feedback", "/poker-settlement-calculator", "/signin", "/privacy", "/terms"]) {
    await page.goto(path);
    await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
    await expect(page.locator("html")).toHaveCSS("font-size", "32px");
    await page.evaluate(() => document.fonts.ready);
    await expectContentFits(page.locator("main h1"));
    if (path === "/") {
      const rows = page.locator(".ante-demo-stage li");
      await expect(rows).toHaveCount(4);
      await expectContentFits(rows);
      await expectContentFits(rows.getByText("$120", { exact: true }));
    } else if (path === "/feedback") {
      await expectContentFits(page.locator('main a[href^="mailto:"]'));
    }
    await expect(page.locator("html")).toHaveJSProperty("scrollWidth", 320);
  }
});
