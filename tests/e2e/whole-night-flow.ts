import { expect, type Page } from "@playwright/test";
import { allPayments, openLog, ownTotal, requests, title } from "./room-helpers";

const TABLE = "Realtime test game";
const slow = { timeout: 20_000 };
const count = (page: Page, name: string) => page.getByLabel(`Cash-out amount for ${name}`, { exact: true });

async function enter(page: Page, name: string, amount: string) {
  await count(page, name).fill(amount);
  await count(page, name).blur();
}

/** The same numbers, on every phone. */
async function everyPhone(phones: Page[], text: string | RegExp) {
  for (const phone of phones) await expect(phone.getByText(text).first()).toBeVisible(slow);
}

async function answer(host: Page, verb: "Approve" | "No to", name: string, kind = "buy-in") {
  await requests(host).getByRole("button", { name: `${verb} ${name}’s $20 ${kind}`, exact: true }).click(slow);
}

async function endGame(host: Page) {
  await host.getByRole("button", { name: "End game", exact: true }).click();
  await host.getByRole("button", { name: "Count chips" }).click();
  await expect(host.getByRole("heading", { name: "Count chips", exact: true })).toBeVisible(slow);
}

async function lock(host: Page) {
  await host.getByRole("button", { name: "See who pays" }).click(slow);
  await host.getByRole("button", { name: "Looks right" }).click(slow);
}

/** The players' short wait before the payments can be tapped away. */
async function seePayments(page: Page) {
  const working = page.getByText("Working out who pays who");
  await expect(working.or(allPayments(page))).toBeVisible(slow);
  if (await working.isVisible()) await working.click();
  await expect(allPayments(page)).toBeVisible(slow);
}

/** Opens the list of everyone's payments, if it is closed. */
async function openPayments(page: Page) {
  const toggle = allPayments(page).locator("button[aria-expanded]");
  if (await toggle.getAttribute("aria-expanded") === "false") await toggle.click();
}

/** A whole night on separate phones, comparing what each one shows as it goes. */
export async function runWholeNightFlow(host: Page, jordan: Page, taylor: Page, sam: Page) {
  const guests = [jordan, taylor, sam];
  const phones = [host, ...guests];

  await host.goto("/create");
  await host.locator("#create-name").fill("Casey");
  await host.locator("#create-game-name").fill(TABLE);
  await host.getByRole("button", { name: "$20", exact: true }).click();
  await host.getByRole("button", { name: "Start game", exact: true }).click(slow);
  await expect(host).toHaveURL(/\/game\/[A-HJ-NP-Z2-9]{6}$/, slow);
  const url = host.url();
  for (const [guest, name] of [[jordan, "Jordan"], [taylor, "Taylor"], [sam, "Sam"]] as const) {
    await guest.goto(url);
    await guest.locator("#join-prompt-name").fill(name);
    await guest.getByRole("button", { name: /^Join for / }).click(slow);
    await expect(guest.getByRole("heading", { name: "Waiting for Casey" })).toBeVisible(slow);
  }

  // Refused, then asked again.
  await answer(host, "No to", "Jordan");
  await expect(jordan.getByRole("heading", { name: "Casey said no" })).toBeVisible(slow);
  await jordan.getByRole("button", { name: "Ask again for $20" }).click();

  // Approved, taken back, approved again.
  await answer(host, "Approve", "Taylor");
  await expect(ownTotal(taylor)).toContainText("$20", slow);
  await host.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(taylor.getByRole("heading", { name: "Waiting for Casey" })).toBeVisible(slow);
  await answer(host, "Approve", "Taylor");
  await answer(host, "Approve", "Sam");
  await answer(host, "Approve", "Jordan");
  await expect(requests(host)).toHaveCount(0);
  for (const guest of guests) await expect(ownTotal(guest)).toContainText("$20", slow);
  await everyPhone(phones, /\$80 in play/);

  await jordan.getByRole("button", { name: "Rebuy", exact: true }).click();
  await jordan.getByRole("dialog", { name: "Rebuy" }).getByRole("button", { name: "Ask Casey to approve" }).click();
  await answer(host, "Approve", "Jordan", "rebuy");
  await expect(ownTotal(jordan)).toContainText("$40", slow);
  await everyPhone(phones, /\$100 in play/);

  // One entry corrected in the log.
  const log = await openLog(host);
  await log.getByRole("button", { name: /^Edit: Sam bought in/ }).click();
  await log.getByLabel(/amount$/).fill("30");
  await log.getByRole("button", { name: "Save", exact: true }).click();
  await expect(log.getByText(/^Sam bought in for \$30/).first()).toBeVisible(slow);
  const close = log.getByRole("button", { name: "Close" });
  if (await close.count()) await close.click();
  await expect(ownTotal(sam)).toContainText("$30", slow);
  await everyPhone(phones, /\$110 in play/);

  // Reload, then the browser's own back and forward.
  await jordan.reload();
  await expect(ownTotal(jordan)).toContainText("$40", slow);
  await jordan.goto("/");
  await jordan.goBack();
  await expect(ownTotal(jordan)).toContainText("$40", slow);
  await jordan.goForward();
  await expect(jordan.getByRole("heading", { level: 1 })).not.toHaveText(TABLE, slow);
  await jordan.goBack();
  await expect(ownTotal(jordan)).toContainText("$40", slow);
  await everyPhone([jordan], /\$110 in play/);

  // One player leaves early.
  await taylor.getByRole("button", { name: "Leave", exact: true }).click();
  const leaving = taylor.getByRole("dialog", { name: "Leave the game?" });
  await leaving.getByLabel("Your chips").fill("15");
  await leaving.getByRole("button", { name: "Send to Casey" }).click();
  await host.getByRole("region", { name: "Early cash-outs" }).getByRole("button", { name: "Review payment" }).click(slow);
  await host.getByRole("alertdialog", { name: "Lock this early cash-out?" }).getByRole("button", { name: "Confirm & lock" }).click();
  await expect(taylor.getByText("You cashed out early. Your payment record is above.", { exact: true })).toBeVisible(slow);

  // Back to the game keeps what was counted.
  await endGame(host);
  await enter(host, "Casey", "25");
  await expect(count(jordan, "Jordan")).toBeVisible(slow);
  await enter(jordan, "Jordan", "60");
  await enter(sam, "Sam", "30");
  await expect(count(host, "Jordan")).toHaveValue("60", slow);
  await expect(count(host, "Sam")).toHaveValue("30", slow);
  await host.getByRole("button", { name: "Keep playing" }).click();
  for (const guest of [jordan, sam]) await expect(ownTotal(guest)).toBeVisible(slow);
  await endGame(host);
  for (const [name, amount] of [["Casey", "25"], ["Jordan", "60"], ["Sam", "30"]]) await expect(count(host, name)).toHaveValue(amount, slow);

  // Over by one buy-in: a forgotten rebuy.
  const mismatch = host.getByRole("region", { name: "The count does not add up" });
  await expect(mismatch).toContainText("$20 too much", slow);
  await mismatch.getByRole("button", { name: "Add a rebuy" }).click();
  await host.getByRole("dialog", { name: "Who forgot a rebuy?" }).getByRole("button", { name: /^Sam/ }).click();
  await everyPhone(phones, /All \$130 counted\./);

  // A small difference is split.
  await enter(host, "Casey", "22");
  await mismatch.getByRole("button", { name: "Split the $3" }).click(slow);
  await host.getByRole("button", { name: "Split it" }).click();
  await everyPhone(phones, /\$3 split\. All set\./);

  // Locked, taken back, one count changed, locked again.
  await lock(host);
  for (const guest of guests) await seePayments(guest);
  await host.getByRole("button", { name: "Fix a count" }).click(slow);
  await expect(count(host, "Casey")).toHaveValue("22", slow);
  for (const guest of guests) await expect(guest.getByRole("heading", { name: "Count chips", exact: true })).toBeVisible(slow);
  await enter(host, "Casey", "25");
  await everyPhone(phones, /All \$130 counted\./);
  await lock(host);
  // Each phone has its own payment on the button and lists only the other one.
  for (const [phone, own, other] of [
    [host, "I got $5 from Taylor", /Sam to Jordan\s*\$20/],
    [jordan, "I got $20 from Sam", /Taylor pays Casey\s*\$5/],
    [sam, "I paid Jordan $20", /Taylor pays Casey\s*\$5/],
    [taylor, "I paid Casey $5", /Sam pays Jordan\s*\$20/],
  ] as const) {
    await seePayments(phone);
    await openPayments(phone);
    await expect(allPayments(phone)).toContainText("0 of 2 payments done", slow);
    await expect(allPayments(phone).getByRole("listitem")).toHaveText([other]);
    await expect(phone.getByRole("button", { name: own, exact: true })).toBeVisible();
  }
  await expect(title(jordan)).toHaveText("You’re getting $20");
  await expect(title(sam)).toHaveText("You owe $20");
  await expect(title(taylor)).toHaveText("You owe $5");

  // Ticked, unticked, then all of them.
  const tick = allPayments(host).getByRole("checkbox", { name: /^Sam to Jordan/ });
  await tick.click();
  for (const phone of phones) await expect(allPayments(phone)).toContainText("1 of 2 payments done", slow);
  await tick.click();
  for (const phone of phones) await expect(allPayments(phone)).toContainText("0 of 2 payments done", slow);
  await allPayments(host).getByRole("button", { name: "Mark all" }).click();
  for (const [phone, result] of [[host, "Up $5"], [jordan, "Up $20"], [sam, "Down $20"], [taylor, "Down $5"]] as const) {
    await expect(title(phone)).toHaveText(result, slow);
    const rows = await phone.getByRole("list", { name: "Results" }).getByRole("listitem").allInnerTexts();
    const nets = rows.map((row) => Number(row.split("\n").at(-1)!.replace("−", "-").replace(/[+$,]/g, "")));
    expect(nets.sort((a, b) => a - b)).toEqual([-20, -5, 5, 20]);
    expect(nets.reduce((total, net) => total + net, 0)).toBe(0);
  }
}
