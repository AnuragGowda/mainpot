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
  await tabs.scrollIntoViewIfNeeded();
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
  for (const path of ["/", "/feedback", "/signin", "/privacy", "/terms"]) {
    await page.goto(path);
    await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
    await expect(page.locator("html")).toHaveCSS("font-size", "32px");
    await page.evaluate(() => document.fonts.ready);
    await expectContentFits(page.locator("main h1"));
    if (path === "/feedback") await expectContentFits(page.locator('main a[href^="mailto:"]'));
    await expect(page.locator("html")).toHaveJSProperty("scrollWidth", 320);
  }
});

test("returning home puts the named saved game before host and join", async ({ page, browserName }) => {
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
  const resume = page.getByRole("button", { name: `Open ${name}` });
  await expect(resume).toBeVisible();
  await expectContentFits(resume);
  await resume.focus();
  // WebKit uses Option-Tab to include links in the default tab order.
  const nextLink = browserName === "webkit" ? "Alt+Tab" : "Tab";
  const code = page.getByLabel("Join with a code");
  await page.keyboard.press("Tab");
  await expect(code).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Join", exact: true })).toBeFocused();
  await page.keyboard.press(nextLink);
  await expect(page.getByRole("link", { name: "Host a game" })).toBeFocused();
  await expect(page.getByRole("link", { name: "Host a game" })).toBeInViewport();
  await code.fill("K7Q");
  await code.press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: "six-character" })).toBeVisible();
  await code.fill(room.split("/").at(-1)!.toLowerCase());
  await code.press("Enter");
  await expect(page).toHaveURL(room);
  await page.goto("/");
  await resume.press("Enter");
  await expect(page).toHaveURL(room);
});

test("self-host commands wrap and copy exactly at 320px and 200% text", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text: string) => { document.documentElement.dataset.copied = text; } },
    });
  });
  await page.goto("/self-host#quick-start");
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  const commands = page.getByRole("region", { name: "Local quick start commands" });
  await expectContentFits(commands);
  const source = [
    "git clone https://github.com/AnuragGowda/mainpot.git",
    "cd mainpot",
    "npm install",
    "npm run dev",
  ].join("\n");
  expect(await commands.textContent()).toBe(source);
  const selected = await commands.getByRole("code").evaluate(element => {
    const selection = window.getSelection()!;
    selection.selectAllChildren(element);
    const text = selection.toString();
    selection.removeAllRanges();
    return text;
  });
  expect(selected).toBe(source);
  await page.getByRole("button", { name: "Copy commands" }).press("Enter");
  await expect(page.locator("#quick-start").getByRole("status")).toHaveText("Commands copied.");
  await expect(page.locator("html")).toHaveAttribute("data-copied", source);
  await expect(page.getByRole("list", { name: "Shared instance checklist" }).locator("code")).toHaveText("npx supabase db push");
  await expect(page.locator("html")).toHaveJSProperty("scrollWidth", 320);
});

test("Feedback leads with private email and separates public issue links", async ({ page, browserName }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/feedback");
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("Poker night support");

  const email = main.getByRole("region", { name: "Email us privately" }).getByRole("link");
  await expect(email).toHaveAttribute("href", /^mailto:[^@]+@[^@]+$/);
  await expectContentFits(email);
  const join = main.getByRole("link", { name: "enter the room code" });
  const publicIssues = main.getByRole("region", { name: "Public GitHub issues" });
  await expect(publicIssues).toContainText("Keep room links, player names, and payment details out of public issues.");
  const bug = publicIssues.getByRole("link", { name: "Report a bug" });
  const feature = publicIssues.getByRole("link", { name: "Request a feature" });
  await expect(bug).toHaveAttribute("href", "https://github.com/AnuragGowda/mainpot/issues/new?template=bug_report.yml");
  await expect(feature).toHaveAttribute("href", "https://github.com/AnuragGowda/mainpot/issues/new?template=feature_request.yml");
  await expect(page.getByRole("contentinfo").getByRole("link", { name: "Source" })).toHaveAttribute("href", "https://github.com/AnuragGowda/mainpot");
  await expect(main.getByRole("link")).toHaveCount(4);

  const nextLink = browserName === "webkit" ? "Alt+Tab" : "Tab";
  await email.focus();
  await page.keyboard.press(nextLink);
  await expect(join).toBeFocused();
  await page.keyboard.press(nextLink);
  await expect(bug).toBeFocused();
  await page.keyboard.press(nextLink);
  await expect(feature).toBeFocused();
  await expect(page.locator("html")).toHaveJSProperty("scrollWidth", 320);
  await join.press("Enter");
  await expect(page).toHaveURL(/\/join$/);
  await expect(page.getByLabel("Room code", { exact: true })).toBeVisible();
});

