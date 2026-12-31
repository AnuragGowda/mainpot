import { expect, test, type Page } from "@playwright/test";
import { addForSeat, openAddPlayer, seat, addTyped } from "./room-helpers";
import type { BuyIn, EarlyCashOut, Game, GameEvent, Player } from "../../lib/types";

const code = "CHK234";
const gameId = "room-test";
const host = "Aleksandra Wiśniewska-Kowalczyk";
const player = "KonstantinOberhauserWettstenWren";
const lender = "KonstantinOberhauserWettstenWolf";
const timestamp = "2026-12-23T12:00:00.000Z";
const earlyId = "early-request";
const gameCreated: GameEvent = {
  id: "created", game_id: gameId, event_type: "game_created", actor_player_id: "0",
  subject_player_id: "0", amount: null, metadata: { player_name: host }, created_at: timestamp,
};

async function openRoom(page: Page, {
  pending = false, guest = false, early = true, guestOpening = true, successor = true, events = [] as GameEvent[],
  names = [host, player, lender],
} = {}) {
  const game: Game = {
    id: gameId, code, name: "MidsummerChampionshipInvitationalXXVIII", host_name: names[0],
    host_session_id: "host-session", host_user_id: null, host_is_anonymous: false,
    buy_in_amount: guestOpening ? 99_999_999.99 : 20, status: "active", created_at: timestamp,
    expires_at: null, ended_at: null, settlement_mode: "min",
  };
  const players: Player[] = names.map((name, index) => ({
    id: String(index), game_id: gameId, name, joined_at: timestamp,
    is_host: index === 0, left_at: null,
    session_id: index === 0 ? "host-session" : (successor ? `guest-${index}` : null), user_id: null,
  }));
  const buyIns = players.map<BuyIn>((seat, index) => ({
    id: `entry-${index}`, game_id: gameId, player_id: seat.id, amount: pending ? game.buy_in_amount : 20,
    type: "buy_in", verified: !pending || index === 0, fronted_by_player_id: pending && index === 1 ? "2" : null,
    created_at: timestamp,
  })).filter(entry => guestOpening || entry.player_id !== "1");
  const earlyCashOuts: EarlyCashOut[] = early ? [{
    id: earlyId, game_id: gameId, player_id: "1", bank_player_id: null, cash_out_amount: 30.25,
    status: "requested", net_amount: null, funding_adjustment: null, verified_buy_in_amount: null,
    requested_at: timestamp, locked_at: null, cancelled_at: null, updated_at: timestamp,
  }] : [];
  await page.addInitScript(({ store, sessionId }) => {
    if (location.pathname === "/game/CHK234" && !localStorage.getItem("ante_store")) {
      localStorage.setItem("ante_store", JSON.stringify(store));
      localStorage.setItem("ante_session_id", sessionId);
    }
  }, {
    store: { games: [game], players, buyIns, earlyCashOuts, cashOuts: [], events, feedback: [] },
    sessionId: guest ? "guest-1" : "host-session",
  });
  await page.goto(`/game/${code}`);
}

// Wider windows show the log on the page instead of behind "See log".
const phone = { width: 390, height: 844 };

test("the on-device sheet opens the same Add player list and restores focus", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openRoom(page, { early: false });
  const inviteButton = page.getByRole("button", { name: "On this device" });
  const invite = page.getByRole("dialog", { name: "This table stays in this browser" });
  const addPlayer = invite.getByRole("button", { name: "Add player" });
  const name = invite.getByRole("searchbox", { name: "Player name" });
  const table = page.getByRole("list", { name: "Players" });

  await inviteButton.press("Enter");
  await expect(invite.getByRole("button", { name: "Close" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(inviteButton).toBeFocused();

  await inviteButton.press("Enter");
  await addPlayer.press("Enter");
  await name.fill("Discarded seat");
  await addPlayer.press("Enter");
  await expect(name).toHaveCount(0);
  await addPlayer.press("Enter");
  await expect(name).toBeEmpty();
  await name.fill("Jordan");
  await invite.getByLabel("Opening buy-in").fill("0");
  await name.press("Enter");
  await expect(invite.getByRole("button", { name: "Added Jordan" })).toBeVisible();
  // Escape in a search box empties it first, so this leaves by Close.
  await invite.getByRole("button", { name: "Close" }).press("Enter");
  await expect(inviteButton).toBeFocused();
  await expect(table.getByText("Discarded seat", { exact: true })).toHaveCount(0);
  await expect(table.getByRole("listitem").filter({ hasText: "Jordan" })).toContainText("$0");
});

test("a guest gets Leave and no host actions", async ({ page }) => {
  await openRoom(page, { guest: true, early: false });
  await expect(page.getByRole("button", { name: "Leave", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^(Invite|On this device|End game)$/ })).toHaveCount(0);
});

const becomeSeat = async (page: Page, sessionId: string) => {
  await page.evaluate((id) => localStorage.setItem("ante_session_id", id), sessionId);
  await page.reload();
};

test("guest requests stay outside the pot until approved by button and can be declined", async ({ page }) => {
  await page.setViewportSize(phone);
  await openRoom(page, { guest: true, guestOpening: false, early: false, events: [gameCreated] });
  const toast = page.locator(".app-toast");
  const inPlay = page.getByText(/\$[\d,.]+ in play$/);

  await page.getByRole("button", { name: "Buy in for $20" }).click();
  await page.getByRole("dialog", { name: "Buy in" }).getByRole("button", { name: `Ask ${host} to approve` }).click();
  await expect(toast).toContainText("Buy-in requested. Waiting for the host.");
  await expect(page.getByText(`Waiting for ${host} to approve $20`)).toBeVisible();
  await expect(inPlay).toContainText("$40 in play");

  await becomeSeat(page, "host-session");
  const deck = page.getByRole("region", { name: "Requests" });
  await expect(deck).toContainText(`${player} wants to buy in for $20`);
  await page.getByRole("button", { name: "End game" }).click();
  await expect(toast).toContainText("Answer 1 request first");
  await deck.getByRole("button", { name: /^Approve / }).press("Enter");
  await expect(deck).toHaveCount(0);
  await expect(inPlay).toContainText("$60 in play");
  await expect(page.getByRole("button", { name: "End game" })).toBeVisible();

  await becomeSeat(page, "guest-1");
  const requestRebuy = async () => {
    await page.getByRole("button", { name: "Rebuy", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "Rebuy" });
    await sheet.getByRole("spinbutton", { name: "Rebuy amount" }).fill("15");
    await sheet.getByRole("button", { name: /to approve$/ }).click();
    await expect(sheet).toHaveCount(0);
  };
  await requestRebuy();
  await requestRebuy();
  await expect(page.getByText(`Waiting for ${host} to approve $30`)).toBeVisible();
  await expect(inPlay).toContainText("$60 in play");

  await becomeSeat(page, "host-session");
  await expect(deck).toContainText("1 of 2");
  await deck.getByRole("button", { name: /^Approve / }).press("Enter");
  await expect(deck).not.toContainText("1 of 2");
  await deck.getByRole("button", { name: /^No to / }).click();
  await expect(deck).toHaveCount(0);
  await expect(page.getByText(`Said no to ${player}`)).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(deck).toContainText(`${player} wants to rebuy $15`);
  await deck.getByRole("button", { name: /^No to / }).click();
  await expect(page.getByText(`Said no to ${player}`, { exact: true })).toHaveCount(0, { timeout: 10_000 });
  await expect(inPlay).toContainText("$75 in play");
  await page.getByRole("button", { name: /(See|Edit) log/ }).click();
  await expect(page.getByRole("dialog", { name: "Game log" })).toContainText(`said no to ${player}’s $15 rebuy`);
});

test("a swipe approves or refuses, and the amount can be corrected first", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openRoom(page, { pending: true, early: false });
  const deck = page.getByRole("region", { name: "Requests" });
  const card = deck.getByTestId("request-card");
  const swipe = async (by: number) => {
    const box = (await card.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + 20);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + by, box.y + 20, { steps: 4 });
    await page.mouse.up();
  };

  await swipe(40);
  await expect(deck).toContainText("1 of 2");
  await swipe(160);
  await expect(deck).not.toContainText("1 of 2");
  // The next card takes input a moment after it arrives.
  await expect(deck.getByRole("button", { name: /^Approve / })).toBeEnabled();
  await swipe(-160);
  await expect(deck).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();

  await deck.getByRole("button", { name: /^Change / }).click();
  await deck.getByRole("textbox", { name: "Correct amount" }).fill("25");
  await deck.getByRole("button", { name: "Save and approve" }).click();
  await expect(deck).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Players" }).getByRole("listitem").filter({ has: page.getByRole("button", { name: `Add $99,999,999.99 for ${lender}` }) })).toContainText("$25");
});

test("a one-tap rebuy can be undone", async ({ page }) => {
  await openRoom(page, { early: false, guestOpening: false });
  const row = page.getByRole("list", { name: "Players" }).getByRole("listitem").filter({ hasText: lender });
  await row.getByRole("button", { name: `Add $20 for ${lender}` }).click();
  await expect(row).toContainText("$40");
  await expect(page.getByText(`Added $20 for ${lender}`)).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(row).toContainText("$20");
  await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
});

test("a host corrects an accidentally approved rebuy in the log and a player sees it without controls", async ({ page }) => {
  await page.setViewportSize(phone);
  await openRoom(page, { early: false, guestOpening: false });
  const inPlay = page.getByText(/\$[\d,.]+ in play$/);
  await page.getByRole("button", { name: `Add $20 for ${lender}` }).click();
  await expect(inPlay).toContainText("$60 in play");
  const seeLog = page.getByRole("button", { name: /(See|Edit) log/ });
  await seeLog.click();
  const log = page.getByRole("dialog", { name: "Game log" });
  await log.getByRole("button", { name: `Edit: ${lender} rebought $20` }).click();
  await log.getByRole("spinbutton").fill("5");
  await log.getByRole("button", { name: "Save" }).click();
  await expect(log).toContainText(`${lender} rebought $5`);
  await expect(log).toContainText(`${host} changed it from $20`);
  await expect(inPlay).toContainText("$45 in play");

  await log.getByRole("button", { name: `Edit: ${lender} rebought $5` }).click();
  await log.getByRole("button", { name: "Remove" }).click();
  await expect(log).toContainText(`removed by ${host}`);
  await expect(inPlay).toContainText("$40 in play");
  await log.getByRole("button", { name: `Put back: ${lender} rebought $5` }).click({ clickCount: 2 });
  await expect(inPlay).toContainText("$45 in play");
  await expect(log.getByRole("button", { name: /^Put back/ })).toHaveCount(0);

  await log.getByRole("button", { name: "Close" }).click();
  await expect(log).toHaveCount(0);
  await expect(seeLog).toBeFocused();
  await seeLog.click();
  await page.keyboard.press("Escape");
  await expect(log).toHaveCount(0);
  await seeLog.click();
  await page.mouse.click(10, 10);
  await expect(log).toHaveCount(0);

  await becomeSeat(page, "guest-1");
  await seeLog.click();
  await expect(log).toContainText(`removed by ${host}`);
  await expect(log).toContainText(`${lender} rebought $5`);
  await expect(log.getByRole("button")).toHaveText(["Close"]);
});

test("a host fixes a mistyped rebuy from the player's row", async ({ page }) => {
  await page.setViewportSize(phone);
  await openRoom(page, { early: false, guestOpening: false });
  const inPlay = page.getByText(/\$[\d,.]+ in play$/);
  await addForSeat(page, lender, "40");
  await expect(inPlay).toContainText("$80 in play");

  await seat(page, lender).click();
  await page.getByRole("button", { name: /^Fix a buy-in/ }).click();
  const log = page.getByRole("dialog", { name: `${lender}’s buy-ins` });
  // Only this player's two entries, not the host's.
  await expect(log.getByRole("button", { name: /^Edit: / })).toHaveCount(2);
  await log.getByRole("button", { name: `Edit: ${lender} rebought $40` }).click();
  await log.getByRole("spinbutton").fill("20");
  await log.getByRole("button", { name: "Save" }).click();
  await expect(log).toContainText(`${lender} rebought $20`);
  await expect(inPlay).toContainText("$60 in play");
});

test("a host without a successor is offered no handover and no Leave", async ({ page }) => {
  await openRoom(page, { early: false, successor: false });
  await expect(page.getByRole("button", { name: "Leave", exact: true })).toHaveCount(0);
  await page.getByRole("list", { name: "Players" }).getByRole("button", { name: new RegExp(`^${player}`) }).click();
  const sheet = page.getByRole("dialog", { name: player });
  await expect(sheet.getByRole("button", { name: "Add a different amount" })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Make host" })).toHaveCount(0);
});

test("host sees complete names and currency at large text", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await openRoom(page, { pending: true });
  await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
  await expect(page.locator("html")).toHaveCSS("font-size", "32px");
  const deck = page.getByRole("region", { name: "Requests" });
  await expect(deck).toContainText(`${player} wants to buy in for $99,999,999.99`);
  await expect(deck).toContainText(`${lender} paid and is still owed`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await expect(deck.getByRole("button", { name: /^Approve / })).toBeInViewport();
  await expect(deck.getByRole("button", { name: /^No to / })).toBeInViewport();

  // The docked card can cover rows at this size, so open the seat from the keyboard.
  await page.getByRole("button", { name: player }).first().press("Enter");
  const manage = page.getByRole("dialog", { name: player });
  await expect(manage.getByRole("heading")).toBeInViewport();
  await manage.getByRole("button", { name: "Add a different amount" }).press("Enter");
  const input = manage.getByRole("textbox", { name: "Amount" });
  await expect(input).toHaveValue("99999999.99");
  expect(await manage.evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(320);
});

test("keyboard approval keeps focus on the deck, then returns it to the table", async ({ page }) => {
  await openRoom(page, { pending: true, early: false });
  const deck = page.getByRole("region", { name: "Requests" });
  const approve = deck.getByRole("button", { name: /^Approve / });
  await approve.press("Enter");
  await expect(deck).not.toContainText("1 of 2");
  await expect(approve).toBeFocused();
  await expect(approve).toBeEnabled();
  await approve.press("Enter");
  await expect(deck).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "MidsummerChampionshipInvitationalXXVIII" })).toBeFocused();
});

test("entering settlement clears the previous phase's success toast", async ({ page }) => {
  await openRoom(page, { pending: true, early: false });
  const deck = page.getByRole("region", { name: "Requests" });
  await deck.getByRole("button", { name: /^Change / }).click();
  await deck.getByRole("textbox", { name: "Correct amount" }).fill("25");
  await deck.getByRole("button", { name: "Save and approve" }).click();
  const toast = page.locator(".app-toast").getByText("Buy-in updated");
  await expect(toast).toBeVisible();
  await deck.getByRole("button", { name: /^Approve / }).click();
  await page.getByRole("button", { name: "End game", exact: true }).click();
  await page.getByRole("button", { name: "Count chips" }).click();
  await expect(page.getByRole("list", { name: "Cash-outs", exact: true })).toBeVisible();
  await expect(toast).toHaveCount(0, { timeout: 500 });
});

const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("ante_store")!));
const exit = async (page: Page) => (await stored(page)).earlyCashOuts[0];
const changeStored = (page: Page, amount: number) => page.evaluate((chips) => {
  const store = JSON.parse(localStorage.getItem("ante_store")!);
  store.earlyCashOuts[0].cash_out_amount = chips;
  store.earlyCashOuts[0].updated_at = "2026-12-23T12:01:00.000Z";
  localStorage.setItem("ante_store", JSON.stringify(store));
}, amount);

test("a player leaving is one card, and Yes waits out its Undo", async ({ page }) => {
  await openRoom(page, { names: ["Sam", "Alex", "Jo"] });
  const deck = page.getByRole("region", { name: "Requests" });
  await expect(deck).toContainText("Alex is leaving with $30.25");
  await expect(deck).toContainText("You pay Alex $10.25");
  await deck.getByRole("button", { name: /^Yes, Alex/ }).click();
  await expect(deck).toHaveCount(0);
  await expect(page.getByText("Alex left with $30.25")).toBeVisible();
  expect((await exit(page)).status).toBe("requested");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(deck).toContainText("Alex is leaving with $30.25");

  await deck.getByRole("button", { name: /^Yes, Alex/ }).click();
  await expect.poll(async () => (await exit(page)).status, { timeout: 10_000 }).toBe("locked");
  const store = await stored(page);
  expect(store.events.filter((event: GameEvent) => event.event_type === "early_cash_out_locked")).toHaveLength(1);
  expect(store.earlyCashOuts[0].net_amount).toBe(10.25);
});

test("Undo after the host's own Cash out takes the request back too", async ({ page }) => {
  await openRoom(page, { names: ["Sam", "Alex", "Jo"], early: false });
  await page.getByRole("list", { name: "Players" }).getByRole("button", { name: /^Alex/ }).click();
  await page.getByRole("dialog", { name: "Alex" }).getByRole("button", { name: /^Cash out/ }).click();
  const sheet = page.getByRole("dialog", { name: /Alex/ });
  await sheet.getByLabel("Chips").fill("25");
  await sheet.getByRole("button", { name: "Cash out" }).click();
  await expect(page.getByText("Alex left with $25")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(async () => (await exit(page)).status).toBe("cancelled");
  await expect(page.getByRole("region", { name: "Requests" })).toHaveCount(0);
});

test("Undo after Cash out keeps a request the player sent that this screen had not seen", async ({ page }) => {
  await openRoom(page, { names: ["Sam", "Alex", "Jo"], early: false });
  await page.getByRole("list", { name: "Players" }).getByRole("button", { name: /^Alex/ }).click();
  await page.getByRole("dialog", { name: "Alex" }).getByRole("button", { name: /^Cash out/ }).click();
  const sheet = page.getByRole("dialog", { name: /Alex/ });
  await sheet.getByLabel("Chips").fill("25");
  await page.evaluate(() => {
    const store = JSON.parse(localStorage.getItem("ante_store")!);
    const at = new Date().toISOString();
    store.earlyCashOuts.push({ id: "theirs", game_id: store.games[0].id, player_id: "1", bank_player_id: null, cash_out_amount: 40,
      status: "requested", net_amount: null, funding_adjustment: null, verified_buy_in_amount: null,
      requested_at: at, locked_at: null, cancelled_at: null, updated_at: at });
    localStorage.setItem("ante_store", JSON.stringify(store));
  });
  await sheet.getByRole("button", { name: "Cash out" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("region", { name: "Requests" })).toContainText("Alex is leaving with $25");
  expect((await exit(page)).status).toBe("requested");
});

test("closing the app inside the Undo time still sends the Yes", async ({ page }) => {
  await openRoom(page, { names: ["Sam", "Alex", "Jo"] });
  await page.getByRole("button", { name: /^Yes, Alex/ }).click();
  await page.reload();
  await expect(page.getByRole("list", { name: "Players" })).toContainText("Alex, left with $30.25");
});

test("a Yes to chips that changed meanwhile is refused and asked again", async ({ page }) => {
  await openRoom(page, { names: ["Sam", "Alex", "Jo"] });
  const deck = page.getByRole("region", { name: "Requests" });
  await deck.getByRole("button", { name: /^Yes, Alex/ }).click();
  await changeStored(page, 12.45);
  await expect(page.getByText("This request changed. Review the current cash-out before continuing.", { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(deck).toContainText("Alex pays you $7.55");
  expect((await exit(page)).status).toBe("requested");
});

test("after leaving, the player is a row at the bottom with one tick, and no field at the count", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 660 });
  await openRoom(page, { names: ["Sam", "Alex", "Jo"] });
  const rows = page.getByRole("list", { name: "Players" }).getByRole("listitem");
  const spot = (await rows.nth(0).boundingBox())!;
  await page.getByRole("button", { name: /^Yes, Alex/ }).click();
  await expect(rows.last()).toContainText("Alex, left with $30.25", { timeout: 10_000 });
  expect(await rows.nth(0).boundingBox()).toEqual(spot);
  for (const row of await rows.all()) await expect(row).toBeInViewport({ ratio: 1 });
  await expect(rows.last().getByRole("button")).toHaveText("Alex, left with $30.25›");
  // Alex took $30.25 of the $60 off the table.
  await expect(page.getByText(/\$[\d,.]+ in play$/)).toContainText("$29.75 in play");

  const paid = rows.last().getByRole("checkbox", { name: "Mark $10.25 from you to Alex as paid" });
  await rows.last().getByText("You owe $10.25").click();
  await expect(paid).toBeChecked();
  await rows.last().getByText("Paid $10.25").click();
  await expect(paid).not.toBeChecked();

  await page.getByRole("button", { name: "End game", exact: true }).click();
  await page.getByRole("button", { name: "Count chips" }).click();
  const counts = page.getByRole("list", { name: "Cash-outs", exact: true });
  await expect(counts.getByRole("listitem").filter({ hasText: "Alex" })).toContainText("$30.25");
  await expect(counts.getByLabel("Cash-out amount for Alex")).toHaveCount(0);
});

test("No to a player leaving can be undone before it is sent", async ({ page }) => {
  await openRoom(page, { names: ["Sam", "Alex", "Jo"] });
  const deck = page.getByRole("region", { name: "Requests" });
  await deck.getByRole("button", { name: /^No to Alex/ }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(deck).toContainText("Alex is leaving");
  await deck.getByRole("button", { name: /^No to Alex/ }).click();
  await expect.poll(async () => (await exit(page)).status, { timeout: 10_000 }).toBe("cancelled");
  await expect(deck).toHaveCount(0);
});

test("the host corrects the chips from the card, but not over a change made meanwhile", async ({ page }) => {
  await openRoom(page, { names: ["Sam", "Alex", "Jo"] });
  const deck = page.getByRole("region", { name: "Requests" });
  const open = deck.getByRole("button", { name: /^Change Alex’s chips/ });
  const sheet = page.getByRole("dialog", { name: "Alex’s chips" });
  await open.click();
  await expect(sheet.getByLabel("Chips")).toHaveValue("30.25");
  await sheet.getByLabel("Chips").fill("35");
  await changeStored(page, 42.25);
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet.getByRole("alert")).toHaveText("This request changed. Review the current cash-out before continuing.");
  await sheet.getByRole("button", { name: "Close" }).click();

  await open.click();
  await sheet.getByLabel("Chips").fill("35");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(deck).toContainText("Alex is leaving with $35");
  await expect(deck).toContainText("You pay Alex $15");
});

test("a player leaving waits, can change or take it back, and afterwards sees what they left with", async ({ page }) => {
  await openRoom(page, { names: ["Sam", "Alex", "Jo"], guest: true, early: false });
  await page.getByRole("button", { name: "Leave", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Leave the game?" });
  await sheet.getByRole("textbox", { name: "Your chips" }).fill("28.50");
  await expect(sheet.getByText("Sam pays you $8.50", { exact: true })).toBeVisible();
  await sheet.getByRole("button", { name: "Send to Sam" }).click();
  const waiting = page.getByText("Waiting for Sam to check your chips.");
  await expect(waiting).toBeFocused();
  await expect(waiting).toHaveAttribute("role", "status");

  const change = page.getByRole("button", { name: "Change or cancel" });
  await change.click();
  await sheet.getByRole("textbox", { name: "Your chips" }).fill("30.25");
  await sheet.getByRole("button", { name: "Send to Sam" }).click();
  await expect(sheet).toHaveCount(0);
  await expect.poll(async () => (await exit(page)).cash_out_amount).toBe(30.25);

  await change.click();
  await sheet.getByRole("button", { name: "Never mind, I’m staying" }).click();
  await expect(waiting).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Leave", exact: true })).toBeEnabled();

  await page.getByRole("button", { name: "Leave", exact: true }).click();
  await sheet.getByRole("textbox", { name: "Your chips" }).fill("30.25");
  await sheet.getByRole("button", { name: "Send to Sam" }).click();
  await becomeSeat(page, "host-session");
  await page.getByRole("button", { name: /^Yes, Alex/ }).click();
  await page.reload();
  await becomeSeat(page, "guest-1");
  await expect(page.getByText("You left with $30.25")).toBeVisible();
  await expect(page.getByText("Sam owes you $10.25")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Mark $10.25 from Sam to you as paid" })).not.toBeChecked();
  await expect(page.getByRole("link", { name: "Back" })).toBeVisible();
});

test("a player counted at the end is told who can add them back", async ({ page }) => {
  await openRoom(page, { names: ["Sam", "Alex", "Jo"], guest: true, early: false });
  await page.getByRole("button", { name: "Leave", exact: true }).click();
  await page.getByRole("button", { name: "Leave now, count me at the end" }).click();
  await expect(page.getByText("You left. Sam can add you back.")).toBeVisible();
});

test("the live game has a way home that leaves the game open", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await openRoom(page, { early: false });
  const invite = page.getByRole("button", { name: "On this device" });
  expect((await invite.boundingBox())!.y).toBeLessThan(80);
  await page.getByRole("link", { name: "Back" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("region", { name: "MidsummerChampionshipInvitationalXXVIII" }).getByRole("button", { name: "Open", exact: true })).toBeVisible();
});

test("unreadable history takes down only the log, not the table", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto("/create");
  await page.getByLabel("Your name", { exact: true }).fill("Casey");
  await page.getByLabel("Name", { exact: true }).fill("Broken history");
  await page.getByRole("button", { name: "Start game", exact: true }).click();
  await expect(page.getByRole("button", { name: /(See|Edit) log/ })).toBeVisible();
  // The log is the only place in the room that formats a time.
  await page.addInitScript(() => {
    Date.prototype.toLocaleTimeString = () => { throw new Error("Injected history fault"); };
  });
  await page.reload();
  await expect(page.getByRole("alert", { name: "Activity unavailable" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry activity" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add $20 for Casey" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "End game", exact: true })).toBeEnabled();
});

test("a player's amount sits where the host's does, with one quiet line under it", async ({ page }) => {
  await page.setViewportSize(phone);
  await openRoom(page, { early: false });
  const hosts = (await page.locator("header strong").boundingBox())!;
  await becomeSeat(page, "guest-1");
  await expect(page.locator("header p")).toHaveText(["$20 you put in", `${host} is hosting, $60 in play`]);
  expect((await page.locator("header strong").boundingBox())!.y).toBe(hosts.y);
});

test("on a wide window keeps End game under a short list, still through a buy-in and its Undo", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openRoom(page, { early: false, guestOpening: false });
  const end = page.getByRole("button", { name: "End game" });
  const list = page.getByRole("list", { name: "Players" });
  const spot = (await end.boundingBox())!;
  const gap = spot.y - (await list.boundingBox())!.y - (await list.boundingBox())!.height;
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThan(48);

  await list.getByRole("button", { name: /^Add \$/ }).first().click();
  await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
  expect((await end.boundingBox())!.y).toBeCloseTo(spot.y, 0);
});

test("on a wide window gives the count one column with the button after it", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openRoom(page, { early: false, guestOpening: false });
  await page.getByRole("button", { name: "End game" }).click();
  await page.getByRole("button", { name: "Count chips" }).click();
  await expect(page.getByRole("heading", { name: "Count chips" })).toBeVisible();
  const column = (await page.getByRole("main").boundingBox())!;
  expect(column.width).toBeCloseTo(512, 0);
  // Well clear of the foot of the window.
  const foot = (await page.getByRole("button", { name: "See who pays" }).boundingBox())!;
  expect(foot.y + foot.height).toBeLessThan(700);
});

test("the log line stays in view under a long list with a request card up", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  const names = [host, ...Array.from({ length: 11 }, (_, index) => `Player ${index + 2}`)];
  await openRoom(page, { early: false, pending: true, guestOpening: false, names });
  const line = page.getByRole("button", { name: /Edit log/ });
  const list = page.locator("[data-room-scroll]");
  await expect(page.getByRole("region", { name: "Requests" })).toBeVisible();
  for (const end of [0, 100_000]) {
    await list.evaluate((element, top) => element.scrollTo(0, top), end);
    await expect(line).toBeInViewport({ ratio: 1 });
  }
  const [above, below] = await Promise.all([line.boundingBox(), page.getByRole("region", { name: "Requests" }).boundingBox()]);
  expect(above!.y + above!.height).toBeLessThanOrEqual(below!.y);
});

test("a host alone is told nobody is here, until someone sits down", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto("/create");
  await page.locator("#create-name").fill("Maya");
  await page.getByRole("button", { name: "Start game", exact: true }).click();
  await expect(page.getByText("Nobody’s here yet")).toBeVisible();
  await expect(page.locator("[data-ace=worry]")).toBeVisible();
  await expect(page.getByRole("button", { name: "On this device" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Edit log/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "End game" })).toBeInViewport();
  const list = page.locator("[data-room-scroll]");
  expect(await list.evaluate((element) => element.scrollHeight - element.clientHeight)).toBe(0);
  // Ace goes first where the screen is short.
  await page.setViewportSize({ width: 390, height: 520 });
  await expect(page.locator("[data-ace=worry]")).toBeHidden();
  await expect(page.getByRole("button", { name: "Add player" })).toBeInViewport();
  await page.setViewportSize({ width: 390, height: 664 });

  const sheet = await openAddPlayer(page);
  await sheet.getByRole("searchbox", { name: "Player name" }).fill("Sam");
  await addTyped(sheet, "Sam");
  await expect(page.getByText("Nobody’s here yet")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "On this device" })).toBeVisible();
});
