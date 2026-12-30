import { expect, type Page } from "@playwright/test";
import { openAddPlayer, players, seat, fillBuyIn } from "./room-helpers";

/** The same real UI journey runs with local storage and the disposable database. */
export async function runHostPlayerFlow(page: Page) {
  await page.goto("/create");
  await page.locator("#create-name").fill("Casey");
  await page.locator("#create-game-name").fill("Host-managed table");
  await fillBuyIn(page, "20");
  await page.getByRole("button", { name: "Start game" }).click();
  await expect(page.getByRole("heading", { name: "Host-managed table" })).toBeVisible();
  const hostSession = await page.evaluate(() => localStorage.getItem("ante_session_id"));
  const table = players(page);
  const jordan = table.getByRole("listitem").filter({ hasText: "Jordan" });
  const taylor = table.getByRole("listitem").filter({ hasText: "Taylor" });

  for (const [name, amount] of [["Jordan", "20"], ["Taylor", "0"]]) {
    const dialog = await openAddPlayer(page);
    await dialog.getByRole("textbox", { name: "Player name" }).fill(name);
    if (name === "Jordan") {
      const opening = dialog.getByRole("textbox", { name: "Opening buy-in" });
      await opening.fill("20,50");
      await dialog.getByRole("button", { name: "Add player", exact: true }).click();
      await expect(opening).toHaveValue("20,50");
      await expect(dialog.getByRole("alert")).toContainText("valid amount");
      await expect(jordan).toHaveCount(0);
    }
    await dialog.getByRole("textbox", { name: "Opening buy-in" }).fill(amount);
    await dialog.getByRole("button", { name: "Add player", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(table.getByRole("listitem").filter({ hasText: name })).toHaveCount(1);
  }
  await expect(jordan).toContainText("$20");
  await expect(taylor).toContainText("$0");
  expect(await page.evaluate(() => localStorage.getItem("ante_session_id"))).toBe(hostSession);
  // The host has to hand over before leaving, so there is no Leave.
  await expect(page.getByRole("button", { name: "Leave", exact: true })).toHaveCount(0);

  await seat(page, "Jordan").click();
  const jordanForm = page.getByRole("dialog", { name: "Jordan" });
  await jordanForm.getByRole("button", { name: "Add a different amount" }).click();
  const jordanAmount = jordanForm.getByRole("textbox", { name: "Amount" });
  await jordanAmount.fill("-5");
  await jordanForm.getByRole("button", { name: "Add", exact: true }).click();
  await expect(jordanAmount).toHaveValue("-5");
  await expect(jordanForm.getByRole("alert")).toContainText("at least $0.01");
  await jordanAmount.fill("5.50");
  await expect(jordanAmount).toHaveValue("5.50");
  await jordanForm.getByRole("button", { name: "Add", exact: true }).click();
  await expect(jordanForm).toHaveCount(0);
  await expect(jordan).toContainText("$25.50");
  await expect(page.getByRole("region", { name: "Requests" })).toHaveCount(0);

  await seat(page, "Taylor").click();
  const taylorForm = page.getByRole("dialog", { name: "Taylor" });
  await taylorForm.getByRole("button", { name: "Add a different amount" }).click();
  await taylorForm.getByRole("textbox", { name: "Amount" }).fill("10");
  await taylorForm.getByRole("button", { name: "Add", exact: true }).click();
  await expect(taylorForm).toHaveCount(0);
  await expect(taylor).toContainText("$10");
  await page.reload();
  await expect(table.getByRole("listitem")).toHaveCount(3);
  await expect(jordan).toContainText("$25.50");

  // The host can cash out a phone-free player while the other seats stay active.
  await seat(page, "Taylor").click();
  await taylorForm.getByRole("button", { name: /^Cash out/ }).click();
  const cashOut = page.getByRole("dialog", { name: "Cash out Taylor" });
  await cashOut.getByRole("textbox", { name: "Chips" }).fill("5.005");
  await cashOut.getByRole("button", { name: "Cash out", exact: true }).click();
  await expect(cashOut.getByRole("alert")).toContainText("two decimal places");
  await cashOut.getByRole("textbox", { name: "Chips" }).fill("5");
  await expect(cashOut.getByText("Taylor pays you $5")).toBeVisible();
  await cashOut.getByRole("button", { name: "Cash out", exact: true }).click();
  await expect(cashOut).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Early cash-outs" })).toContainText("Taylor");
  await expect(taylor).toContainText("Cashed out");
  await expect(taylor.getByRole("button", { name: /^Add / })).toHaveCount(0);

  await page.getByRole("button", { name: "End game", exact: true }).click();
  await page.getByRole("button", { name: "Start cash-outs" }).click();
  await page.getByRole("spinbutton", { name: "Cash-out amount for Casey" }).fill("30");
  await page.getByRole("spinbutton", { name: "Cash-out amount for Casey" }).blur();
  await page.getByRole("spinbutton", { name: "Cash-out amount for Jordan" }).fill("20.50");
  await page.getByRole("spinbutton", { name: "Cash-out amount for Jordan" }).blur();
  await expect(page.getByText(/^All \$[\d,.]+ counted\.$/)).toBeVisible();
  await page.getByRole("button", { name: "See who pays" }).click();
  await page.getByRole("button", { name: "Lock settlement", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Lock settlement", exact: true }).click();
  await expect(page.getByRole("region", { name: "All payments" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^(On this device|Invite)$/ })).toHaveCount(0);
}
