import { runLocalSaveRecoveryFlow } from "./local-save-recovery-flow";
import { runJoinDialogRecoveryFlow } from "./join-dialog-recovery-flow";
import { checkCalculatorValidation } from "./audit-fixes-flow";
import { runHostPlayerFlow } from "./host-player-flow";
import { runSettlementUxFlow } from "./settlement-ux-flow";
import { runDiscrepancyRoundingFlow } from "./discrepancy-rounding-flow";
import { expect, test } from "@playwright/test";
import { checkPwaRecovery } from "./pwa-flow";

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
    await page.locator("#create-buy-in").fill("20");
    await page.getByRole("button", { name: "Create game", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Local connection recovery" })).toBeVisible();
    const gameUrl = page.url();

    try {
      await context.setOffline(true);
      await page.evaluate(() => window.dispatchEvent(new Event("offline")));
      await expect(page.getByText(/You’re offline|Reconnecting to live updates/)).toHaveCount(0);
      const table = page.getByRole("region", { name: "At the table" });
      await table.getByRole("button", { name: "Add player", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Add a player" });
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
    await expect(page.getByRole("region", { name: "At the table" }).getByRole("listitem").filter({ hasText: "Jordan" })).toBeVisible();
  });

  test("shows the landing page and validates an incomplete game form", async ({ page }) => {
    await page.goto("/");

    await expect(page.getByRole("heading", { level: 1, name: "Settle up after poker night." })).toBeVisible();
    await expect(page).toHaveTitle(/Home Poker Buy-In Tracker/);
    const hostLink = page.getByRole("link", { name: "Host a game", exact: true });
    await expect(hostLink).toHaveAttribute("href", "/create");
    await expect(page.getByRole("link", { name: "Join a table", exact: true })).toHaveAttribute("href", "/join");
    await hostLink.press("Enter");
    await expect(page).toHaveURL(/\/create$/);

    await page.getByRole("button", { name: "Create game" }).click();
    await expect(page.getByText("Enter your name.")).toBeVisible();
    await expect(page.locator("#create-name")).toBeFocused();
    await expect(page.getByText("Enter a game name.")).toBeVisible();
    await expect(page.getByText("Enter the buy-in.", { exact: true })).toBeVisible();
    await expect(page.locator("#create-buy-in")).toHaveAccessibleDescription(/Enter the buy-in\./);
  });

  test("opens Join from the homepage and keeps footer destinations clickable", async ({ page }) => {
    await page.goto("/");
    await page.evaluate(() => document.fonts.ready);
    await page.getByRole("link", { name: "Join a table", exact: true }).click();
    await expect(page).toHaveURL(/\/join$/);
    await expect(page.getByRole("textbox", { name: "Room code" })).toBeVisible();
    await page.goBack();
    const footer = page.getByRole("navigation", { name: "Footer navigation" });
    await footer.getByRole("link", { name: "Privacy" }).click();
    await expect(page).toHaveURL(/\/privacy$/);
    await page.goBack();
    const tools = page.getByRole("navigation", { name: "Poker tools" });
    await expect(tools.getByRole("link", { name: "Poker night planner" })).toHaveAttribute("href", "/poker-night-planner");
    await tools.getByRole("link", { name: "Settlement calculator" }).click();
    await expect(page).toHaveURL(/\/poker-settlement-calculator$/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("keeps invalid buy-in text visible and explains how to correct it", async ({ page }) => {
    await page.goto("/create");

    await expect(page.locator("#create-name")).toHaveAttribute("maxlength", "32");
    const gameName = page.getByRole("textbox", { name: "Game name", exact: true });
    const create = page.getByRole("button", { name: "Create game", exact: true });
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
    await page.getByRole("button", { name: "Create game" }).click();
    await expect(buyIn).toHaveAttribute("aria-invalid", "true");
    await expect(page).toHaveURL(/create/);
    await buyIn.fill("20.50");
    await expect(buyIn).toHaveValue("20.50");
    await expect(page.getByText(/your opening buy-in of \$20\.50 will be recorded/i)).toBeVisible();
    const openingBuyIn = page.getByRole("checkbox", { name: "Add my opening buy-in" });
    await expect(openingBuyIn).toHaveAccessibleDescription(/your opening buy-in of \$20\.50 will be recorded/i);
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
    expect(checkboxColor).toEqual([23, 44, 66, 255]);
    await openingBuyIn.uncheck();
    await expect(openingBuyIn).toHaveAccessibleDescription("Host without an opening buy-in. You can buy in later.");
    await expect(page.locator('label:has(input[aria-describedby="host-playing-help"]) + #host-playing-help')).toBeVisible();
  });

  test("lets a host resume an active game from setup without clearing site data", async ({ page }) => {
    let pushConfigRequests = 0;
    page.on("request", request => {
      if (new URL(request.url()).pathname === "/api/push/config") pushConfigRequests += 1;
    });
    await page.goto("/create");
    await page.locator("#create-name").fill("Casey");
    const table = "Sunday night at Christopher’s place";
    await page.locator("#create-game-name").fill(table);
    await page.locator("#create-buy-in").fill("20");
    await page.getByRole("button", { name: "Create game" }).click();

    await expect(page).toHaveURL(/\/game\/[A-HJ-NP-Z2-9]{6}$/);
    const gameUrl = page.url();
    await page.goto("/create");

    const resume = page.getByRole("region", { name: "Resume active game" });
    await expect(resume).toContainText("Active game waiting");
    await page.setViewportSize({ width: 320, height: 568 });
    await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
    await expect(page.locator("html")).toHaveCSS("font-size", "32px");
    await page.evaluate(() => document.fonts.ready);
    const title = resume.getByText(table, { exact: true });
    await expect(title).toBeVisible();
    expect(await title.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)).toBe(true);
    await expect(page.locator("html")).toHaveJSProperty("scrollWidth", 320);
    await resume.getByRole("button", { name: "Resume game" }).click();

    await expect(page).toHaveURL(gameUrl);
    await expect(page.getByRole("heading", { name: table })).toBeVisible();
    await page.getByRole("link", { name: "Mainpot home" }).click();
    const savedGame = page.getByRole("region", { name: "Resume a saved game" });
    await savedGame.getByRole("button", { name: `Resume game ${table}` }).click();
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
    await page.locator("#create-buy-in").fill("20");
    await page.getByRole("button", { name: "Create game" }).click();

    await expect(page.getByRole("heading", { name: "Keep Mainpot one tap away." })).toBeVisible();
    const acquisitionPrompt = page.getByRole("region", { name: "How did you hear about Mainpot?" });
    const inviteButton = page.getByRole("button", { name: "On this device" });
    await expect(acquisitionPrompt).toBeVisible();
    expect(await inviteButton.evaluate((invite, prompt) => Boolean(
      invite.compareDocumentPosition(prompt as Node) & Node.DOCUMENT_POSITION_FOLLOWING,
    ), await acquisitionPrompt.elementHandle())).toBe(true);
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
    await page.locator("#create-buy-in").fill("20");
    await page.getByRole("button", { name: "Create game" }).click();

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
    await page.locator("#create-buy-in").fill("20");
    await page.getByRole("button", { name: "Create game" }).click();

    await expect(page).toHaveURL(/\/game\/[A-HJ-NP-Z2-9]{6}$/);
    const roomCode = page.url().split("/").pop()!;
    await expect(page.getByRole("heading", { name: "Friday test game" })).toBeVisible();
    await expect(page.getByText(roomCode, { exact: true })).toHaveCount(0);
    await expect(page.getByText("Room code", { exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "On this device" }).click();
    const inviteDialog = page.getByRole("dialog", { name: "This table stays in this browser" });
    await expect(inviteDialog).toContainText("Use this device to play.");
    await inviteDialog.getByRole("button", { name: "Close table details" }).click();
    await expect(page.getByText("Saved on this device · live sync is off")).toBeVisible();

    await expect(page.getByText("Pot", { exact: true }).locator("..").getByText("$20.00", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add a rebuy" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Buy in ·/ })).toHaveCount(0);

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
    await expect(page.getByRole("heading", { name: "Cash-outs", exact: true })).toBeVisible();
    await expect(page.getByText(roomCode, { exact: true })).toHaveCount(0);
    await expect(page.getByText("Room code", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: "0 of 1 cash-outs entered" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Review settlement" })).toBeDisabled();

    const cashOut = page.getByRole("spinbutton", { name: "Cash-out amount for Casey" });
    await cashOut.fill("20");
    await cashOut.blur();
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
    await expect(page.getByText("Totals match", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Review settlement" }).click();

    const finalizeButton = page.getByRole("button", { name: "Lock settlement" });
    const editCashOutsButton = page.getByRole("button", { name: "Edit cash-outs" });
    const fullPlan = page.locator('[data-testid="full-settlement-plan"]');
    const fullPlanSummary = fullPlan.locator(":scope > summary");
    await expect(fullPlan).toHaveJSProperty("open", false);
    await expect(page.getByText("Locking makes cash-outs final and opens payment tracking.")).toBeVisible();
    await expect(editCashOutsButton).toBeVisible();
    await expect(page.locator('section[aria-labelledby="your-settlement-heading"]')).toHaveCount(0);
    await fullPlanSummary.click();
    await expect(fullPlan.getByRole("heading", { name: "Net results" })).toBeVisible();
    await fullPlanSummary.click();
    expect(await finalizeButton.evaluate((button, plan) => Boolean(
      button.compareDocumentPosition(plan as Node) & Node.DOCUMENT_POSITION_FOLLOWING,
    ), await fullPlan.elementHandle())).toBe(true);

    await editCashOutsButton.click();
    await expect(cashOut).toBeVisible();
    await page.getByRole("button", { name: "Review settlement" }).click();

    await page.getByText("Change payment method", { exact: true }).click();
    await page.getByRole("radio", { name: /Payments through one player/ }).check();
    await expect(page.locator("#final-bank-player-select")).toContainText("Casey");

    await finalizeButton.click();
    await expect(page.getByRole("alertdialog", { name: "Lock the final settlement?" })).toBeVisible();
    await page.getByRole("alertdialog").getByRole("button", { name: "Lock settlement" }).click();
    await expect(page.getByText("Ended", { exact: true })).toBeVisible();
    const personalPayments = page.getByRole("region", { name: "You're square" });
    await expect(personalPayments).not.toContainText("Your net result");
    await expect(personalPayments.getByRole("status")).toHaveText("No payment needed.");
    const gameCardButton = page.getByRole("button", { name: "Customize and share your game card" });
    await expect(gameCardButton).toBeVisible();
    await expect(gameCardButton.locator("svg[viewBox='0 0 1080 1920']")).toBeVisible();
    await expect(gameCardButton.getByText("Customize & share", { exact: true })).toBeVisible();
    await expect(page.locator('[data-recap-reveal]')).toHaveCount(0);
    const ledger = page.getByTestId("payment-ledger");
    const ledgerSummary = ledger.locator(":scope > summary");
    await expect(ledgerSummary).toContainText("All table payments");
    await expect(ledger).toHaveJSProperty("open", false);
    await expect(page.getByRole("radio", { name: /Payments through one player/ })).toHaveCount(0);
    await ledgerSummary.click();
    await expect(ledger.getByText("Casey collects and pays.")).toBeVisible();
    await expect(ledger.getByRole("combobox")).toHaveCount(0);
    await page.reload();
    await ledgerSummary.click();
    await expect(ledger.getByText("Casey collects and pays.")).toBeVisible();
    await ledgerSummary.click();
    const feedbackPrompt = page.getByText("How easy was Mainpot to use?", { exact: true });
    await expect(feedbackPrompt).toBeVisible();
    const startAnother = page.getByRole("button", { name: "Start another table", exact: true });
    expect(await feedbackPrompt.evaluate((prompt, button) => Boolean(
      prompt.compareDocumentPosition(button as Node) & Node.DOCUMENT_POSITION_PRECEDING,
    ), await startAnother.elementHandle())).toBe(true);
    await page.getByRole("button", { name: "4 of 5", exact: true }).click();
    const feedback = page.getByRole("region", { name: "Feedback" });
    await expect(feedback.getByRole("status")).toContainText("Thanks for the rating.");
    await expect(feedback.getByRole("link", { name: "Tell us more" })).toHaveAttribute("href", "/feedback");
    await expect(feedbackPrompt).toHaveCount(0);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("ante_store")!).feedback.map((entry: { score: number }) => entry.score))).toEqual([4]);
    await ledgerSummary.click();
    await expect(ledger).toHaveJSProperty("open", true);
    await expect(page.getByText("Settlement locked", { exact: true })).toBeVisible();
    const paymentRecord = ledger.locator("details").filter({ hasText: "View payment record" });
    await expect(ledger.getByRole("button", { name: "Copy payment record" })).toBeVisible();
    await expect(ledger.getByRole("button", { name: "Share payment record" })).toBeVisible();
    await ledger.getByRole("button", { name: "Copy payment record" }).click();
    await expect(paymentRecord).not.toHaveAttribute("open", "");
    await paymentRecord.getByText("View payment record", { exact: true }).click();
    await expect(paymentRecord).toHaveAttribute("open", "");
    const recapButton = page.getByRole("button", { name: "Customize and share your game card" });
    expect(await ledger.evaluate((record, card) => Boolean(
      record.compareDocumentPosition(card as Node) & Node.DOCUMENT_POSITION_FOLLOWING,
    ), await recapButton.elementHandle())).toBe(true);

    await recapButton.click();
    const recapDialog = page.getByRole("dialog", { name: "Your game card" });
    await expect(recapDialog).toBeVisible();
    await expect(page.getByRole("button", { name: /Share (your story|game card)/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /save.*image/i })).toHaveCount(0);
    await recapDialog.getByText("Customize stats", { exact: true }).click();
    await expect(page.getByRole("checkbox", { name: "Show amounts and losses" })).toBeVisible();
    await expect(page.getByRole("checkbox", { name: "Show player names" })).toHaveCount(0);
    const recapGraphic = recapDialog.locator("svg[viewBox='0 0 1080 1920']");
    await expect(recapDialog.locator('[data-recap-reveal]')).toHaveCount(0);
    await expect(recapGraphic).toContainText(/The Break-Even Baron|The Table Celebrity|The Group Chat Correspondent/);
    await expect(page.getByRole("button", { name: "Try another title" })).toHaveCount(0);
    await expect(recapGraphic).toContainText("1 player at the table.");
    await expect(recapGraphic).not.toContainText("Friday test game");
    await expect(recapGraphic).not.toContainText("Casey");
    await expect(page.getByRole("checkbox", { name: "Show amounts and losses" })).not.toBeChecked();
    await expect(recapGraphic).not.toContainText("$");
    await expect(recapGraphic).not.toContainText("NET RESULT");
    await expect(recapGraphic).not.toContainText("The Break-Even Baron");
    await expect(recapGraphic).toContainText(/The Table Celebrity|The Group Chat Correspondent/);
    await page.getByRole("checkbox", { name: "Show player count" }).uncheck();
    await expect(recapGraphic).not.toContainText("PLAYERS");
    await page.getByRole("checkbox", { name: "Show game duration" }).uncheck();
    await expect(recapGraphic).not.toContainText("DURATION");
    await page.getByRole("checkbox", { name: "Show amounts and losses" }).check();
    await expect(recapGraphic).toContainText("$20");

    await expect(page.getByRole("checkbox", { name: "Show dollar amounts" })).toHaveCount(0);
    await expect(page.getByRole("checkbox", { name: "Show losses" })).toHaveCount(0);
    await expect(page.getByText("Who gets the card?", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Choose a layout", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Tap for another", { exact: true })).toHaveCount(0);
    await page.evaluate(() => Object.defineProperty(navigator, "share", { configurable: true, value: undefined }));
    const imageDownload = page.waitForEvent("download");
    await page.getByRole("button", { name: /Share (your story|game card)/ }).click();
    const imageStream = await (await imageDownload).createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of imageStream!) chunks.push(Buffer.from(chunk));
    const png = Buffer.concat(chunks);
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([2160, 3840]);

    await page.getByRole("button", { name: "Close game recap" }).click();
    await recapButton.click();
    await expect(recapDialog.locator('[data-recap-reveal]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Skip reveal' })).toHaveCount(0);
    await expect(recapGraphic).not.toContainText("$");
    await expect(recapDialog.getByRole("checkbox", { name: "Show amounts and losses" })).not.toBeChecked();
    await recapDialog.getByText("Customize stats", { exact: true }).click();
    await expect(page.getByRole('checkbox', { name: 'Show player count' })).not.toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'Show game duration' })).not.toBeChecked();
    await page.getByRole('button', { name: 'Close game recap' }).click();

    await expect(page.getByRole("button", { name: "Edit cash-outs" })).toHaveCount(0);
    await expect(page.getByRole("spinbutton", { name: "Cash-out amount for Casey" })).toHaveCount(0);
  });

  test("auto-approves a host rebuy in local mode", async ({ page }) => {
    await page.goto("/create");
    await page.locator("#create-name").fill("Casey");
    await page.locator("#create-game-name").fill("Host rebuy game");
    await page.locator("#create-buy-in").fill("20");
    await page.getByRole("button", { name: "Create game" }).click();

    await page.getByRole("button", { name: "Add a rebuy" }).click();
    const rebuyDialog = page.getByRole("dialog", { name: "Add a rebuy" });
    await expect(rebuyDialog.getByText("Record new chips received from the table’s bank.", { exact: true })).toBeVisible();
    await expect(
      rebuyDialog.getByRole("checkbox", { name: "Someone else paid and I still owe them" }),
    ).toHaveCount(0);
    await page.getByRole("spinbutton", { name: "Rebuy amount" }).fill("15");
    await page.getByRole("button", { name: "Add rebuy" }).click();

    await expect(page.getByText("Rebuy added", { exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "Needs approval" })).toHaveCount(0);
    await expect(
      page.getByText("Pot", { exact: true }).locator("..").getByText("$35.00", { exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "End game" })).toBeEnabled();
  });

  test("requires an explicit allocation when completed cash-outs do not reconcile", async ({ page }) => {
    await page.goto("/create");
    await page.locator("#create-name").fill("Casey");
    await page.locator("#create-game-name").fill("Discrepancy test game");
    await page.locator("#create-buy-in").fill("20");
    await page.getByRole("button", { name: "Create game" }).click();

    await page.getByRole("button", { name: "End game" }).click();
    await page.getByRole("button", { name: "Start cash-outs" }).click();
    const cashOut = page.getByRole("spinbutton", { name: "Cash-out amount for Casey" });
    await cashOut.fill("19");
    await cashOut.blur();

    await expect(page.getByText(/\$[\d,.]+ (short|over) in cash-outs/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Resolve $1.00 difference" })).toBeEnabled();
    await page.getByRole("button", { name: "Resolve $1.00 difference" }).click();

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
    const personalPayments = page.getByRole("region", { name: "You're square" });
    await expect(personalPayments).not.toContainText("Your net result");
    await expect(personalPayments.getByRole("status")).toHaveText("No payment needed.");
    await expect(page.getByText("+$1.00 discrepancy adjustment · was -$1.00", { exact: true })).toBeVisible();

    const ledger = page.getByTestId("payment-ledger");
    await ledger.locator(":scope > summary").click();
    const paymentRecord = ledger.locator("details").filter({ hasText: "View payment record" });
    await paymentRecord.getByText("View payment record", { exact: true }).click();
    await expect(paymentRecord.locator("pre")).toContainText(
      "Casey: -$1.00 +$1.00 discrepancy → $0.00",
    );
    await expect(paymentRecord.locator("pre")).toContainText("Final results:");
  });

  test("keeps the complete game flow usable on a 320px-wide screen", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/create");
    await page.locator("#create-name").fill("Casey With A Long Name");
    await page.locator("#create-game-name").fill("Wednesday Night Very Long Poker Game");
    await page.locator("#create-buy-in").fill("20");
    await page.getByRole("button", { name: "Create game" }).click();

    const invite = page.getByRole("button", { name: "On this device" });
    await expect(invite).toBeInViewport();
    const acquisition = page.getByRole("region", { name: "How did you hear about Mainpot?" });
    expect(await acquisition.evaluate((survey, button) => Boolean(
      survey.compareDocumentPosition(button as Node) & Node.DOCUMENT_POSITION_PRECEDING,
    ), await invite.elementHandle())).toBe(true);
    await expect(acquisition.getByRole("button", { name: "Personal invite" })).toBeVisible();

    await invite.click();
    const inviteDialog = page.getByRole("dialog", { name: "This table stays in this browser" });
    await expect(inviteDialog).toBeVisible();
    await expect(inviteDialog.getByRole("button", { name: "Close table details" })).toBeFocused();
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
    await addPlayer.getByRole("button", { name: "Cancel", exact: true }).press("Enter");
    await expect(page.getByRole("region", { name: "At the table" }).getByRole("button", { name: "Add player" })).toBeFocused();

    await page.getByRole("button", { name: "Add a rebuy" }).click();
    const rebuyDialog = page.getByRole("dialog", { name: "Add a rebuy" });
    await expect(rebuyDialog).toBeVisible();
    const rebuyBox = await rebuyDialog.boundingBox();
    expect(rebuyBox).not.toBeNull();
    expect(rebuyBox!.y).toBeGreaterThanOrEqual(0);
    expect(rebuyBox!.y + rebuyBox!.height).toBeLessThanOrEqual(569);
    await rebuyDialog.getByRole("button", { name: "Cancel rebuy" }).click();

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
    await expect(page.getByRole("button", { name: "Review settlement" })).toBeEnabled();
    await page.getByRole("button", { name: "Review settlement" }).click();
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

  test("offers a direct mobile path to the standalone calculator", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/poker-settlement-calculator");

    const firstPlayer = page.locator("#player-1");
    await expect(firstPlayer).toBeVisible();
    await expect(firstPlayer).toBeInViewport();
    await expect(page.getByRole("link", { name: "How settlement works" })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(320);
  });

  test("lets a visitor clear the calculator example and use the keyboard skip link", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/poker-settlement-calculator");
    const skipLink = page.getByRole("link", { name: "Skip to content" });
    // WebKit follows the platform setting that may skip links during Tab navigation.
    await skipLink.focus();
    await expect(skipLink).toBeInViewport();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("main")).toBeFocused();
    await page.getByRole("button", { name: "Clear example" }).click();
    await expect(page.locator("#player-1")).toBeFocused();
    await expect(page.locator("#calculator").getByRole("textbox")).toHaveCount(6);
    await page.locator("#player-1").fill("Alex");
    await page.locator("#player-2").fill("Sam");
    await page.getByLabel("Money in for Alex").fill("20");
    await page.getByLabel("Money in for Sam").fill("20");
    await page.getByLabel("Final stack for Alex").fill("30");
    await page.getByLabel("Final stack for Sam").fill("10");
    await page.getByRole("link", { name: "Review results", exact: true }).press("Enter");
    const results = page.getByRole("complementary", { name: "Settlement results" });
    await expect(results).toBeFocused();
    await expect(results.getByRole("status")).toHaveText("Totals match");
    await expect(results.getByRole("listitem")).toHaveText([/Sam.*Alex.*\$10\.00/]);
  });

});

test("does not show a settlement for invalid calculator amounts", async ({ page }) => {
  await checkCalculatorValidation(page);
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
