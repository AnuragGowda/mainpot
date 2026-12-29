import { expect, test, type Locator, type Page } from "@playwright/test";

const maxAmount = "$99,999,999.99";
const guestName = "Christopher Montgomery-Wallace";

async function openGuestSeat(page: Page, buyIn: string) {
  await page.goto("/create");
  await page.getByLabel("Your name", { exact: true }).fill("Casey");
  await page.getByLabel("Game name", { exact: true }).fill("Doubled text table");
  await page.getByLabel("Buy-in amount", { exact: true }).fill(buyIn);
  await page.getByRole("checkbox", { name: "Add my opening buy-in" }).uncheck();
  await page.getByRole("button", { name: "Create game", exact: true }).click();
  await expect(page.getByRole("button", { name: "On this device" })).toBeVisible();
  const url = page.url();
  await page.evaluate(() => localStorage.setItem("ante_session_id", crypto.randomUUID()));
  await page.goto(url);
  await page.getByLabel("Your name", { exact: true }).fill(guestName);
  await page.getByRole("button", { name: "Join without a buy-in" }).click();
  const seat = page.getByRole("group", { name: "Your seat" });
  await expect(seat.getByRole("button", { name: /^Request buy-in/ })).toBeVisible();
  return seat;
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
  const seat = await openGuestSeat(page, "99999999.99");
  const buyIn = seat.getByRole("button", { name: `Request buy-in · ${maxAmount}` });
  const leave = seat.getByRole("button", { name: "Leave the game" });
  await page.evaluate(() => document.fonts.ready);
  await expect.poll(() => textFitsButton(buyIn)).toBe(true);
  await buyIn.press("Enter");
  const heading = page.getByRole("alertdialog").getByRole("heading");
  await expect(heading).toHaveText(`Request your ${maxAmount} buy-in?`);
  await expect.poll(() => heading.getByText(maxAmount, { exact: true }).evaluate((amount) => {
    const range = document.createRange();
    range.selectNodeContents(amount);
    const fragments = Array.from(range.getClientRects()).filter(({ width }) => width > 0);
    const panel = amount.closest('[role="alertdialog"]')!.getBoundingClientRect();
    return fragments.length === 1 && fragments.every(({ left, right, top, bottom }) =>
      left >= Math.max(panel.left, 0) && right <= Math.min(panel.right, window.innerWidth)
      && top >= Math.max(panel.top, 0) && bottom <= Math.min(panel.bottom, window.innerHeight),
    );
  })).toBe(true);
  const confirmation = page.getByRole("alertdialog");
  await expect(confirmation.locator(":focus")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(confirmation).toHaveCount(0);
  await expect(buyIn).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(leave).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alertdialog", { name: "Leave the table?" })).toBeVisible();
});

test("announces pending requests in flow while keeping the narrow guest dock compact", async ({ page }) => {
  const seat = await openGuestSeat(page, "20");
  await seat.getByRole("button", { name: "Request buy-in · $20.00" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Request buy-in", exact: true }).click();
  const pendingBuyIn = page.locator("main [role=status] .app-toast").filter({ hasText: "Buy-in requested. Waiting for the host." });
  await expect(pendingBuyIn).toBeVisible();
  await expect(pendingBuyIn).toHaveCSS("position", "static");

  await seat.getByRole("button", { name: "Request a rebuy" }).click();
  await page.getByRole("dialog", { name: "Request a rebuy" }).getByRole("button", { name: "Request rebuy", exact: true }).click();
  const pendingRebuy = page.locator("main [role=status] .app-toast").filter({ hasText: "Rebuy requested. Waiting for the host." });
  await expect(pendingRebuy).toBeVisible();
  await expect(pendingRebuy).toHaveCSS("position", "static");

  const activity = page.getByRole("region", { name: "Activity" });
  const event = activity.getByRole("listitem").filter({ hasText: `${guestName} requested a rebuy` }).filter({ hasText: "$20.00" });
  await event.evaluate((element) => element.scrollIntoView({ block: "start", behavior: "instant" }));
  await expect.poll(async () => {
    const [entry, dock] = await Promise.all([
      event.boundingBox(),
      page.locator('[data-focus-obstacle="bottom"]').boundingBox(),
    ]);
    return Boolean(entry && dock && entry.y >= -1 && entry.y + entry.height <= dock.y);
  }).toBe(true);
  await expect(seat.getByRole("button", { name: "Cash out" })).toBeVisible();
});
