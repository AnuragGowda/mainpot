import { expect, test, type Page } from "@playwright/test";
import { players } from "./room-helpers";

/** A table this browser hosts, after an earlier one with Riley (twice) and Sam. */
async function openTable(page: Page, sessionId = "host-session") {
  const at = (day: number) => new Date(Date.UTC(2026, 0, day)).toISOString();
  const game = (id: string, code: string, day: number) => ({ id, code, name: id, host_session_id: "host-session", host_user_id: null, host_name: "Maya", buy_in_amount: 20, status: "active", created_at: at(day), ended_at: null, expires_at: null, settlement_mode: "min" });
  const seat = (game_id: string, name: string, is_host = false, session_id: string | null = null) => ({ id: `${game_id}-${name}`, game_id, name, session_id, user_id: null, is_host, joined_at: at(1), left_at: null });
  const store = {
    games: [game("old", "ZYX987", 1), game("now", "CHK234", 8)],
    players: [
      seat("old", "Maya", true, "host-session"), seat("old", "Riley"), seat("old", "Sam"), seat("old", "riley "),
      seat("now", "Maya", true, "host-session"), seat("now", "Jo", false, "guest-session"),
    ],
    buyIns: [], earlyCashOuts: [], cashOuts: [], events: [], feedback: [],
  };
  await page.addInitScript(({ store, sessionId }) => {
    if (localStorage.getItem("ante_store")) return;
    localStorage.setItem("ante_store", JSON.stringify(store));
    localStorage.setItem("ante_session_id", sessionId);
  }, { store, sessionId });
  await page.goto("/game/CHK234");
}

async function openAdd(page: Page) {
  await page.getByRole("button", { name: "On this device" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "Add player" }).click();
  return sheet;
}

const row = (page: Page, name: string) => players(page).getByRole("listitem").filter({ hasText: name });

test.use({ viewport: { width: 390, height: 664 } });

test("adds someone from an earlier game with one tap, and a double tap adds them once", async ({ page }) => {
  await openTable(page);
  const sheet = await openAdd(page);
  await expect(sheet.getByRole("listitem")).toHaveText(["rileyAdd", "SamAdd"], { ignoreCase: true });
  await sheet.getByRole("button", { name: /^Add riley$/i }).dblclick();
  await expect(sheet.getByRole("button", { name: /^Added riley$/i })).toBeVisible();
  // The row stays where it was, so the second tap cannot fall on the next name.
  await expect(sheet.getByRole("listitem")).toHaveCount(2);
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(players(page).getByRole("listitem")).toHaveCount(3);
  await expect(row(page, "iley")).toContainText("$20");
});

test("adds a new name, at the table's buy-in or another", async ({ page }) => {
  await openTable(page);
  const sheet = await openAdd(page);
  const field = sheet.getByRole("searchbox", { name: "Player name" });
  await field.fill("sa");
  await expect(sheet.getByRole("listitem")).toHaveText(["SamAdd", "Add “sa”"]);
  await field.fill("Zed");
  await expect(sheet.getByRole("listitem")).toHaveText(["Add “Zed”"]);
  await field.press("Enter");
  await expect(sheet.getByRole("button", { name: "Added Zed" })).toBeVisible();
  await sheet.getByRole("textbox", { name: "Opening buy-in" }).fill("0");
  await field.fill("Ari");
  await sheet.getByRole("button", { name: "Add “Ari”" }).click();
  await expect(sheet.getByRole("button", { name: "Added Ari" })).toBeVisible();
  await field.fill("JO");
  await sheet.getByRole("button", { name: "Add “JO”" }).click();
  await expect(sheet.getByRole("alert")).toContainText("There’s already a JO here.");
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(row(page, "Zed")).toContainText("$20");
  await expect(row(page, "Ari")).toContainText("$0");
});

test("keeps the field and two names above the keyboard", async ({ page }) => {
  await openTable(page);
  const sheet = await openAdd(page);
  await sheet.getByRole("searchbox", { name: "Player name" }).focus();
  // What a keyboard does: the visible part of the window shrinks, the window does not.
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport!, "height", { configurable: true, get: () => 364 });
    window.visualViewport!.dispatchEvent(new Event("resize"));
  });
  for (const part of [sheet.getByRole("searchbox"), sheet.getByRole("listitem").nth(0), sheet.getByRole("listitem").nth(1)]) {
    await expect.poll(async () => {
      const box = (await part.boundingBox())!;
      return box.y >= 0 && box.y + box.height <= 365;
    }).toBe(true);
  }
});

test("a guest sees neither button", async ({ page }) => {
  await openTable(page, "guest-session");
  await expect(page.getByRole("button", { name: "Leave", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^(Invite|On this device|Add player|Invite friends)$/ })).toHaveCount(0);
});
