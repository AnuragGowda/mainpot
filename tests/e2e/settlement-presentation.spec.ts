import { readFile, writeFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { MAX_CURRENCY_AMOUNT } from "../../lib/currency-input";
import type { GameSnapshot } from "../../lib/types";

const gameId = "settlement-fixture";
const hostSession = "settlement-fixture-host";
const tableName = "Private Settlement Table";
const hostName = "Aleksandra Wiśniewska-Kowalczyk";
const amount = MAX_CURRENCY_AMOUNT;
const maxAmount = "$99,999,999.99";
const total = "$599,999,999.94";
const trackingHelp = "Mark sent after you pay outside Mainpot. Uncheck to undo.";
const incomingHelp = "Record payments after you receive them outside Mainpot. Uncheck to undo.";
const mixedHelp = "Record payments after you send or receive them outside Mainpot. Uncheck to undo.";
const tableTrackingHelp = "Check after players pay each other outside Mainpot. Uncheck to undo.";

type SharedCard = { dataUrl: string; caption: string };

declare global {
  interface Window {
    __mainpotTestRecapCards?: SharedCard[];
  }
}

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
  await page.addInitScript(({ fixture: { game, ...snapshot }, sessionId }) => {
    if (localStorage.getItem("ante_store")) return;
    localStorage.setItem("ante_session_id", sessionId);
    localStorage.setItem("ante_store", JSON.stringify({ ...snapshot, games: [game], feedback: [] }));
    // Simulate legacy preferences capable of enabling amounts before explicit opt-in.
    sessionStorage.setItem(`mainpot:recap-privacy:v1:${JSON.stringify([game.id, "seat-1"])}`,
      JSON.stringify({ showDollarAmounts: true, showPlayerNames: true, showLosses: true }));
  }, { fixture, sessionId });
  await page.goto("/game/SET234");
  await expect(page.getByRole("heading", { name: tableName })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

async function noHorizontalScroll(page: Page) {
  expect(await page.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )).toBeLessThanOrEqual(1);
}

async function changedPixelRatio(page: Page, first: Buffer, second: Buffer) {
  return page.evaluate(async ([left, right]) => {
    async function pixels(source: string) {
      const image = new Image();
      image.src = `data:image/png;base64,${source}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d")!;
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      return context.getImageData(0, 0, canvas.width, canvas.height).data;
    }
    const [a, b] = await Promise.all([pixels(left), pixels(right)]);
    let changed = 0;
    for (let index = 0; index < a.length; index += 4) {
      if (Math.abs(a[index] - b[index]) > 8 || Math.abs(a[index + 1] - b[index + 1]) > 8 ||
        Math.abs(a[index + 2] - b[index + 2]) > 8) changed++;
    }
    return (changed * 4) / a.length;
  }, [first.toString("base64"), second.toString("base64")]);
}

async function lockSettlement(page: Page) {
  const lock = page.getByRole("button", { name: "Lock settlement", exact: true });
  await lock.click();
  const confirm = page.getByRole("alertdialog", { name: "Lock the final settlement?" });
  await expect(confirm).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(lock).toBeFocused();
  await lock.press("Enter");
  await confirm.getByRole("button", { name: "Lock settlement", exact: true }).click();
  await expect(page.getByText("Ended", { exact: true })).toBeVisible();
}

for (const width of [320, 390, 1440]) {
  const height = width === 320 ? 568 : width === 390 ? 844 : 900;
  test.describe(`settlement at ${width}px`, () => {
    test.use({ viewport: { width, height }, reducedMotion: "reduce" });

    test("fits and validates exact money, then leads with transfers and one ledger", async ({ page }, info) => {
      await seed(page);
      const cashOuts = page.getByRole("region", { name: "Cash-outs", exact: true });
      const inputs = cashOuts.getByRole("spinbutton");
      await expect(inputs).toHaveCount(12);
      await expect(inputs.last()).toHaveValue("99999999.99");
      await expect(page.locator("dl").getByText(total, { exact: true })).toHaveCount(2);
      await page.screenshot({ path: info.outputPath("entry.png") });

      const text = await page.addStyleTag({ content: "html { font-size: 200% !important; --settlement-safe-area-bottom: 34px; --safe-area-top: 47px; }" });
      await expect(page.locator("html")).toHaveCSS("font-size", "32px");
      if (width === 320) await expect(page.locator("dl dd").first()).toHaveCSS("font-size", "28px");
      await expect(page.locator("dl").getByText(total, { exact: true })).toHaveCount(2);
      for (const value of await page.locator("dl dd").all()) {
        expect(await value.evaluate((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return {
            overflows: el.scrollWidth > el.clientWidth + 1,
            ellipsis: getComputedStyle(el).textOverflow === "ellipsis",
            lines: range.getClientRects().length,
          };
        })).toEqual({ overflows: false, ellipsis: false, lines: 1 });
      }
      await noHorizontalScroll(page);
      await page.screenshot({ path: info.outputPath("reconciliation-200.png") });

      await inputs.first().focus();
      for (let index = 1; index < 12; index++) await page.keyboard.press("Tab");
      await expect(inputs.last()).toBeFocused();
      const footer = page.locator('[data-focus-obstacle="bottom"]');
      await expect.poll(async () => {
        const input = (await inputs.last().boundingBox())!;
        const bar = (await footer.boundingBox())!;
        return input.y >= 47 && input.y + input.height <= bar.y + 1;
      }).toBe(true);
      expect((await footer.boundingBox())!.height).toBeLessThan(height * 0.39);
      await page.screenshot({ path: info.outputPath("last-field-200.png") });
      const inputFit = await inputs.last().evaluate((element: HTMLInputElement) => {
        const style = getComputedStyle(element);
        const canvas = document.createElement("canvas").getContext("2d")!;
        canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        const width = element.getBoundingClientRect().width
          - parseFloat(style.paddingInlineStart) - parseFloat(style.paddingInlineEnd)
          - parseFloat(style.borderInlineStartWidth) - parseFloat(style.borderInlineEndWidth);
        return { available: width, text: canvas.measureText(element.value).width };
      });
      expect(inputFit.available).toBeGreaterThanOrEqual(inputFit.text);

      await text.evaluate((element) => (element as HTMLElement).remove());
      await inputs.last().fill("100000000");
      await inputs.last().blur();
      await expect(cashOuts.getByRole("alert")).toHaveText(`Enter an amount no greater than ${maxAmount}.`);
      await inputs.last().fill("99999999.999");
      await inputs.last().blur();
      await expect(cashOuts.getByRole("alert")).toHaveText(`Enter an amount no greater than ${maxAmount}.`);
      await inputs.last().fill("12.345");
      await inputs.last().blur();
      await expect(cashOuts.getByRole("alert")).toHaveText("Use a decimal amount with no more than two decimal places.");
      await inputs.last().fill("99999999.99");
      await inputs.last().blur();
      await expect(cashOuts.getByRole("alert")).toHaveCount(0);
      await page.getByRole("button", { name: "Review settlement" }).click();

      const preview = page.getByRole("region", { name: "Review who pays whom" });
      const methodDisclosure = page.locator("summary").filter({ hasText: "Change payment method" });
      const bankMethod = page.getByRole("radio", { name: /Payments through one player/ });
      await expect(preview).toContainText("6 proposed payments · Direct payments");
      await expect(preview.getByText(maxAmount, { exact: true })).toHaveCount(6);
      await expect(bankMethod).toBeHidden();
      await expect(page.getByRole("button", { name: "Start another table" })).toHaveCount(0);
      await page.screenshot({ path: info.outputPath("review.png"), fullPage: true });
      await methodDisclosure.press("Enter");
      await expect(page.getByText(/buy-ins already collected in cash/)).toBeVisible();
      await bankMethod.check();
      await expect(preview).toContainText(`Through ${hostName}`);
      await page.getByRole("radio", { name: /Direct payments/ }).check();
      await lockSettlement(page);

      const personal = page.locator('section[aria-labelledby="your-settlement-heading"]');
      const ledger = page.locator("#payment-ledger");
      const mark = personal.getByRole("checkbox", { name: /^Mark(?:ed)? sent:/ });
      await expect(personal.getByText("Mark sent", { exact: true })).toBeVisible();
      await expect(personal.getByText(trackingHelp, { exact: true })).toBeVisible();
      await expect(personal.getByRole("heading")).toHaveText(`You owe ${maxAmount}`);
      await expect(personal).not.toContainText("Your net result");
      await mark.press("Space");
      await expect(personal.getByRole("heading")).toHaveText("You're square");
      await expect(personal.getByRole("status")).toHaveText("All your payments are marked sent.");
      await expect(personal).toContainText(`Your net result: -${maxAmount}`);
      await expect(ledger.locator("summary").first()).toContainText("1 of 6 payments marked sent");
      await page.screenshot({ path: info.outputPath("ended.png"), fullPage: true });
      await ledger.locator(":scope > summary").click();
      await expect(ledger.getByRole("heading", { name: "Net results" })).toBeVisible();
      await expect(ledger.getByRole("button", { name: "Copy payment record" })).toBeVisible();
      await expect(mark).toBeChecked();
      await expect(ledger.getByRole("listitem").filter({ hasText: hostName }).filter({ hasText: "Marked sent" })).toHaveCount(1);
      await expect(ledger.getByRole("checkbox")).toHaveCount(5);
      await expect(page.getByText(trackingHelp, { exact: true })).toHaveCount(1);
      await expect(page.getByTestId("full-settlement-plan")).toHaveCount(0);
      await noHorizontalScroll(page);
    });

    test("shares the actual private PNG and caption until explicitly opted in", async ({ page }, info) => {
      await page.addInitScript(() => {
        const captures: SharedCard[] = [];
        window.__mainpotTestRecapCards = captures;
        Object.defineProperty(navigator, "canShare", { value: () => true, configurable: true });
        Object.defineProperty(navigator, "share", {
          configurable: true,
          value: async ({ files, text }: ShareData) => {
            const dataUrl = await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result));
              reader.onerror = reject;
              reader.readAsDataURL(files![0]);
            });
            captures.push({ dataUrl, caption: text! });
          },
        });
      });
      await seed(page);
      await page.getByRole("button", { name: "Review settlement" }).click();
      await lockSettlement(page);

      const open = page.getByRole("button", { name: "Customize and share your game card" });
      await open.press("Enter");
      const dialog = page.getByRole("dialog", { name: "Your game card" });
      const close = dialog.getByRole("button", { name: "Close game recap" });
      const amounts = dialog.getByRole("checkbox", { name: "Show amounts and losses" });
      const share = dialog.getByRole("button", { name: "Share game card" });
      const preview = dialog.getByRole("img");
      const sensitive = /\$|MY NET RESULT|TABLE BUY-IN|Table Sponsor|finished the game down/i;
      const names = /Private Settlement Table|Wiśniewska|OberhauserWettsten|SET234/;
      await expect(close).toBeFocused();
      await page.keyboard.press("Shift+Tab");
      await expect(share).toBeFocused();
      await expect(amounts).not.toBeChecked();
      await expect(preview).not.toContainText(sensitive);
      await expect(preview).not.toHaveAccessibleName(sensitive);
      await expect(preview).not.toContainText(names);
      await expect(preview).toContainText("Mainpot");
      const wordmark = await readFile("public/illustrations/mainpot-wordmark.svg", "utf8");
      expect(await preview.locator('svg[viewBox="0 0 432 123.55"]').evaluate((svg, source) => {
        const publicMark = new DOMParser().parseFromString(source, "image/svg+xml");
        const geometry = (mark: Element | Document) => Array.from(mark.querySelectorAll("path"), (path) =>
          [path.getAttribute("d"), path.getAttribute("transform"), path.getAttribute("fill")]);
        return JSON.stringify(geometry(svg)) === JSON.stringify(geometry(publicMark));
      }, wordmark)).toBe(true);
      expect((await preview.boundingBox())!.width).toBeGreaterThanOrEqual(270);
      const privateVector = await preview.evaluate((svg) => svg.innerHTML);
      await page.screenshot({ path: info.outputPath("recap-private.png") });

      const shareAndRead = async (count: number, fileName: string) => {
        await share.click();
        // Concurrent browsers rasterize an eight-megapixel image per share.
        // Wait for the file and for the controls to unlock before editing again.
        await expect.poll(() => page.evaluate(() => window.__mainpotTestRecapCards?.length), {
          timeout: 15_000,
        }).toBe(count);
        await expect(share).toBeEnabled();
        const { dataUrl, caption } = await page.evaluate(
          (index) => window.__mainpotTestRecapCards![index], count - 1,
        );
        expect(dataUrl).toMatch(/^data:image\/png;base64,/);
        const png = Buffer.from(dataUrl.split(",")[1], "base64");
        expect(png.subarray(1, 4).toString()).toBe("PNG");
        expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([2160, 3840]);
        expect(caption).not.toMatch(names);
        await writeFile(info.outputPath(fileName), png);
        return { png, caption };
      };
      const initial = await shareAndRead(1, "export-private.png");
      expect(initial.caption).not.toMatch(sensitive);

      await amounts.check();
      await expect(preview).toContainText(`−${maxAmount}`);
      await expect(preview).toContainText(total);
      await expect(preview).not.toContainText(names);
      const optedIn = await shareAndRead(2, "export-opted-in.png");
      expect(await changedPixelRatio(page, optedIn.png, initial.png)).toBeGreaterThan(0.005);
      await amounts.uncheck();
      await expect(preview).not.toContainText(sensitive);
      expect(await preview.evaluate((svg) => svg.innerHTML)).toBe(privateVector);
      const restored = await shareAndRead(3, "export-private-again.png");
      expect(restored.caption).toBe(initial.caption);
      // WebKit can redraw the private banner's glyphs on repeated export.
      expect(await changedPixelRatio(page, restored.png, initial.png)).toBeLessThan(0.005);

      await dialog.locator("summary").filter({ hasText: "Customize stats" }).click();
      await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
      await expect(page.locator("html")).toHaveCSS("font-size", "32px");
      await dialog.getByRole("checkbox", { name: "Show game duration" }).uncheck();
      await expect(preview).not.toContainText("DURATION");
      await noHorizontalScroll(page);
      await share.focus();
      const shareBox = (await share.boundingBox())!;
      expect(shareBox.y + shareBox.height).toBeLessThan(height);
      const previewViewportHeight = await preview.evaluate((svg) => {
        for (let node = svg.parentElement; node; node = node.parentElement) {
          if (node.clientHeight > 0 && getComputedStyle(node).overflowY === "auto") return node.clientHeight;
        }
        return 0;
      });
      expect(previewViewportHeight).toBeGreaterThan(height * 0.45);
      await page.screenshot({ path: info.outputPath("recap-options-200.png") });
      await amounts.check();
      await page.keyboard.press("Escape");
      await expect(open).toBeFocused();
      await open.press("Enter");
      await expect(amounts).not.toBeChecked();
      await expect(preview).not.toContainText("DURATION");
      await expect(preview).not.toContainText(sensitive);
    });
  });
}

test.describe("exact discrepancy at 320px", () => {
  test.use({ viewport: { width: 320, height: 568 }, reducedMotion: "reduce" });

  test("keeps a full-cent difference and its exact adjustment fields readable", async ({ page }, info) => {
    const fixture = stressGame();
    fixture.cashOuts = fixture.cashOuts.slice(0, 6);
    await seed(page, fixture);
    const enlarged = await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
    await expect(page.locator("html")).toHaveCSS("font-size", "32px");
    const reconciliation = page.locator("dl");
    await expect(reconciliation.locator("dd")).toHaveText([total, "$0.00"]);
    await expect(page.getByRole("button", { name: "Review settlement" })).toBeDisabled();
    await reconciliation.evaluate((panel) => panel.scrollIntoView({ block: "start", behavior: "instant" }));
    await expect.poll(() => reconciliation.locator("dd").last().evaluate((amount) => {
      const bounds = amount.getBoundingClientRect();
      const hit = document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
      return amount.contains(hit);
    })).toBe(true);
    await reconciliation.screenshot({ path: info.outputPath("partial-discrepancy-200.png"), animations: "disabled", scale: "css" });

    const cashOuts = page.getByRole("region", { name: "Cash-outs", exact: true });
    for (const field of (await cashOuts.getByRole("spinbutton").all()).slice(6)) {
      await field.fill("0");
      await field.blur();
    }
    const gap = page.getByText(`${total} short in cash-outs`, { exact: true });
    await expect(gap).toBeVisible();
    const gapBox = (await gap.boundingBox())!;
    expect(gapBox.x).toBeGreaterThanOrEqual(0);
    expect(gapBox.x + gapBox.width).toBeLessThanOrEqual(320);
    await page.getByRole("button", { name: `Resolve ${total} difference` }).click();
    await page.getByRole("radio", { name: /Enter exact amounts/ }).check();
    const fields = page.getByRole("spinbutton", { name: /^Exact discrepancy adjustment/ });
    await expect(fields).toHaveCount(6);
    const submit = page.getByRole("button", { name: "Review adjusted settlement" });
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
    const review = page.getByRole("heading", { name: "Review who pays whom" });
    await expect(review).toBeFocused();
    await expect(page.getByRole("region", { name: "Agreed adjustment" })).toContainText(total);
    await enlarged.evaluate((element) => element.parentNode?.removeChild(element));
  });
});

for (const width of [320, 390, 1440]) {
  test(`chooses and resets a one-cent exact adjustment at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    const fixture = earlyReviewGame([30, 15, 14.99], 0);
    await seed(page, fixture);
    if (width === 320) await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
    await page.getByRole("button", { name: "Resolve $0.01 difference" }).press("Enter");
    const proportional = page.getByRole("radio", { name: /^Adjust all losing players proportionally/ });
    const label = page.getByText("Adjust all losing players proportionally", { exact: true });
    const fragmented = await label.evaluate((element) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      const word = "proportionally";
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
    await expect(page.getByRole("radio", { name: /^Choose affected players/ })).toBeChecked();
    await page.getByText("Enter exact amounts", { exact: true }).click();
    const fields = page.getByRole("spinbutton", { name: /^Exact discrepancy adjustment/ });
    const submit = page.getByRole("button", { name: "Review adjusted settlement" });
    await expect(submit).toBeDisabled();
    await fields.first().fill("0.02");
    await expect(page.getByText("Assigned $0.02 of $0.01.")).toBeVisible();
    await expect(submit).toBeDisabled();
    await fields.first().fill("0.01");
    await expect(submit).toBeEnabled();
    await fields.first().scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath("one-cent-exact.png"), animations: "disabled", scale: "css" });
    await submit.press("Enter");
    await expect(page.getByRole("region", { name: "Agreed adjustment" })).toContainText("$0.01");
    await page.getByRole("button", { name: "Edit cash-outs" }).press("Enter");
    const cashOut = page.getByRole("spinbutton", { name: "Cash-out amount for Player 3 OberhauserWettsten" });
    await cashOut.fill("15");
    await cashOut.blur();
    await page.getByRole("button", { name: "Review settlement", exact: true }).press("Enter");
    await expect(page.getByRole("region", { name: "Agreed adjustment" })).toHaveCount(0);
    await noHorizontalScroll(page);
  });
}

test.describe("compact recap at enlarged text", () => {
  test.use({ viewport: { width: 320, height: 568 }, reducedMotion: "reduce" });

  test("keeps the card in view and scrolls privacy into keyboard reach", async ({ page }, info) => {
    await seed(page);
    await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
    await page.getByRole("button", { name: "Review settlement" }).click();
    await lockSettlement(page);

    const open = page.getByRole("button", { name: "Customize and share your game card" });
    await open.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Your game card" });
    const close = dialog.getByRole("button", { name: "Close game recap" });
    const share = dialog.getByRole("button", { name: "Share game card" });
    const preview = dialog.getByRole("img");
    const amounts = dialog.getByRole("checkbox", { name: "Show amounts and losses" });
    await expect(close).toBeFocused();
    await expect(dialog.getByRole("heading", { name: "Your game card" })).toBeInViewport({ ratio: 1 });
    await expect(share).toBeInViewport({ ratio: 1 });
    await expect(amounts).not.toBeInViewport();
    await expect(amounts).not.toBeChecked();

    const previewBox = (await preview.boundingBox())!;
    const dock = dialog.locator("footer");
    const dockTop = (await dock.boundingBox())!.y;
    expect(dockTop - previewBox.y).toBeGreaterThan(315);
    await page.screenshot({ path: info.outputPath("recap-compact-initial.png"), scale: "css" });

    const privacyJump = dialog.getByRole("button", { name: "Privacy options" });
    await expect(privacyJump).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Shift+Tab");
    await expect(share).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(privacyJump).toBeFocused();
    await privacyJump.press("Enter");
    await expect(amounts).toBeFocused();
    await expect(amounts).toBeInViewport({ ratio: 1 });
    await expect(close).toBeInViewport({ ratio: 1 });
    expect((await dock.boundingBox())!.y).toBeCloseTo(dockTop);
    await amounts.press("Space");
    await expect(preview).toContainText(`−${maxAmount}`);
    await amounts.press("Space");
    await expect(preview).not.toContainText(/\$|MY NET RESULT/);
    await page.screenshot({ path: info.outputPath("recap-compact-privacy.png"), scale: "css" });

    await page.keyboard.press("Tab");
    await expect(privacyJump).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(share).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(close).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(open).toBeFocused();
  });
});

test.describe("recap trigger focus on phone", () => {
  test.use({ viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true });

  test("restores the opener after keyboard Close, tap Close and Escape", async ({ page }) => {
    await seed(page);
    await page.getByRole("button", { name: "Review settlement" }).click();
    await lockSettlement(page);

    const open = page.getByRole("button", { name: "Customize and share your game card" });
    const dialog = page.getByRole("dialog", { name: "Your game card" });
    const close = dialog.getByRole("button", { name: "Close game recap" });

    await open.press("Enter");
    await expect(close).toBeFocused();
    await close.press("Enter");
    await expect(open).toBeFocused();

    await page.getByRole("main").focus();
    await open.tap();
    await expect(close).toBeFocused();
    await close.tap();
    await expect(dialog).toBeHidden();
    await expect(open).toBeFocused();

    await page.getByRole("main").focus();
    await open.tap();
    await expect(close).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(open).toBeFocused();
  });
});

test.describe("desktop recap control group", () => {
  test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });

  test("keeps stats, privacy and Share together through disclosure and resize", async ({ page }) => {
    await seed(page);
    await page.getByRole("button", { name: "Review settlement" }).click();
    await lockSettlement(page);

    const open = page.getByRole("button", { name: "Customize and share your game card" });
    await open.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Your game card" });
    const summary = dialog.locator("summary");
    const details = dialog.locator("details");
    const amounts = dialog.getByRole("checkbox", { name: "Show amounts and losses" });
    const share = dialog.getByRole("button", { name: "Share game card" });
    const duration = dialog.getByRole("checkbox", { name: "Show game duration" });

    await expect(amounts).not.toBeChecked();
    await expect(details).not.toHaveAttribute("open", "");
    const summaryBox = (await summary.boundingBox())!;
    const shareBox = (await share.boundingBox())!;
    expect(shareBox.x).toBeCloseTo(summaryBox.x);
    expect(shareBox.y - summaryBox.y).toBeLessThan(160);

    await summary.press("Enter");
    await expect(details).toHaveAttribute("open", "");
    await duration.press("Space");
    await expect(duration).not.toBeChecked();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(details).toHaveAttribute("open", "");
    await expect(duration).not.toBeChecked();
    await page.setViewportSize({ width: 1024, height: 620 });
    await expect(details).toHaveAttribute("open", "");
    await expect(duration).not.toBeChecked();
    await expect(amounts).not.toBeChecked();

    await summary.press("Enter");
    await expect(details).not.toHaveAttribute("open", "");
    await page.keyboard.press("Escape");
    await expect(open).toBeFocused();
  });
});

test.describe("desktop recap at 200% text", () => {
  test.use({ viewport: { width: 1100, height: 650 }, reducedMotion: "reduce" });

  test("scrolls expanded stats independently of the privacy and Share dock", async ({ page }) => {
    await seed(page);
    await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
    await page.getByRole("button", { name: "Review settlement" }).click();
    await lockSettlement(page);

    const open = page.getByRole("button", { name: "Customize and share your game card" });
    await open.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Your game card" });
    const summary = dialog.locator("summary");
    const details = dialog.locator("details");
    const stats = details.locator("..");
    const amounts = dialog.getByRole("checkbox", { name: "Show amounts and losses" });
    const share = dialog.getByRole("button", { name: "Share game card" });
    const preview = dialog.getByRole("img");

    await expect(amounts).not.toBeChecked();
    await expect(preview).not.toContainText(/\$|MY NET RESULT/);
    await summary.press("Enter");
    await expect(stats).toHaveCSS("overflow-y", "auto");
    expect(await stats.evaluate((node) => node.scrollHeight - node.clientHeight)).toBeGreaterThan(0);
    const dockTop = (await dialog.locator("footer").boundingBox())!.y;
    await expect(amounts).toBeInViewport({ ratio: 1 });
    await expect(share).toBeInViewport({ ratio: 1 });

    for (const name of ["Show player count", "Show game duration", "Show rebuys"]) {
      const choice = dialog.getByRole("checkbox", { name, exact: true });
      await page.keyboard.press("Tab");
      await expect(choice).toBeFocused();
      await expect(choice).toBeInViewport({ ratio: 1 });
      await choice.press("Space");
      await expect(choice).not.toBeChecked();
    }
    expect(await stats.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
    expect((await dialog.locator("footer").boundingBox())!.y).toBeCloseTo(dockTop);
    await page.keyboard.press("Tab");
    await expect(amounts).toBeFocused();
    await amounts.press("Space");
    await expect(preview).toContainText(`−${maxAmount}`);
    const result = dialog.getByRole("checkbox", { name: "Show net result" });
    await result.press("Space");
    await expect(result).not.toBeChecked();
    await expect(preview).not.toContainText("MY NET RESULT");
    await amounts.press("Space");
    await expect(amounts).not.toBeChecked();
    await expect(preview).not.toContainText(/\$|MY NET RESULT/);

    await page.keyboard.press("Tab");
    await expect(share).toBeFocused();
    await expect(share).toBeInViewport({ ratio: 1 });
    await summary.press("Enter");
    await expect(details).not.toHaveAttribute("open", "");
    await expect(share).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Escape");
    await expect(open).toBeFocused();
  });
});

test.describe("recap landscape reflow", () => {
  test.use({ viewport: { width: 667, height: 375 }, reducedMotion: "reduce" });

  test("keeps preview, privacy, share, and close reachable at 200% text", async ({ page }, info) => {
    await seed(page);
    await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
    await expect(page.locator("html")).toHaveCSS("font-size", "32px");
    await page.getByRole("button", { name: "Review settlement" }).click();
    await lockSettlement(page);
    await page.getByRole("button", { name: "Customize and share your game card" }).click();

    const dialog = page.getByRole("dialog", { name: "Your game card" });
    const preview = dialog.getByRole("img");
    const amounts = dialog.getByRole("checkbox", { name: "Show amounts and losses" });
    const share = dialog.getByRole("button", { name: "Share game card" });
    const close = dialog.getByRole("button", { name: "Close game recap" });
    await expect(preview).toBeVisible();
    await expect(amounts).toBeVisible();
    await expect(share).toBeVisible();
    await expect(close).toBeFocused();
    expect(await dialog.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
    await expect(preview).toBeInViewport();
    const editor = dialog.locator("figure").locator("..");
    expect(await editor.evaluate((el) => el.clientHeight >= el.scrollHeight)).toBe(true);
    await expect(amounts).not.toBeChecked();
    await page.keyboard.press("Shift+Tab");
    await expect(share).toBeFocused();
    await expect(share).toBeInViewport();
    await expect(amounts).toBeInViewport();
    await page.screenshot({ path: info.outputPath("recap-landscape-200.png"), fullPage: true });
    await close.click();
    await expect(dialog).toBeHidden();
  });
});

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
  const reviewHeading = "Review who pays whom";
  const earlyHeading = "Locked early cash-outs";
  const noFinal = "No new transfers from final cash-outs.";
  const paymentKey = `ante_settlement_payments_${gameId}`;

  for (const [stacks, amount, direction] of [
    [[35, 5], "$15.00", `pays ${hostName}`],
    [[10, 30], "$10.00", "pays Player 2 OberhauserWettsten"],
  ] as const) {
    test(`keeps the unpaid ${amount} in review, ledger and copied record`, async ({ page }, info) => {
      await page.addInitScript(() => {
        Object.defineProperty(navigator, "clipboard", {
          value: { writeText: (text: string) => Promise.resolve(sessionStorage.setItem("copied-payment-record", text)) },
        });
      });
      await seed(page, earlyReviewGame([...stacks], 1));
      await page.getByRole("button", { name: "Review settlement" }).press("Enter");
      const review = page.getByRole("region", { name: reviewHeading });
      const early = review.getByRole("region", { name: earlyHeading });
      await expect(early.getByRole("listitem")).toHaveCount(1);
      await expect(early.getByRole("listitem")).toContainText(direction);
      await expect(early.getByRole("listitem")).toContainText(amount);
      await expect(early.getByRole("listitem")).toContainText("Unpaid");
      await expect(review).toContainText(noFinal);
      await expect(review.getByRole("checkbox")).toHaveCount(0);
      const details = page.getByTestId("full-settlement-plan");
      await details.locator(":scope > summary").press("Enter");
      await details.getByRole("button", { name: "Copy results" }).press("Enter");
      const previewCopy = await page.evaluate(() => sessionStorage.getItem("copied-payment-record"));
      expect(previewCopy?.match(/ pays /g)).toHaveLength(1);
      expect(previewCopy).toContain(`${direction} ${amount} · Unpaid`);
      expect(previewCopy).toContain(noFinal);
      await page.screenshot({ path: info.outputPath("early-review.png"), fullPage: true });

      await lockSettlement(page);
      const ledger = page.getByTestId("payment-ledger");
      await ledger.locator(":scope > summary").press("Enter");
      await expect(ledger).toContainText("0 of 1 payment marked sent");
      await expect(ledger).toContainText(noFinal);
      await ledger.getByRole("button", { name: "Copy payment record" }).press("Enter");
      const copied = await page.evaluate(() => sessionStorage.getItem("copied-payment-record"));
      expect(copied?.match(/ pays /g)).toHaveLength(1);
      expect(copied).toContain(`${direction} ${amount} · Unpaid`);
      expect(copied).toContain(noFinal);
      await expect(ledger.getByRole("checkbox")).toHaveCount(0);
      await page.screenshot({ path: info.outputPath("locked-ledger.png"), fullPage: true });

      const payment = page.getByRole("checkbox", { name: new RegExp(`^(?:Mark(?:ed)? sent|Record payment): ${amount.replace("$", "[$]")}`) });
      await payment.press("Space");
      await expect(payment).toBeFocused();
      await expect(ledger.getByRole("article").getByText("Marked sent", { exact: true })).toBeVisible();
      await expect(ledger).toContainText("1 of 1 payment marked sent");
      await ledger.getByRole("button", { name: "Copy payment record" }).press("Enter");
      expect(await page.evaluate(() => sessionStorage.getItem("copied-payment-record")))
        .toContain(`${direction} ${amount} · Marked sent`);
      await payment.press("Space");
      await expect(ledger).toContainText("0 of 1 payment marked sent");
      await ledger.getByRole("button", { name: "Copy payment record" }).press("Enter");
      expect(await page.evaluate(() => sessionStorage.getItem("copied-payment-record")))
        .toContain(`${direction} ${amount} · Unpaid`);
    });
  }

  test("preserves multiple early transfers and cents when switching final payment methods", async ({ page }) => {
    await seed(page, earlyReviewGame([29.75, 4.75, 25.5, 20, 12.87, 27.13], 3));
    await page.evaluate((key) => {
      localStorage.setItem(key, JSON.stringify([{ key: "early_exit:seat-1:seat-3:5.50", settled: true }]));
    }, paymentKey);
    await page.getByRole("button", { name: "Review settlement" }).click();

    const early = page.getByRole("region", { name: earlyHeading });
    const finals = page.getByRole("region", { name: "Final cash-out payments" });
    await expect(early.getByRole("listitem")).toHaveCount(2);
    await expect(early.getByRole("listitem").nth(0)).toHaveText(/Player 2 .* pays Aleksandra .*\$15\.25.*Unpaid/);
    await expect(early.getByRole("listitem").nth(1)).toHaveText(/Aleksandra .* pays Player 3 .*\$5\.50.*Marked sent/);
    await expect(finals.getByRole("listitem")).toHaveText(/Player 5 .*→ Player 6 .*\$7\.13/);

    await page.locator("summary").filter({ hasText: "Change payment method" }).press("Enter");
    await page.getByRole("radio", { name: /Payments through one player/ }).check();
    await expect(finals.getByRole("listitem")).toHaveText([
      /Player 5 .*→ Aleksandra .*\$7\.13/,
      /Aleksandra .*→ Player 6 .*\$7\.13/,
    ]);
    await expect(early.getByRole("listitem")).toHaveCount(2);
    await expect(early).toContainText("Marked sent");
    await lockSettlement(page);
    const ledger = page.getByTestId("payment-ledger");
    await expect(ledger).toContainText("1 of 4 payments marked sent");
    await ledger.locator(":scope > summary").press("Enter");
    await ledger.getByText("View payment record", { exact: true }).press("Enter");
    const record = ledger.locator("pre");
    const lines = (await record.innerText()).split("\n").filter((line) => line.includes(" pays "));
    expect(lines).toEqual([
      `Player 2 OberhauserWettsten pays ${hostName} $15.25 · Unpaid`,
      `${hostName} pays Player 3 OberhauserWettsten $5.50 · Marked sent`,
      `Player 5 OberhauserWettsten pays ${hostName} $7.13 · Unpaid`,
      `${hostName} pays Player 6 OberhauserWettsten $7.13 · Unpaid`,
    ]);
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

      await page.getByRole("button", { name: "Review settlement" }).click();
      const review = page.getByRole("region", { name: reviewHeading });
      const early = review.getByRole("region", { name: earlyHeading });
      await expect(review).toContainText(noFinal);
      if (status === "zero") {
        await expect(early).toHaveCount(0);
      } else if (status === "paid") {
        await expect(early).toContainText("Marked sent");
      } else if (status === "unavailable") {
        await expect(early.getByRole("alert")).toContainText("Payment status unavailable");
        await expect(early.getByRole("listitem")).toContainText("Status unavailable");
        await page.evaluate((key) => localStorage.removeItem(key), paymentKey);
        await early.getByRole("button", { name: "Retry payment status" }).click();
        await expect(early.getByRole("listitem")).toContainText("Unpaid");
      } else {
        await expect(early).toContainText("Some locked early cash-out payment details are unavailable.");
        await expect(early.getByRole("listitem")).toHaveCount(0);
        await lockSettlement(page);
        const personal = page.getByRole("region", { name: "Your payments" });
        await expect(personal.getByRole("status")).toHaveText("Some early cash-out payment details are unavailable.");
        const ledger = page.getByTestId("payment-ledger");
        await ledger.locator(":scope > summary").press("Enter");
        await expect(ledger.getByText("Locked result Unavailable", { exact: true })).toBeVisible();
        await expect(ledger.getByText("Locked early cash-out payment details are unavailable.", { exact: true })).toBeVisible();
        await expect(ledger.getByText(/this player is even/i)).toHaveCount(0);
        await expect(page.getByText(/Uncheck to undo\.$/)).toHaveCount(0);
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
      if (guest) {
        fixture.players[2].session_id = "settlement-fixture-guest";
      }
      await seed(page, fixture, guest ? "settlement-fixture-guest" : hostSession);
      const ledger = page.getByTestId("payment-ledger");
      await ledger.locator(":scope > summary").press("Enter");
      const final = page.getByRole("checkbox", { name: /^(Mark sent|Record payment|Marked sent): \$4\.25 from Taylor to Aleksandra Wiśniewska-Kowalczyk$/ });
      const early = page.getByRole("checkbox", { name: `Record payment: $4.25 from Jordan to ${hostName}, early cash-out`, exact: true });
      await expect(final).toHaveCount(1);
      await expect(early).toHaveCount(guest ? 0 : 1);
      await expect(ledger.getByRole("checkbox")).toHaveCount(0);
      if (guest) {
        await expect(ledger.getByRole("region", { name: "Players" }).getByRole("listitem")).toHaveCount(4);
        await expect(ledger.getByRole("heading", { name: "Net results" })).toHaveCount(0);
        await expect(ledger.getByRole("button", { name: "Copy payment record" })).toHaveCount(0);
      }
      await final.press("Space");
      await expect(final).toBeFocused();
      await expect(final).toBeChecked();
      await expect(final).toHaveAccessibleName(`Marked sent: $4.25 from Taylor to ${hostName}`);
      await expect(ledger.locator(":scope > summary")).toContainText("1 of 2 payments marked sent");
      await expect(ledger.getByRole("region", { name: "Final settlement", exact: true })).toContainText("Marked sent");
      await expect(ledger.getByRole("article")).toContainText("Unpaid");
      await page.reload();
      await expect(final).toBeChecked();
      await expect(ledger.locator(":scope > summary")).toContainText("1 of 2 payments marked sent");
      await final.press("Space");
      await expect(final).toBeFocused();
      await expect(final).toHaveAccessibleName(`${guest ? "Mark sent" : "Record payment"}: $4.25 from Taylor to ${hostName}`);
      await expect(ledger.locator(":scope > summary")).toContainText("0 of 2 payments marked sent");
    } finally {
      await page.close();
    }
  }
});

test("wraps feedback scores and exposes every choice to the keyboard at 320px and 200% text", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const fixture = earlyReviewGame([20, 20], 1);
  fixture.game.status = "ended";
  await seed(page, fixture);
  const personal = page.getByRole("region", { name: "You're square" });
  await expect(personal).toContainText("No payment needed.");
  await expect(personal).not.toContainText("Your net result");
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await expect(page.getByText(/Uncheck to undo\.$/)).toHaveCount(0);
  await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
  await expect(page.getByText("How easy was Mainpot to use?", { exact: true })).toBeVisible();
  const scores = page.getByRole("group", { name: "Ease of use score" }).getByRole("button");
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

test("saves a feedback score once, and offers another tap after a failed save", async ({ page }) => {
  const fixture = earlyReviewGame([20, 20], 1);
  fixture.game.status = "ended";
  await seed(page, fixture);
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem("ante_store")!).feedback.length);
  const score = page.getByRole("button", { name: "4 of 5", exact: true });
  await expect(score).toBeVisible();
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "ante_store") {
        Storage.prototype.setItem = setItem;
        throw new DOMException("Synthetic failed write", "QuotaExceededError");
      }
      setItem.call(this, key, value);
    };
  });
  await score.click();
  await expect(page.getByText("Couldn't save your rating. Tap a score to try again.")).toBeVisible();
  expect(await saved()).toBe(0);
  await score.evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
  await expect(page.getByRole("link", { name: "Tell us more" })).toBeVisible();
  expect(await saved()).toBe(1);
});

for (const path of ["correct", "agree"] as const) {
  test(`shows only applied discrepancies in the pre-lock review after choosing to ${path}`, async ({ page }, info) => {
    if (path === "correct") await page.setViewportSize({ width: 390, height: 844 });
    const fixture = earlyReviewGame([35, 15, 9], 1);
    fixture.players[1].name = "Taylor";
    fixture.players[2].name = "Jordan";
    fixture.cashOuts.pop();
    await seed(page, fixture);
    await expect(page.getByRole("button", { name: "Review settlement", exact: true })).toBeDisabled();
    const jordan = page.getByRole("spinbutton", { name: "Cash-out amount for Jordan" });
    await jordan.fill("9");
    await jordan.blur();
    const resolve = page.getByRole("button", { name: "Resolve $1.00 difference" });
    await expect(resolve).toBeEnabled();
    await expect(resolve).toHaveCSS("opacity", "1");
    await resolve.click();
    const back = page.getByRole("button", { name: "Back to cash-outs" });
    await expect(back).toBeInViewport();
    const adjustment = { name: "Jordan: -$11.00 before, +$1.00 adjustment, -$10.00 final" };
    await expect(page.getByRole("listitem", adjustment)).toBeVisible();
    await page.screenshot({ path: info.outputPath("allocation.png"), scale: "css", fullPage: true });

    if (path === "correct") {
      await back.press("Enter");
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem("ante_store")!).games[0].discrepancy_allocation)).toBeFalsy();
      await jordan.fill("10");
      await jordan.blur();
      await expect(page.getByText("Totals match", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Review settlement", exact: true }).press("Enter");
    } else {
      await page.getByRole("button", { name: "Review adjusted settlement" }).press("Enter");
    }
    const review = page.getByRole("region", { name: "Review who pays whom" });
    await expect(review.getByRole("region", { name: "Locked early cash-outs" })).toContainText("$5.00");
    await expect(review.getByRole("region", { name: "Final cash-out payments" })).toContainText("$10.00");
    const agreed = review.getByRole("region", { name: "Agreed adjustment" });
    if (path === "agree") {
      await expect(agreed.getByRole("listitem", adjustment)).toBeVisible();
    } else {
      await expect(agreed).toHaveCount(0);
    }
    const lock = page.getByRole("button", { name: "Lock settlement", exact: true });
    await lock.press("Enter");
    await expect(page.getByRole("alertdialog", { name: "Lock the final settlement?" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(lock).toBeFocused();
    await expect(page.getByTestId("payment-ledger")).toHaveCount(0);
    await expect(agreed).toHaveCount(path === "agree" ? 1 : 0);
    await page.screenshot({ path: info.outputPath("pre-lock-review.png"), animations: "disabled", scale: "css", fullPage: true });
  });
}

test.describe("locked table payment hierarchy", () => {
  test.use({ viewport: { width: 320, height: 640 }, reducedMotion: "reduce" });

  test("keeps the game result when early and final payments go both ways or become unavailable", async ({ page }) => {
    const fixture = earlyReviewGame([26, 30, 4], 1);
    fixture.game.status = "ended";
    await seed(page, fixture);
    await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
    const personal = page.locator('section[aria-labelledby="your-settlement-heading"]');
    await expect(personal.getByRole("heading")).toHaveText("You owe $10.00 · You're owed $16.00");
    const ledger = page.getByTestId("payment-ledger");
    const summary = ledger.locator(":scope > summary");
    const outgoing = personal.getByRole("checkbox", { name: /from Aleksandra.*to Player 2/ });
    const incoming = personal.getByRole("checkbox", { name: /from Player 3.*to Aleksandra/ });
    await expect(outgoing).toBeVisible();
    const outgoingRow = outgoing.locator("xpath=ancestor::li[1]");
    const incomingRow = incoming.locator("xpath=ancestor::li[1]");
    const outgoingLabel = "You owe Player 2 OberhauserWettsten";
    const incomingLabel = "Player 3 OberhauserWettsten owes you";
    await expect(outgoingRow).toContainText(outgoingLabel);
    await expect(outgoingRow.getByText("$10.00", { exact: true })).toBeVisible();
    await expect(incomingRow).toContainText(incomingLabel);
    await expect(incomingRow.getByText("$16.00", { exact: true })).toBeVisible();
    await expect(incoming).toHaveAccessibleName(/^Record payment:/);
    await expect(personal.getByText("Early cash-out", { exact: true })).toBeVisible();
    await expect(personal.getByText("Final settlement", { exact: true })).toBeVisible();
    for (const control of [outgoing, incoming]) {
      const target = (await control.locator("..").boundingBox())!;
      expect(target.width).toBeGreaterThanOrEqual(44);
      expect(target.height).toBeGreaterThanOrEqual(44);
    }
    await expect(personal).toContainText("Your net result: +$6.00");
    await expect(summary).toContainText("All table payments");

    await outgoing.press("Space");
    await expect(outgoing).toBeFocused();
    await expect(personal.getByRole("heading")).toHaveText("You're owed $16.00");
    await expect(outgoingRow).not.toContainText(outgoingLabel);
    await expect(outgoingRow).toContainText("Marked sent");
    await expect(incomingRow).toContainText(incomingLabel);
    await expect(personal).toContainText("Your net result: +$6.00");
    await expect(outgoing).toHaveAccessibleName(/^Marked sent:/);
    await incoming.press("Space");
    await expect(personal.getByRole("heading")).toHaveText("You're square");
    await expect(personal.getByRole("status")).toHaveText("All your payments are marked sent.");
    await expect(personal).toContainText("Your net result: +$6.00");
    await expect(summary).toContainText("2 of 2 payments marked sent");
    await expect(personal.getByText(mixedHelp, { exact: true })).toBeVisible();
    await expect(incomingRow).not.toContainText(incomingLabel);
    await summary.press("Enter");
    await expect(ledger.getByRole("checkbox")).toHaveCount(0);
    await expect(ledger.getByText("Your payment", { exact: true })).toHaveCount(2);
    await expect(ledger.getByText("Marked sent", { exact: true })).toHaveCount(2);
    await noHorizontalScroll(page);

    const savedStatuses = await page.evaluate((id) => {
      const key = `ante_settlement_payments_${id}`;
      const statuses = localStorage.getItem(key);
      localStorage.setItem(key, "unreadable");
      window.dispatchEvent(new StorageEvent("storage", { key }));
      return statuses;
    }, gameId);
    await expect(personal.getByRole("alert")).toContainText("Payment status needs refresh");
    await expect(personal.getByText("Last recorded as sent", { exact: true })).toHaveCount(2);
    await expect(personal.getByRole("checkbox")).toHaveCount(0);
    await page.reload();
    await expect(personal.getByRole("alert")).toContainText("Payment status unavailable");
    await expect(personal).toContainText("Your net result: +$6.00");
    await expect(personal.getByText("Status unavailable", { exact: true })).toHaveCount(2);
    await expect(personal.getByText(/owe[s]? (you|Player)/)).toHaveCount(0);
    await expect(personal.getByRole("checkbox")).toHaveCount(0);
    await expect(summary).toContainText("Payment status unavailable");
    await expect(page.getByText(/Uncheck to undo\.$/)).toHaveCount(0);
    expect(savedStatuses).not.toBeNull();
    await page.evaluate(({ id, saved }) => localStorage.setItem(`ante_settlement_payments_${id}`, saved!), {
      id: gameId, saved: savedStatuses,
    });
    await personal.getByRole("button", { name: "Retry payment status" }).click();
    await expect(outgoing).toBeChecked();
    await expect(incoming).toBeChecked();
    await expect(summary).toContainText("2 of 2 payments marked sent");
    await noHorizontalScroll(page);
  });
});

for (const recipient of [false, true]) {
  test(`shows tracking help once for the ${recipient ? "recipient bank" : "host with no personal payments"}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const fixture = earlyReviewGame([20, 30, 10], 0);
    fixture.game.status = "ended";
    fixture.game.settlement_mode = "bank";
    fixture.game.settlement_bank_player_id = "seat-2";
    const session = recipient ? "bank-recipient" : hostSession;
    fixture.players[1].session_id = "bank-recipient";
    await seed(page, fixture, session);

    const personal = page.locator('section[aria-labelledby="your-settlement-heading"]');
    const ledger = page.getByTestId("payment-ledger");
    const summary = ledger.locator(":scope > summary");
    const help = (recipient ? personal : ledger).getByText(recipient ? incomingHelp : tableTrackingHelp, { exact: true });
    await expect(ledger).toHaveJSProperty("open", false);
    if (recipient) {
      await expect(help).toBeVisible();
      await expect(personal.getByRole("heading")).toHaveText("You're owed $10.00");
      await expect(personal).not.toContainText("Your net result");
    } else {
      await expect(personal.getByRole("heading")).toHaveText("You're square");
      await expect(personal.getByText(trackingHelp, { exact: true })).toHaveCount(0);
      await expect(help).toBeHidden();
      await expect(personal).toContainText("You have no payments.");
      await expect(summary).toContainText("Track 1 unmarked payment");
    }
    await summary.press("Enter");
    await expect(ledger).toHaveJSProperty("open", true);
    await expect(summary).toBeFocused();
    await expect(page.getByText(/Uncheck to undo\.$/)).toHaveCount(1);
    await expect(help).toBeVisible();
    const payment = (recipient ? personal : ledger).getByRole("checkbox", { name: /^(Mark(?:ed)? sent|Record payment):/ });
    await payment.press("Space");
    await expect(payment).toBeFocused();
    await expect(payment).toHaveAccessibleName(/^Marked sent: \$10\.00 from Player 3/);
    await expect(payment).toBeChecked();
    await expect(summary).toContainText("1 of 1 payment marked sent");
    if (recipient) {
      await expect(personal.getByRole("status")).toHaveText("All payments to you are marked sent.");
      await expect(ledger.getByRole("checkbox")).toHaveCount(0);
    } else {
      await summary.press("Enter");
      await expect(summary).toContainText("Tracking complete");
      await summary.press("Enter");
    }
    await expect(help).toBeVisible();
    await payment.press("Space");
    await expect(payment).toHaveAccessibleName(recipient
      ? /^Record payment: \$10\.00 from Player 3/
      : /^Mark sent: \$10\.00 from Player 3/);
    await expect(payment).not.toBeChecked();
    await expect(payment).toBeFocused();
    await noHorizontalScroll(page);
  });
}

async function ledgerPrecedesPersonal(ledger: Locator) {
  return ledger.evaluate((element) => {
    const personal = document.getElementById("your-settlement-heading");
    if (!personal) throw new Error("Personal payments section is missing.");
    return Boolean(element.compareDocumentPosition(personal) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
}

for (const width of [320, 390]) {
  test(`keeps the host tracker in place while the last payment is marked and undone at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 });
    const fixture = earlyReviewGame([20, 20, 29.75, 10.25], 0);
    fixture.game.status = "ended";
    fixture.game.settlement_mode = "bank";
    fixture.game.settlement_bank_player_id = "seat-2";
    await seed(page, fixture);
    await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
    const personal = page.getByRole("region", { name: "You're square" });
    const ledger = page.getByTestId("payment-ledger");
    const summary = ledger.locator(":scope > summary");
    await expect(summary).toContainText("Track 2 unmarked payments");
    await expect(ledger).toHaveJSProperty("open", false);
    await expect(personal.getByRole("checkbox")).toHaveCount(0);
    expect(await ledgerPrecedesPersonal(ledger)).toBe(true);
    await noHorizontalScroll(page);
    await summary.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath("host-tracker-collapsed.png"), animations: "disabled", scale: "css" });

    await summary.press("Enter");
    await expect(summary).toBeFocused();
    const payments = ledger.getByRole("checkbox");
    await expect(payments).toHaveCount(2);
    const first = payments.first();
    const last = payments.last();
    const firstName = /\$9\.75 from Player 2.* to Player 3/;
    const lastName = /\$9\.75 from Player 4.* to Player 2/;
    // Both obligations must keep their identity even with the same amount.
    const firstActor = ledger.getByRole("checkbox", { name: firstName });
    const lastActor = ledger.getByRole("checkbox", { name: lastName });
    await expect(firstActor).toHaveCount(1);
    await expect(lastActor).toHaveCount(1);
    const paymentOrder = () => payments.evaluateAll((elements) => elements.map((element) =>
      element.getAttribute("aria-label")?.split(": ")[1]));
    const order = await paymentOrder();
    await first.press("Space");
    await last.press("Space");
    await expect(last).toBeChecked();
    await expect(last).toBeFocused();
    await expect(summary).toContainText("2 of 2 payments marked sent");
    expect(await ledgerPrecedesPersonal(ledger)).toBe(true);
    await summary.press("Enter");
    await expect(summary).toContainText("Tracking complete");
    await summary.press("Enter");
    await last.press("Space");
    await expect(last).not.toBeChecked();
    await expect(last).toBeFocused();
    await expect(first).toBeChecked();
    expect(await ledgerPrecedesPersonal(ledger)).toBe(true);
    expect(await paymentOrder()).toEqual(order);
    await expect(firstActor).toHaveCount(1);
    await expect(lastActor).toHaveCount(1);
    await summary.press("Enter");
    await expect(summary).toContainText("Track 1 unmarked payment");
    await noHorizontalScroll(page);
  });
}

test("leaves host tracking counts hidden during a delayed or unavailable read", async ({ page }) => {
  const fixture = earlyReviewGame([20, 30, 10], 0);
  fixture.game.status = "ended";
  fixture.game.settlement_mode = "bank";
  fixture.game.settlement_bank_player_id = "seat-2";
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
  });
  await seed(page, fixture);
  const personal = page.locator('section[aria-labelledby="your-settlement-heading"]');
  const ledger = page.getByTestId("payment-ledger");
  const summary = ledger.locator(":scope > summary");
  await expect(summary).toContainText("Checking payment status");
  await expect(summary).not.toContainText("unmarked");
  await expect(personal.getByRole("checkbox")).toHaveCount(0);
  expect(await ledgerPrecedesPersonal(ledger)).toBe(false);
  await summary.press("Enter");
  await expect(summary).toBeFocused();
  await page.evaluate((id) => {
    localStorage.setItem(`ante_settlement_payments_${id}`, "unreadable");
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
    window.dispatchEvent(new Event("online"));
  }, gameId);
  await expect(summary).toContainText("Payment status unavailable");
  await expect(summary).not.toContainText("unmarked");
  await expect(ledger.getByRole("checkbox")).toHaveCount(0);
  await expect(summary).toBeFocused();
  await page.evaluate((id) => localStorage.removeItem(`ante_settlement_payments_${id}`), gameId);
  await personal.getByRole("button", { name: "Retry payment status" }).click();
  await expect(summary).toContainText("0 of 1 payment marked sent");
  await expect(ledger).toHaveJSProperty("open", true);
  await expect(ledger.getByRole("checkbox", { name: /^Mark sent: \$10\.00 from Player 3/ })).toHaveCount(1);
  expect(await ledgerPrecedesPersonal(ledger)).toBe(false);
});

test("uses the bank player's two real obligations even when their game net is zero", async ({ page }) => {
  const fixture = earlyReviewGame([20, 20, 29.75, 10.25], 0);
  fixture.game.status = "ended";
  fixture.game.settlement_mode = "bank";
  fixture.game.settlement_bank_player_id = "seat-2";
  fixture.players[1].session_id = "bank-player";
  fixture.players[2].name = "Morgan";
  fixture.players[3].name = "Casey";
  await seed(page, fixture, "bank-player");
  const personal = page.getByRole("region", { name: "You owe $9.75 · You're owed $9.75" });
  await expect(personal).toContainText("Your net result: $0.00");
  for (const [direction, action] of [["You owe Morgan", /^Mark sent:/], ["Casey owes you", /^Record payment:/]] as const) {
    const row = personal.getByRole("listitem").filter({ hasText: direction });
    await expect(row.getByText("$9.75", { exact: true })).toBeVisible();
    await expect(row.getByRole("checkbox", { name: action })).toHaveCount(1);
  }
  await expect(personal.getByRole("checkbox")).toHaveCount(2);
});

for (const width of [320, 390]) {
  test(`copies an owed amount and says when copying is refused at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 660 });
    const fixture = earlyReviewGame([5, 35, 20], 0);
    fixture.game.status = "ended";
    fixture.players[1].name = "Morgan";
    await seed(page, fixture);
    await page.evaluate(() => {
      navigator.clipboard.writeText = async (text) => { document.body.dataset.copied = text; };
    });
    const personal = page.locator('section[aria-labelledby="your-settlement-heading"]');
    const copy = personal.getByRole("button", { name: "Copy amount: $15.00 to Morgan" });
    await copy.press("Enter");
    await expect(page.getByRole("status").filter({ hasText: /^Copied$/ })).toBeVisible();
    expect(await page.evaluate(() => document.body.dataset.copied)).toBe("15.00");

    await page.evaluate(() => {
      navigator.clipboard.writeText = async () => { throw new DOMException("Refused", "NotAllowedError"); };
      document.execCommand = () => false;
    });
    await copy.press("Enter");
    await expect(page.getByText("Couldn't copy. Type 15.00 instead.")).toBeVisible();
    await expect(copy).toBeFocused();

    const row = personal.getByRole("listitem").filter({ hasText: "Morgan" });
    const parts = [row.getByText("You owe Morgan"), row.getByText("$15.00", { exact: true }), copy, row.getByTitle("Mark sent")];
    for (const large of [false, width === 320]) {
      if (large) await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
      const boxes = await Promise.all(parts.map(async (part) => (await part.boundingBox())!));
      for (const [index, box] of boxes.entries()) {
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        for (const other of boxes.slice(index + 1)) {
          expect(box.x < other.x + other.width - 1 && other.x < box.x + box.width - 1
            && box.y < other.y + other.height - 1 && other.y < box.y + box.height - 1).toBe(false);
        }
      }
      for (const part of parts) expect(await part.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      await noHorizontalScroll(page);
    }
  });
}

test("wraps a long personal name by words beside a full-size payment action", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const fixture = earlyReviewGame([5, 35, 20], 0);
  fixture.game.status = "ended";
  const name = "Morgan Alexandra Fernández del Castillo";
  fixture.players[1].name = name;
  await seed(page, fixture);
  const personal = page.locator('section[aria-labelledby="your-settlement-heading"]');
  await expect(personal.getByRole("heading")).toHaveText("You owe $15.00");
  const row = personal.getByRole("listitem").filter({ hasText: `You owe ${name}` });
  const checkbox = row.getByRole("checkbox", { name: /^Mark sent: \$15\.00 from/ });
  await expect(row.getByText("$15.00", { exact: true })).toBeVisible();
  const recipient = row.locator("bdi");
  const linesPerWord = await recipient.evaluate((element) => {
    const text = element.firstChild!;
    return [...text.textContent!.matchAll(/\S+/g)].map((match) => {
      const range = document.createRange();
      range.setStart(text, match.index);
      range.setEnd(text, match.index + match[0].length);
      return range.getClientRects().length;
    });
  });
  expect(linesPerWord).toEqual([1, 1, 1, 1, 1]);
  const target = (await checkbox.locator("..").boundingBox())!;
  expect(target.width).toBeGreaterThanOrEqual(44);
  expect(target.height).toBeGreaterThanOrEqual(44);
  await checkbox.press("Space");
  const marked = personal.getByRole("checkbox", { name: /^Marked sent: \$15\.00 from/ });
  await expect(marked).toBeChecked();
  await expect(marked).toBeFocused();
  await noHorizontalScroll(page);
});

test.describe("first reliable host tracking read", () => {
  test.use({ viewport: { width: 320, height: 720 }, reducedMotion: "reduce" });

  for (const initialRead of ["success", "delayed", "retry", "ledger focus"] as const) {
    test(`chooses the host ledger order after ${initialRead}`, async ({ page, baseURL }, info) => {
      const origin = new URL(baseURL!).origin;
      await page.route("**/*", (route) =>
        new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
      const fixture = earlyReviewGame([20, 30, 10], 0);
      fixture.game.status = "ended";
      const statusKey = `ante_settlement_payments_${gameId}`;
      await page.addInitScript(({ initialRead, statusKey }) => {
        if (initialRead === "delayed" || initialRead === "ledger focus") {
          Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
        }
        if (initialRead === "retry") localStorage.setItem(statusKey, "unreadable");
      }, { initialRead, statusKey });
      await seed(page, fixture);
      await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
      const ledger = page.getByTestId("payment-ledger");
      const summary = ledger.locator(":scope > summary");
      const personal = page.locator('section[aria-labelledby="your-settlement-heading"]');
      const retry = personal.getByRole("button", { name: "Retry payment status" });
      const recap = page.getByRole("button", { name: "Customize and share your game card" });

      if (initialRead === "retry") {
        await expect(summary).toContainText("Payment status unavailable");
        await expect(summary).not.toContainText("unmarked");
        expect(await ledgerPrecedesPersonal(ledger)).toBe(false);
        await retry.press("Enter");
        await expect(retry).toBeFocused();
        await expect(summary).toContainText("Payment status unavailable");
        await expect(summary).not.toContainText("unmarked");
        expect(await ledgerPrecedesPersonal(ledger)).toBe(false);
        await page.evaluate((key) => localStorage.removeItem(key), statusKey);
        await retry.press("Enter");
        await expect(summary).toBeFocused();
      } else if (initialRead !== "success") {
        await expect(summary).toContainText("Checking payment status");
        await expect(summary).not.toContainText("unmarked");
        expect(await ledgerPrecedesPersonal(ledger)).toBe(false);
        if (initialRead === "ledger focus") {
          await summary.focus();
          await recap.focus();
        }
        await page.evaluate(() => {
          Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
          window.dispatchEvent(new Event("online"));
        });
      }

      await expect(summary).toContainText("Track 1 unmarked payment");
      await expect.poll(() => ledgerPrecedesPersonal(ledger)).toBe(initialRead !== "ledger focus");
      await expect(ledger).toHaveJSProperty("open", false);
      if (initialRead === "ledger focus") await expect(recap).toBeFocused();
      await noHorizontalScroll(page);
      await page.screenshot({ path: info.outputPath("host-first-reliable-read.png"), scale: "css" });

      await summary.press("Enter");
      const payment = ledger.getByRole("checkbox", { name: /sent: \$10\.00 from Player 3/ });
      await expect(payment).toHaveCount(1);
      await payment.press("Space");
      await expect(payment).toBeChecked();
      await expect(payment).toBeFocused();
      await payment.press("Space");
      await expect(payment).not.toBeChecked();
      await expect(payment).toBeFocused();
      expect(await ledgerPrecedesPersonal(ledger)).toBe(initialRead !== "ledger focus");
    });
  }
});

// Playwright cannot send a wheel event in mobile WebKit. Keep the same
// WebKit engine and use desktop input for the wheel cases only.
const testWithWheel = test.extend({ isMobile: false, hasTouch: false });

test.describe("slow host payment retry focus", () => {
  for (const outcome of ["success", "failure"] as const) {
    for (const intent of ["none", "blank click", "tab navigation", "keyboard scroll", "wheel"] as const) {
      const exercise = intent === "wheel" ? testWithWheel : test;
      exercise(`slow host Retry ${outcome} with ${intent}`, async ({ page, baseURL }, info) => {
        const origin = new URL(baseURL!).origin;
        await page.route("**/*", (route) =>
          new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
        await page.setViewportSize({ width: intent === "none" ? 320 : 1100, height: 360 });
        await page.emulateMedia({ reducedMotion: "reduce" });
        const fixture = earlyReviewGame([20, 30.25, 9.75], 0);
        fixture.game.status = "ended";
        const statusKey = `ante_settlement_payments_${gameId}`;

        await page.addInitScript((key) => {
          let holdNextStatusRead = false;
          let waitForRelease: Promise<void> | undefined;
          const getItem = Storage.prototype.getItem;
          const race = Promise.race.bind(Promise);
          // The local status read is synchronous. Gate only its next timeout
          // race to keep the real loading UI open for browser input.
          Storage.prototype.getItem = function (name: string) {
            const value = getItem.call(this, name);
            if (name === key && waitForRelease) holdNextStatusRead = true;
            return value;
          };
          Promise.race = <T>(values: Iterable<T | PromiseLike<T>>): Promise<Awaited<T>> => {
            const result = race(values);
            if (!holdNextStatusRead || !waitForRelease) return result;
            const gate = waitForRelease;
            holdNextStatusRead = false;
            waitForRelease = undefined;
            return result.then(
              (value) => gate.then(() => value),
              (error: unknown) => gate.then(() => { throw error; }),
            );
          };
          Object.assign(window, {
            holdPaymentRetry: () => {
              waitForRelease = new Promise<void>((release) => Object.assign(window, { releasePaymentRetry: release }));
            },
          });
          localStorage.setItem(key, "unreadable");
        }, statusKey);

        await seed(page, fixture);
        // Equal scroll bounds prevent a shorter success screen from clamping
        // the scroll offset and obscuring a focus-induced scroll.
        await page.addStyleTag({ content: `html { overflow-anchor: none; ${intent === "none" ? "font-size: 200% !important;" : ""} } body { min-height: 400vh; }` });
        const ledger = page.getByTestId("payment-ledger");
        const summary = ledger.locator(":scope > summary");
        const retry = page.getByRole("button", { name: "Retry payment status" });
        await expect(summary).toContainText("Payment status unavailable");
        await page.evaluate(({ statusKey, outcome }) => {
          if (outcome === "success") localStorage.removeItem(statusKey);
          (window as unknown as { holdPaymentRetry: () => void }).holdPaymentRetry();
        }, { statusKey, outcome });
        await retry.press("Enter");
        await expect(summary).toContainText("Checking payment status");

        const originalScroll = await page.evaluate(() => window.scrollY);
        if (intent === "blank click") {
          await page.mouse.click(4, 180);
        } else if (intent === "tab navigation") {
          await page.keyboard.press("Tab");
        } else if (intent === "keyboard scroll") {
          await page.keyboard.press("End");
        } else if (intent === "wheel") {
          await page.mouse.move(4, 180);
          await page.mouse.wheel(0, 1500);
        }
        if (intent === "keyboard scroll" || intent === "wheel") {
          await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(originalScroll);
          // Sample after the browser finishes its native scroll animation.
          const settled = await page.evaluate(async () => {
            let previous = window.scrollY;
            let steadyFrames = 0;
            for (let frame = 0; frame < 60 && steadyFrames < 5; frame++) {
              await new Promise<void>((next) => requestAnimationFrame(() => next()));
              steadyFrames = window.scrollY === previous ? steadyFrames + 1 : 0;
              previous = window.scrollY;
            }
            return steadyFrames === 5;
          });
          expect(settled).toBe(true);
        }
        if (intent === "tab navigation") await expect(page.locator("body")).not.toBeFocused();
        else if (intent !== "none") await expect(page.locator("body")).toBeFocused();
        const intendedFocus = await page.evaluateHandle(() => document.activeElement);
        const intendedScroll = await page.evaluate(() => window.scrollY);
        const enteredLedger = await ledger.evaluate((node) => node.contains(document.activeElement));

        await page.evaluate(() => (window as unknown as { releasePaymentRetry: () => void }).releasePaymentRetry());
        await expect(summary).toContainText(outcome === "success" ? "Track 1 unmarked payment" : "Payment status unavailable");
        await page.evaluate(() => new Promise<void>((ready) => requestAnimationFrame(() => requestAnimationFrame(() => ready()))));
        if (intent === "none") {
          await expect(outcome === "success" ? summary : retry).toBeFocused();
        } else {
          expect(await intendedFocus.evaluate((element) => element === document.activeElement)).toBe(true);
          expect(await page.evaluate(() => window.scrollY)).toBe(intendedScroll);
        }
        await expect(ledger).toHaveJSProperty("open", false);
        expect(await ledgerPrecedesPersonal(ledger)).toBe(outcome === "success" && !enteredLedger);
        await noHorizontalScroll(page);
        if (intent === "blank click") {
          await page.screenshot({ path: info.outputPath("retry-after-blank-click.png"), scale: "css" });
        }
      });
    }
  }
});
