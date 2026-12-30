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
