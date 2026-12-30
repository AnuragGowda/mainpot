import { expect, type Page } from "@playwright/test";

/** The host adds a phone-free seat from the invite sheet. */
export async function openAddPlayer(page: Page) {
  await page.getByRole("button", { name: /^(On this device|Invite)$/ }).click();
  await page.getByRole("button", { name: /^(Add player|Add by name)$/ }).click();
  const dialog = page.getByRole("dialog", { name: "Add a player" });
  await expect(dialog.getByRole("textbox", { name: "Player name" })).toBeFocused();
  return dialog;
}

export function players(page: Page) {
  return page.getByRole("list", { name: "Players" });
}

/** A host's row for one player, which opens everything they can do for that seat. */
export function seat(page: Page, name: string) {
  return players(page).getByRole("button", { name: new RegExp(`^${name}`) });
}

export function requests(page: Page) {
  return page.getByRole("region", { name: "Requests" });
}

export async function approveAll(page: Page) {
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("button", { name: /^Approve all \d+ requests$/ }).click();
}

/** The log holds one line for each confirmed buy-in or rebuy. */
export async function expectEntries(page: Page, name: string, count: number) {
  await page.getByRole("button", { name: /See log/ }).click();
  const log = page.getByRole("dialog", { name: "Game log" });
  await expect(log.getByRole("listitem").filter({ hasText: new RegExp(`^${name} (bought in|rebought)`) })).toHaveCount(count);
  await log.getByRole("button", { name: "Close" }).click();
}

/** A player's own confirmed total. */
export function ownTotal(page: Page) {
  return page.getByText("You’re in for").locator("..");
}

/** The host records a custom amount for one seat. */
export async function addForSeat(page: Page, name: string, amount: string) {
  await seat(page, name).click();
  const sheet = page.getByRole("dialog", { name });
  await sheet.getByRole("textbox", { name: "Amount" }).fill(amount);
  await sheet.getByRole("button", { name: "Add", exact: true }).click();
  await expect(sheet).toHaveCount(0);
}

/** The buy-in is a row of amounts; any other figure is typed under "Other". */
export async function fillBuyIn(page: Page, amount: string) {
  await page.getByRole("button", { name: "Other", exact: true }).click();
  await page.locator("#create-buy-in").fill(amount);
}
