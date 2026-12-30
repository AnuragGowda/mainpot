import { expect, test, type Page } from "@playwright/test";
import { chooseWhoSplits, fillBuyIn, openAddPlayer } from "./room-helpers";

/** Exercise cents allocation, locking, payment acknowledgement and reload. */
export async function runDiscrepancyRoundingFlow(page: Page, failFirstRefresh = false) {
  const names = ["Casey", "Avery", "Blake", "Drew", "Elliot"];
  await page.goto("/create");
  await page.getByRole("textbox", { name: "Your name" }).fill(names[0]);
  await page.getByRole("textbox", { name: "Name", exact: true }).fill("Cents rounding test");
  await fillBuyIn(page, "20");
  await page.getByRole("button", { name: "Start game" }).click();
  await expect(page.getByRole("heading", { name: "Cents rounding test" })).toBeVisible();
  for (const name of names.slice(1)) {
    const dialog = await openAddPlayer(page);
    await dialog.getByRole("textbox", { name: "Player name" }).fill(name);
    await dialog.getByRole("button", { name: "Add player", exact: true }).click();
    // Match the application's guarded mutation deadline. Preserve evidence if
    // the dialog remains open; never resubmit a potentially committed seat.
    try {
      await expect(dialog).toHaveCount(0, { timeout: 15_000 });
    } catch (error) {
      await page.screenshot({ path: test.info().outputPath("rounding-add-player-failure.png"), fullPage: true });
      console.error("Rounding fixture add-player failed:", await dialog.getByRole("alert").allTextContents());
      throw error;
    }
  }
  await page.getByRole("button", { name: "End game", exact: true }).click();
  await page.getByRole("button", { name: "Start cash-outs" }).click();
  for (const [i, name] of names.entries()) {
    const input = page.getByRole("spinbutton", { name: `Cash-out amount for ${name}` });
    await input.fill(i === 4 ? "23.98" : "19");
    await input.blur();
  }
  await chooseWhoSplits(page);
  const impact = page.getByRole("group", { name: "Discrepancy impact" });
  await expect(impact.getByRole("listitem")).toHaveCount(2);
  for (const name of names.slice(0, 2)) {
    await expect(impact.getByRole("listitem", {
      name: `${name}: -$1.00 before, +$0.01 adjustment, -$0.99 final`,
    })).toBeVisible();
  }
  if (failFirstRefresh) {
    let failedReads = 0;
    const readFailure = async (route: import("@playwright/test").Route) => {
      if (route.request().method() === "GET") {
        failedReads += 1;
        // Use a database read error: transient 5xx responses are retried by
        // the client and would test its backoff instead of our error path.
        await route.fulfill({ status: 400, headers: { "access-control-allow-origin": "*" }, contentType: "application/json", body: '{"message":"Snapshot refresh unavailable"}' });
      } else {
        await route.continue();
      }
    };
    await page.route("**/rest/v1/**", readFailure);
    await page.getByRole("button", { name: "Review adjusted settlement" }).click();
    await expect(page.getByText("Could not refresh the game. Please retry.", { exact: true })).toBeVisible();
    expect(failedReads).toBeGreaterThan(0);
    await expect(page.getByRole("button", { name: "Lock settlement", exact: true })).toHaveCount(0);
    await page.unroute("**/rest/v1/**", readFailure);
  }
  await page.getByRole("button", { name: "Review adjusted settlement" }).click();
  const preview = page.getByRole("region", { name: "Review who pays whom" });
  await expect(preview.getByText("$0.99", { exact: true })).toHaveCount(2);
  await expect(preview.getByText("$1.00", { exact: true })).toHaveCount(2);
  await page.getByRole("button", { name: "Lock settlement", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Lock settlement" }).click();
  await expect(page.getByRole("heading", { name: "You owe $0.99" })).toBeVisible();
  await page.getByRole("button", { name: "I paid Elliot $0.99" }).click();
  await expect(page.getByRole("list", { name: "Your payments" }).getByRole("checkbox")).toBeChecked();
  await page.getByRole("button", { name: /Edit$/ }).click();
  const all = page.getByRole("list", { name: "Everyone’s payments" });
  for (const [i, name] of names.slice(1, 4).entries()) {
    const checkbox = all.getByRole("checkbox", { name: new RegExp(`^${name} to Elliot.*\\$${i < 1 ? "0\\.99" : "1"}`) });
    await checkbox.click();
    await expect(checkbox).toBeChecked();
  }
  await expect(page.getByText("All 4 payments done")).toBeVisible();
  await page.reload();
  await expect(page.getByText("All 4 payments done")).toBeVisible();
  await page.getByRole("button", { name: /Edit$/ }).click();
  await expect(all.getByRole("checkbox", { checked: true })).toHaveCount(4);
}
