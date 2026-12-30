import { expect, type Page } from "@playwright/test";
import { captureCopyAudit } from "./copy-audit";
import { fillBuyIn, openAddPlayer, players } from "./room-helpers";

/** Check the review decision and partial, complete, reopened payment states. */
export async function runSettlementUxFlow(page: Page) {
  await page.goto("/create");
  await page.getByRole("textbox", { name: "Your name" }).fill("Casey");
  await page.getByRole("textbox", { name: "Name", exact: true }).fill("Settlement review test");
  await fillBuyIn(page, "20");
  await page.getByRole("button", { name: "Start game" }).click();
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
  await expect(page.getByText("All $60 counted.", { exact: true })).toBeVisible();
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

  await expect(page.getByRole("heading", { name: "You owe $20" })).toBeVisible();
  await expect(page.getByText("You put in $20 and finished with $0.")).toBeVisible();
  const payments = page.getByRole("list", { name: "Your payments" });
  const row = (name: string) => payments.getByRole("checkbox", { name: new RegExp(`^Pay ${name}`) });
  for (const recipient of ["Jordan", "Taylor"]) await expect(row(recipient)).toContainText("$10");
  await page.getByRole("button", { name: "I paid Jordan $10" }).click();
  await expect(row("Jordan")).toBeChecked();
  await expect(page.getByRole("heading", { name: "You owe $10" })).toBeVisible();
  await expect(page.getByText("1 of 2 payments done")).toBeVisible();
  await expect(page.getByRole("region", { name: "Feedback" })).toHaveCount(0);
  await page.getByRole("button", { name: "I paid Taylor $10" }).click();
  await expect(page.getByRole("heading", { name: "Down $20" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Feedback" })).toBeVisible();
  await expect(page.getByText("All 2 payments done")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Down $20" })).toBeVisible();
  await page.getByRole("button", { name: /Edit$/ }).click();
  const jordan = page.getByRole("list", { name: "Everyone’s payments" }).getByRole("checkbox", { name: /^Casey to Jordan/ });
  await expect(jordan).toBeChecked();
  await jordan.click();
  // Reopening one of your own payments brings the payment list back.
  await expect(row("Jordan")).not.toBeChecked();
  await expect(row("Taylor")).toBeChecked();
  await expect(page.getByText("1 of 2 payments done")).toBeVisible();
}
