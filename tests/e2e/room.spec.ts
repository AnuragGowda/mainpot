import { expect, test, type Page } from "@playwright/test";
import type { BuyIn, EarlyCashOut, Game, GameEvent, Player } from "../../lib/types";
import { POST_GAME_ENTRY_KEY } from "../../lib/push-client";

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
} = {}) {
  const game: Game = {
    id: gameId, code, name: "MidsummerChampionshipInvitationalXXVIII", host_name: host,
    host_session_id: "host-session", host_user_id: null, host_is_anonymous: false,
    buy_in_amount: guestOpening ? 99_999_999.99 : 20, status: "active", created_at: timestamp,
    expires_at: null, ended_at: null, settlement_mode: "min",
  };
  const players: Player[] = [host, player, lender].map((name, index) => ({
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

test("on-device details hand off to the host Add player sheet and restore focus", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openRoom(page, { early: false });
  const inviteButton = page.getByRole("button", { name: "On this device" });
  const invite = page.getByRole("dialog", { name: "This table stays in this browser" });
  const sheet = page.getByRole("dialog", { name: "Add a player" });
  const table = page.getByRole("region", { name: "At the table" });
  const addTrigger = table.getByRole("button", { name: "Add player" });

  await inviteButton.press("Enter");
  await expect(invite.getByRole("button", { name: "Close table details" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(inviteButton).toBeFocused();

  await inviteButton.press("Enter");
  await invite.getByRole("button", { name: "Add player" }).press("Enter");
  await expect(invite).toHaveCount(0);
  await expect(sheet.getByRole("textbox", { name: "Player name" })).toBeFocused();
  await sheet.getByRole("textbox", { name: "Player name" }).fill("Discarded seat");
  await sheet.getByRole("button", { name: "Cancel" }).press("Enter");
  await expect(sheet).toHaveCount(0);
  await expect(addTrigger).toBeFocused();
  await expect(table.getByText("Discarded seat", { exact: true })).toHaveCount(0);

  await inviteButton.click();
  await invite.getByRole("button", { name: "Add player" }).click();
  const name = sheet.getByRole("textbox", { name: "Player name" });
  await expect(name).toBeFocused();
  await expect(name).toBeEmpty();
  await name.fill("Jordan");
  await sheet.getByLabel("Opening buy-in").fill("0");
  await sheet.getByRole("button", { name: "Add player" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(addTrigger).toBeFocused();
  await expect(table.getByRole("listitem").filter({ hasText: "Jordan" })).toContainText("0 entries · Host-managed");
});

test("on-device details offer no host actions to a guest", async ({ page }) => {
  await openRoom(page, { guest: true, early: false });
  await page.getByRole("button", { name: "On this device" }).click();
  const invite = page.getByRole("dialog", { name: "This table stays in this browser" });
  await expect(invite).toContainText("Player seats and the ledger are saved here.");
  await expect(invite.getByRole("button", { name: "Add player" })).toHaveCount(0);
  await expect(invite.getByRole("button", { name: "Share invite" })).toHaveCount(0);
});

test("guest requests stay outside the pot until approved and can be declined", async ({ page }) => {
  await openRoom(page, { guest: true, guestOpening: false, early: false, events: [gameCreated] });
  const activity = page.getByRole("region", { name: "Activity" });
  const pot = page.getByText("Pot", { exact: true }).locator("..");
  const toast = page.locator(".app-toast");
  const become = async (sessionId: string) => {
    await page.evaluate(id => localStorage.setItem("ante_session_id", id), sessionId);
    await page.reload();
  };

  await page.getByRole("button", { name: "Request buy-in · $20.00" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Request buy-in", exact: true }).click();
  await expect(toast).toContainText("Buy-in requested. Waiting for the host.");
  await expect(activity.getByRole("listitem").filter({ hasText: `${player} requested a buy-in` })).toContainText("$20.00");
  await expect(pot).toContainText("$40.00");
  await expect(pot).toContainText("+$20.00 pending");

  await become("host-session");
  const queue = page.getByRole("region", { name: "Needs approval" });
  await queue.getByRole("button", { name: "Approve", exact: true }).press("Enter");
  await expect(toast).toContainText("Buy-in approved");
  await expect(activity.getByRole("listitem").filter({ hasText: `${host} approved ${player}’s buy-in` })).toContainText("$20.00");
  await expect(pot).toHaveText("Pot$60.00");
  await expect(page.locator("#active-table-heading")).toBeFocused();

  await become("guest-1");
  await expect(activity.getByRole("listitem").filter({ hasText: `${player} requested a buy-in` })).toContainText("$20.00");
  const rebuy = page.getByRole("dialog", { name: "Request a rebuy" });
  const requestRebuy = async () => {
    await page.getByRole("button", { name: "Request a rebuy" }).click();
    await rebuy.getByRole("spinbutton", { name: "Rebuy amount" }).fill("15");
    await rebuy.getByRole("button", { name: "Request rebuy" }).click();
  };
  await requestRebuy();
  await expect(toast).toContainText("Rebuy requested. Waiting for the host.");
  await expect(activity.getByRole("listitem").filter({ hasText: `${player} requested a rebuy` })).toContainText("$15.00");
  await expect(pot).toContainText("$60.00");
  await expect(pot).toContainText("+$15.00 pending");
  await requestRebuy();
  await expect(pot).toContainText("+$30.00 pending");

  await become("host-session");
  await queue.getByRole("button", { name: "Approve", exact: true }).first().press("Enter");
  await expect(queue.getByRole("button", { name: "Approve", exact: true })).toHaveCount(1);
  await queue.getByRole("button", { name: /^Decline / }).click();
  await page.getByRole("alertdialog", { name: "Decline this request?" }).getByRole("button", { name: "Decline request" }).click();
  await expect(toast).toContainText("Rebuy request declined");
  await expect(activity.getByRole("listitem").filter({ hasText: `${host} declined ${player}’s rebuy request` })).toContainText("$15.00");
  await expect(pot).toHaveText("Pot$75.00");

  await become("guest-1");
  await expect(activity.getByRole("listitem").filter({ has: page.getByText(`${player} requested a rebuy`, { exact: true }) }).filter({ hasText: "$15.00" })).toHaveCount(1);
  await expect(activity.getByRole("listitem").filter({ has: page.getByText(`${player} rebought`, { exact: true }) }).filter({ hasText: "$15.00" })).toHaveCount(1);
  await expect(activity.getByRole("listitem").filter({ hasText: `${host} approved ${player}’s rebuy` })).toContainText("$15.00");
  await expect(activity.getByRole("listitem").filter({ hasText: `${host} removed ${player}’s rebuy` })).toContainText("$15.00");
  await expect(activity.getByRole("listitem").filter({ hasText: `${host} approved ${player}’s buy-in` })).toContainText("$20.00");
});

test("historical request wording follows exact approvals and the host at submission", async ({ page }) => {
  function ledgerEvent(
    id: string, type: GameEvent["event_type"], actor: string | null, subject: string,
    minute: number, buyInId?: string,
  ): GameEvent {
    return {
      id, event_type: type, game_id: gameId, actor_player_id: actor, subject_player_id: subject, amount: 15,
      metadata: {
        player_name: subject === "0" ? host : player, buy_in_id: buyInId, buy_in_type: "rebuy",
        previous_amount: 10, verified_by_correction: type === "buy_in_updated",
      },
      created_at: new Date(Date.parse(timestamp) + minute * 60_000).toISOString(),
    };
  }
  await openRoom(page, { early: false, events: [
    gameCreated,
    ledgerEvent("host-added", "buy_in_added", "0", "0", 1, "host"),
    ledgerEvent("managed-added", "buy_in_added", "0", "1", 2, "managed"),
    ledgerEvent("guest-added", "buy_in_added", "1", "1", 3, "request"),
    ledgerEvent("older-added", "buy_in_added", "1", "1", 4),
    ledgerEvent("guest-corrected", "buy_in_updated", "0", "1", 5, "request"),
    ledgerEvent("transfer", "host_transferred", "0", "1", 6),
    ledgerEvent("host-corrected", "buy_in_updated", "1", "0", 7, "host"),
    ledgerEvent("managed-corrected", "buy_in_updated", "1", "1", 8, "managed"),
    ledgerEvent("guest-removed", "buy_in_removed", "1", "1", 9, "request"),
    ledgerEvent("new-host-added", "buy_in_added", "1", "1", 10, "new-host"),
    ledgerEvent("transfer-back", "host_transferred", "1", "0", 11),
    ledgerEvent("new-host-corrected", "buy_in_updated", "0", "1", 12, "new-host"),
  ] });

  const activity = page.getByRole("region", { name: "Activity" });
  await expect(activity.getByRole("listitem").filter({ has: page.getByText(`${player} requested a rebuy`, { exact: true }) }).filter({ hasText: "$15.00" })).toHaveCount(1);
  await expect(activity.getByRole("listitem").filter({ has: page.getByText(`${player} rebought`, { exact: true }) }).filter({ hasText: "$15.00" })).toHaveCount(3);
  await expect(activity.getByRole("listitem").filter({ has: page.getByText(`${host} rebought`, { exact: true }) }).filter({ hasText: "$15.00" })).toBeVisible();
  await expect(activity.getByRole("listitem").filter({ hasText: "removed their rebuy" })).toContainText("$15.00");
  await expect(activity).not.toContainText("declined");
});

test("host Leave remains natively disabled without a successor", async ({ page }) => {
  await openRoom(page, { early: false, successor: false });
  const leave = page.getByRole("button", { name: "Leave", exact: true });
  await expect(leave).toBeDisabled();
  await expect(leave).toHaveCSS("opacity", "0.8");
  await expect(leave).toHaveAccessibleDescription("Another active player must be able to take over as host.");
});

test("host can reach the approval queue and see complete names and currency at large text", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.addInitScript(({ code, key }) => {
    Object.defineProperty(navigator, "userAgent", { value: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)" });
    sessionStorage.setItem(key, code);
  }, { code, key: POST_GAME_ENTRY_KEY });
  await openRoom(page, { pending: true });
  await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
  await expect(page.locator("html")).toHaveCSS("font-size", "32px");
  const approvals = page.getByRole("region", { name: "Needs approval" });
  const heading = approvals.getByRole("heading");
  await page.getByRole("button", { name: "Review 2 pending entries" }).click();
  await expect(heading).toBeFocused();
  await page.getByRole("button", { name: "End game", exact: true }).press("Enter");
  await expect(heading).toBeFocused();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page.locator("[data-focus-obstacle=bottom]")).toHaveCount(0);
  const install = page.getByRole("region", { name: "Keep Mainpot one tap away." });
  await expect(install).toBeVisible();
  const installButtons = await install.getByRole("button").evaluateAll((buttons, viewportWidth) => buttons.map(button => {
    const bounds = button.getBoundingClientRect();
    return bounds.left >= 0 && bounds.right <= viewportWidth && getComputedStyle(button).fontSize === "28px";
  }), 320);
  expect(installButtons).toEqual([true, true]);
  const row = approvals.getByRole("listitem").filter({ hasText: player });
  await expect(row.locator('[id^="approval-amount-"]')).toHaveCSS("font-size", "32px");
  await expect(row.getByRole("button", { name: "Approve", exact: true })).toHaveAccessibleDescription(`${player} Buy-in $99,999,999.99`);
  await expect(row.getByText(lender, { exact: true })).toBeVisible();
  const amount = page.getByText("+$199,999,999.98", { exact: true });
  await expect(amount).toBeVisible();
  expect(await amount.evaluate(el => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const rects = [...range.getClientRects()].filter(rect => rect.width > 0);
    const tile = el.parentElement!.parentElement!.getBoundingClientRect();
    return rects.length > 0 && rects.every(rect =>
      rect.left >= tile.left && rect.right <= tile.right && Math.abs(rect.top - rects[0].top) < 1,
    );
  })).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  const activityTitle = page.getByRole("region", { name: "Activity" }).getByRole("heading", { name: "Activity", exact: true });
  await expect(activityTitle).toHaveCSS("font-size", "44px");
  expect(await activityTitle.evaluate((element) => {
    const line = document.createRange();
    line.selectNodeContents(element);
    return [...line.getClientRects()].filter(rect => rect.width > 0).length;
  })).toBe(1);
  const remove = row.getByRole("button", { name: /^Decline / });
  await remove.press("Enter");
  const removal = page.getByRole("alertdialog", { name: "Decline this request?" });
  await expect(removal).toContainText(player);
  await expect(removal).toContainText("$99,999,999.99");
  expect(await removal.evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(320);
  await page.keyboard.press("Escape");
  await expect(remove).toBeFocused();

  await page.getByRole("button", { name: `Manage ${player}`, exact: true }).click();
  const manage = page.getByRole("dialog", { name: `Manage ${player}` });
  await expect(manage.getByRole("heading")).toBeInViewport();
  const input = manage.getByRole("textbox", { name: "Buy-in amount" });
  await expect(input).toHaveValue("99999999.99");
  expect(await input.evaluate((field: HTMLInputElement) => {
    const style = getComputedStyle(field);
    const text = document.createElement("span");
    text.textContent = field.value;
    Object.assign(text.style, {
      font: style.font,
      fontVariantNumeric: style.fontVariantNumeric,
      position: "absolute",
      visibility: "hidden",
    });
    field.after(text);
    const width = text.getBoundingClientRect().width;
    text.remove();
    const innerWidth = field.getBoundingClientRect().width - parseFloat(style.borderLeftWidth)
      - parseFloat(style.borderRightWidth) - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    return width <= innerWidth;
  })).toBe(true);
});

test("keyboard approval restores focus as pending rows disappear", async ({ page }) => {
  await openRoom(page, { pending: true, early: false });
  const approvals = page.getByRole("region", { name: "Needs approval" });
  const approve = approvals.getByRole("button", { name: "Approve", exact: true });
  await expect(approve).toHaveCount(2);
  await approve.first().press("Enter");
  await expect(approve).toHaveCount(1);
  await expect(approve).toBeFocused();
  await approve.press("Enter");
  await expect(approvals).toBeHidden();
  await expect(page.getByRole("heading", { name: "MidsummerChampionshipInvitationalXXVIII" })).toBeFocused();
});

test("entering settlement clears the previous phase's success toast", async ({ page }) => {
  await openRoom(page);
  await page.getByRole("button", { name: "Review payment" }).click();
  await page.getByRole("button", { name: "Confirm & lock" }).click();
  const toast = page.locator(".app-toast").getByText("Early cash-out locked — payment is ready");
  await expect(toast).toBeVisible();
  await page.getByRole("button", { name: "End game", exact: true }).click();
  await page.getByRole("button", { name: "Start cash-outs" }).click();
  await expect(page.getByRole("region", { name: "Cash-outs", exact: true })).toBeVisible();
  await expect(toast).toHaveCount(0, { timeout: 500 });
});

test("retrying an interrupted approval batch only writes its remaining entries", async ({ page }) => {
  await openRoom(page, { pending: true });
  const queue = page.getByRole("region", { name: "Needs approval" });
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    let interrupted = false;
    Storage.prototype.setItem = function (key, value) {
      if (!interrupted && key === "ante_store" && JSON.parse(value).buyIns[2].verified) {
        interrupted = true;
        throw new DOMException("Fixture storage error", "QuotaExceededError");
      }
      return write.call(this, key, value);
    };
  });
  await queue.getByRole("button", { name: "Approve all", exact: true }).click();
  await expect(queue.getByRole("status")).toHaveText("1 approved · 1 unresolved in this batch.");
  await queue.getByRole("button", { name: "Retry remaining approvals" }).click();
  await expect(queue).toHaveCount(0);
  expect(await page.evaluate(() => {
    const store = JSON.parse(localStorage.getItem("ante_store")!);
    return store.events.filter((event: { event_type: string }) => event.event_type === "buy_in_verified")
      .map((event: { subject_player_id: string }) => event.subject_player_id);
  })).toEqual(["1", "2"]);
});

test("early payment stays pending through preview and stale confirmation, then locks once", async ({ page }) => {
  await openRoom(page);
  const region = page.getByRole("region", { name: "Early cash-outs" });
  const review = region.getByRole("button", { name: "Review payment" });
  const dialog = page.getByRole("alertdialog", { name: "Lock this early cash-out?" });
  const confirm = dialog.getByRole("button", { name: "Confirm & lock" });
  await review.click();
  await expect(dialog).toContainText(`${host} pays ${player} $10.25.`);
  await expect(dialog.getByRole("button", { name: "Keep reviewing" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(review).toBeFocused();
  await expect(region.getByText("Cashed out", { exact: true })).toHaveCount(0);

  await review.click();
  await page.evaluate(() => {
    const store = JSON.parse(localStorage.getItem("ante_store")!);
    store.earlyCashOuts[0].cash_out_amount = 12.45;
    store.earlyCashOuts[0].updated_at = "2026-12-23T12:01:00.000Z";
    localStorage.setItem("ante_store", JSON.stringify(store));
  });
  await confirm.click();
  await expect(page.getByText("This request changed. Review the current cash-out before continuing.", { exact: true })).toBeVisible();
  await expect(region.getByText("Cashed out", { exact: true })).toHaveCount(0);
  await review.click();
  await expect(dialog).toContainText(`${player} pays ${host} $7.55.`);
  await confirm.click({ clickCount: 2 });
  await expect(region.getByText("Cashed out", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => {
    const store = JSON.parse(localStorage.getItem("ante_store")!);
    const locks = store.events.filter((event: { event_type: string }) => event.event_type === "early_cash_out_locked");
    return { rows: store.earlyCashOuts.length, locks: locks.length, net: store.earlyCashOuts[0].net_amount };
  })).toEqual({ rows: 1, locks: 1, net: -7.55 });
});

test("player gets one waiting state with correction and cancellation in the request", async ({ page }) => {
  await openRoom(page, { guest: true, early: false });
  await page.getByRole("button", { name: "Cash out", exact: true }).click();
  const draft = page.getByRole("alertdialog", { name: "Cash out & leave" });
  await draft.getByRole("textbox", { name: "Final chips for early cash-out" }).fill("28.50");
  await expect(draft.getByText(`${host} will pay you $8.50.`, { exact: true })).toBeVisible();
  await draft.getByRole("button", { name: "Send to host" }).click();
  const waiting = page.getByText(/Waiting for .* to confirm your early cash-out/);
  await expect(waiting).toHaveCount(1);
  await expect(waiting).toBeFocused();
  await expect(waiting).toHaveAttribute("role", "status");
  await expect(page.getByText("Cash-out sent to the host")).toHaveCount(0);

  const region = page.getByRole("region", { name: "Early cash-outs" });
  await region.getByText("Change or cancel request", { exact: true }).press("Enter");
  await region.getByRole("button", { name: "Correct amount" }).click();
  await region.getByLabel("Corrected final chips").fill("30.25");
  await region.getByRole("button", { name: "Save request" }).click();
  await expect(region.getByText("$30.25", { exact: true })).toBeVisible();
  await region.getByRole("button", { name: "Cancel request" }).click();
  await page.getByRole("alertdialog", { name: "Cancel your early cash-out?" }).getByRole("button", { name: "Cancel request" }).click();
  await expect(waiting).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cash out", exact: true })).toBeEnabled();
});

test("host cannot save a stale edit and can still return the request", async ({ page }) => {
  await openRoom(page);
  const request = page.getByRole("article", { name: player, exact: true });
  await request.getByText("Correction options", { exact: true }).press("Enter");
  await request.getByRole("button", { name: "Correct amount" }).click();
  await request.getByLabel("Corrected final chips").fill("35.25");
  await page.evaluate(() => {
    const store = JSON.parse(localStorage.getItem("ante_store")!);
    store.earlyCashOuts[0].cash_out_amount = 42.25;
    store.earlyCashOuts[0].updated_at = "2026-12-23T12:01:00.000Z";
    localStorage.setItem("ante_store", JSON.stringify(store));
  });
  await request.getByRole("button", { name: "Save request" }).click();
  await expect(request.getByRole("status")).toHaveText("The request changed. Cancel this edit and review the new amount.");
  await expect(request.getByRole("button", { name: "Save request" })).toBeDisabled();
  await expect(request.getByText("$42.25", { exact: true })).toBeVisible();
  await request.getByRole("button", { name: "Cancel edit" }).click();

  await request.getByRole("button", { name: "Return for correction" }).click();
  const confirm = page.getByRole("alertdialog", { name: `Return ${player}’s request?` });
  await confirm.getByRole("button", { name: "Return request" }).click();
  await expect(request).toHaveCount(0);
  expect(await page.evaluate(() => {
    const store = JSON.parse(localStorage.getItem("ante_store")!);
    const [request] = store.earlyCashOuts;
    const player = store.players.find((row: { id: string }) => row.id === request.player_id);
    return { status: request.status, net: request.net_amount, leftAt: player.left_at };
  })).toEqual({ status: "cancelled", net: null, leftAt: null });
});
