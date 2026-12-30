import { expect, test, type Locator, type Page } from "@playwright/test";
import { fillBuyIn } from "./room-helpers";

const maxAmount = "$99,999,999.99";
const guestName = "Christopher Montgomery-Wallace";

async function openGuestSeat(page: Page, buyIn: string) {
  await page.goto("/create");
  await page.getByLabel("Your name", { exact: true }).fill("Casey");
  await page.getByLabel("Name", { exact: true }).fill("Doubled text table");
  await fillBuyIn(page, buyIn);
  await page.getByText("More options", { exact: true }).click();
  await page.getByRole("checkbox", { name: "Add my opening buy-in" }).uncheck();
  await page.getByRole("button", { name: "Start game", exact: true }).click();
  await expect(page.getByRole("button", { name: "On this device" })).toBeVisible();
  const url = page.url();
  await page.evaluate(() => localStorage.setItem("ante_session_id", crypto.randomUUID()));
  await page.goto(url);
  await page.getByLabel("Your name", { exact: true }).fill(guestName);
  await page.getByRole("button", { name: "Join without a buy-in" }).click();
  await expect(page.getByRole("button", { name: /^Buy in for/ })).toBeVisible();
}

async function textFitsButton(button: Locator) {
  return button.evaluate((element) => {
    const background = element.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(element);
    return Array.from(range.getClientRects())
      .filter(({ width, height }) => width > 0 && height > 0)
      .every(({ left, right, top, bottom }) => left >= background.left
        && right <= background.right
        && top >= background.top
        && bottom <= background.bottom);
  });
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.addInitScript(() => {
    const applyTextSize = () => {
      document.documentElement.style.fontSize = "200%";
    };
    if (document.documentElement) applyTextSize();
    else document.addEventListener("DOMContentLoaded", applyTextSize, { once: true });
  });
});

test("fits the maximum opening buy-in and keeps Leave keyboard reachable", async ({ page }) => {
  await openGuestSeat(page, "99999999.99");
  const buyIn = page.getByRole("button", { name: `Buy in for ${maxAmount}` });
  const leave = page.getByRole("button", { name: "Leave", exact: true });
  await page.evaluate(() => document.fonts.ready);
  await expect.poll(() => textFitsButton(buyIn)).toBe(true);
  await buyIn.press("Enter");
  const sheet = page.getByRole("dialog", { name: "Buy in" });
  const amount = sheet.getByText(maxAmount, { exact: true });
  await expect.poll(() => amount.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const fragments = Array.from(range.getClientRects()).filter(({ width }) => width > 0);
    const panel = element.closest("dialog")!.getBoundingClientRect();
    return fragments.length === 1 && fragments.every(({ left, right, top, bottom }) =>
      left >= Math.max(panel.left, 0) && right <= Math.min(panel.right, window.innerWidth)
      && top >= Math.max(panel.top, 0) && bottom <= Math.min(panel.bottom, window.innerHeight),
    );
  })).toBe(true);
  await expect.poll(() => textFitsButton(sheet.getByRole("button", { name: "Ask Casey to approve" }))).toBe(true);
  await expect(sheet.locator(":focus")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(buyIn).toBeFocused();
  for (let presses = 0; presses < 8 && !(await leave.evaluate((element) => element === document.activeElement)); presses++) {
    await page.keyboard.press("Shift+Tab");
  }
  await expect(leave).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Leave the game?" })).toBeVisible();
});

test("announces pending requests in flow while keeping the narrow guest dock compact", async ({ page }) => {
  await openGuestSeat(page, "20");
  await page.getByRole("button", { name: "Buy in for $20" }).click();
  await page.getByRole("button", { name: "Ask Casey to approve" }).click();
  const pendingBuyIn = page.locator("main [role=status] .app-toast").filter({ hasText: "Buy-in requested. Waiting for the host." });
  await expect(pendingBuyIn).toBeVisible();
  await expect(pendingBuyIn).toHaveCSS("position", "static");

  await page.getByRole("button", { name: "Rebuy", exact: true }).click();
  await page.getByRole("button", { name: "Ask Casey to approve" }).click();
  const pendingRebuy = page.locator("main [role=status] .app-toast").filter({ hasText: "Rebuy requested. Waiting for the host." });
  await expect(pendingRebuy).toBeVisible();
  await expect(pendingRebuy).toHaveCSS("position", "static");

  const waiting = page.getByText("Waiting for Casey to approve $40");
  await waiting.evaluate((element) => element.scrollIntoView({ block: "start", behavior: "instant" }));
  await expect.poll(async () => {
    const [line, list] = await Promise.all([
      waiting.boundingBox(),
      page.locator("[data-room-scroll]").boundingBox(),
    ]);
    return Boolean(line && list && line.y >= list.y - 1 && line.y + line.height <= list.y + list.height + 1);
  }).toBe(true);
  await expect(page.getByRole("button", { name: "Leave", exact: true })).toBeVisible();
});
