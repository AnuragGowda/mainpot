import { openAddPlayer, players, requests, fillBuyIn, addTyped, addRow } from "./room-helpers";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { createDeviceContext } from "./device-context";
import { writeFile } from "node:fs/promises";
import { failureDiagnostics } from "./failure-diagnostics";

function playerList(page: Page) {
  return players(page).getByRole("listitem");
}

function pot(page: Page) {
  return page.getByText(/\$[\d,.]+ in play/);
}

async function createGame(
  host: Page,
  gameName: string,
  hostName: string,
  navigate: ReturnType<typeof failureDiagnostics>["navigate"],
) {
  await navigate(host, "host create navigation", () => host.goto("/create"));
  await host.locator("#create-name").fill(hostName);
  await host.locator("#create-game-name").fill(gameName);
  await fillBuyIn(host, "20");
  await host.getByRole("button", { name: "Start game", exact: true }).click();
  await expect(host.getByRole("heading", { name: gameName })).toBeVisible({ timeout: 15_000 });
}

async function expectDuplicateJoin(page: Page, gameUrl: string, name: string, navigate: ReturnType<typeof failureDiagnostics>["navigate"]) {
  await navigate(page, "duplicate join navigation", () => page.goto(gameUrl));
  const input = page.locator("#join-prompt-name");
  await expect(input).toBeVisible({ timeout: 15_000 });
  await input.fill(name);
  await page.getByRole("button", { name: /^Join for / }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(/There’s already a .+ here\. If that’s you, ask the host\./);
  await expect(input).toBeVisible();
}

/**
 * Exercises the UI against the database name guard with four independent
 * browser identities. Call from an existing database-backed Playwright spec.
 */
export async function runLobbyNameGuardFlow(browser: Browser, baseURL: string) {
  const contexts = await Promise.all([
    createDeviceContext(browser, { baseURL, reducedMotion: "reduce" }),
    createDeviceContext(browser, { baseURL, reducedMotion: "reduce" }),
    createDeviceContext(browser, { baseURL, reducedMotion: "reduce" }),
    createDeviceContext(browser, { baseURL, reducedMotion: "reduce" }),
  ]);
  const [host, firstGuest, secondGuest, raceHost] = await Promise.all(contexts.map((context) => context.newPage()));

  const diagnostics = failureDiagnostics([host, firstGuest, secondGuest, raceHost]);
  await diagnostics.ready;
  const { runtimeErrors, setPhase, navigate } = diagnostics;

  try {
    await createGame(host, "Lobby name guards", "Casey", navigate);
    setPhase("duplicate name guards");
    const guardedGameUrl = host.url();
    const addPlayer = await openAddPlayer(host);
    await addPlayer.getByRole("searchbox", { name: "Player name" }).fill("Jordan");
    await addPlayer.getByRole("textbox", { name: "Opening buy-in" }).fill("20");
    await addTyped(addPlayer, "Jordan");
    await expect(playerList(host)).toHaveCount(2);
    await expect(pot(host)).toContainText("$40");

    await expectDuplicateJoin(firstGuest, guardedGameUrl, "  jordan  ", navigate);
    await expect(playerList(host)).toHaveCount(2);
    await expect(pot(host)).toContainText("$40");
    await expectDuplicateJoin(firstGuest, guardedGameUrl, "Ｊｏｒｄａｎ", navigate);
    await expectDuplicateJoin(firstGuest, guardedGameUrl, "Jor\u200bdan", navigate);
    await expect(playerList(host)).toHaveCount(2);
    await expect(pot(host)).toContainText("$40");

    const guestSession = await firstGuest.evaluate(() => localStorage.getItem("ante_session_id"));
    const hostSession = await host.evaluate(() => localStorage.getItem("ante_session_id"));
    await firstGuest.evaluate(session => localStorage.setItem("ante_session_id", session!), hostSession);
    await navigate(firstGuest, "guest session substitution reload", () => firstGuest.reload());
    setPhase("session substitution assertions");
    await expect(firstGuest.locator("#join-prompt-name")).toBeVisible();
    await expect(firstGuest.getByRole("button", { name: "End game", exact: true })).toHaveCount(0);
    await firstGuest.evaluate(session => localStorage.setItem("ante_session_id", session!), guestSession);

    await openAddPlayer(host);
    await addPlayer.getByRole("searchbox", { name: "Player name" }).fill("CASEY");
    await addRow(addPlayer, "CASEY").click();
    await expect(addPlayer.getByRole("alert")).toContainText("There’s already a CASEY here.");
    await expect(playerList(host)).toHaveCount(2);
    await expect(pot(host)).toContainText("$40");
    await host.screenshot({
      path: test.info().outputPath("lobby-name-guard-rejections.png"),
      fullPage: true,
    });

    await createGame(raceHost, "Lobby name race", "Morgan", navigate);
    const raceGameUrl = raceHost.url();
    await Promise.all([
      navigate(firstGuest, "race guest navigation", () => firstGuest.goto(raceGameUrl)),
      navigate(secondGuest, "race guest navigation", () => secondGuest.goto(raceGameUrl)),
    ]);
    setPhase("concurrent name race");
    await Promise.all([
      expect(firstGuest.locator("#join-prompt-name")).toBeVisible({ timeout: 15_000 }),
      expect(secondGuest.locator("#join-prompt-name")).toBeVisible({ timeout: 15_000 }),
    ]);
    await firstGuest.locator("#join-prompt-name").fill("Casey");
    await secondGuest.locator("#join-prompt-name").fill("  cAsEy  ");
    await Promise.all([
      firstGuest.getByRole("button", { name: /^Join for / }).click(),
      secondGuest.getByRole("button", { name: /^Join for / }).click(),
    ]);

    await expect.poll(async () => {
      const prompts = await Promise.all([
        firstGuest.locator("#join-prompt-name").count(),
        secondGuest.locator("#join-prompt-name").count(),
      ]);
      return prompts.filter((count) => count === 0).length;
    }, { timeout: 15_000 }).toBe(1);

    const [firstPromptCount] = await Promise.all([
      firstGuest.locator("#join-prompt-name").count(),
      secondGuest.locator("#join-prompt-name").count(),
    ]);
    const winner = firstPromptCount === 0 ? firstGuest : secondGuest;
    const rejected = firstPromptCount === 0 ? secondGuest : firstGuest;
    await expect(rejected.getByRole("main").getByRole("alert")).toContainText(/There’s already a casey here\. If that’s you, ask the host\./i);

    await expect(requests(raceHost)).toContainText(/casey wants to buy in for \$20/i, { timeout: 15_000 });
    await expect(requests(raceHost)).not.toContainText("1 of");
    await expect(playerList(raceHost)).toHaveCount(2);
    await expect(pot(raceHost)).toContainText("$20");

    await navigate(winner, "winner reload", () => winner.reload());
    setPhase("winner reload assertions");
    await expect(winner.locator("#join-prompt-name")).toHaveCount(0, { timeout: 15_000 });
    await expect(winner.getByRole("heading", { name: "Waiting for Morgan" })).toBeVisible();
    await expect(requests(raceHost)).not.toContainText("1 of");
    await raceHost.screenshot({
      path: test.info().outputPath("lobby-name-guard-race.png"),
      fullPage: true,
    });
    if (runtimeErrors.length || diagnostics.report().retiredReads.length) await writeFile(test.info().outputPath("network-diagnostics.json"), JSON.stringify(diagnostics.report(), null, 2));
    expect(diagnostics.unhandledErrors(), "Independent devices must not leave uncaught browser errors").toEqual([]);
  } catch (error) {
    const report = JSON.stringify(diagnostics.report(), null, 2);
    console.error("WebKit failure diagnostics:", report);
    try { await writeFile(test.info().outputPath("network-diagnostics.json"), report); } catch { /* Preserve the original failure. */ }
    throw error;
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
}
