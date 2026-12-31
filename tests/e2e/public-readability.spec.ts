import { fillBuyIn } from "./room-helpers";
import { expect, test, type Locator, type Page } from "@playwright/test";

async function expectContentFits(group: Locator) {
  await expect(group.first()).toBeVisible();
  const overflows = await group.evaluateAll((nodes) => nodes.filter((node) => {
    const box = node.getBoundingClientRect();
    return node.scrollWidth > node.clientWidth + 1 || box.left < -1 || box.right > window.innerWidth + 1;
  }).map((node) => node.textContent));
  expect(overflows).toEqual([]);
}

test("keeps the homepage headline and actions usable with enlarged text", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  await expect(page.locator("html")).toHaveCSS("font-size", "32px");
  await page.evaluate(() => document.fonts.ready);
  const hero = page.getByRole("region", { name: "Enjoy poker night. We’ll keep track." });
  for (const width of [320, 768, 844]) {
    await page.setViewportSize({ width, height: 568 });
    await expectContentFits(hero.locator("h1, a"));
    const host = hero.getByRole("link", { name: "Host a game" });
    await host.scrollIntoViewIfNeeded();
    await host.click({ trial: true });
    const skip = page.getByRole("link", { name: "Skip to content" });
    await skip.focus();
    await expect(skip).toBeInViewport({ ratio: 1 });
  }
});

test("the example pauses, switches and is described for screen readers", async ({ page }) => {
  await page.goto("/");
  const tabs = page.getByRole("group", { name: "Example" });
  // It plays once all of it is on screen.
  await page.locator(".hp .st").evaluate((card) => card.scrollIntoView({ block: "center" }));
  await page.getByRole("button", { name: "Pause" }).press("Enter");
  await expect(page.getByRole("button", { name: "Play" })).toBeVisible();
  await tabs.getByRole("button", { name: "With Mainpot" }).press("Enter");
  await expect(tabs.getByRole("button", { name: "With Mainpot" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  await expect(page.getByText(/^An example game\. Without Mainpot/)).toHaveCount(1);
});

test("with reduced motion the example shows its final state", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const method = page.getByRole("group", { name: "Payment method" });
  await expect(method).toBeVisible();
  await method.getByRole("button", { name: "All through Sam" }).press("Enter");
  await expect(method.getByRole("button", { name: "All through Sam" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Pause" })).toBeHidden();
});

test("keeps public pages readable at 320px and 200% text", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  for (const path of ["/", "/feedback", "/signin", "/privacy", "/delete-account", "/terms"]) {
    await page.goto(path);
    await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
    await expect(page.locator("html")).toHaveCSS("font-size", "32px");
    await page.evaluate(() => document.fonts.ready);
    await expectContentFits(page.locator("main h1"));
    if (path === "/feedback") await expectContentFits(page.locator('main a[href^="mailto:"]'));
    await expect(page.locator("html")).toHaveJSProperty("scrollWidth", 320);
  }
});

test("returning home offers the named saved game after host and join", async ({ page }) => {
  const name = "East Village Winter Poker Invitational";
  await page.goto("/create");
  await page.locator("#create-name").fill("Casey");
  await page.locator("#create-game-name").fill(name);
  await fillBuyIn(page, "20");
  await page.getByRole("button", { name: "Start game", exact: true }).click();
  await page.waitForURL(/\/game\/[A-Z0-9]{6}$/);
  const room = page.url();

  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/");
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  const resume = page.getByRole("region", { name }).getByRole("button", { name: "Open", exact: true });
  await expect(resume).toBeVisible();
  await expectContentFits(resume);
  await resume.focus();
  await page.keyboard.press("Tab");
  // The close button shows once the game has been read.
  const close = page.getByRole("button", { name: "Close it, nobody won or lost" });
  if (await close.evaluate((button) => button === document.activeElement)) await page.keyboard.press("Tab");
  const code = page.getByLabel("Room code");
  await expect(code).toBeFocused();
  await code.fill("K7Q");
  await code.press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: "six-character" })).toBeVisible();
  await code.fill(room.split("/").at(-1)!.toLowerCase());
  await expect(page).toHaveURL(room);
  await page.goto("/");
  await resume.press("Enter");
  await expect(page).toHaveURL(room);
});

test("sends the old self-host page home and offers the source from Terms", async ({ page }) => {
  await page.goto("/self-host");
  await expect(page).toHaveURL(/\/$/);
  const footer = page.getByRole("contentinfo");
  await expect(footer.getByRole("link")).toHaveText(["Feedback", "Privacy", "Terms"]);
  await expect(footer).toContainText(`© ${new Date().getFullYear()} Mainpot`);
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const offCentre = await footer.getByText(/^© /).evaluate((line) => {
      const text = document.createRange();
      text.selectNodeContents(line);
      const box = text.getBoundingClientRect();
      return Math.abs(box.left + box.right - document.documentElement.clientWidth) / 2;
    });
    expect(offCentre).toBeLessThan(1);
  }
  await footer.getByRole("link", { name: "Terms" }).click();
  await expect(page.getByRole("contentinfo")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Source code" })).toHaveAttribute("href", "https://github.com/AnuragGowda/mainpot");
});

test("Feedback is one line, the email and a way back", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/feedback");
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("Need a hand?");

  const email = main.getByRole("link", { name: /@/ });
  await expect(email).toHaveAttribute("href", /^mailto:[^@]+@[^@]+$/);
  await expectContentFits(email);
  await expect(main.getByRole("link")).toHaveCount(2);
  await expect(page.locator("html")).toHaveJSProperty("scrollWidth", 320);
  await main.getByRole("link", { name: "Back" }).press("Enter");
  await expect(page).toHaveURL(/\/$/);
});
