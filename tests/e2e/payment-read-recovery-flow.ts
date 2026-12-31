import { allPayments, approveAll, fillBuyIn, requests, title, yourPayment } from "./room-helpers";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { createDeviceContext } from "./device-context";
import { writeFile } from "node:fs/promises";
import { failureDiagnostics } from "./failure-diagnostics";

const paymentStatusRead = "**/rest/v1/settlement_payments*";

async function createGame(host: Page, name: string) {
  await host.goto("/create");
  await host.locator("#create-name").fill("Casey");
  await host.locator("#create-game-name").fill(name);
  await fillBuyIn(host, "20");
  await host.getByRole("button", { name: "Start game", exact: true }).click();
  await expect(host.getByRole("heading", { name })).toBeVisible({ timeout: 15_000 });
}

async function joinGame(page: Page, gameUrl: string, name: string) {
  await page.goto(gameUrl);
  await page.locator("#join-prompt-name").fill(name);
  await page.getByRole("button", { name: /^Join for / }).click();
  await expect(page.locator("#join-prompt-name")).toHaveCount(0, { timeout: 15_000 });
}

/**
 * Hosted regression helper for F01. The caller owns its enclosing realtime spec.
 * It injects status-read failures separately for payer and recipient, proves
 * failed reads disable mutations, and reconciles later server changes on resume.
 */
export async function runPaymentReadRecoveryFlow(browser: Browser, baseURL: string) {
  const contexts = await Promise.all(
    [0, 1, 2].map(() => createDeviceContext(browser, { baseURL, reducedMotion: "reduce" })),
  );
  const [host, payer, recipient] = await Promise.all(contexts.map((context) => context.newPage()));
  const failedReaders = new Set<Page>();
  const diagnostics = failureDiagnostics([host, payer, recipient]);
  await diagnostics.ready;
  const { runtimeErrors, setPhase, navigate, duringRoute } = diagnostics;

  const paymentReadFailure = async (route: import("@playwright/test").Route) => duringRoute(route.request().frame().page(), async () => {
    if (route.request().method() !== "GET" || !failedReaders.has(route.request().frame().page())) return route.continue();
    // The failure is synthetic. Avoid an independent upstream fetch that can
    // finish against the old WebKit document while a reload commits.
    await route.fulfill({
      status: 400,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      json: { message: "Injected payment-status read failure" },
    });
  });

  try {
    setPhase("create/join");
    await createGame(host, "Payment status recovery");
    await joinGame(payer, host.url(), "Jordan");
    await joinGame(recipient, host.url(), "Taylor");
    await approveAll(host, 2);
    await expect(requests(host)).toHaveCount(0);

    setPhase("finalize");
    await host.getByRole("button", { name: "End game", exact: true }).click();
    await host.getByRole("button", { name: "Count chips" }).click();
    for (const [name, amount] of [["Casey", "30"], ["Jordan", "0"], ["Taylor", "30"]] as const) {
      const input = host.getByRole("spinbutton", { name: `Cash-out amount for ${name}` });
      await input.fill(amount);
      await input.blur();
    }
    await expect(host.getByText(/^All \$[\d,.]+ counted\.$/)).toBeVisible();
    await host.getByRole("button", { name: "See who pays", exact: true }).click();
    await host.getByRole("button", { name: "Looks right" }).click();

    const ledger = allPayments(payer);
    const everyone = (page: Page) => allPayments(page).getByRole("list", { name: "Everyone’s payments" }).getByRole("listitem");
    const opener = (page: Page) => allPayments(page).getByRole("button", { name: /(See all|Hide)$/ });
    const caseyPayment = yourPayment(payer, "Pay Casey");
    const taylorPayment = yourPayment(payer, "Pay Taylor");
    const notice = (page: Page) => page.getByRole("alert").filter({ hasText: /Payment status/ });
    await expect(title(payer)).toHaveText("You owe $20");
    for (const payment of [caseyPayment, taylorPayment]) await expect(payment).toContainText("$10");
    // One payment marked, one open: both kinds must survive a failed read.
    await caseyPayment.click();
    await expect(caseyPayment).toBeChecked();
    // Reload so the mark shown is one a status read confirmed.
    await navigate(payer, "payer confirmed reload", () => payer.reload());
    await expect(caseyPayment).toBeChecked();
    await expect(title(payer)).toHaveText("You owe $10");
    await expect(ledger).toContainText("1 of 2 payments done");

    let writesAfterFailure = 0;
    payer.on("request", (request) => {
      if (request.url().includes("/rest/v1/rpc/set_settlement_payment_status_guarded")) writesAfterFailure += 1;
    });
    // Someone else's payment is only listed, so its row has to say how sure it is.
    // Jordan's payment to Casey is that for Taylor.
    setPhase("other player's row");
    await expect(allPayments(recipient)).toContainText("1 of 2 payments done");
    await opener(recipient).click();
    await expect(everyone(recipient)).toHaveText([/Jordan pays Casey\s*\$10\s*✓ Paid/]);
    failedReaders.add(recipient);
    await recipient.route(paymentStatusRead, paymentReadFailure);
    await recipient.evaluate(() => window.dispatchEvent(new StorageEvent("storage")));
    await expect(everyone(recipient)).toHaveText([/Last recorded as sent/]);
    await navigate(recipient, "recipient status-less reload", () => recipient.reload());
    await opener(recipient).click();
    await expect(everyone(recipient)).toHaveText([/Status unavailable/]);
    failedReaders.delete(recipient);
    await recipient.unroute(paymentStatusRead, paymentReadFailure);
    await navigate(recipient, "recipient recovered reload", () => recipient.reload());

    setPhase("payer failure/reload");
    failedReaders.add(payer);
    await payer.route(paymentStatusRead, paymentReadFailure);

    // A refresh failure after a confirmed response must keep the last record,
    // label it stale, and remove mutation controls.
    await payer.evaluate(() => window.dispatchEvent(new StorageEvent("storage")));
    await expect(notice(payer)).toContainText("Payment status needs refresh");
    await expect(notice(payer)).toContainText("last recorded payment status");
    await expect(caseyPayment).toBeChecked();
    await expect(caseyPayment).toBeDisabled();
    await expect(taylorPayment).toBeDisabled();
    await expect(payer.getByRole("button", { name: "I paid Taylor $10" })).toBeDisabled();
    // Both payments are the payer's own, so there is no second list to open.
    await expect(opener(payer)).toHaveCount(0);
    await expect(ledger.getByRole("checkbox")).toHaveCount(0);
    await payer.screenshot({ path: test.info().outputPath("payment-status-stale.png"), fullPage: true });

    // A reload has no in-memory last read. It must remain unknown, rather than
    // becoming a confidently unpaid $20 debt or a zero-sent ledger.
    await navigate(payer, "payer reload", () => payer.reload());
    setPhase("payer recovery");
    await expect(notice(payer)).toContainText("Payment status unavailable");
    await expect(title(payer)).toHaveText("Your payments");
    await expect(caseyPayment).toBeDisabled();
    await expect(taylorPayment).toBeDisabled();
    await expect(ledger).not.toContainText("of 2 payments done");
    await expect(opener(payer)).toHaveCount(0);

    await payer.screenshot({ path: test.info().outputPath("payment-status-unavailable.png"), fullPage: true });
    failedReaders.delete(payer);
    await payer.getByRole("button", { name: "Retry payment status" }).click();
    await expect(caseyPayment).toBeChecked();
    await expect(taylorPayment).not.toBeChecked();
    await expect(ledger).toContainText("1 of 2 payments done");
    expect(writesAfterFailure).toBe(0);
    await taylorPayment.click();
    await expect(title(payer)).toHaveText("Down $20");
    await expect(payer.getByRole("button", { name: "Payments", exact: true })).toBeVisible();

    setPhase("recipient failure/resume");
    // Recipient-side refresh failures use the same neutral, non-actionable state.
    await expect(title(recipient)).toHaveText("Up $10");
    failedReaders.add(recipient);
    await recipient.route(paymentStatusRead, paymentReadFailure);
    await recipient.evaluate(() => window.dispatchEvent(new StorageEvent("storage")));
    await expect(notice(recipient)).toContainText("Payment status needs refresh");
    // The host changes the authoritative state while the recipient cannot
    // read it. Recovery must not depend on another Realtime event or a click.
    await expect(title(host)).toHaveText("Up $10");
    await host.getByRole("button", { name: "Payments", exact: true }).click();
    const marked = allPayments(host).getByRole("checkbox", { name: /^Jordan to Taylor/ });
    await expect(marked).toBeChecked();
    await marked.click();
    await expect(marked).not.toBeChecked();
    await expect(notice(recipient)).toContainText("Payment status needs refresh");
    failedReaders.delete(recipient);
    await recipient.evaluate(() => window.dispatchEvent(new Event("online")));
    const recipientPayment = recipient.getByRole("button", { name: "I got $10 from Jordan" });
    await expect(title(recipient)).toHaveText("You’re getting $10");
    await expect(recipientPayment).toBeEnabled();
    await marked.click();
    await expect(title(recipient)).toHaveText("Up $10", { timeout: 15_000 });
    failedReaders.add(recipient);

    await recipient.evaluate(() => window.dispatchEvent(new StorageEvent("storage")));
    await expect(notice(recipient)).toContainText("Payment status needs refresh");
    failedReaders.delete(recipient);
    await recipient.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(notice(recipient)).toHaveCount(0);
    await expect(title(recipient)).toHaveText("Up $10");

    // Keep this recipient foreground and online while forwarding its Realtime
    // subscription except for payment-table frames. Its next state must come
    // from the bounded authoritative HTTP reconciliation, not a browser event.
    setPhase("recipient reload/dropped frames");
    let droppedPaymentFrames = 0;
    let paymentChannelReady = false;
    await contexts[2].routeWebSocket(/\/realtime\/v1\/websocket/, (socket) => {
      const server = socket.connectToServer();
      server.onMessage((message) => {
        let frame;
        try { frame = JSON.parse(String(message)); } catch { /* Forward non-JSON frames unchanged. */ }
        const event = Array.isArray(frame) ? frame[3] : frame?.event;
        const payload = Array.isArray(frame) ? frame[4] : frame?.payload;
        if (event === "phx_reply" && payload?.status === "ok" && payload.response?.postgres_changes?.some((binding: { table?: string }) => binding.table === "settlement_payments")) paymentChannelReady = true;
        if (event === "postgres_changes" && payload?.data?.table === "settlement_payments") {
          droppedPaymentFrames += 1;
          return;
        }
        socket.send(message);
      });
    });
    await navigate(recipient, "recipient reload", () => recipient.reload());
    setPhase("recipient dropped-frame reconciliation");
    await expect(title(recipient)).toHaveText("Up $10");
    await expect.poll(() => paymentChannelReady, { timeout: 15_000 }).toBe(true);
    await expect(marked).toBeChecked();
    await marked.click();
    await expect.poll(() => droppedPaymentFrames, { timeout: 15_000 }).toBeGreaterThan(0);
    await expect(recipientPayment).toBeVisible({ timeout: 12_000 });
    await expect(recipientPayment).toBeVisible();
    if (runtimeErrors.length || diagnostics.report().retiredReads.length) await writeFile(test.info().outputPath("network-diagnostics.json"), JSON.stringify(diagnostics.report(), null, 2));
    expect(diagnostics.unhandledErrors(), "Independent devices must not leave uncaught browser errors").toEqual([]);
  } catch (error) {
    // Preserve the original assertion if browser teardown also fails.
    console.error("Payment-read recovery failed before teardown:", error);
    const report = JSON.stringify(diagnostics.report(), null, 2);
    console.error("WebKit failure diagnostics:", report);
    try { await writeFile(test.info().outputPath("network-diagnostics.json"), report); } catch { /* Preserve the original failure. */ }
    throw error;
  } finally {
    await Promise.all([payer, recipient].map(page => page.unrouteAll({ behavior: "ignoreErrors" })));
    await Promise.all(contexts.map(async (context, index) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          context.close(),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error(`Payment-read context ${index} did not close within 10 seconds.`)), 10_000);
          }),
        ]);
      } finally { if (timer) clearTimeout(timer); }
    }));
  }
}
