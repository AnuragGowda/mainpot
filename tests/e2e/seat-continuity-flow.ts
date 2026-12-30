import { expectEntries, openAddPlayer, ownTotal, players, requests, seat } from "./room-helpers";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { createDeviceContext } from "./device-context";

function playerCard(page: Page, name: string) {
  return players(page).getByRole("listitem").filter({ hasText: name });
}

function pot(page: Page) {
  return page.getByText(/\$[\d,.]+ in play/);
}

/** Only a seat with its own device can take over as host. */
async function expectSuccessor(host: Page, available: boolean) {
  await host.getByRole("button", { name: "More", exact: true }).click();
  const more = host.getByRole("dialog", { name: "More" });
  await expect(more.getByRole("button", { name: "Hand over and leave" })).toBeEnabled({ enabled: available, timeout: 15_000 });
  await more.getByRole("button", { name: "Close" }).click();
}

async function createGame(host: Page) {
  await host.goto("/create");
  await host.locator("#create-name").fill("Casey");
  await host.locator("#create-game-name").fill("Seat continuity");
  await host.locator("#create-buy-in").fill("20");
  await host.getByRole("button", { name: "Create game", exact: true }).click();
  await expect(host.getByRole("heading", { name: "Seat continuity" })).toBeVisible({ timeout: 15_000 });
}

/**
 * Covers a phone-free seat being claimed, leaving, and restored without
 * changing its financial history. Call from a database-backed Playwright spec.
 */
export async function runSeatContinuityFlow(browser: Browser, baseURL: string) {
  const contexts = await Promise.all([
    createDeviceContext(browser, { baseURL, reducedMotion: "reduce" }),
    createDeviceContext(browser, { baseURL, reducedMotion: "reduce" }),
  ]);
  const [host, guest] = await Promise.all(contexts.map((context) => context.newPage()));

  const runtimeErrors: string[] = [];
  for (const page of [host, guest]) page.on("pageerror", error => runtimeErrors.push(error.message));

  try {
    await createGame(host);
    const addPlayer = await openAddPlayer(host);
    await addPlayer.getByRole("textbox", { name: "Player name" }).fill("Jordan");
    await addPlayer.getByRole("textbox", { name: "Opening buy-in" }).fill("20");
    await addPlayer.getByRole("button", { name: "Add player", exact: true }).click();
    await expect(addPlayer).toHaveCount(0);

    const jordanOnHost = playerCard(host, "Jordan");
    await expect(jordanOnHost).toContainText("$20");
    await expect(players(host).getByRole("listitem")).toHaveCount(2);
    await expect(pot(host)).toContainText("$40");
    await expectSuccessor(host, false);

    await seat(host, "Jordan").click();
    const manageJordan = host.getByRole("dialog", { name: "Jordan" });
    await manageJordan.getByRole("button", { name: "Create seat link", exact: true }).click();
    const seatLinkInput = manageJordan.getByRole("textbox", { name: "Seat link", exact: true });
    await expect(seatLinkInput).toBeVisible();
    const seatLink = await seatLinkInput.inputValue();
    const seatLinkFragment = new URL(seatLink).hash;
    expect(seatLinkFragment.length).toBeGreaterThan(1);
    await manageJordan.getByRole("button", { name: "Close seat link", exact: true }).click();
    await expect(seatLinkInput).toHaveCount(0);
    await manageJordan.getByRole("button", { name: "Close", exact: true }).click();
    await expect(manageJordan).toHaveCount(0);

    await guest.goto(seatLink);
    await expect(guest.getByText("Your recorded seat is ready.", { exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(guest.locator("#join-prompt-name")).toHaveCount(0);
    await expect(players(guest).getByRole("listitem")).toHaveCount(1);
    await expect(ownTotal(guest)).toContainText("$20");
    await expectEntries(guest, "Jordan", 1);
    await expect(requests(host)).toHaveCount(0);
    await expect(pot(host)).toContainText("$40");
    await expectSuccessor(host, true);
    await host.screenshot({
      path: test.info().outputPath("seat-continuity-claimed.png"),
      fullPage: true,
    });

    await guest.getByRole("button", { name: "Leave early", exact: true }).click();
    const leaveDialog = guest.getByRole("alertdialog", { name: "Cash out & leave" });
    await leaveDialog.getByRole("button", { name: "Leave now and settle when the game ends", exact: true }).click();
    const settleLater = guest.getByRole("alertdialog", { name: "Leave without cashing out?" });
    await expect(settleLater).toBeVisible();
    await settleLater.getByRole("button", { name: "Leave & settle later", exact: true }).click();
    await expect(guest.getByText("You left this game. Ask Casey to return your existing seat to the table.", { exact: true })).toBeVisible({ timeout: 15_000 });

    await expect(jordanOnHost).toContainText("Left", { timeout: 15_000 });
    await jordanOnHost.getByRole("button", { name: "Return Jordan to table", exact: true }).click();
    await expect(playerCard(host, "Jordan")).not.toContainText("Left", { timeout: 15_000 });
    await expectEntries(host, "Jordan", 1);
    await expect(seat(host, "Jordan")).toContainText("$20");
    await expect(players(host).getByRole("listitem")).toHaveCount(2);
    await expect(requests(host)).toHaveCount(0);
    await expect(pot(host)).toContainText("$40");

    await expect(guest.getByText("You left this game. Ask Casey to return your existing seat to the table.", { exact: true })).toHaveCount(0, { timeout: 15_000 });
    await expectEntries(guest, "Jordan", 1);
    await expect(guest.getByRole("button", { name: "Rebuy", exact: true })).toBeVisible();
    await expect(guest.getByRole("button", { name: "Leave early", exact: true })).toBeVisible();
    await host.screenshot({
      path: test.info().outputPath("seat-continuity-restored.png"),
      fullPage: true,
    });
    expect(runtimeErrors, "Independent devices must not leave uncaught browser errors").toEqual([]);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
}
