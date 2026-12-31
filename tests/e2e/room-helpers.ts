import { expect, type Page } from "@playwright/test";

/** The host's way to invite, which is in the middle of the table until someone joins. */
export function inviteButton(page: Page) {
  return page.getByRole("button", { name: /^(On this device|Invite|Invite friends)$/ });
}

/** The host adds a phone-free seat, from the invite sheet once there is one to go through. */
export async function openAddPlayer(page: Page) {
  const add = page.getByRole("button", { name: /^(Add player|Add by name)$/ });
  await expect(inviteButton(page).or(add)).toBeVisible();
  if (await inviteButton(page).count()) await inviteButton(page).click();
  await add.click();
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

/** Approves this many requests, waiting for each to arrive. */
export async function approveAll(page: Page, expected: number) {
  const approve = requests(page).getByRole("button", { name: /^Approve / });
  for (let answered = 0; answered < expected; answered += 1) {
    await expect(approve).toBeVisible({ timeout: 15_000 });
    const name = await approve.getAttribute("aria-label");
    await approve.click();
    await expect(requests(page).getByRole("button", { name: name!, exact: true })).toHaveCount(0);
  }
  await expect(approve).toHaveCount(0);
}

/** Wide rooms show the log beside the table; narrow ones open it in a sheet. */
export async function openLog(page: Page) {
  if ((page.viewportSize()?.width ?? 0) >= 1024) return page.getByRole("region", { name: "Game log" });
  await page.getByRole("button", { name: /(See|Edit) log/ }).click();
  return page.getByRole("dialog", { name: "Game log" });
}

/** The log holds one line for each confirmed buy-in or rebuy. */
export async function expectEntries(page: Page, name: string, count: number) {
  const log = await openLog(page);
  // Match the entry's own line: a row's text starts with the word its swipe reveals.
  const line = page.getByText(new RegExp(`^${name} (bought in|rebought)`));
  await expect(log.getByRole("listitem").filter({ has: line })).toHaveCount(count);
  const close = log.getByRole("button", { name: "Close" });
  if (await close.count()) await close.click();
}

/** A finished game's payments that involve the viewer. */
export function yourPayment(page: Page, label: string) {
  return page.getByRole("list", { name: "Your payments" }).getByRole("checkbox", { name: new RegExp(`^${label}`) });
}

export function allPayments(page: Page) {
  return page.getByRole("region", { name: "All payments" });
}

export function title(page: Page) {
  return page.getByRole("heading", { level: 1 });
}

/** A player's own confirmed total. */
export function ownTotal(page: Page) {
  return page.getByText(/you put in$/);
}

/** The host records a custom amount for one seat. */
export async function addForSeat(page: Page, name: string, amount: string) {
  await seat(page, name).click();
  const sheet = page.getByRole("dialog", { name });
  await sheet.getByRole("button", { name: "Add a different amount" }).click();
  await sheet.getByRole("textbox", { name: "Amount" }).fill(amount);
  await sheet.getByRole("button", { name: "Add", exact: true }).click();
  await expect(sheet).toHaveCount(0);
}

/** From the count screen to the other ways of sharing out a difference. */
export async function chooseWhoSplits(page: Page) {
  await page.getByRole("button", { name: /^Split the \$/ }).click();
  await page.getByRole("button", { name: "Choose who instead" }).click();
}

/** The buy-in is a row of amounts; any other figure is typed under "Other". */
export async function fillBuyIn(page: Page, amount: string) {
  await page.getByRole("button", { name: "Other", exact: true }).click();
  await page.locator("#create-buy-in").fill(amount);
}
