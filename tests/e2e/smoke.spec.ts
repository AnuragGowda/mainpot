import { runLocalSaveRecoveryFlow } from "./local-save-recovery-flow";
import { runJoinDialogRecoveryFlow } from "./join-dialog-recovery-flow";
import { runHostPlayerFlow } from "./host-player-flow";
import { runSettlementUxFlow } from "./settlement-ux-flow";
import { runDiscrepancyRoundingFlow } from "./discrepancy-rounding-flow";
import { expect, test } from "@playwright/test";
import { checkPwaRecovery } from "./pwa-flow";
import { chooseWhoSplits, openAddPlayer, players, seat, fillBuyIn } from "./room-helpers";

const runtimeErrors = new WeakMap<import("@playwright/test").Page, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  runtimeErrors.set(page, errors);
  page.on("pageerror", error => errors.push(error.message));
});
test.afterEach(async ({ page }) => {
  expect(runtimeErrors.get(page) ?? [], "The journey must not leave uncaught browser errors").toEqual([]);
});

test.describe("public local-mode experience", () => {
  // Keep network mocks deterministic in WebKit; a registered service worker
  // can otherwise answer the request before Playwright's route handler.
  test.use({ serviceWorkers: "block" });

  test("refreshes app caches while preserving the saved game and session", async ({ page, context }) => {
    await page.goto("/recover.html?game=ABC123");
    await context.addCookies([{ name: "recovery-session-check", value: "preserved", url: page.url() }]);
    await page.evaluate(async () => {
      localStorage.setItem("ante_session_id", "preserved-host-session");
      localStorage.setItem("ante_active_game", "ABC123");
      localStorage.setItem("ante_store", "preserved-ledger");
      await caches.open("mainpot-old-runtime");
      await caches.open("unrelated-app-cache");
    });
    await page.route("**/game/ABC123?recovery=*", route => route.fulfill({ contentType: "text/html", body: "<h1>Resumed table</h1>" }));
    await page.getByRole("button", { name: "Refresh and resume game" }).click();
    await expect(page.getByRole("heading", { name: "Resumed table" })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("ante_session_id"))).toBe("preserved-host-session");
    expect(await page.evaluate(() => localStorage.getItem("ante_store"))).toBe("preserved-ledger");
    expect(await page.evaluate(() => caches.keys())).toEqual(["unrelated-app-cache"]);
    expect((await context.cookies()).find(cookie => cookie.name === "recovery-session-check")?.value).toBe("preserved");
  });

  test("reviews payments before locking and keeps completion in sync", async ({ page }) => {
    test.slow();
    await runSettlementUxFlow(page);
  });

  test("keeps cents allocations and sent payments stable after locking and reload", async ({ page }) => {
    test.slow();
    await runDiscrepancyRoundingFlow(page);
  });

  test("runs a whole table with host-added players", async ({ page }) => {
    test.slow();
    await runHostPlayerFlow(page);
  });

  test("keeps a local table usable across offline and online events", async ({ page, context }) => {
    await page.goto("/create");
    await page.locator("#create-name").fill("Casey");
    await page.locator("#create-game-name").fill("Local connection recovery");
    await fillBuyIn(page, "20");
    await page.getByRole("button", { name: "Start game", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Local connection recovery" })).toBeVisible();
    const gameUrl = page.url();

    try {
      await context.setOffline(true);
      await page.evaluate(() => window.dispatchEvent(new Event("offline")));
      await expect(page.getByText(/You’re offline|Reconnecting to live updates/)).toHaveCount(0);
      const table = players(page);
      const dialog = await openAddPlayer(page);
      await dialog.getByLabel("Player name", { exact: true }).fill("Jordan");
      await dialog.getByRole("button", { name: "Add player", exact: true }).click();
      await expect(table.getByRole("listitem").filter({ hasText: "Jordan" })).toBeVisible();
    } finally {
      await context.setOffline(false);
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
    }

    await expect(page.getByText("Reconnecting to live updates…")).toHaveCount(0);
    await page.reload();
    await expect(page).toHaveURL(gameUrl);
    await expect(players(page).getByRole("listitem").filter({ hasText: "Jordan" })).toBeVisible();
  });

  test("shows the landing page and validates an incomplete game form", async ({ page }) => {
    await page.goto("/");

    await expect(page.getByRole("heading", { level: 1, name: "Enjoy poker night. We’ll keep track." })).toBeVisible();
    await expect(page).toHaveTitle(/home poker buy-in tracker/i);
    const hostLink = page.getByRole("link", { name: "Host a game", exact: true });
    await expect(hostLink).toHaveAttribute("href", "/create");
    await expect(page.getByRole("link", { name: "Join a game", exact: true })).toHaveAttribute("href", "/join");
    await hostLink.press("Enter");
    await expect(page).toHaveURL(/\/create$/);

    await page.getByRole("button", { name: "Other", exact: true }).click();
    await page.getByRole("textbox", { name: "Name", exact: true }).fill("");
    await page.getByRole("button", { name: "Start game" }).click();
    await expect(page.getByText("Enter your name.")).toBeVisible();
    await expect(page.locator("#create-name")).toBeFocused();
    await expect(page.getByText("Enter a game name.")).toBeVisible();
    await expect(page.getByText("Enter the buy-in.", { exact: true })).toBeVisible();
    await expect(page.locator("#create-buy-in")).toHaveAccessibleDescription(/Enter the buy-in\./);
  });

  test("opens Join from the homepage and keeps footer links clickable", async ({ page }) => {
    await page.goto("/");
    await page.evaluate(() => document.fonts.ready);
    await page.getByRole("link", { name: "Join a game", exact: true }).click();
    await expect(page).toHaveURL(/\/join$/);
    await expect(page.getByRole("textbox", { name: "Room code" })).toBeVisible();
    await page.goBack();
    const footer = page.getByRole("navigation", { name: "Footer navigation" });
    await footer.getByRole("link", { name: "Privacy" }).click();
    await expect(page).toHaveURL(/\/privacy$/);
  });

  test("keeps invalid buy-in text visible and explains how to correct it", async ({ page }) => {
    await page.goto("/create");

    await expect(page.locator("#create-name")).toHaveAttribute("maxlength", "32");
    const gameName = page.getByRole("textbox", { name: "Name", exact: true });
    const create = page.getByRole("button", { name: "Start game", exact: true });
    await page.getByRole("button", { name: "Other", exact: true }).click();
    const buyIn = page.locator("#create-buy-in");
    await buyIn.fill("twenty dollars");
    await expect(buyIn).toHaveValue("twenty dollars");
    await page.locator("#create-name").fill("Casey");
    const overlongName = "A".repeat(41);
    await gameName.fill(overlongName);
    await create.click();
    await expect(gameName).toHaveAccessibleDescription("Game name must be 40 characters or fewer.");
    await expect(gameName).toHaveValue(overlongName);
    await gameName.fill("Validation test");
    await create.click();
    await expect(page.getByText("Enter a valid amount.", { exact: true })).toBeVisible();
    await buyIn.fill("0.001");
    await page.getByRole("button", { name: "Start game" }).click();
    await expect(buyIn).toHaveAttribute("aria-invalid", "true");
    await expect(page).toHaveURL(/create/);
    await buyIn.fill("20.50");
    await expect(buyIn).toHaveValue("20.50");
    await page.getByText("More options", { exact: true }).click();
    const openingBuyIn = page.getByRole("checkbox", { name: "Add my opening buy-in" });
    const checkboxColor = await openingBuyIn.evaluate((checkbox) => {
      const canvas = document.createElement("canvas");
      canvas.width = 1;
      canvas.height = 1;
      const context = canvas.getContext("2d");
      if (!context) return [];
      context.fillStyle = getComputedStyle(checkbox).accentColor;
      context.fillRect(0, 0, 1, 1);
      return Array.from(context.getImageData(0, 0, 1, 1).data);
    });
    expect(checkboxColor).toEqual([29, 26, 25, 255]);
    await openingBuyIn.uncheck();
    await expect(openingBuyIn).not.toBeChecked();
  });

  test("lets a host return to an open game from home without clearing site data", async ({ page }) => {
    let pushConfigRequests = 0;
    page.on("request", request => {
      if (new URL(request.url()).pathname === "/api/push/config") pushConfigRequests += 1;
    });
    await page.goto("/create");
    await page.locator("#create-name").fill("Casey");
    const table = "Sunday night at Christopher’s place";
    await page.locator("#create-game-name").fill(table);
    await fillBuyIn(page, "20");
    await page.getByRole("button", { name: "Start game" }).click();

    await expect(page).toHaveURL(/\/game\/[A-HJ-NP-Z2-9]{6}$/);
    const gameUrl = page.url();
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/");
    await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
    await expect(page.locator("html")).toHaveCSS("font-size", "32px");
    await page.evaluate(() => document.fonts.ready);
    const open = page.getByRole("region", { name: "Open games" });
    const title = open.getByText(table, { exact: true });
    await expect(title).toBeVisible();
    expect(await title.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)).toBe(true);
    await expect(page.locator("html")).toHaveJSProperty("scrollWidth", 320);
    await open.getByRole("button", { name: `Open ${table}` }).click();

    await expect(page).toHaveURL(gameUrl);
    await expect(page.getByRole("heading", { name: table })).toBeVisible();
    expect(pushConfigRequests, "Device-only games cannot receive server push notifications").toBe(0);
  });

  test("offers contextual iPhone install steps after creating a game", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "userAgent", {
        configurable: true,
        value: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)",
      });
      Object.defineProperty(navigator, "platform", { configurable: true, value: "iPhone" });
      Object.defineProperty(navigator, "maxTouchPoints", { configurable: true, value: 5 });
    });

    await page.goto("/create");
    await page.locator("#create-name").fill("Casey");
    await page.locator("#create-game-name").fill("Install prompt game");
    await fillBuyIn(page, "20");
    await page.getByRole("button", { name: "Start game" }).click();

    await expect(page.getByRole("heading", { name: "Keep Mainpot one tap away." })).toBeVisible();
    await page.getByRole("button", { name: "Show me how" }).click();
    await expect(page.getByText("On iPhone or iPad", { exact: true })).toBeVisible();
    await expect(page.getByText(/choose Add to Home Screen/i)).toBeVisible();
    await page.getByRole("button", { name: "Got it" }).click();
    await expect(page.getByRole("heading", { name: "Keep Mainpot one tap away." })).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("heading", { name: "Keep Mainpot one tap away." })).toHaveCount(0);
  });

  test("opens the native install prompt after creating a game", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "userAgent", {
        configurable: true,
        value: "Mozilla/5.0 (Linux; Android 15; Pixel 9)",
      });
      Object.defineProperty(navigator, "platform", { configurable: true, value: "Linux armv8l" });
      Object.defineProperty(navigator, "maxTouchPoints", { configurable: true, value: 5 });
      window.__mainpotInstallPrompt = Object.assign(new Event("beforeinstallprompt"), {
        prompt: async () => window.sessionStorage.setItem("install_prompt_opened", "true"),
        userChoice: Promise.resolve({ outcome: "accepted" as const, platform: "web" }),
      });
    });
    await page.goto("/create");

    await page.locator("#create-name").fill("Casey");
    await page.locator("#create-game-name").fill("Native install game");
    await fillBuyIn(page, "20");
    await page.getByRole("button", { name: "Start game" }).click();

    await page.getByRole("button", { name: "Install Mainpot" }).click();
    await expect(page.getByText("Mainpot installed — it’s ready for poker night.")).toBeVisible();
    await expect.poll(() => page.evaluate(
      () => window.sessionStorage.getItem("install_prompt_opened"),
    )).toBe("true");
    await expect(page.getByRole("heading", { name: "Keep Mainpot one tap away." })).toHaveCount(0);
  });

  test("runs a host from game creation through a balanced finalized settlement", async ({ page }) => {
    test.slow();
    await page.goto("/create");
    await page.locator("#create-name").fill("Casey");
    await page.locator("#create-game-name").fill("Friday test game");
    await fillBuyIn(page, "20");
    await page.getByRole("button", { name: "Start game" }).click();

    await expect(page).toHaveURL(/\/game\/[A-HJ-NP-Z2-9]{6}$/);
    const roomCode = page.url().split("/").pop()!;
    await expect(page.getByRole("heading", { name: "Friday test game" })).toBeVisible();
    await expect(page.getByText(roomCode, { exact: true })).toHaveCount(0);
    await expect(page.getByText("Room code", { exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "On this device" }).click();
    const inviteDialog = page.getByRole("dialog", { name: "This table stays in this browser" });
    await expect(inviteDialog).toContainText("Use this device to play.");
    await inviteDialog.getByRole("button", { name: "Close" }).click();
    await expect(page.getByText("Saved on this device. Live sync is off.")).toBeVisible();

    await expect(page.getByText("$20 buy-in, $20 in play")).toBeVisible();
    await expect(page.getByRole("button", { name: "Add $20 for Casey" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Buy in for/ })).toHaveCount(0);

    const endGameButton = page.getByRole("button", { name: "End game" });
    await endGameButton.click();
    const endGameDialog = page.getByRole("alertdialog", { name: "End the game?" });
    await expect(endGameDialog).toBeVisible();
    await expect(endGameDialog.getByRole("button", { name: "Cancel" })).toBeFocused();
    await endGameDialog.getByRole("button", { name: "Cancel" }).click();
    await expect(endGameDialog).toHaveCount(0);
    await expect(endGameButton).toBeFocused();
    await endGameButton.click();
    await page.getByRole("button", { name: "Start cash-outs" }).click();
    await expect(page.getByRole("heading", { name: "Count chips", exact: true })).toBeVisible();
    await expect(page.getByText(roomCode, { exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "$0 of $20 counted, Casey is left" })).toBeVisible();
    await expect(page.getByRole("button", { name: "See who pays" })).toBeDisabled();

    const cashOut = page.getByRole("spinbutton", { name: "Cash-out amount for Casey" });
    await cashOut.fill("20");
    await cashOut.blur();
    await expect(page.getByText("Saved", { exact: true })).toHaveCount(1);
    await expect(page.getByText("All $20 counted.", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "See who pays" }).click();

    const finalizeButton = page.getByRole("button", { name: "Lock settlement" });
    const editCashOutsButton = page.getByRole("button", { name: "Edit cash-outs" });
    const fullPlan = page.locator('[data-testid="full-settlement-plan"]');
    const fullPlanSummary = fullPlan.locator(":scope > summary");
    await expect(fullPlan).toHaveJSProperty("open", false);
    await expect(page.getByText("Locking makes cash-outs final and opens payment tracking.")).toBeVisible();
    await fullPlanSummary.click();
    await expect(fullPlan.getByRole("heading", { name: "Net results" })).toBeVisible();
    await fullPlanSummary.click();
    expect(await finalizeButton.evaluate((button, plan) => Boolean(
      button.compareDocumentPosition(plan as Node) & Node.DOCUMENT_POSITION_FOLLOWING,
    ), await fullPlan.elementHandle())).toBe(true);

    await editCashOutsButton.click();
    await expect(cashOut).toBeVisible();
    await page.getByRole("button", { name: "See who pays" }).click();

    await page.getByText("Change payment method", { exact: true }).click();
    await page.getByRole("radio", { name: /Payments through one player/ }).check();
    await expect(page.locator("#final-bank-player-select")).toContainText("Casey");

    await finalizeButton.click();
    await page.getByRole("alertdialog", { name: "Lock the final settlement?" }).getByRole("button", { name: "Lock settlement" }).click();
    await expect(page.getByRole("heading", { name: "Even" })).toBeVisible();
    await expect(page.getByText("You put in $20, finished with $20.")).toBeVisible();
    await expect(page.getByText("Nobody owes anything.")).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Even" })).toBeVisible();
    await page.getByRole("button", { name: "4 of 5", exact: true }).click();
    const feedback = page.getByRole("region", { name: "Feedback" });
    await feedback.getByRole("button", { name: "Skip" }).click();
    await expect(feedback.getByRole("status")).toContainText("Thanks, that helps.");
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("ante_store")!).feedback.map((entry: { score: number }) => entry.score))).toEqual([4]);
    await expect(page.getByRole("button", { name: "Edit cash-outs" })).toHaveCount(0);
    await expect(cashOut).toHaveCount(0);
    await page.getByRole("button", { name: "Play again", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Name", exact: true })).toHaveValue("Friday test game");
  });

  test("auto-approves a host rebuy in local mode", async ({ page }) => {
    await page.goto("/create");
    await page.locator("#create-name").fill("Casey");
    await page.locator("#create-game-name").fill("Host rebuy game");
    await fillBuyIn(page, "20");
    await page.getByRole("button", { name: "Start game" }).click();

    await seat(page, "Casey").click();
    const rebuyDialog = page.getByRole("dialog", { name: "Casey" });
    await rebuyDialog.getByRole("button", { name: "Add a different amount" }).click();
    await expect(rebuyDialog.getByText("Added straight to the ledger.", { exact: true })).toBeVisible();
    await expect(rebuyDialog.getByRole("checkbox", { name: /^Someone else paid/ })).toHaveCount(0);
    await rebuyDialog.getByRole("textbox", { name: "Amount" }).fill("15");
    await rebuyDialog.getByRole("button", { name: "Add", exact: true }).click();

    await expect(page.getByText("Table updated", { exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "Requests" })).toHaveCount(0);
    await expect(page.getByText("$20 buy-in, $35 in play")).toBeVisible();
    await expect(page.getByRole("button", { name: "End game" })).toBeEnabled();
  });

  test("requires an explicit allocation when completed cash-outs do not reconcile", async ({ page }) => {
    await page.goto("/create");
    await page.locator("#create-name").fill("Casey");
    await page.locator("#create-game-name").fill("Discrepancy test game");
    await fillBuyIn(page, "20");
    await page.getByRole("button", { name: "Start game" }).click();

    await page.getByRole("button", { name: "End game" }).click();
    await page.getByRole("button", { name: "Start cash-outs" }).click();
    const cashOut = page.getByRole("spinbutton", { name: "Cash-out amount for Casey" });
    await cashOut.fill("19");
    await cashOut.blur();

    await expect(page.getByRole("region", { name: "The count does not add up" })).toContainText("$1 missing");
    await chooseWhoSplits(page);

    await expect(page.getByRole("heading", { name: "Resolve the $1.00 difference" })).toBeVisible();
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    const reviewButton = page.getByRole("button", { name: "Review adjusted settlement" });
    const allocationPreview = page.getByRole("group", { name: "Discrepancy impact" });
    await expect(allocationPreview).toContainText("all affected players, proportional");

    await page.getByRole("radio", { name: /Enter exact amounts/ }).check();
    await expect(reviewButton).toBeDisabled();
    const adjustment = page.getByRole("spinbutton", { name: "Exact discrepancy adjustment for Casey" });
    await adjustment.fill("0.999");
    await expect(page.getByText(/Use at most two decimal places/)).toBeVisible();
    await expect(reviewButton).toBeDisabled();
    await adjustment.fill("1");
    await expect(allocationPreview).toContainText("Discrepancy: $1.00 · exact amounts");
    await expect(reviewButton).toBeEnabled();
    await reviewButton.click();
    await expect(page.getByRole("region", { name: "Ready to settle?" })).toBeVisible();
    const discrepancyImpact = page.getByRole("group", { name: "Discrepancy impact" });
    await expect(discrepancyImpact).toBeVisible();
    await expect(discrepancyImpact).toContainText("Discrepancy: $1.00 · exact amounts");
    await expect(discrepancyImpact.getByRole("listitem", {
      name: "Casey: -$1.00 before, +$1.00 adjustment, $0.00 final",
    })).toBeVisible();

    const fullPlan = page.locator('[data-testid="full-settlement-plan"]');
    await expect(fullPlan).toHaveJSProperty("open", false);
    await page.getByRole("button", { name: "Lock settlement" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Lock settlement" }).click();
    await expect(page.getByText("Includes +$1.00 from splitting the count difference.")).toBeVisible();
    await page.evaluate(() => Object.defineProperty(navigator, "share", {
      configurable: true, value: async ({ text }: { text: string }) => { document.documentElement.dataset.shared = text; },
    }));
    await page.getByRole("button", { name: "Share results" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-shared", /Casey: -\$1\.00 \+\$1\.00 discrepancy → \$0\.00/);
    await expect(page.locator("html")).toHaveAttribute("data-shared", /Final results:/);
  });

  test("keeps the complete game flow usable on a 320px-wide screen", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/create");
    await page.locator("#create-name").fill("Casey With A Long Name");
    await page.locator("#create-game-name").fill("Wednesday Night Very Long Poker Game");
    await fillBuyIn(page, "20");
    await page.getByRole("button", { name: "Start game" }).click();

    const invite = page.getByRole("button", { name: "On this device" });
    await expect(invite).toBeInViewport();
    await invite.click();
    const inviteDialog = page.getByRole("dialog", { name: "This table stays in this browser" });
    await expect(inviteDialog).toBeVisible();
    await expect(inviteDialog.getByRole("button", { name: "Close" })).toBeFocused();
    await expect(inviteDialog).toContainText("Player seats and the ledger are saved here. Use this device to play.");
    await expect(inviteDialog.getByRole("button", { name: "Copy code" })).toHaveCount(0);
    await expect(inviteDialog.getByRole("button", { name: "Share invite" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(invite).toBeFocused();

    await invite.press("Enter");
    await inviteDialog.getByRole("button", { name: "Add player", exact: true }).press("Enter");
    await expect(inviteDialog).toHaveCount(0);
    const addPlayer = page.getByRole("dialog", { name: "Add a player" });
    await expect(addPlayer.getByRole("textbox", { name: "Player name" })).toBeFocused();
    await addPlayer.getByRole("button", { name: "Close", exact: true }).press("Enter");
    await expect(invite).toBeFocused();

    await seat(page, "Casey With A Long Name").click();
    const rebuyDialog = page.getByRole("dialog", { name: "Casey With A Long Name" });
    await expect(rebuyDialog).toBeVisible();
    const rebuyBox = await rebuyDialog.boundingBox();
    expect(rebuyBox).not.toBeNull();
    expect(rebuyBox!.y).toBeGreaterThanOrEqual(0);
    expect(rebuyBox!.y + rebuyBox!.height).toBeLessThanOrEqual(569);
    await rebuyDialog.getByRole("button", { name: "Close" }).click();

    await page.getByRole("button", { name: "End game" }).click();
    const endGameDialog = page.getByRole("alertdialog", { name: "End the game?" });
    await expect(endGameDialog).toBeVisible();
    await page.waitForTimeout(250);
    const endGameDialogBox = await endGameDialog.boundingBox();
    expect(endGameDialogBox).not.toBeNull();
    expect(endGameDialogBox!.y + endGameDialogBox!.height).toBeLessThanOrEqual(569);
    const startCashOutsButton = page.getByRole("button", { name: "Start cash-outs" });
    const cancelButton = endGameDialog.getByRole("button", { name: "Cancel" });
    await expect(startCashOutsButton).toBeVisible();
    const startCashOutsBox = await startCashOutsButton.boundingBox();
    const cancelBox = await cancelButton.boundingBox();
    expect(startCashOutsBox).not.toBeNull();
    expect(cancelBox).not.toBeNull();
    expect(startCashOutsBox!.y + startCashOutsBox!.height).toBeLessThanOrEqual(cancelBox!.y);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(320);
    await startCashOutsButton.click();

    const cashOut = page.getByRole("spinbutton", {
      name: "Cash-out amount for Casey With A Long Name",
    });
    await cashOut.fill("20");
    await cashOut.blur();
    await expect(page.getByRole("button", { name: "See who pays" })).toBeEnabled();
    await page.getByRole("button", { name: "See who pays" }).click();
    await expect(
      page.getByRole("heading", { name: "Review who pays whom" }),
    ).toBeFocused();
    await expect(page.getByText("Room code", { exact: true })).toHaveCount(0);

    const [finalizeBox, editBox] = await page
      .getByRole("region", { name: "Ready to settle?" })
      .getByRole("button")
      .evaluateAll((buttons) =>
        buttons.map((button) => {
          const box = button.getBoundingClientRect();
          return { y: box.y, height: box.height };
        }),
      );
    expect(editBox.y).toBeGreaterThanOrEqual(finalizeBox.y + finalizeBox.height);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(320);
  });


});

test("recovers the same game after a real PWA offline navigation", async ({ page, browserName }, testInfo) => {
  test.skip(browserName !== "chromium", "Playwright does not expose WebKit service worker control; physical iOS PWA validation remains required.");
  test.slow();
  await checkPwaRecovery(page, testInfo.outputPath("pwa"));
});

test("recovers direct join on short screens without adding seats", async ({ browser, baseURL }) => {
  await runJoinDialogRecoveryFlow(browser, baseURL!);
});

test("rejects duplicate seats and failed local saves without changing the pot", async ({ page }) => {
  await runLocalSaveRecoveryFlow(page);
});
