import { writeFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { MAX_CURRENCY_AMOUNT } from "../../lib/currency-input";
import type { GameSnapshot } from "../../lib/types";
import { chooseWhoSplits } from "./room-helpers";

const gameId = "settlement-fixture";
const hostSession = "settlement-fixture-host";
const tableName = "Private Settlement Table";
const hostName = "Aleksandra Wiśniewska-Kowalczyk";
const amount = MAX_CURRENCY_AMOUNT;
const maxAmount = "$99,999,999.99";
const total = "$599,999,999.94";

type SharedCard = { dataUrl: string; caption: string };

function stressGame(): GameSnapshot {
  const created = "2026-09-12T00:00:00Z";
  const players = Array.from({ length: 12 }, (_, index) => ({
    id: `seat-${index + 1}`,
    game_id: gameId,
    session_id: index === 0 ? hostSession : null,
    user_id: null,
    name: index === 0 ? hostName : `Player ${index + 1} OberhauserWettsten`,
    is_host: index === 0,
    joined_at: created,
    left_at: null,
  }));
  return {
    game: {
      id: gameId, code: "SET234", name: tableName, host_user_id: null,
      host_session_id: hostSession, host_name: hostName, buy_in_amount: amount,
      status: "settling", host_is_anonymous: false, expires_at: null, created_at: created, ended_at: null,
    },
    players,
    buyIns: players.slice(0, 6).map((player) => ({
      id: `buy-in-${player.id}`, game_id: gameId, player_id: player.id, amount, type: "buy_in",
      fronted_by_player_id: null, verified: true, created_at: created,
    })),
    cashOuts: players.map((player, index) => ({
      id: `cash-out-${player.id}`, game_id: gameId, player_id: player.id,
      amount: index < 6 ? 0 : amount, created_at: created,
    })),
    earlyCashOuts: [],
    events: [],
  };
}

async function seed(page: Page, fixture = stressGame(), sessionId = fixture.game.host_session_id) {
  // Locked just now, so the game is still open for payment.
  if (fixture.game.status === "ended") fixture.game.ended_at ??= new Date().toISOString();
  await page.addInitScript(({ fixture: { game, ...snapshot }, sessionId }) => {
    if (localStorage.getItem("ante_store")) return;
    localStorage.setItem("ante_session_id", sessionId);
    localStorage.setItem("ante_store", JSON.stringify({ ...snapshot, games: [game], feedback: [] }));
  }, { fixture, sessionId });
  await page.goto("/game/SET234");
  await expect(page.locator("#active-table-heading")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

const yours = (page: Page) => page.getByRole("list", { name: "Your payments" });

async function noHorizontalScroll(page: Page) {
  expect(await page.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )).toBeLessThanOrEqual(1);
}

async function lockSettlement(page: Page) {
  const lock = page.getByRole("button", { name: "Looks right", exact: true });
  await lock.click();
  await expect(page.getByRole("region", { name: "All payments" })).toBeVisible();
}

test.describe("exact discrepancy at 320px", () => {
  test.use({ viewport: { width: 320, height: 568 }, reducedMotion: "reduce" });

  test("keeps a full-cent difference and its exact adjustment fields readable", async ({ page }, info) => {
    const fixture = stressGame();
    fixture.cashOuts = fixture.cashOuts.slice(0, 6);
    await seed(page, fixture);
    const enlarged = await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
    await expect(page.locator("html")).toHaveCSS("font-size", "32px");
    const remaining = page.getByRole("button", { name: `$0 of ${total} counted, 6 players are left` });
    await expect(remaining).toBeVisible();
    await expect(page.getByRole("button", { name: "See who pays" })).toBeDisabled();
    await page.screenshot({ path: info.outputPath("partial-discrepancy-200.png"), animations: "disabled", scale: "css" });

    const cashOuts = page.getByRole("list", { name: "Cash-outs", exact: true });
    for (const field of (await cashOuts.getByRole("spinbutton").all()).slice(6)) {
      await field.fill("0");
      await field.blur();
    }
    const gap = page.getByText(`${total} missing`, { exact: true });
    await expect(gap).toBeVisible();
    const gapBox = (await gap.boundingBox())!;
    expect(gapBox.x).toBeGreaterThanOrEqual(0);
    expect(gapBox.x + gapBox.width).toBeLessThanOrEqual(320);
    await chooseWhoSplits(page);
    await page.getByRole("radio", { name: /I’ll type the amounts/ }).check();
    const fields = page.getByRole("spinbutton", { name: /^Exact discrepancy adjustment/ });
    await expect(fields).toHaveCount(6);
    const submit = page.getByRole("button", { name: "Check who pays" });
    await fields.first().fill("100000000");
    await expect(submit).toBeDisabled();
    await expect(page.getByText(/Use at most two decimal places and stay within/)).toBeVisible();
    for (const field of await fields.all()) await field.fill("99999999.99");
    await fields.nth(4).focus();
    await page.keyboard.press("Tab");
    const last = fields.last();
    await expect(last).toBeFocused();
    await last.fill("");
    await last.pressSequentially("99999999.98");
    await expect(submit).toBeDisabled();
    await expect(page.getByText(`Assigned $599,999,999.93 of ${total}.`)).toBeVisible();
    await last.fill("99999999.99");
    const assigned = page.getByText(`Assigned ${total} of ${total}.`);
    await expect(assigned).toBeVisible();
    await expect(submit).toBeEnabled();
    await page.evaluate(() => document.fonts.ready);
    await expect(last).toHaveCSS("font-size", "30px");
    const fieldWidth = await last.evaluate((field: HTMLInputElement) => {
      const style = getComputedStyle(field);
      const canvas = document.createElement("canvas").getContext("2d")!;
      canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const content = field.getBoundingClientRect().width
        - parseFloat(style.paddingInlineStart) - parseFloat(style.paddingInlineEnd)
        - parseFloat(style.borderInlineStartWidth) - parseFloat(style.borderInlineEndWidth);
      return { content, digits: canvas.measureText(field.value).width };
    });
    expect(fieldWidth.content, `Width for the full value: ${JSON.stringify(fieldWidth)}`).toBeGreaterThanOrEqual(fieldWidth.digits);
    for (const amount of [
      ...await assigned.locator("span").all(),
      page.getByText(`Up to ${maxAmount}`, { exact: true }).last().locator("span"),
    ]) {
      expect(await amount.evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return new Set([...range.getClientRects()].filter((rect) => rect.width > 0).map((rect) => rect.top)).size;
      })).toBe(1);
    }
    await noHorizontalScroll(page);
    await expect(page.getByText(`Entered ${maxAmount}`, { exact: true })).toHaveCount(0);
    await last.blur();
    await last.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath("exact-adjustments-200.png"), animations: "disabled", scale: "css" });
    const extreme = await page.addStyleTag({ content: "html { font-size: 300% !important; }" });
    const overflow = page.getByText(`Entered ${maxAmount}`, { exact: true }).last();
    await expect(overflow).toBeVisible();
    expect(await overflow.locator("span").evaluate((element) => {
      const centsGroup = element.lastChild!;
      const range = document.createRange();
      range.selectNodeContents(centsGroup);
      return range.getClientRects().length;
    })).toBe(1);
    await expect(last).toHaveValue("99999999.99");
    await last.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath("exact-adjustments-overflow.png"), animations: "disabled", scale: "css" });
    await extreme.evaluate((element) => element.parentNode?.removeChild(element));
    await expect(overflow).toHaveCount(0);
    await submit.press("Enter");
    const review = page.getByRole("heading", { name: "Who pays who" });
    await expect(review).toBeFocused();
    await expect(page.getByText(`${total} count difference split:`)).toBeVisible();
    await enlarged.evaluate((element) => element.parentNode?.removeChild(element));
  });
});

for (const width of [320, 390, 1440]) {
  test(`chooses and resets a one-cent exact adjustment at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    const fixture = earlyReviewGame([30, 15, 14.99], 0);
    await seed(page, fixture);
    if (width === 320) await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
    await chooseWhoSplits(page);
    const proportional = page.getByRole("radio", { name: /^Everyone who lost/ });
    const label = page.getByText("Everyone who lost", { exact: true });
    const fragmented = await label.evaluate((element) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      const word = "Everyone";
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const start = node.textContent!.indexOf(word);
        if (start < 0) continue;
        const range = document.createRange();
        range.setStart(node, start);
        range.setEnd(node, start + word.length);
        return range.getClientRects().length;
      }
      return 0;
    });
    await label.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath("adjustment-method.png"), animations: "disabled", scale: "css" });
    expect(fragmented).toBe(1);
    await label.click();
    await expect(proportional).toBeChecked();
    await proportional.press("ArrowRight");
    await expect(page.getByRole("radio", { name: /^Just some of them/ })).toBeChecked();
    await page.getByText("I’ll type the amounts", { exact: true }).click();
    const fields = page.getByRole("spinbutton", { name: /^Exact discrepancy adjustment/ });
    const submit = page.getByRole("button", { name: "Check who pays" });
    await expect(submit).toBeDisabled();
    await fields.first().fill("0.02");
    await expect(page.getByText("Assigned $0.02 of $0.01.")).toBeVisible();
    await expect(submit).toBeDisabled();
    await fields.first().fill("0.01");
    await expect(submit).toBeEnabled();
    await fields.first().scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath("one-cent-exact.png"), animations: "disabled", scale: "css" });
    await submit.press("Enter");
    await expect(page.getByText("$0.01 count difference split:")).toBeVisible();
    await page.getByRole("button", { name: "Fix a count" }).press("Enter");
    const cashOut = page.getByRole("spinbutton", { name: "Cash-out amount for Player 3 OberhauserWettsten" });
    await cashOut.fill("15");
    await cashOut.blur();
    await page.getByRole("button", { name: "See who pays", exact: true }).press("Enter");
    await expect(page.getByRole("heading", { name: "Who pays who" })).toBeVisible();
    await expect(page.getByText("count difference split:")).toHaveCount(0);
    await noHorizontalScroll(page);
  });
}

function earlyReviewGame(stacks: number[], earlyCount: number): GameSnapshot {
  const fixture = stressGame();
  fixture.game.buy_in_amount = 20;
  fixture.players = fixture.players.slice(0, stacks.length).map((player, index) => ({
    ...player,
    left_at: index > 0 && index <= earlyCount ? player.joined_at : null,
  }));
  fixture.buyIns = fixture.buyIns.slice(0, stacks.length).map((buyIn) => ({ ...buyIn, amount: 20 }));
  fixture.cashOuts = fixture.cashOuts.slice(0, stacks.length).map((cashOut, index) => ({
    ...cashOut,
    amount: stacks[index],
  }));
  fixture.earlyCashOuts = fixture.players.slice(1, earlyCount + 1).map((player, index) => ({
    id: `exit-${player.id}`,
    game_id: gameId,
    player_id: player.id,
    bank_player_id: fixture.players[0].id,
    cash_out_amount: stacks[index + 1],
    verified_buy_in_amount: 20,
    funding_adjustment: 0,
    net_amount: stacks[index + 1] - 20,
    status: "locked",
    requested_at: player.joined_at,
    locked_at: player.left_at,
    cancelled_at: null,
    updated_at: player.joined_at,
  }));
  return fixture;
}

test.describe("early payment review", () => {
  const settledEarly = (page: Page) => page.getByText(/^Settled when they left early:/);
  const finals = (page: Page) => page.getByRole("list", { name: "Payments", exact: true }).getByRole("listitem");
  const noFinal = "Nobody owes anything.";
  const paymentKey = `ante_settlement_payments_${gameId}`;

  for (const [stacks, amount, direction] of [
    [[35, 5], "$15.00", `pays ${hostName}`],
    [[10, 30], "$10.00", "pays Player 2 OberhauserWettsten"],
  ] as const) {
    test(`keeps the unpaid ${amount} in review, payments and the shared record`, async ({ page }, info) => {
      await page.addInitScript(() => {
        Object.defineProperty(navigator, "share", { value: undefined });
        Object.defineProperty(navigator, "clipboard", {
          value: { writeText: (text: string) => Promise.resolve(sessionStorage.setItem("copied-payment-record", text)) },
        });
      });
      await seed(page, earlyReviewGame([...stacks], 1));
      await page.getByRole("button", { name: "See who pays" }).press("Enter");
      await expect(settledEarly(page)).toContainText(`${direction} ${amount.replace(".00", "")}.`);
      await expect(page.getByText(noFinal)).toBeVisible();
      await expect(page.getByRole("checkbox")).toHaveCount(0);
      await page.screenshot({ path: info.outputPath("early-review.png"), fullPage: true });

      await lockSettlement(page);
      const button = page.getByRole("button", { name: /^I (paid|got) / });
      await expect(button).toContainText(amount.replace(".00", ""));
      await expect(yours(page)).toHaveCount(0);
      await expect(page.getByText("0 of 1 payment done")).toBeVisible();
      await button.press("Enter");
      await expect(page.getByRole("button", { name: "Payments", exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Share results" }).press("Enter");
      await expect.poll(() => page.evaluate(() => sessionStorage.getItem("copied-payment-record")))
        .toContain(`${direction} ${amount} · Marked sent`);
      await page.screenshot({ path: info.outputPath("finished.png"), fullPage: true });
      await page.getByRole("button", { name: "Undo" }).press("Space");
      await expect(button).toBeVisible();
      await expect(page.getByText("0 of 1 payment done")).toBeVisible();
    });
  }

  test("preserves multiple early transfers and cents when switching final payment methods", async ({ page }) => {
    await seed(page, earlyReviewGame([29.75, 4.75, 25.5, 20, 12.87, 27.13], 3));
    await page.evaluate((key) => {
      localStorage.setItem(key, JSON.stringify([{ key: "early_exit:seat-1:seat-3:5.50", settled: true }]));
    }, paymentKey);
    await page.getByRole("button", { name: "See who pays" }).click();

    await expect(settledEarly(page)).toHaveText(/Player 2 .* pays Aleksandra .*\$15\.25, Aleksandra .* pays Player 3 .*\$5\.50\./);
    await expect(finals(page)).toHaveText([/Player 5 .*pays Player 6 .*\$7\.13/]);

    await page.getByRole("button", { name: /^All through / }).click();
    await expect(finals(page)).toHaveText([/Player 5 .*pays Aleksandra .*\$7\.13/, /Aleksandra .*pays Player 6 .*\$7\.13/]);
    await lockSettlement(page);
    await expect(page.getByText("1 of 4 payments done")).toBeVisible();
    // All four involve the host, so they are the list at the top and there is nothing else to open.
    await expect(page.getByRole("button", { name: /(See all|Hide)$/ })).toHaveCount(0);
    const rows = page.getByRole("list", { name: "Your payments" }).getByRole("checkbox");
    await expect(rows).toHaveText([
      /From Player 2 OberhauserWettsten.*\$15\.25/,
      /Pay Player 3 OberhauserWettsten.*\$5\.50/,
      /From Player 5 OberhauserWettsten.*\$7\.13/,
      /Pay Player 6 OberhauserWettsten.*\$7\.13/,
    ]);
    await expect(rows.nth(1)).toBeChecked();
    await expect(rows.nth(0)).not.toBeChecked();
  });

  for (const status of ["paid", "zero", "unavailable", "missing details"] as const) {
    test(`shows the ${status} early-payment state without inventing new payments`, async ({ page }) => {
      const fixture = earlyReviewGame(status === "zero" || status === "missing details" ? [20, 20] : [35, 5], 1);
      if (status === "missing details") fixture.earlyCashOuts[0].net_amount = null;
      await seed(page, fixture);
      await page.evaluate(({ key, status }) => {
        if (status === "paid") localStorage.setItem(key, JSON.stringify([{ key: "early_exit:seat-2:seat-1:15.00", settled: true }]));
        if (status === "unavailable") localStorage.setItem(key, "unreadable");
      }, { key: paymentKey, status });

      await page.getByRole("button", { name: "See who pays" }).click();
      await expect(page.getByText(noFinal)).toBeVisible();
      if (status === "zero") {
        await expect(settledEarly(page)).toHaveCount(0);
      } else if (status === "missing details") {
        await expect(page.getByText("Some locked early cash-out payment details are unavailable.")).toBeVisible();
        await lockSettlement(page);
        const all = page.getByRole("region", { name: "All payments" });
        await expect(all).toContainText("Some locked early cash-out payment details are unavailable.");
        await expect(yours(page).getByRole("checkbox")).toHaveCount(0);
        await expect(page.getByText(/this player is even/i)).toHaveCount(0);
        await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
      } else {
        await expect(settledEarly(page)).toContainText("$15.");
        await page.getByRole("button", { name: "Looks right", exact: true }).click();
        if (status === "paid") {
          await expect(page.getByRole("button", { name: "Payments", exact: true })).toBeVisible();
        } else {
          await expect(page.getByRole("button", { name: "Retry payment status" })).toBeVisible();
          await page.evaluate((key) => localStorage.removeItem(key), paymentKey);
          await page.getByRole("button", { name: "Retry payment status" }).click();
          await expect(page.getByText("0 of 1 payment done")).toBeVisible();
        }
      }
    });
  }
});

test("keeps equal-cent early and final payments independent for a host and a guest", async ({ browser }) => {
  for (const guest of [false, true]) {
    const page = await browser.newPage();
    try {
      const fixture = earlyReviewGame([28.5, 15.75, 15.75, 20], 1);
      fixture.game.status = "ended";
      fixture.players[1].name = "Jordan";
      fixture.players[2].name = "Taylor";
      if (guest) fixture.players[2].session_id = "settlement-fixture-guest";
      await seed(page, fixture, guest ? "settlement-fixture-guest" : hostSession);
      await expect(yours(page).getByRole("checkbox", { name: /Jordan/ })).toHaveCount(guest ? 0 : 1);
      // The guest's one payment is the button; the host's two are rows.
      const final = guest ? page.getByRole("button", { name: /^I paid / }) : yours(page).getByRole("checkbox", { name: /^From Taylor/ });
      await final.press("Space");
      if (!guest) await expect(final).toBeChecked();
      await expect(page.getByText("1 of 2 payments done")).toBeVisible();
      await page.reload();
      // The guest has nothing else to pay, so a reload opens their result.
      if (!guest) {
        await expect(yours(page).getByRole("checkbox", { name: /Jordan/ })).not.toBeChecked();
        await final.press("Space");
        await expect(final).not.toBeChecked();
        await expect(page.getByText("0 of 2 payments done")).toBeVisible();
      } else {
        await expect(page.getByText("1 of 2 payments done")).toBeVisible();
      }
    } finally {
      await page.close();
    }
  }
});

for (const path of ["correct", "agree"] as const) {
  test(`shows only applied discrepancies in the pre-lock review after choosing to ${path}`, async ({ page }, info) => {
    if (path === "correct") await page.setViewportSize({ width: 390, height: 844 });
    const fixture = earlyReviewGame([35, 15, 9], 1);
    fixture.players[1].name = "Taylor";
    fixture.players[2].name = "Jordan";
    fixture.cashOuts.pop();
    await seed(page, fixture);
    await expect(page.getByRole("button", { name: "See who pays", exact: true })).toBeDisabled();
    const jordan = page.getByRole("spinbutton", { name: "Cash-out amount for Jordan" });
    await jordan.fill("9");
    await jordan.blur();
    await chooseWhoSplits(page);
    const back = page.getByRole("button", { name: "Back", exact: true });
    await expect(back).toBeInViewport();
    const adjustment = { name: "Jordan: -$11.00 before, +$1.00 adjustment, -$10.00 final" };
    await expect(page.getByRole("listitem", adjustment)).toBeVisible();
    await page.screenshot({ path: info.outputPath("allocation.png"), scale: "css", fullPage: true });

    if (path === "correct") {
      await back.press("Enter");
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem("ante_store")!).games[0].discrepancy_allocation)).toBeFalsy();
      await jordan.fill("10");
      await jordan.blur();
      await expect(page.getByText(/^All \$[\d,.]+ counted\.$/)).toBeVisible();
      await page.getByRole("button", { name: "See who pays", exact: true }).press("Enter");
    } else {
      await page.getByRole("button", { name: "Check who pays" }).press("Enter");
    }
    await expect(page.getByRole("list", { name: "Payments", exact: true })).toContainText("$10");
    await expect(page.getByText(/^Settled when they left early:/)).toContainText("$5.");
    const split = page.getByText("$1 count difference split: Jordan +$1.");
    await expect(split).toHaveCount(path === "agree" ? 1 : 0);
    await expect(page.getByRole("button", { name: "Looks right", exact: true })).toBeEnabled();
    await expect(page.getByTestId("payment-ledger")).toHaveCount(0);
    await page.screenshot({ path: info.outputPath("pre-lock-review.png"), animations: "disabled", scale: "css", fullPage: true });
  });
}

test("shows no payment counts until they can be read, then offers a retry", async ({ page }) => {
  const fixture = earlyReviewGame([20, 30, 10], 0);
  fixture.game.status = "ended";
  fixture.game.settlement_mode = "bank";
  fixture.game.settlement_bank_player_id = "seat-2";
  await page.addInitScript((id) => {
    if (!sessionStorage.getItem("broke-once")) {
      sessionStorage.setItem("broke-once", "1");
      localStorage.setItem(`ante_settlement_payments_${id}`, "unreadable");
    }
  }, gameId);
  await seed(page, fixture);
  await expect(page.getByRole("button", { name: "Retry payment status" })).toBeVisible();
  await expect(page.getByText(/payments? done/)).toHaveCount(0);
  for (const box of await yours(page).getByRole("checkbox").all()) await expect(box).toBeDisabled();
  await page.evaluate((id) => localStorage.removeItem(`ante_settlement_payments_${id}`), gameId);
  await page.getByRole("button", { name: "Retry payment status" }).click();
  await expect(page.getByText("0 of 1 payment done")).toBeVisible();
});

test("uses the bank player's two real payments even when their game net is zero", async ({ page }) => {
  const fixture = earlyReviewGame([20, 20, 29.75, 10.25], 0);
  fixture.game.status = "ended";
  fixture.game.settlement_mode = "bank";
  fixture.game.settlement_bank_player_id = "seat-2";
  fixture.players[1].session_id = "bank-player";
  fixture.players[2].name = "Morgan";
  fixture.players[3].name = "Casey";
  await seed(page, fixture, "bank-player");
  await expect(page.locator("#active-table-heading")).toHaveText("You owe $9.75");
  await expect(page.getByText("You’re also getting $9.75.")).toBeVisible();
  await expect(yours(page).getByRole("checkbox")).toHaveText([/Morgan.*\$9\.75/, /Casey.*\$9\.75/]);
});

test("wraps a long personal name by words and keeps its row a full-size target", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const fixture = earlyReviewGame([0, 35, 25], 0);
  fixture.game.status = "ended";
  const name = "Morgan Alexandra Fernández del Castillo";
  fixture.players[1].name = name;
  await seed(page, fixture);
  await expect(page.locator("#active-table-heading")).toHaveText("You owe $20");
  const row = yours(page).getByRole("checkbox", { name: new RegExp(name) });
  const linesPerWord = await row.locator("bdi").evaluate((element) => {
    const text = element.firstChild!;
    const full = element.textContent!;
    return [...full.matchAll(/\S+/g)].map((match) => {
      const range = document.createRange();
      range.setStart(text, match.index);
      range.setEnd(text, match.index + match[0].length);
      return range.getClientRects().length;
    });
  });
  expect(linesPerWord.every((lines) => lines === 1)).toBe(true);
  expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await noHorizontalScroll(page);
});
