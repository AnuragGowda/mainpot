import { expect, test, type Page } from "@playwright/test";
import { allPayments } from "./room-helpers";
import type { BuyIn, CashOut, Game, Player } from "../../lib/types";

const code = "END234";
const gameId = "night-end";
const DAY = 24 * 60 * 60 * 1000;

test.use({ viewport: { width: 390, height: 844 } });

/** A table kept on this device: everyone put in $20 and finished with `chips`. */
async function openNight(page: Page, {
  as = "Maya", status = "ended" as Game["status"], age = 0,
  chips = { Maya: 40, Sam: 30, Jordan: 0, Riley: 10 } as Record<string, number>,
  asking = [] as string[], early = "", bank = false, name = "Friday Night",
} = {}) {
  const at = new Date(Date.now() - age).toISOString();
  const names = Object.keys(chips);
  const game: Game = {
    id: gameId, code, name, host_name: names[0], host_session_id: "seat-0", host_user_id: null,
    host_is_anonymous: false, buy_in_amount: 20, status, created_at: at, expires_at: null,
    ended_at: status === "ended" ? at : null, settlement_mode: status === "ended" ? (bank ? "bank" : "min") : null,
    settlement_bank_player_id: bank ? "0" : null,
  };
  const players: Player[] = names.map((name, index) => ({
    id: String(index), game_id: gameId, name, joined_at: at, is_host: index === 0, left_at: name === early ? at : null,
    session_id: `seat-${index}`, user_id: null,
  }));
  const buyIns: BuyIn[] = players.map(({ id }) => ({
    id: `entry-${id}`, game_id: gameId, player_id: id, amount: 20, type: "buy_in", verified: true,
    fronted_by_player_id: null, created_at: at,
  }));
  buyIns.push(...asking.map((name): BuyIn => ({
    id: `asked-${name}`, game_id: gameId, player_id: String(names.indexOf(name)), amount: 20, type: "rebuy",
    verified: false, fronted_by_player_id: null, created_at: at,
  })));
  const cashOuts: CashOut[] = players.filter(({ name }) => status !== "active" || name === early).map(({ id, name }) => (
    { id: `out-${id}`, game_id: gameId, player_id: id, amount: chips[name], created_at: at }
  ));
  // A player who was paid out and left before the count.
  const earlyCashOuts = early ? [{
    id: "early-1", game_id: gameId, player_id: String(names.indexOf(early)), status: "locked",
    bank_player_id: "0", cash_out_amount: chips[early], verified_buy_in_amount: 20, funding_adjustment: 0, net_amount: chips[early] - 20,
    requested_at: at, locked_at: at, cancelled_at: null, updated_at: at,
  }] : [];
  await page.addInitScript(({ store, session, key }) => {
    if (location.pathname === key && !localStorage.getItem("ante_store")) {
      localStorage.setItem("ante_store", JSON.stringify(store));
      localStorage.setItem("ante_session_id", session);
    }
  }, {
    store: { games: [game], players, buyIns, earlyCashOuts, cashOuts, events: [], feedback: [] },
    session: `seat-${names.indexOf(as)}`,
    key: `/game/${code}`,
  });
  await page.goto(`/game/${code}`);
  // A player's wait before the payments can be tapped away. The host had it before the review.
  const working = page.getByText("Working out who pays who");
  if (status === "ended" && age < 2 * DAY && as !== names[0]) {
    await working.click();
    await expect(working).toHaveCount(0);
  }
}

const title = (page: Page) => page.getByRole("heading", { level: 1 });
const mine = (page: Page) => page.getByRole("list", { name: "Your payments" });
const everyone = (page: Page) => page.getByRole("list", { name: "Everyone’s payments" });
const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("ante_store")!));

test("a finished game is named in one thin bar, with Share results at its end", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await openNight(page, { name: "The Very Long Thursday Night Poker Club At Sam's Place" });
  const bar = page.locator("main header");
  expect((await bar.boundingBox())!.height).toBe(52);
  const name = bar.getByText(/Very Long Thursday/).locator("..");
  expect(await name.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  const date = bar.getByText(/^[A-Z][a-z]{2} \d+$/);
  await expect(date).toBeInViewport({ ratio: 1 });
  const share = bar.getByRole("button", { name: "Share results" });
  expect(await share.boundingBox()).toMatchObject({ width: 44, height: 44 });
  await expect(page.getByRole("button", { name: "Share results" })).toHaveCount(1);
  await page.getByRole("button", { name: /See all$/ }).click();
  await page.getByRole("button", { name: "Mark all" }).click();
  await expect(title(page)).toHaveText("Up $20");
  await expect(page.getByRole("button", { name: "Share results" })).toHaveCount(1);
  await expect(share).toBeVisible();
});

test("what you get is listed before what you pay, and the button is the first row not ticked", async ({ page }) => {
  await openNight(page, { bank: true, chips: { Maya: 0, Sam: 50, Jordan: 0, Riley: 30 } });
  await expect(mine(page).getByRole("checkbox")).toHaveText([/^From Jordan/, /^Pay Sam/, /^Pay Riley/]);
  const button = page.getByRole("button", { name: /^I (paid|got) / });
  await expect(button).toHaveText("I got $20 from Jordan");
  await button.click();
  await expect(button).toHaveText("I paid Sam $30");
});

test("a host collecting nine payments scrolls only the list, with Mark all under it", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 660 });
  await openNight(page, { bank: true, chips: { Maya: 20, Sam: 120, Jordan: 0, Riley: 40, Alex: 10, Priya: 0, Devon: 10, Noor: 0, Kai: 0, Lee: 0 } });
  const rows = mine(page).getByRole("checkbox");
  await expect(rows).toHaveCount(9);
  expect((await rows.first().boundingBox())!.height).toBeGreaterThanOrEqual(60);
  const markAll = page.getByRole("button", { name: "Mark all" });
  await expect(markAll).toBeInViewport({ ratio: 1 });
  expect((await markAll.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expect(page.getByRole("button", { name: /^I (paid|got) / })).toBeInViewport({ ratio: 1 });
  await rows.last().evaluate((row) => row.scrollIntoView({ block: "end" }));
  await expect(rows.last()).toBeInViewport({ ratio: 1 });
  const last = (await rows.last().boundingBox())!;
  expect(last.y + last.height).toBeLessThanOrEqual((await markAll.boundingBox())!.y);
});

test("the one everything goes through collects, then pays out", async ({ page }) => {
  await openNight(page, { bank: true, chips: { Maya: 0, Sam: 50, Jordan: 0, Riley: 30 } });
  await expect(title(page)).toHaveText("Collect $20");
  await expect(page.getByText("Then pay out $40")).toBeVisible();
  await expect(page.getByText("Everyone pays through you.")).toBeVisible();
  await page.getByRole("button", { name: "I got $20 from Jordan" }).click();
  await expect(title(page)).toHaveText("Pay out $40");
  await expect(page.getByText(/^Then pay out/)).toHaveCount(0);
  await expect(page.getByText("Everyone pays through you.")).toBeVisible();
});

for (const { as, owes, next, row, result } of [
  { as: "Jordan", owes: "You owe $20", next: "I paid Maya $20", row: /^Jordan pays Maya/, result: "Down $20" },
  { as: "Sam", owes: "You’re getting $10", next: "I got $10 from Riley", row: /^Riley pays Sam/, result: "Up $10" },
]) {
  test(`${as} marks one payment with one button, and can take it back at once or after a reload`, async ({ page }) => {
    await openNight(page, { as });
    await expect(title(page)).toHaveText(owes);
    await expect(page.getByRole("region", { name: "Feedback" })).toHaveCount(0);
    // One payment of your own: the button, with no row or instruction repeating it.
    await expect(mine(page)).toHaveCount(0);
    await expect(page.getByRole("checkbox")).toHaveCount(0);
    await expect(page.getByText(/^Mark it/)).toHaveCount(0);
    const button = page.getByRole("button", { name: next });

    await button.click();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(button).toBeVisible();
    await expect(page.getByText("0 of 2 payments done")).toBeVisible();

    await button.click();
    await expect(title(page)).toHaveText(result);
    await expect(page.getByText("1 of 2 payments done")).toBeVisible();
    await page.reload();
    await expect(title(page)).toHaveText(result);

    await page.getByRole("button", { name: /See all$/ }).click();
    const own = everyone(page).getByRole("checkbox", { name: row });
    await expect(everyone(page).getByRole("checkbox")).toHaveCount(1);
    await own.click();
    await expect(title(page)).toHaveText(owes);
    await expect(button).toBeVisible();
  });
}

test("the host brings back someone who left early, once their payment is unticked", async ({ page }) => {
  await openNight(page, { status: "active", early: "Sam" });
  const row = page.getByRole("button", { name: /^Sam, left with \$30/ });
  const tick = page.getByRole("checkbox", { name: "Mark $10 from you to Sam as paid" });
  const sheet = page.getByRole("dialog");
  await page.getByText("You owe $10").click();
  await expect(tick).toBeChecked();
  await row.click();
  await expect(sheet).toContainText("Untick the payment first.");
  await expect(sheet.getByRole("button", { name: /Bring/ })).toHaveCount(0);
  await page.keyboard.press("Escape");

  await page.getByText("Paid $10", { exact: true }).click();
  await expect(tick).not.toBeChecked();
  await row.click();
  await sheet.getByRole("button", { name: "Bring Sam back" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add $20 for Sam" })).toBeVisible();
  await expect(row).toHaveCount(0);
  await expect(tick).toHaveCount(0);
  const { earlyCashOuts, cashOuts } = await stored(page);
  expect(earlyCashOuts[0].status).toBe("cancelled");
  expect(cashOuts).toEqual([]);
});

test("a host who took over reads who an early leaver’s payment is between", async ({ page }) => {
  await openNight(page, { as: "Jordan", status: "active", early: "Sam" });
  await page.evaluate(() => {
    const store = JSON.parse(localStorage.getItem("ante_store")!);
    for (const player of store.players) player.is_host = player.name === "Jordan";
    localStorage.setItem("ante_store", JSON.stringify(store));
  });
  await page.reload();
  await expect(page.getByRole("list", { name: "Players" })).toContainText("Maya owes Sam $10");
});

test("Play again is the filled button of a closed game", async ({ page }) => {
  await openNight(page, { age: 5 * DAY });
  await expect(page.getByRole("button", { name: "Play again" })).toHaveCSS("background-color", "rgb(90, 42, 107)");
});

test("the host ticks and unticks anyone’s payment, then ticks all", async ({ page }) => {
  await openNight(page);
  await expect(title(page)).toHaveText("You’re getting $20");
  await page.getByRole("button", { name: /(See all|Hide)$/ }).click();
  const other = everyone(page).getByRole("checkbox", { name: /^Riley to Sam/ });
  await other.click();
  await expect(other).toBeChecked();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(other).not.toBeChecked();
  await other.click();
  await expect(other).toBeChecked();
  await other.click();
  await expect(other).not.toBeChecked();
  // Someone else's payments never open the host's own result.
  await expect(title(page)).toHaveText("You’re getting $20");

  await page.getByRole("button", { name: "Mark all" }).click();
  await expect(title(page)).toHaveText("Up $20");
  await expect(page.getByText("Paid up", { exact: true })).toBeVisible();
});

test("payments already shown at the top are not listed again, and Mark all still ticks them", async ({ page }) => {
  await openNight(page, { chips: { Maya: 45, Sam: 30, Jordan: 0, Riley: 5 } });
  await expect(mine(page).getByRole("checkbox")).toHaveCount(2);
  await expect(page.getByText("0 of 3 payments done")).toBeVisible();
  await page.getByRole("button", { name: /See all$/ }).click();
  await expect(everyone(page).getByRole("checkbox")).toHaveText([/^Riley to Sam/]);
  await page.getByRole("button", { name: "Mark all" }).click();
  await expect(page.getByText("Paid up", { exact: true })).toBeVisible();
});

test("with only your own payments there is no second list to open", async ({ page }) => {
  await openNight(page, { chips: { Maya: 60, Sam: 20, Jordan: 0, Riley: 0 } });
  await expect(page.getByText("0 of 2 payments done")).toBeVisible();
  await expect(page.getByRole("button", { name: /(See all|Hide)$/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Mark all" }).click();
  await expect(title(page)).toHaveText("Up $40");
});

test("a wide window keeps the logo and You over a finished game", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openNight(page);
  await expect(page.getByRole("link", { name: "Sign in", exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("link", { name: "Sign in", exact: true })).toHaveCount(0);
});

for (const count of [4, 10]) {
  test(`the count with ${count} players ${count === 4 ? "has Ace under the list, over nothing" : "leaves Ace out"}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 660 });
    const names = ["Maya", "Sam", "Jordan", "Riley", "Alex", "Priya", "Devon", "Noor", "Kai", "Lee"].slice(0, count);
    await openNight(page, { status: "settling", chips: Object.fromEntries(names.map((name) => [name, 20])) });
    await expect(page.getByRole("button", { name: "See who pays" })).toBeVisible();
    const ace = page.locator("svg.ace");
    if (count === 10) return expect(ace).toBeHidden();
    await expect(ace).toBeVisible();
    await page.waitForTimeout(1200);
    const head = (await ace.boundingBox())!;
    const list = (await page.locator("[data-room-scroll]").boundingBox())!;
    expect(head.y).toBeGreaterThanOrEqual(list.y + list.height);
    expect(head.y + head.height).toBeLessThanOrEqual((await page.getByRole("button", { name: "See who pays" }).boundingBox())!.y);
  });
}

test("a player is asked about their own chips", async ({ page }) => {
  await openNight(page, { status: "settling", as: "Sam" });
  await expect(page.getByText("How much do you have left?")).toBeVisible();
});

test("the last player to count is told it is them", async ({ page }) => {
  await openNight(page, { status: "settling", as: "Sam" });
  await page.evaluate(() => {
    const store = JSON.parse(localStorage.getItem("ante_store")!);
    store.cashOuts = store.cashOuts.filter((item: { player_id: string }) => item.player_id !== "1");
    localStorage.setItem("ante_store", JSON.stringify(store));
  });
  await page.reload();
  await expect(page.getByText("$50 of $80 counted, just you to go")).toBeVisible();
});

test("who covers keeps its button at the bottom of a phone", async ({ page }) => {
  await openNight(page, { status: "settling", chips: { Maya: 40, Sam: 20, Jordan: 0, Riley: 0 } });
  await page.getByRole("button", { name: /^Split the \$/ }).click();
  await page.getByRole("button", { name: "Choose who instead" }).click();
  const button = await page.getByRole("button", { name: "Check who pays" }).boundingBox();
  expect(844 - (button!.y + button!.height)).toBeLessThan(30);
});

test("each name in the host’s payment list keeps its own direction", async ({ page }) => {
  const arabic = "عبد الرحمن";
  await openNight(page, { chips: { Maya: 20, Sam: 40, [arabic]: 0, Riley: 20 } });
  await page.getByRole("button", { name: /(See all|Hide)$/ }).click();
  // Left to one run of text, a right-to-left first name pulls "to" beside the wrong player.
  await expect(everyone(page).getByRole("checkbox", { name: new RegExp(`^${arabic} to `) }).locator("bdi bdi"))
    .toHaveText([arabic, "Sam"]);
});

test("a payment that could not be saved is not announced as paid", async ({ page }) => {
  await openNight(page);
  await page.getByRole("button", { name: /(See all|Hide)$/ }).click();
  await expect(page.getByRole("button", { name: "Mark all" })).toBeVisible();
  // The first save works; every later one fails.
  await page.evaluate(() => {
    const save = Storage.prototype.setItem;
    let saves = 0;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key.includes("payment") && ++saves > 1) throw new Error("Could not save.");
      save.call(this, key, value);
    };
  });
  await page.getByRole("button", { name: "Mark all" }).click();
  await expect(page.getByText("Could not save.")).toBeVisible();
  await expect(page.getByText("1 of 2 payments done")).toBeVisible();
  await expect(page.getByText("Marked 2 payments")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
  await everyone(page).getByRole("checkbox", { checked: false }).click();
  await expect(page.getByText("Could not save.").first()).toBeVisible();
  // The only undo on offer is still for the one that was saved.
  await expect(page.getByRole("status").filter({ hasText: "Undo" })).toContainText(/Got|paid/);
});

for (const { name, age, saved, kept } of [
  { name: "a closed game is not saved", age: 3 * DAY, saved: ["LIVE1"], kept: ["LIVE1"] },
  { name: "an open finished game pushes no other table out", age: 0, saved: ["LIVE1", "LIVE2", "LIVE3"], kept: ["LIVE1", "LIVE2", "LIVE3"] },
  { name: "an open finished game is saved while there is room", age: 0, saved: ["LIVE1"], kept: ["LIVE1", code] },
]) {
  test(`looking at a finished game: ${name}`, async ({ page }) => {
    await page.addInitScript((games) => {
      if (localStorage.getItem("ante_active_games")) return;
      localStorage.setItem("ante_active_game", games[0]);
      localStorage.setItem("ante_active_games", JSON.stringify(games));
    }, saved);
    await openNight(page, { age });
    await expect(page.locator("#active-table-heading")).toBeVisible();
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("ante_active_games")!))).toEqual(kept);
    expect(await page.evaluate(() => localStorage.getItem("ante_active_game"))).toBe("LIVE1");
  });
}

for (const { score, question, text } of [
  { score: "2 of 5", question: "What was hard?", text: "Finding the code" },
  { score: "5 of 5: easy", question: "Anything you’d change?", text: "" },
]) {
  test(`a ${score.slice(0, 1)} saves at once and asks “${question}”`, async ({ page }) => {
    await openNight(page, { as: "Jordan" });
    await page.getByRole("button", { name: "I paid Maya $20" }).click();
    const card = page.getByRole("region", { name: "Feedback" });
    await card.getByRole("button", { name: score }).click();
    const field = card.getByRole("textbox", { name: question });
    await expect(field).toBeVisible();
    expect((await stored(page)).feedback).toHaveLength(1);
    // A wrong tap is changed in place.
    await card.getByRole("button", { name: "4 of 5", exact: true }).click();
    await expect(card.getByRole("button", { name: "4 of 5", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => (await stored(page)).feedback.map((entry: { score: number }) => entry.score)).toEqual([4]);
    await card.getByRole("button", { name: score, exact: true }).click();
    await expect.poll(async () => (await stored(page)).feedback.map((entry: { score: number }) => entry.score)).toEqual([Number(score[0])]);
    if (text) {
      await field.fill(text);
      await card.getByRole("button", { name: "Send" }).click();
    } else {
      await card.getByRole("button", { name: "Skip" }).click();
    }
    await expect(card).toContainText("Thanks, that helps.");
    const { feedback } = await stored(page);
    expect(feedback).toHaveLength(1);
    expect(feedback[0].confusing ?? "").toBe(text);
    await page.reload();
    await expect(page.getByRole("region", { name: "Feedback" })).toHaveCount(0);
  });
}

test("after 48 hours the game opens on its result, with nothing about payments", async ({ page }) => {
  await openNight(page, { as: "Jordan", age: 3 * DAY });
  await expect(title(page)).toHaveText("Down $20");
  await expect(page.getByRole("button", { name: /^I paid/ })).toHaveCount(0);
  await expect(page.getByText(/The game closes/)).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Results" })).toBeVisible();
  await expect(allPayments(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Payments", exact: true })).toHaveCount(0);
});

test("a $5 difference is split to the cent without changing anyone’s count", async ({ page }) => {
  await openNight(page, { status: "settling", chips: { Maya: 31, Sam: 27, Jordan: 27, Riley: 0 } });
  const card = page.getByRole("region", { name: "The count does not add up" });
  await expect(card).toContainText("$5 too much");
  await expect(card).toContainText("Recount the stacks, or split it.");
  await card.getByRole("button", { name: "Split the $5" }).click();
  const sheet = page.getByRole("dialog", { name: "Split the $5" });
  const shares = await sheet.getByRole("listitem").locator("span:last-child").allTextContents();
  const cents = shares.map((share) => Math.round(Number(share.replace(/[^\d.]/g, "")) * 100));
  expect(cents).toHaveLength(3);
  expect(cents.reduce((total, share) => total + share, 0)).toBe(500);
  await sheet.getByRole("button", { name: "Split it" }).click();
  await expect(page.getByRole("button", { name: "See who pays" })).toBeEnabled();
  expect((await stored(page)).cashOuts.map((row: CashOut) => row.amount)).toEqual([31, 27, 27, 0]);
});

test("a forgotten rebuy is added at the count and the typed counts stay", async ({ page }) => {
  await openNight(page, { status: "settling", chips: { Maya: 40, Sam: 30, Jordan: 0, Riley: 30 } });
  const card = page.getByRole("region", { name: "The count does not add up" });
  await expect(card).toContainText("$20 too much");
  await expect(card).toContainText("Did someone forget a rebuy?");
  await card.getByRole("button", { name: "Add a rebuy" }).click();
  await page.getByRole("dialog", { name: "Who forgot a rebuy?" }).getByRole("button", { name: /^Jordan/ }).click();
  await expect(card).toHaveCount(0);
  await expect(page.getByRole("spinbutton", { name: "Cash-out amount for Riley" })).toHaveValue("30");
  await expect(page.getByRole("button", { name: "See who pays" })).toBeEnabled();
  const { buyIns, events } = await stored(page);
  expect(buyIns.filter((entry: BuyIn) => entry.player_id === "2")).toHaveLength(2);
  expect(events.length).toBeGreaterThan(0);
});

test("no rebuy is added while a typed count has not saved", async ({ page }) => {
  await openNight(page, { status: "settling", chips: { Maya: 40, Sam: 30, Jordan: 0, Riley: 30 } });
  await page.getByRole("spinbutton", { name: "Cash-out amount for Riley" }).waitFor();
  // Only the next save fails.
  await page.evaluate(() => {
    const save = Storage.prototype.setItem;
    let failed = false;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key === "ante_store" && !failed) { failed = true; throw new Error("Could not save."); }
      save.call(this, key, value);
    };
  });
  await page.getByRole("spinbutton", { name: "Cash-out amount for Riley" }).fill("10");
  await page.getByRole("region", { name: "The count does not add up" }).getByRole("button", { name: "Add a rebuy" }).click();
  const sheet = page.getByRole("dialog", { name: "Who forgot a rebuy?" });
  await sheet.getByRole("button", { name: /^Jordan/ }).click();
  await expect(sheet).toHaveCount(0);
  expect((await stored(page)).buyIns).toHaveLength(4);
});

test("the host corrects, removes and puts back entries from the count", async ({ page }) => {
  await openNight(page, { status: "settling" });
  const allocation = async () => (await stored(page)).games[0].discrepancy_allocation ?? null;
  const amounts = async () => (await stored(page)).buyIns.filter((entry: BuyIn) => entry.player_id === "2").map((entry: BuyIn) => entry.amount);
  const counts = async () => (await stored(page)).cashOuts.map((row: CashOut) => row.amount);
  // Offered even when the count adds up.
  await page.getByRole("button", { name: "Add a rebuy" }).click();
  await page.getByRole("dialog", { name: "Who forgot a rebuy?" }).getByRole("button", { name: /^Jordan/ }).click();
  await page.getByRole("button", { name: "Split the $20" }).click();
  await page.getByRole("button", { name: "Split it" }).click();
  await expect.poll(allocation).not.toBeNull();

  await page.getByRole("button", { name: /(See|Edit) log/ }).click();
  const log = page.getByRole("dialog", { name: "Game log" });
  await log.getByRole("button", { name: "Edit: Jordan rebought $20" }).click();
  await log.getByRole("spinbutton").fill("10");
  await log.getByRole("button", { name: "Save" }).click();
  await expect.poll(amounts).toEqual([20, 10]);
  expect(await allocation()).toBeNull();

  await log.getByRole("button", { name: "Edit: Jordan rebought $10" }).click();
  await log.getByRole("button", { name: "Remove" }).click();
  await expect.poll(amounts).toEqual([20]);
  await log.getByRole("button", { name: "Put back: Jordan rebought $10" }).click();
  await expect.poll(amounts).toEqual([20, 10]);

  await log.getByRole("button", { name: "Edit: Jordan rebought $10" }).click();
  await log.getByRole("button", { name: "Remove" }).click();
  await log.getByRole("button", { name: "Edit: Jordan bought in for $20" }).click();
  await log.getByRole("button", { name: "Remove" }).click();
  await expect(log.getByRole("alert")).toContainText("Jordan has chips counted");
  expect(await amounts()).toEqual([20]);
  expect(await counts()).toEqual([40, 30, 0, 10]);
});

// The pot is $80.
for (const { when, chips, card } of [
  { when: "too much by a buy-in", chips: { Maya: 40, Sam: 30, Jordan: 0, Riley: 30 }, card: "Add a rebuy" },
  { when: "missing a buy-in", chips: { Maya: 40, Sam: 20, Jordan: 0, Riley: 0 }, card: "Edit log" },
  { when: "off by less", chips: { Maya: 40, Sam: 30, Jordan: 0, Riley: 15 }, card: null },
  { when: "adding up", chips: { Maya: 40, Sam: 30, Jordan: 0, Riley: 10 }, card: null },
]) {
  test(`with the count ${when}, the log and a rebuy are each offered once`, async ({ page }) => {
    await openNight(page, { status: "settling", chips });
    const offers = [
      { name: "Add a rebuy", button: page.getByRole("button", { name: "Add a rebuy" }), opens: "Who forgot a rebuy?" },
      { name: "Edit log", button: page.getByRole("button", { name: /(See|Edit) log/ }), opens: "Game log" },
    ];
    for (const { name, button, opens } of offers) {
      await expect(button).toHaveCount(1);
      await expect(page.getByRole("region", { name: "The count does not add up" }).getByRole("button", { name })).toHaveCount(name === card ? 1 : 0);
      await button.click();
      const sheet = page.getByRole("dialog", { name: opens });
      await expect(sheet).toBeVisible();
      await sheet.getByRole("button", { name: "Close" }).click();
    }
  });
}

test("a player only reads the log during the count", async ({ page }) => {
  await openNight(page, { status: "settling", as: "Sam" });
  await expect(page.getByRole("button", { name: "Add a rebuy" })).toHaveCount(0);
  await page.getByRole("button", { name: /(See|Edit) log/ }).click();
  const log = page.getByRole("dialog", { name: "Game log" });
  await expect(log.getByRole("listitem")).toHaveCount(4);
  await expect(log.getByRole("button", { name: /^(Edit|Put back)/ })).toHaveCount(0);
});

test("when the rest add up, a tap fills in $0 for the last person", async ({ page }) => {
  await openNight(page, { status: "settling", chips: { Maya: 50, Sam: 30, Jordan: 0 } });
  await page.getByRole("spinbutton", { name: "Cash-out amount for Jordan" }).waitFor();
  // Start again without Jordan's count.
  await page.evaluate(() => {
    const store = JSON.parse(localStorage.getItem("ante_store")!);
    store.cashOuts = store.cashOuts.filter((row: { player_id: string }) => row.player_id !== "2");
    store.buyIns[0].amount = 40;
    localStorage.setItem("ante_store", JSON.stringify(store));
  });
  await page.reload();
  await page.getByRole("button", { name: "All $80 counted. Does Jordan have $0?" }).click();
  await expect(page.getByRole("spinbutton", { name: "Cash-out amount for Jordan" })).toHaveValue("0");
  await expect(page.getByRole("button", { name: "See who pays" })).toBeEnabled();
});

test("Undo after Approve puts the request back", async ({ page }) => {
  await openNight(page, { status: "active", asking: ["Sam"] });
  const card = page.getByTestId("request-card");
  const asked = async () => (await stored(page)).buyIns.find((entry: BuyIn) => entry.id === "asked-Sam");
  await card.getByRole("button", { name: /^Approve / }).click();
  await expect(card).toHaveCount(0);
  await expect(page.getByText("$100 in play")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(card).toContainText("Sam wants to rebuy $20");
  await expect(page.getByText("$80 in play")).toBeVisible();
  expect(await asked()).toMatchObject({ verified: false });
  // It is saved at once, so closing the page cannot lose it.
  await card.getByRole("button", { name: /^Approve / }).click();
  await expect.poll(async () => (await asked()).verified, { timeout: 2_000 }).toBe(true);
  await expect(page.getByText("$100 in play")).toBeVisible();
});

test("a double tap answers only one of two requests", async ({ page }) => {
  await openNight(page, { status: "active", asking: ["Sam", "Jordan"] });
  const card = page.getByTestId("request-card");
  const box = (await card.getByRole("button", { name: /^No to / }).boundingBox())!;
  const at = [box.x + box.width / 2, box.y + box.height / 2] as const;
  await page.mouse.click(...at);
  await page.waitForTimeout(130);
  await page.mouse.click(...at);
  await expect(card).toContainText("Jordan wants to rebuy");
  await expect(card.getByRole("button", { name: /^No to / })).toBeEnabled();
});

/** The list keeps a usable height and nothing is pushed off the page or out of its button. */
async function fitsAtDoubleText(page: Page) {
  await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
  await expect(page.locator("html")).toHaveCSS("font-size", "32px");
  expect(await page.evaluate(() => ({
    list: document.querySelector("main > [data-room-scroll]")!.clientHeight >= 70,
    page: document.documentElement.scrollHeight - innerHeight,
    spilled: [...document.querySelectorAll("button")].filter((button) => button.clientHeight && button.scrollHeight > button.clientHeight + 2)
      .map((button) => button.textContent),
  }))).toEqual({ list: true, page: 0, spilled: [] });
}

for (const [width, height] of [[390, 660], [320, 568]] as const) {
  test(`a count mismatch is usable at 200% text on ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openNight(page, { status: "settling", chips: { Maya: 40, Sam: 30, Jordan: 0, Riley: 30 } });
    await expect(page.getByRole("button", { name: "Split the $20" })).toBeVisible();
    await fitsAtDoubleText(page);
  });
}

const nine = { Maya: 20, Sam: 120, Jordan: 0, Riley: 40, Alex: 10, Priya: 0, Devon: 10, Noor: 0, Kai: 0, Lee: 0 };
const pay = (page: Page) => page.getByRole("button", { name: /^I (paid|got) / });

test("a collector keeps the title and the button on screen at 200% text", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 660 });
  await openNight(page, { bank: true, chips: nine });
  await fitsAtDoubleText(page);
  await expect(title(page)).toBeInViewport({ ratio: 1 });
  await expect(pay(page)).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("button", { name: "Mark all" })).toBeInViewport({ ratio: 1 });
});

for (const [width, height] of [[320, 568], [375, 548]] as const) {
  test(`a collector keeps the title and the button whole with Undo showing on ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openNight(page, { bank: true, chips: nine });
    await pay(page).click();
    await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
    // The block the title heads is not cut short.
    expect(await title(page).evaluate((heading) => { const block = heading.closest("main > div")!; return block.scrollHeight - block.clientHeight; })).toBeLessThanOrEqual(1);
    await expect(pay(page)).toBeInViewport({ ratio: 1 });
  });
}

test("the finished game keeps its list at 200% text with Undo showing", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await openNight(page);
  await page.getByRole("button", { name: /^I got / }).click();
  await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
  await fitsAtDoubleText(page);
});

/** The next save lands, but its reply is lost. */
const loseNextReply = (page: Page) => page.evaluate(() => {
  const save = Storage.prototype.setItem;
  let lost = false;
  Storage.prototype.setItem = function (key: string, value: string) {
    save.call(this, key, value);
    if (key === "ante_store" && !lost) { lost = true; throw new Error("No reply."); }
  };
});
const entries = async (page: Page, player: string) =>
  (await stored(page)).buyIns.filter((entry: BuyIn) => entry.player_id === player).length;

test("a rebuy whose reply was lost does not swallow the next one", async ({ page }) => {
  await openNight(page, { status: "active" });
  const add = page.getByRole("button", { name: "Add $20 for Sam" });
  await add.waitFor();
  await loseNextReply(page);
  await add.click();
  await expect(page.getByText("Added $20 for Sam")).toBeVisible();
  await expect(add).toBeEnabled();
  await add.click();
  await expect.poll(() => entries(page, "1")).toBe(3);
});

test("a forgotten rebuy whose reply was lost does not swallow the next one", async ({ page }) => {
  await openNight(page, { status: "settling", chips: { Maya: 40, Sam: 30, Jordan: 0, Riley: 50 } });
  const addTo = async (name: RegExp) => {
    await page.getByRole("region", { name: "The count does not add up" }).getByRole("button", { name: "Add a rebuy" }).click();
    const sheet = page.getByRole("dialog", { name: "Who forgot a rebuy?" });
    await sheet.getByRole("button", { name }).click();
    await expect(sheet).toHaveCount(0);
  };
  await page.getByRole("region", { name: "The count does not add up" }).getByRole("button", { name: "Add a rebuy" }).waitFor();
  await loseNextReply(page);
  await addTo(/^Jordan/);
  await addTo(/^Jordan/);
  expect(await entries(page, "2")).toBe(3);
});

test("the host's wait comes before the review and never after locking", async ({ page }) => {
  await openNight(page, { status: "settling" });
  const working = page.getByText("Working out who pays who");
  const review = page.getByRole("heading", { name: "Who pays who" });
  await page.getByRole("button", { name: "See who pays" }).click();
  await expect(working).toBeVisible();
  await expect(review).toHaveCount(0);
  await page.getByRole("button", { name: "Skip the wait" }).click();
  await expect(review).toBeFocused();
  await page.getByRole("button", { name: "Looks right" }).click();
  await expect(title(page)).toHaveText("You’re getting $20");
  await expect(working).toHaveCount(0);
  await page.reload();
  await expect(title(page)).toHaveText("You’re getting $20");
  await expect(working).toHaveCount(0);
});

test("a player waits once when the result arrives", async ({ page }) => {
  await openNight(page, { as: "Jordan" });
  await expect(title(page)).toHaveText("You owe $20");
  await page.reload();
  await expect(title(page)).toHaveText("You owe $20");
  await expect(page.getByText("Working out who pays who")).toHaveCount(0);
});

test("the host takes a locked result back to fix a count, while nothing is paid", async ({ page }) => {
  await openNight(page, { status: "settling" });
  await page.getByRole("button", { name: "See who pays" }).click();
  await page.getByRole("button", { name: "Looks right" }).click();
  await expect(title(page)).toHaveText("You’re getting $20");

  const fix = page.getByRole("button", { name: "Fix a count" });
  await page.getByRole("button", { name: "I got $20 from Jordan" }).click();
  await expect(page.getByText("To fix a count, unmark the paid payments first.")).toBeVisible();
  await expect(fix).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();

  await fix.click();
  await expect(page.getByRole("heading", { name: "Count chips" })).toBeVisible();
  await page.getByRole("spinbutton", { name: "Cash-out amount for Maya" }).fill("35");
  await page.getByRole("spinbutton", { name: "Cash-out amount for Sam" }).fill("35");
  await page.getByRole("spinbutton", { name: "Cash-out amount for Sam" }).blur();
  await page.getByRole("button", { name: "See who pays" }).click();
  await page.getByRole("button", { name: "Looks right" }).click();
  await expect(title(page)).toHaveText("You’re getting $15");
  const events = (await stored(page)).events.map((event: { event_type: string }) => event.event_type);
  expect(events.filter((type: string) => type === "game_finalized")).toHaveLength(1);
});

test("a paid early cash-out does not stand in the way of fixing a count", async ({ page }) => {
  await openNight(page, { early: "Riley" });
  await expect(title(page)).toBeVisible();
  const paid = () => page.evaluate(() => JSON.parse(localStorage.getItem("ante_settlement_payments_night-end") ?? "[]")
    .filter((row: { key: string; settled: boolean }) => row.key.startsWith("early_exit:") && row.settled).length);
  await mine(page).getByRole("checkbox", { name: /^From Riley/ }).click();
  await expect.poll(paid).toBe(1);
  await page.getByRole("button", { name: "Fix a count" }).click();
  await expect(page.getByRole("heading", { name: "Count chips" })).toBeVisible();
  expect(await paid()).toBe(1);
});

test("a player cannot take a locked result back", async ({ page }) => {
  await openNight(page, { as: "Jordan" });
  await expect(title(page)).toHaveText("You owe $20");
  await expect(page.getByRole("button", { name: "Fix a count" })).toHaveCount(0);
});

test("a finished game opens when the browser cannot write to storage", async ({ page }) => {
  await page.addInitScript(() => {
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key.startsWith("mainpot_worked_out_")) throw new Error("Storage is full.");
      save.call(this, key, value);
    };
  });
  await openNight(page);
  await expect(title(page)).toHaveText("You’re getting $20");
});

const seatOf = (page: Page, name: string) => page.getByRole("list", { name: "Players" }).getByRole("button", { name: new RegExp(`^${name}`) });
test("making someone host asks first", async ({ page }) => {
  await openNight(page, { status: "active" });
  const hosts = async () => (await stored(page)).players.filter((player: Player) => player.is_host).map((player: Player) => player.name);
  await seatOf(page, "Sam").click();
  await page.getByRole("button", { name: "Make host" }).click();
  const ask = page.getByRole("dialog", { name: "Make Sam the host?" });
  await ask.getByRole("button", { name: "Cancel" }).click();
  expect(await hosts()).toEqual(["Maya"]);
  await page.getByRole("button", { name: "Make host" }).click();
  await ask.getByRole("button", { name: "Make Sam host" }).click();
  await expect.poll(hosts).toEqual(["Sam"]);
});

test("a player with a waiting request cannot be cashed out yet", async ({ page }) => {
  await openNight(page, { status: "active", asking: ["Sam"] });
  await seatOf(page, "Sam").click();
  await page.getByRole("button", { name: /^Cash out/ }).click();
  const sheet = page.getByRole("dialog", { name: "Cash out Sam" });
  await expect(sheet).toContainText("Answer Sam’s request first.");
  await expect(sheet.getByRole("button", { name: "Cash out", exact: true })).toBeDisabled();
});

test("a refused request no longer blocks that player’s cash-out", async ({ page }) => {
  await openNight(page, { status: "active", asking: ["Sam"] });
  await page.getByRole("button", { name: /^No to / }).click();
  await seatOf(page, "Sam").click();
  await page.getByRole("button", { name: /^Cash out/ }).click();
  const sheet = page.getByRole("dialog", { name: "Cash out Sam" });
  await expect(sheet.getByRole("button", { name: "Cash out", exact: true })).toBeEnabled();
  await expect(sheet).not.toContainText("request first");
});

test("a cash-out that could not be locked stays on the table to answer", async ({ page }) => {
  await openNight(page, { status: "active" });
  await seatOf(page, "Sam").click();
  await page.getByRole("button", { name: /^Cash out/ }).click();
  const sheet = page.getByRole("dialog", { name: "Cash out Sam" });
  await sheet.getByRole("textbox", { name: "Chips" }).fill("30");
  await page.evaluate(() => {
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (value.includes('"status":"locked"')) throw new Error("Could not save.");
      save.call(this, key, value);
    };
  });
  await sheet.getByRole("button", { name: "Cash out", exact: true }).click();
  await expect(sheet).toHaveCount(0);
  // Said, and sent only once Undo has passed.
  await expect(page.getByText("Sam left with $30")).toBeVisible();
  await expect(page.getByText(/This change was not saved/)).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("region", { name: "Requests" })).toContainText("Sam is leaving with $30");
});

test("an error is shown inside the open sheet", async ({ page }) => {
  await openNight(page, { status: "settling", chips: { Maya: 31, Sam: 27, Jordan: 27, Riley: 0 } });
  await page.getByRole("button", { name: "Split the $5" }).click();
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new Error("Could not save."); }; });
  const sheet = page.getByRole("dialog", { name: "Split the $5" });
  await sheet.getByRole("button", { name: "Split it" }).click();
  await expect(sheet.getByRole("alert")).toContainText("was not saved");
});

test("marking your payment from the keyboard leaves focus on the heading", async ({ page }) => {
  await openNight(page, { as: "Jordan" });
  await page.getByRole("button", { name: "I paid Maya $20" }).press("Enter");
  await expect(title(page)).toHaveText("Down $20");
  await expect(title(page)).toBeFocused();
});

test("skipping the wait works before the payments have loaded", async ({ page }) => {
  // Offline, the payment status never arrives.
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, "onLine", { get: () => false }));
  // Opening the night taps the wait away.
  await openNight(page);
  await expect(title(page)).toHaveText("Your payments");
});

for (const width of [320, 390]) {
  test(`the host’s list stays put while the last payment is marked and undone at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    // The host is even, so their own result shows from the start.
    await openNight(page, { chips: { Maya: 20, Sam: 30, Jordan: 10, Riley: 20 } });
    await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
    await page.getByRole("button", { name: /(See all|Hide)$/ }).press("Enter");
    const boxes = everyone(page).getByRole("checkbox");
    await expect(boxes).toHaveCount(1);
    const order = await boxes.allInnerTexts();
    await boxes.last().press("Space");
    await expect(page.getByText("Paid up", { exact: true })).toBeVisible();
    await expect(boxes.last()).toBeChecked();
    await expect(boxes.last()).toBeFocused();
    await boxes.last().press("Space");
    await expect(boxes.last()).not.toBeChecked();
    await expect(boxes.last()).toBeFocused();
    expect(await boxes.allInnerTexts()).toEqual(order);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });
}

test("every rating choice is within reach at 320px and 200% text", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await openNight(page, { chips: { Maya: 20, Sam: 30, Jordan: 10, Riley: 20 } });
  await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
  const scores = page.getByRole("region", { name: "Feedback" }).getByRole("button");
  await expect(scores).toHaveCount(5);
  await scores.first().focus();
  for (let index = 0; index < 5; index++) {
    if (index) await page.keyboard.press("Tab");
    await expect(scores.nth(index)).toBeFocused();
    const box = (await scores.nth(index).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
  }
});

test("says so when the results cannot be copied", async ({ page }) => {
  await openNight(page, { chips: { Maya: 20, Sam: 30, Jordan: 10, Riley: 20 } });
  await page.evaluate(() => {
    Object.defineProperty(navigator, "share", { value: undefined });
    navigator.clipboard.writeText = async () => { throw new DOMException("Refused", "NotAllowedError"); };
    document.execCommand = () => false;
  });
  await page.getByRole("button", { name: "Share results" }).click();
  await expect(page.getByText("Couldn't share the results.")).toBeVisible();
});

test("shares the results with a picture drawn before the tap, where the phone takes files", async ({ page }) => {
  // Android and Linux have no Arial, which the app font's stand-in face asks for.
  await page.route("**/*.css", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace(/local\(["']?Arial["']?\)/g, "local(NotInstalled)") });
  });
  await page.addInitScript(() => {
    const toBlob = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (done, ...rest) {
      toBlob.call(this, (blob) => { done(blob); document.documentElement.dataset.drawn = "yes"; }, ...rest);
    };
    Object.defineProperty(navigator, "canShare", { value: () => true });
    Object.defineProperty(navigator, "share", { value: async ({ files }: ShareData) => {
      const file = files?.[0];
      document.documentElement.dataset.shared = file ? await new Promise<string>((done) => {
        const reader = new FileReader();
        reader.onload = () => done(String(reader.result));
        reader.readAsDataURL(file);
      }) : "text only";
    } });
  });
  const chips = Object.fromEntries(Array.from({ length: 14 }, (_, index) => [index % 3 ? `Player ${index + 1}` : `Bartholomew Maximilian Featherstonehaugh ${index + 1}`, index ? 20 : 40]));
  chips["Player 2"] = 0;
  await openNight(page, { as: "Player 3", chips });
  // The picture is being drawn from the moment the results show.
  await expect(page.locator("html")).toHaveAttribute("data-drawn", "yes");
  await page.getByRole("button", { name: "Share results" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-shared", /^data:image\/png;base64,.{20000,}/);
});

for (const status of ["active", "settling"] as const) {
  test(`with 14 players only the list scrolls while the game is ${status}`, async ({ page }) => {
    const chips = Object.fromEntries(Array.from({ length: 14 }, (_, index) => [`Player ${index + 1}`, 20]));
    await openNight(page, { as: "Player 1", status, chips });
    const bottom = page.getByRole("button", { name: status === "active" ? "End game" : "See who pays" });
    const heading = title(page);
    const before = [await heading.boundingBox(), await bottom.boundingBox()];
    await expect(bottom).toBeInViewport();
    const list = page.locator("[data-room-scroll]");
    await list.evaluate((element) => element.scrollTo(0, element.scrollHeight));
    expect(await list.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    await expect(page.getByRole("listitem").filter({ hasText: "Player 14" }).first()).toBeInViewport();
    expect([await heading.boundingBox(), await bottom.boundingBox()]).toEqual(before);
    expect(await page.evaluate(() => [window.scrollY, document.documentElement.scrollHeight - innerHeight])).toEqual([0, 0]);
  });
}

test("a screen that ticked a payment sees it unticked elsewhere", async ({ page, context }) => {
  await openNight(page);
  await page.getByRole("button", { name: /(See all|Hide)$/ }).click();
  const box = (screen: Page) => everyone(screen).getByRole("checkbox", { name: /^Riley to Sam/ });
  await box(page).click();
  await expect(box(page)).toBeChecked();

  const other = await context.newPage();
  await other.goto(`/game/${code}`);
  await other.getByRole("button", { name: /(See all|Hide)$/ }).click();
  await box(other).click();
  await expect(box(other)).not.toBeChecked();
  await expect(box(page)).not.toBeChecked();
});

test("a count that does not add up is never called all counted", async ({ page }) => {
  await openNight(page, { status: "settling", as: "Sam", chips: { Maya: 40, Sam: 20, Jordan: 0, Riley: 0 } });
  await expect(page.getByText("$20 missing")).toBeVisible();
  await expect(page.getByText(/^All \$\d+ counted/)).toHaveCount(0);
});
