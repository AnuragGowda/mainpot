import { expectEntries, openAddPlayer, ownTotal, players, requests, seat, fillBuyIn } from "./room-helpers";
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
  await seat(host, "Jordan").click();
  const sheet = host.getByRole("dialog", { name: "Jordan" });
  await expect(sheet.getByText("In for $20", { exact: true })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Make host" })).toHaveCount(available ? 1 : 0, { timeout: 15_000 });
  await sheet.getByRole("button", { name: "Close", exact: true }).click();
}

async function createGame(host: Page) {
  await host.goto("/create");
  await host.locator("#create-name").fill("Casey");
  await host.locator("#create-game-name").fill("Seat continuity");
  await fillBuyIn(host, "20");
  await host.getByRole("button", { name: "Start game", exact: true }).click();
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
    // Stand in for the share menu and keep what it was given.
    await host.evaluate(() => Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async (data: ShareData) => { (window as unknown as { shared: string }).shared = data.url!; },
    }));
    await manageJordan.getByRole("button", { name: "Move to their phone" }).click();
    await expect(manageJordan.getByText("The link works for 15 minutes.")).toBeVisible();
    const seatLink = await host.evaluate(() => (window as unknown as { shared: string }).shared);
    expect(new URL(seatLink).hash.length).toBeGreaterThan(1);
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

    await guest.getByRole("button", { name: "Leave", exact: true }).click();
    await guest.getByRole("dialog", { name: "Leave the game?" })
      .getByRole("button", { name: "Leave now, count me at the end", exact: true }).click();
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
    await expect(guest.getByRole("button", { name: "Leave", exact: true })).toBeVisible();
    await host.screenshot({
      path: test.info().outputPath("seat-continuity-restored.png"),
      fullPage: true,
    });
    expect(runtimeErrors, "Independent devices must not leave uncaught browser errors").toEqual([]);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
}
