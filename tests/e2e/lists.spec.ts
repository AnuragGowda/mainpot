import { expect, test, type Page } from "@playwright/test";
import { openTable, type Screen } from "./lists-fixture";

test.use({ viewport: { width: 390, height: 664 } });

const button = (page: Page, name: RegExp | string) => page.getByRole("button", { name });

/** Each screen that holds a list: how to reach it, its list, and the button at its foot. */
const screens: { name: string; from: Screen; list: string; foot: RegExp; go?: (page: Page) => Promise<unknown>; least?: number }[] = [
  { name: "live table", from: "live", list: "Players", foot: /^End game/ },
  { name: "count chips", from: "count", list: "Cash-outs", foot: /^See who pays/ },
  { name: "count chips that don't add up", from: "mismatch", list: "Cash-outs", foot: /^Split the/ },
  { name: "who covers it", from: "mismatch", list: "Who?", foot: /^Check who pays/, go: async (page) => {
    await button(page, /^Split the/).click();
    await button(page, "Choose who instead").click();
    await page.getByLabel("Just some of them").check();
  } },
  { name: "who pays who", from: "mismatch", list: "Payments", foot: /^Looks right/, go: async (page) => {
    await button(page, /^Split the/).click();
    await button(page, "Split it").click();
    await button(page, /^See who pays/).click();
    await page.getByRole("button", { name: "Skip the wait" }).click();
  } },
  { name: "payments through one player", from: "payments", list: "Your payments", foot: /^I (paid|got)/ },
  { name: "everyone's payments", from: "guest payments", list: "Everyone’s payments", foot: /^I (paid|got)/, go: (page) => button(page, /See all$/).click(), least: 25 },
  { name: "result", from: "result", list: "Results", foot: /^Play again/ },
  { name: "past game", from: "past", list: "Results", foot: /^Play again/ },
];

/** How many of the list's rows can be seen in its box, counting a cut one by its share. */
const rowsSeen = (page: Page, name: string) => page.getByRole(name === "Who?" ? "group" : "list", { name, exact: true }).evaluate((list) => {
  const box = list.closest("[data-scroll-list]")!.getBoundingClientRect();
  return [...list.querySelectorAll(":scope > li, :scope > label")].reduce((seen, row) => {
    const { top, bottom, height } = row.getBoundingClientRect();
    return seen + Math.max(0, Math.min(bottom, box.bottom) - Math.max(top, box.top)) / height;
  }, 0);
});

const pageScroll = (page: Page) => page.evaluate(() => {
  const main = document.querySelector("main")!;
  return [document.documentElement.scrollHeight - window.innerHeight, main.scrollHeight - main.clientHeight];
});

for (const size of [12, 25]) {
  for (const { name, from, list, foot, go, least = 12 } of screens) {
    // A shorter list than this fits, and has nothing to scroll.
    if (size < least) continue;
    test(`${name} with ${size} players is one screen with its list scrolling inside`, async ({ page }) => {
      await openTable(page, from, size);
      await go?.(page);
      const box = page.locator("[data-scroll-list]").first();
      const heading = page.getByRole("heading").first();
      await expect(box).toHaveCSS("mask-image", /gradient/);
      expect(await pageScroll(page)).toEqual([0, 0]);
      await expect(button(page, foot).first()).toBeInViewport({ ratio: 1 });
      expect(await rowsSeen(page, list)).toBeGreaterThanOrEqual(2.5);
      const top = (await heading.boundingBox())!.y;
      await box.evaluate((element) => { element.scrollTop = element.scrollHeight; });
      await expect(box).toHaveCSS("mask-image", "none");
      expect((await heading.boundingBox())!.y).toBe(top);
    });
  }
}

test("a long game log sheet scrolls its entries and fades", async ({ page }) => {
  await openTable(page, "live", 12);
  await button(page, /Edit log/).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator("[data-scroll-list]")).toHaveCSS("mask-image", /gradient/);
  await expect(dialog.getByRole("button", { name: "Close" })).toBeInViewport({ ratio: 1 });
  expect(await dialog.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(0);
});

test("a short table has no fade", async ({ page }) => {
  await openTable(page, "count", 3);
  await expect(page.getByRole("list", { name: "Cash-outs" })).toBeVisible();
  await expect(page.locator("[data-scroll-list]")).toHaveCSS("mask-image", "none");
});

test("the count being typed stays in view when the keyboard takes half the screen", async ({ page }) => {
  await openTable(page, "count", 12);
  const field = page.getByRole("spinbutton", { name: "Cash-out amount for Ben" });
  await field.focus();
  await page.setViewportSize({ width: 390, height: 380 });
  await expect(field).toBeInViewport({ ratio: 1 });
});

for (const [sheet, open, pinned] of [
  ["split", /^Split the/, /^Split it/],
  ["rebuy", /^Add a rebuy/, /^Close/],
] as const) {
  test(`a long ${sheet} sheet scrolls its list and keeps its button in sight`, async ({ page }) => {
    await openTable(page, "mismatch", 25);
    await button(page, open).first().click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.locator("[data-scroll-list]")).toHaveCSS("mask-image", /gradient/);
    await expect(dialog.getByRole("button", { name: pinned })).toBeInViewport({ ratio: 1 });
    expect(await dialog.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(0);
  });
}

test("rows are taller on a tall phone, however many there are", async ({ page }) => {
  await openTable(page, "count", 5);
  const row = page.getByRole("list", { name: "Cash-outs" }).getByRole("listitem").first();
  expect((await row.boundingBox())!.height).toBeLessThan(68);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(async () => (await row.boundingBox())!.height).toBeGreaterThanOrEqual(70);
});

test("a page that isn't there has Ace looking about, in the middle", async ({ page }) => {
  await page.goto("/no-such-page");
  const ace = page.locator("svg.ace");
  await expect(ace).toHaveAttribute("data-ace", "around");
  await expect(ace).toHaveCount(1);
  const box = (await ace.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(140);
  expect(box.y).toBeLessThan((await page.getByRole("heading", { level: 1 }).boundingBox())!.y);
  expect(Math.abs(box.x + box.width / 2 - 195)).toBeLessThan(10);
  await page.goto("/game/ZZZZZZ");
  await expect(page.locator("svg.ace")).toHaveAttribute("data-ace", "around");
});

test("the offline page has Ace asleep", async ({ page }) => {
  await page.goto("/offline.html");
  await expect(page.locator("svg.ace")).toHaveAttribute("data-ace", "sleep");
});

test("a closed table has Ace asleep", async ({ page }) => {
  await openTable(page, "past", 5);
  await page.evaluate(() => localStorage.setItem("ante_session_id", crypto.randomUUID()));
  await page.reload();
  await expect(page.getByRole("heading", { name: "This table is closed" })).toBeVisible();
  await expect(page.locator("svg.ace")).toHaveAttribute("data-ace", "sleep");
});

for (const from of ["payments", "past"] as const) {
  test(`on a wide window the ${from} title is not squeezed by a long list`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openTable(page, from, 12);
    const top = page.locator("[data-scroll-list]").locator("xpath=preceding-sibling::div[1]");
    await expect(page.locator("[data-scroll-list]")).toHaveCSS("mask-image", /gradient/);
    expect(await top.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(0);
    expect(await pageScroll(page)).toEqual([0, 0]);
  });
}
