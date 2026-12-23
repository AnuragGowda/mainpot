import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createDeviceContext } from "./device-context";
import type { BuyIn, Game, GameEvent, Player } from "../../lib/types";

test.describe("entry and calculator safeguards", () => {
  test.use({ serviceWorkers: "block" });

  test("shows the two funding results in the isolated settlement example", async ({ page }) => {
    await page.setContent(readFileSync("docs/design/settlement-funding-example.html", "utf8"));
    const payments = page.getByRole("listitem");
    await expect(payments).toHaveText(["Jordan pays Alex $10.00"]);
    await page.getByRole("button", { name: "Host collected buy-ins" }).click();
    await expect(payments).toHaveText(["Host pays Alex $30.00", "Host pays Jordan $10.00"]);
    await expect(page.getByRole("row", { name: "Alex $20.00 $30.00 $10.00" })).toBeVisible();
    await expect(page.getByRole("row", { name: "Jordan $20.00 $10.00 -$10.00" })).toBeVisible();
    await page.getByRole("button", { name: "Pay after play" }).click();
    await expect(payments).toHaveText(["Jordan pays Alex $10.00"]);
  });

  test("pasting a private seat link keeps its claim on the game route", async ({ page }) => {
    await page.goto("/join");
    const origin = new URL(page.url()).origin;
    const token = "A".repeat(43);
    await page.getByLabel("Room code").fill(`${origin}/game/ABC234#seat=${token}`);
    await page.getByRole("button", { name: "Open private seat link" }).click();
    await expect(page).toHaveURL(`${origin}/game/ABC234#seat=${token}`);
    await page.goto("/join");
    await page.getByLabel("Room code").fill(`https://example.invalid/game/ABC234#seat=${token}`);
    await expect(page.getByRole("alert").filter({ hasText: "This seat link is invalid here." })).toBeVisible();
    await expect(page.getByRole("button", { name: "Open private seat link" })).toHaveCount(0);
  });

  test("creates a rematch with selected regulars and a newcomer, each with zero opening entries", async ({ page }) => {
    await page.goto("/create");
    await page.getByLabel("Your name").fill("Casey");
    await page.locator("#create-game-name").fill("Friday night");
    await page.locator("#create-buy-in").fill("20");
    for (const name of ["Jordan", "Alex"]) {
      await page.getByLabel("New player").fill(name);
      await page.getByRole("button", { name: "Include player" }).click();
    }
    await page.getByRole("button", { name: "Create game" }).click();
    await expect(page).toHaveURL(/\/game\/[A-Z0-9]+$/);
    const oldCode = page.url().split("/").at(-1)!;

    // Use a finished local fixture with an old verified money entry. The
    // rematch must carry names only from this game.
    await page.evaluate((code) => {
      const store = JSON.parse(localStorage.getItem("ante_store")!) as {
        games: Game[]; players: Player[]; buyIns: BuyIn[];
      };
      const game = store.games.find((item) => item.code === code)!;
      game.status = "ended";
      game.ended_at = new Date().toISOString();
      const player = store.players.find((item) => item.game_id === game.id && item.name === "Jordan")!;
      store.buyIns.push({
        id: crypto.randomUUID(), game_id: game.id, player_id: player.id, amount: 60,
        type: "buy_in", fronted_by_player_id: null, verified: true, created_at: game.ended_at,
      });
      localStorage.setItem("ante_store", JSON.stringify(store));
    }, oldCode);

    await page.goto(`/create?name=Friday%20night&buyin=20&rematch=${oldCode}`);
    await expect(page.getByRole("checkbox", { name: "Alex", exact: true })).not.toBeChecked();
    await page.getByRole("checkbox", { name: "Jordan", exact: true }).check();
    await page.getByRole("checkbox", { name: "Jordan", exact: true }).uncheck();
    await page.getByRole("checkbox", { name: "Jordan", exact: true }).check();
    await page.getByLabel("New player").fill("Ｊｏｒｄａｎ");
    await page.getByRole("button", { name: "Include player" }).click();
    await expect(page.getByText("This player is already included.")).toBeVisible();
    await page.getByLabel("New player").fill("Taylor");
    await page.getByLabel("New player").press("Enter");
    await page.getByLabel("Add my opening buy-in").uncheck();
    await page.getByRole("button", { name: "Create game" }).click();
    await expect(page).toHaveURL(/\/game\/[A-Z0-9]+$/);
    const code = page.url().split("/").at(-1)!;
    const ledger = await readLocalLedger(page, code);
    expect(ledger.players.map((player) => player.name).sort()).toEqual(["Casey", "Jordan", "Taylor"]);
    expect(ledger.players.filter((player) => !player.is_host)).toMatchObject([
      { user_id: null, session_id: null },
      { user_id: null, session_id: null },
    ]);
    expect(ledger.buyIns).toEqual([]);
    expect(ledger.events.filter((event) => event.event_type === "buy_in_added")).toEqual([]);
  });

  test("allows direct and code guests to join before a buy-in, with only one later request", async ({ page }) => {
    await page.goto("/create");
    await page.locator("#create-name").fill("Casey");
    await page.locator("#create-game-name").fill("Seat first");
    await page.locator("#create-buy-in").fill("20");
    await page.getByLabel("Add my opening buy-in").uncheck();
    await page.getByLabel("New player").fill("Jordan Doe");
    await page.getByRole("button", { name: "Include player" }).click();
    await page.getByRole("button", { name: "Create game" }).click();
    await expect(page).toHaveURL(/\/game\/[A-Z0-9]+$/);
    const code = page.url().split("/").at(-1)!;
    await page.evaluate(() => localStorage.setItem("ante_session_id", crypto.randomUUID()));
    await page.goto(`/game/${code}`);
    await expect(page.getByText(/ask them for your private seat link/i)).toBeVisible();
    await page.getByLabel("Your name").fill("JORDAN  DOE");
    await page.getByRole("button", { name: "Join without a buy-in" }).click();
    await expect(page.getByText(/that name is already used/i)).toBeVisible();
    await page.getByLabel("Your name").fill("Taylor");
    await page.getByRole("button", { name: "Join without a buy-in" }).click();
    await expect(page.getByRole("button", { name: "Buy in · $20.00" })).toBeVisible();
    expect((await readLocalLedger(page, code)).buyIns).toEqual([]);

    await page.goto("/join");
    await page.getByLabel("Room code").fill(code);
    await page.getByRole("button", { name: "View table details" }).click();
    await page.getByRole("button", { name: "Join and record $20.00 buy-in" }).click();
    await expect(page.getByRole("button", { name: "Buy in · $20.00" })).toBeVisible();
    expect((await readLocalLedger(page, code)).buyIns).toEqual([]);

    await page.evaluate(() => localStorage.setItem("ante_session_id", crypto.randomUUID()));
    await page.goto("/join");
    await page.getByLabel("Your name").fill("Sam");
    await page.getByLabel("Room code").fill(code);
    await page.getByRole("button", { name: "View table details" }).click();
    await page.getByRole("button", { name: "Join without a buy-in" }).click();
    await expect(page.getByRole("button", { name: "Buy in · $20.00" })).toBeVisible();
    expect((await readLocalLedger(page, code)).buyIns).toEqual([]);
    await page.getByRole("button", { name: "Buy in · $20.00" }).click();
    await page.getByRole("button", { name: "Add buy-in", exact: true }).click();
    await expect(page.getByText("$20.00 awaiting host confirmation")).toBeVisible();
    const ledger = await readLocalLedger(page, code);
    expect(ledger.players.map((player) => player.name).sort()).toEqual(["Casey", "Jordan Doe", "Sam", "Taylor"]);
    expect(ledger.buyIns).toMatchObject([
      { player_id: ledger.players.find((player) => player.name === "Sam")?.id, amount: 20, verified: false },
    ]);
    expect(ledger.events.filter((event) => event.event_type === "buy_in_added")).toHaveLength(1);
  });

  test("keeps local-only failures actionable without discarding a typed join request", async ({ browser, baseURL }) => {
    const hostContext = await createDeviceContext(browser, { baseURL });
    const guestContext = await createDeviceContext(browser, { baseURL });
    const host = await hostContext.newPage();
    const guest = await guestContext.newPage();
    try {
      await host.goto("/create");
      await host.locator("#create-name").fill("Casey");
      await host.locator("#create-game-name").fill("Host browser only");
      await host.locator("#create-buy-in").fill("20");
      await host.getByRole("button", { name: "Create game" }).click();
      await expect(host).toHaveURL(/\/game\/[A-Z0-9]+$/);
      const code = host.url().split("/").at(-1)!;

      await guest.goto("/join");
      await guest.locator("#join-name").fill("Jordan");
      await guest.locator("#join-code").fill(code);
      await expect(guest.getByText("This setup saves games in one browser.")).toBeVisible();
      await guest.getByRole("button", { name: "View table details" }).click();
      await expect(guest.getByRole("alert").filter({ hasText: "Game not found" })).toContainText("Game not found. Check the code and try again.");
      await expect(guest.locator("#join-name")).toHaveValue("Jordan");
      await expect(guest.locator("#join-code")).toHaveValue(code);
    } finally {
      await guestContext.close();
      await hostContext.close();
    }
  });

  test("requires a table preview before recording a pending opening buy-in", async ({ page }) => {
    await page.goto("/create");
    await page.locator("#create-name").fill("Casey");
    await page.locator("#create-game-name").fill("Preview required");
    await page.locator("#create-buy-in").fill("37");
    await page.getByRole("button", { name: "Create game" }).click();
    await expect(page).toHaveURL(/\/game\/[A-Z0-9]+$/);
    const code = page.url().split("/").at(-1)!;

    await page.evaluate(() => localStorage.setItem("ante_session_id", crypto.randomUUID()));
    await page.goto("/join");
    await page.locator("#join-name").fill("Jordan");
    await page.locator("#join-code").fill(code);
    await expect(page.getByText("This setup saves games in one browser.")).toBeVisible();
    await page.getByRole("button", { name: "View table details" }).click();

    const preview = page.getByRole("region", { name: "Confirm table details" });
    await expect(preview).toContainText("Preview required");
    await expect(preview).toContainText("Casey");
    await expect(preview).toContainText("$37.00");
    await expect(preview).toContainText("pending host approval");
    await expect(page).toHaveURL(/\/join$/);
    await page.screenshot({ path: `docs/audits/2026-09-26/evidence/join-preview-${test.info().project.name}.png`, fullPage: true });

    await page.locator("#join-code").fill("DEF234");
    await expect(preview).toHaveCount(0);
    await expect(page.getByRole("button", { name: "View table details" })).toBeVisible();

    await page.locator("#join-code").fill(code);
    await page.getByRole("button", { name: "View table details" }).click();
    await page.getByRole("button", { name: "Join and record $37.00 buy-in" }).click();
    await expect(page).toHaveURL(new RegExp(`/game/${code}$`));
    const pending = page.getByRole("region", { name: "At the table" }).getByRole("listitem").filter({ hasText: "Jordan" });
    await expect(pending).toContainText("Jordan");
    await expect(pending).toContainText("$37.00 awaiting host confirmation");
  });

  test("does not create payment-ready results until every amount is explicit", async ({ page }) => {
    await page.goto("/poker-settlement-calculator");
    await page.getByRole("button", { name: "Clear example" }).click();
    const results = page.locator("#calculator-results");

    await page.getByLabel("Money in for player 1", { exact: true }).fill("20");
    await page.getByLabel("Final stack for player 1", { exact: true }).fill("40");
    await page.getByLabel("Money in for player 2", { exact: true }).fill("20");
    await expect(results).toContainText("Enter money in and a final stack for every player.");
    await expect(results).not.toContainText("Totals match");
    await expect(results).not.toContainText("Payment list");
    await page.screenshot({ path: `docs/audits/2026-09-26/evidence/calculator-incomplete-${test.info().project.name}.png`, fullPage: true });

    await page.getByLabel("Final stack for player 2", { exact: true }).fill("0");
    await expect(results).toContainText("Totals match");
    await expect(results).toContainText("Player 2");
    await expect(results).toContainText("$20.00");
  });

  test("shows the same example payments and holds results for an unresolved discrepancy", async ({ page }) => {
    await page.goto("/poker-settlement-calculator");
    const results = page.locator("#calculator-results");
    const payments = results.locator("ol").getByRole("listitem");
    const guide = page.locator("#payments");
    await page.getByRole("tab", { name: "Settle" }).click();
    const walkthrough = page.getByRole("tabpanel");

    for (const [from, to, amount] of [
      ["Alex", "Morgan", "61.25"],
      ["Casey", "Morgan", "31.00"],
      ["Sam", "Jordan", "21.50"],
      ["Casey", "Jordan", "19.00"],
    ]) {
      const payment = new RegExp(`${from}[^$]*${to}[^$]*\\$${amount.replace(".", "\\.")}`);
      await expect(payments.filter({ hasText: payment })).toHaveCount(1);
      await expect(guide.getByRole("listitem").filter({ hasText: payment })).toHaveCount(1);
      await expect(walkthrough).toContainText(payment);
    }

    const caseyBuyIns = page.getByRole("textbox", { name: "Money in for Casey" });
    await caseyBuyIns.fill("40");
    await expect(results).toContainText("Final stacks exceed total buy-ins by $10.00");
    await expect(payments).toHaveCount(0);
    await expect(results.locator("input[type=radio]:checked")).toHaveCount(0);

    await results.getByRole("radio", { name: /adjust all winners proportionally/i }).check();
    await expect(results).toContainText("Adjusted payment preview");
    await expect(payments).toHaveCount(4);

    await caseyBuyIns.fill("50");
    await expect(results).toContainText("Totals match");
    await caseyBuyIns.fill("40");
    await expect(payments).toHaveCount(0);
  });
});

async function readLocalLedger(page: import("@playwright/test").Page, code: string) {
  return page.evaluate((gameCode) => {
    const store = JSON.parse(localStorage.getItem("ante_store")!) as {
      games: Game[]; players: Player[]; buyIns: BuyIn[]; events: GameEvent[];
    };
    const gameId = store.games.find((game) => game.code === gameCode)?.id;
    return {
      players: store.players.filter((player) => player.game_id === gameId),
      buyIns: store.buyIns.filter((buyIn) => buyIn.game_id === gameId),
      events: store.events.filter((event) => event.game_id === gameId),
    };
  }, code);
}
