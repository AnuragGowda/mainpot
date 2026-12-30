import { expect, test, type Locator, type Page } from "@playwright/test";

for (const width of [320, 390]) {
  test(`keeps both recap lab actions visible at ${width}px and doubled text`, async ({ page }) => {
    await page.setViewportSize({ width, height: 760 });
    await page.goto("/recap-lab");
    await page.evaluate(async () => {
      document.documentElement.style.fontSize = "200%";
      await document.fonts.ready;
    });

    const share = page.getByRole("button", { name: "Share card", exact: true });
    const download = page.getByRole("button", { name: "Download PNG", exact: true });
    await share.focus();
    await page.keyboard.press("Tab");
    await expect(download).toBeFocused();
    for (const button of [share, download]) {
      await expect(button).toBeEnabled();
      const edges = await button.evaluate((element) => {
        const label = document.createRange();
        label.selectNodeContents(element);
        return [element.getBoundingClientRect(), ...label.getClientRects()]
          .map(({ left, right }) => ({ left, right }));
      });
      for (const { left, right } of edges) {
        expect(left).toBeGreaterThanOrEqual(0);
        expect(right).toBeLessThanOrEqual(width);
      }
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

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
  await expect(footer.getByRole("link", { name: "Source" })).toHaveAttribute("href", /github\.com\//);
  await expect(main.locator('a[href="/self-host"]')).toHaveCount(0);
  const question = main.locator("summary").filter({ hasText: "Who can change the ledger?" });
  await question.focus();
  await page.keyboard.press("Enter");
  await expect(main.getByText(/Players can enter their own buy-ins/)).toBeVisible();
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  await expect(page.locator("html")).toHaveCSS("font-size", "32px");
  await page.evaluate(() => document.fonts.ready);
  const hero = main.getByRole("region", { name: "Who owes who after poker night?" });
  const steps = main.getByRole("region", { name: "How a game works" });
  for (const width of [320, 768, 844]) {
    await page.setViewportSize({ width, height: 568 });
    await expectContentFits(steps.locator("h3, p"));
    await expectContentFits(tools.getByRole("link"));
    await expectContentFits(hero.locator("h1, a"));
    const host = hero.getByRole("link", { name: "Host a game" });
    await host.scrollIntoViewIfNeeded();
    await host.click({ trial: true });
    const skip = page.getByRole("link", { name: "Skip to content" });
    await skip.focus();
    await expect(skip).toBeInViewport({ ratio: 1 });
  }
});

test("keeps the demo's dollar amounts and the feedback address readable at 320px and 200% text", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  for (const path of ["/", "/feedback", "/poker-settlement-calculator", "/signin", "/privacy", "/delete-account", "/terms"]) {
    await page.goto(path);
    await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
    await expect(page.locator("html")).toHaveCSS("font-size", "32px");
    await page.evaluate(() => document.fonts.ready);
    await expectContentFits(page.locator("main h1"));
    if (path === "/") {
      const demo = page.getByRole("region", { name: "Example game" });
      const rows = demo.getByRole("list").first().getByRole("listitem");
      await expect(rows).toHaveCount(4);
      await expect(rows.first()).toHaveCSS("font-size", "28px");
      await expectContentFits(rows);
      const buyIn = rows.first().getByText("$40");
      await expect(buyIn).toHaveCSS("white-space", "nowrap");
      await expectContentFits(buyIn);
      const transfers = demo.getByRole("list", { name: "Suggested payments" }).getByRole("listitem");
      await expectContentFits(transfers);
      const transferAmount = transfers.first().locator("strong");
      await expect(transferAmount).toHaveCSS("white-space", "nowrap");
      await expectContentFits(transferAmount);
    } else if (path === "/feedback") {
      await expectContentFits(page.locator('main a[href^="mailto:"]'));
    }
    await expect(page.locator("html")).toHaveJSProperty("scrollWidth", 320);
  }
});

test("homepage demo opens settled, updates live on chip edit, flags mismatch, and resets", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const demo = page.getByRole("region", { name: "Example game" });
  const status = demo.getByRole("status");
  const transfers = demo.getByRole("list", { name: "Suggested payments" }).getByRole("listitem");
  await expect(status).toHaveCount(1);
  await expect(demo.getByText("Even", { exact: true })).toBeVisible();
  await expect(status).toContainText("Even");
  await expect(transfers).toHaveText([/Alex pays Morgan.*\$20/, /Sam pays Jordan.*\$10/]);
  await expect(demo.getByRole("button", { name: "Reset" })).toHaveCount(0);
  await expect(demo.getByRole("button", { name: "Recount the chips" })).toHaveCount(0);
  await expect(demo.getByRole("button", { name: "Play demo" })).toHaveCount(0);
  await expect(demo.getByText("View player ledger")).toHaveCount(0);

  const samChips = demo.getByRole("textbox", { name: "Final chips for Sam" });
  const jordanChips = demo.getByRole("textbox", { name: "Final chips for Jordan" });
  await samChips.fill("25");
  await expect(demo.getByText("$5 short", { exact: true })).toBeVisible();
  await expect(status).toContainText("$5 short");
  await expect(demo.getByRole("list", { name: "Suggested payments" })).toHaveCount(0);
  await expect(demo.getByText("Totals must match before settling up.", { exact: true })).toBeVisible();
  const reset = demo.getByRole("button", { name: "Reset" });
  await expect(reset).toBeVisible();

  await jordanChips.fill("55");
  await expect(demo.getByText("Even", { exact: true })).toBeVisible();
  await expect(status).toContainText("Even");
  await expect(transfers).toHaveText([/Alex pays Morgan.*\$20/, /Sam pays Jordan.*\$15/]);

  await reset.focus();
  await page.keyboard.press("Enter");
  await expect(demo.getByRole("button", { name: "Reset" })).toHaveCount(0);
  await expect(samChips).toHaveValue("30");
  await expect(jordanChips).toHaveValue("50");
  await expect(transfers).toHaveText([/Alex pays Morgan.*\$20/, /Sam pays Jordan.*\$10/]);
});

test("returning home puts the named saved game before host and join", async ({ page, browserName }) => {
  const name = "East Village Winter Poker Invitational";
  await page.goto("/create");
  await page.locator("#create-name").fill("Casey");
  await page.locator("#create-game-name").fill(name);
  await page.locator("#create-buy-in").fill("20");
  await page.getByRole("button", { name: "Create game", exact: true }).click();
  await page.waitForURL(/\/game\/[A-Z0-9]{6}$/);
  const room = page.url();

  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/");
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  const resume = page.getByRole("button", { name: `Resume game ${name}` });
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

test("prints the edited calculator ledger and current result without worksheet controls", async ({ page }) => {
  await openWorksheet(page);
  await page.locator("#player-1").fill("Casey");
  await page.getByRole("heading", { name: "Payment list" }).waitFor();
  await page.emulateMedia({ media: "print" });
  const worksheet = page.getByRole("region", { name: "Settlement worksheet" });
  await expect(worksheet.getByText("Casey", { exact: true }).first()).toBeVisible();
  await expect(worksheet.getByRole("listitem")).toContainText(/Player 2 pays Casey.*\$10\.00/);
  await expect(worksheet.getByRole("button", { name: "Add player" })).toBeHidden();
  await expect(page.getByRole("navigation", { name: "On this page" })).toBeHidden();
});

test("walks through the missing add-on using keyboard tabs at 320px and 200% text", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/poker-settlement-calculator");
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  const tabs = page.getByRole("tablist", { name: "Settlement walkthrough" });
  await expect(page.getByRole("button", { name: "Play settlement walkthrough" })).toHaveCount(0);
  await expect(tabs.getByRole("tab")).toHaveCount(4);
  await expectContentFits(tabs.getByRole("tab"));
  const record = tabs.getByRole("tab", { name: "Record" });
  const cashOut = tabs.getByRole("tab", { name: "Cash out" });
  const reconcile = tabs.getByRole("tab", { name: "Reconcile" });
  const panel = page.getByRole("tabpanel");
  await record.focus();
  await page.keyboard.press("ArrowRight");
  await expect(cashOut).toBeFocused();
  await expect(panel.getByText("$300.00 in recorded buy-ins vs. $310.00 in final stacks")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(reconcile).toBeFocused();
  await expect(reconcile).toHaveAttribute("aria-selected", "true");
  await panel.getByRole("button", { name: "Next: Settle" }).press("Enter");
  const settle = tabs.getByRole("tab", { name: "Settle" });
  await expect(settle).toBeFocused();
  await page.keyboard.press("Home");
  await expect(record).toBeFocused();
  await page.keyboard.press("End");
  await expect(settle).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(panel).toBeFocused();
  await panel.getByRole("link", { name: "Back to worksheet" }).press("Enter");
  await expect(page).toHaveURL(/#calculator$/);
  await page.locator("#money-in-5").fill("40");
  await page.getByRole("link", { name: "Review results" }).press("Enter");
  const result = page.getByRole("complementary", { name: "Settlement results" });
  await expect(result.getByRole("status")).toContainText("exceed total buy-ins by $10.00");
  await result.getByRole("link", { name: "Review entries" }).press("Enter");
  await expect(page.locator("#calculator-entries")).toBeFocused();
  await page.locator("#money-in-5").fill("50");
  await expect(result.getByRole("status")).toHaveText("Totals match");
  await expect(page.locator("html")).toHaveJSProperty("scrollWidth", 320);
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

for (const width of [320, 390]) {
  test(`tool titles keep whole words and the planner starts with controls at ${width}px and 200% text`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    for (const path of ["/poker-settlement-calculator", "/poker-night-planner"]) {
      await page.goto(path);
      const heading = page.getByRole("main").getByRole("heading", { level: 1 });
      const normalSize = await heading.evaluate(element => parseFloat(getComputedStyle(element).fontSize));
      await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
      await expect(page.locator("html")).toHaveCSS("font-size", "32px");
      await expect.poll(() => heading.evaluate(element => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThan(normalSize * 1.4);
      const brokenWords = await heading.evaluate(element => {
        const text = element.firstChild!;
        return Array.from(text.textContent!.matchAll(/\p{L}+/gu), word => {
          const range = document.createRange();
          range.setStart(text, word.index);
          range.setEnd(text, word.index + word[0].length);
          return new Set(Array.from(range.getClientRects(), rect => rect.top)).size > 1 ? word[0] : null;
        }).filter(Boolean);
      });
      expect(brokenWords).toEqual([]);
      await expectContentFits(heading);
      await expect(page.locator("html")).toHaveJSProperty("scrollWidth", width);
    }

    const navigation = page.getByRole("navigation", { name: "On this page" });
    const chips = navigation.getByRole("link", { name: "Chip stacks" });
    await expect(chips).toBeInViewport();
    await expect(page.getByRole("radio", { name: "Cash game" })).toBeInViewport();
    await chips.press("Enter");
    await expect(page.locator("#chip-distribution")).toBeFocused();
    await navigation.getByRole("link", { name: "Blind schedule" }).press("Enter");
    await expect(page.locator("#tournament-blinds")).toHaveAttribute("open", "");
  });
}
