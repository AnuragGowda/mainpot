import { expect, type Page } from "@playwright/test";
import { captureCopyAudit } from "./copy-audit";
import { openAddPlayer, players } from "./room-helpers";

/** Check the review decision and partial, complete, reopened payment states. */
export async function runSettlementUxFlow(page: Page) {
  await page.goto("/create");
  await page.getByRole("textbox", { name: "Your name" }).fill("Casey");
  await page.getByRole("textbox", { name: "Game name" }).fill("Settlement review test");
  await page.getByRole("textbox", { name: "Buy-in amount" }).fill("20");
  await page.getByRole("button", { name: "Create game" }).click();
  await expect(page.getByRole("heading", { name: "Settlement review test" })).toBeVisible();
  for (const name of ["Jordan", "Taylor"]) {
    const dialog = await openAddPlayer(page);
    await dialog.getByRole("textbox", { name: "Player name" }).fill(name);
    await dialog.getByRole("button", { name: "Add player", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    // The sheet closes before the refreshed roster arrives.
    await expect(players(page).getByRole("listitem").filter({ hasText: name })).toHaveCount(1);
  }
  await page.getByRole("button", { name: "End game", exact: true }).click();
  await page.getByRole("button", { name: "Start cash-outs" }).click();
  for (const [name, amount] of [["Casey", "0"], ["Jordan", "30"], ["Taylor", "30"]]) {
    const input = page.getByRole("spinbutton", { name: `Cash-out amount for ${name}` });
    await input.fill(amount);
    await input.blur();
  }
  await expect(page.getByText("All $60 counted", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "See who pays" }).click();
  const preview = page.getByRole("region", { name: "Review who pays whom" });
  await expect(preview).toContainText("Casey → Jordan");
  await expect(preview).toContainText("Casey → Taylor");
  await expect(preview.getByText("$10.00", { exact: true })).toHaveCount(2);
  await expect(preview.getByRole("checkbox")).toHaveCount(0);
  await captureCopyAudit(page, "settlement-review");
  const lock = page.getByRole("button", { name: "Lock settlement", exact: true });
  expect(await preview.evaluate((element, button) => Boolean(
    element.compareDocumentPosition(button as Node) & Node.DOCUMENT_POSITION_FOLLOWING,
  ), await lock.elementHandle())).toBe(true);
  await lock.click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Lock settlement" }).click();

  const personal = page.locator('section[aria-labelledby="your-settlement-heading"]');
  const ledger = page.locator('[data-testid="payment-ledger"]');
  const summary = ledger.locator(":scope > summary");
  await summary.click();
  await expect(personal.getByRole("heading")).toHaveText("You owe $20");
  await expect(personal).toContainText("You bought in for $20 and finished with $0.");
  await expect(personal).not.toContainText("Your net result");
  const pay = (name: string) => personal.getByRole("button", { name: `I paid ${name}`, exact: true });
  const undo = (name: string) => personal.getByRole("button", { name: `Undo: $10 from Casey to ${name}`, exact: true });
  for (const recipient of ["Jordan", "Taylor"]) {
    const payment = personal.getByRole("listitem").filter({ hasText: recipient });
    await expect(payment.getByText("$10", { exact: true })).toBeVisible();
    await expect(pay(recipient)).toBeVisible();
  }
  await pay("Jordan").click();
  await expect(undo("Jordan")).toBeVisible();
  await expect(personal.getByRole("heading")).toHaveText("You owe $10");
  await expect(pay("Taylor")).toBeVisible();
  await expect(summary).toContainText("1 of 2 payments marked sent");
  await expect(ledger.getByRole("checkbox")).toHaveCount(0);
  await expect(ledger.getByRole("listitem").filter({ hasText: "Marked sent" })).toHaveCount(1);
  await expect(page.getByRole("region", { name: "Feedback" })).toHaveCount(0);
  await pay("Taylor").click();
  await expect(personal.getByRole("heading")).toHaveText("You’re all settled");
  await expect(page.getByRole("region", { name: "Feedback" })).toBeVisible();
  await expect(summary).toContainText("2 of 2 payments marked sent");
  await page.reload();
  await expect(undo("Jordan")).toBeVisible();
  await expect(undo("Taylor")).toBeVisible();
  await expect(personal.getByRole("heading")).toHaveText("You’re all settled");
  await undo("Jordan").click();
  await expect(pay("Jordan")).toBeVisible();
  await expect(undo("Taylor")).toBeVisible();
  await expect(summary).toContainText("1 of 2 payments marked sent");
}
