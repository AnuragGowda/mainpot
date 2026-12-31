import { fillBuyIn } from "../room-helpers";
import { expect, test, type Locator, type Page } from "@playwright/test";

const host = "Aleksandra Wiśniewska-Kowalczyk";
const guest = "نور الهدى عبد الرحمن";
const overLimit = "100000000";
const maxAmount = "99999999.99";
const maxLabel = "$99,999,999.99";
const maxError = "Enter an amount no greater than $99,999,999.99.";
const storageError = /This change was not saved\. Browser storage is unavailable or full/;

function button(scope: Page | Locator, name: string | RegExp) {
  return scope.getByRole("button", { name, exact: typeof name === "string" });
}

function seat(page: Page, name: string) {
  return page.getByRole("list", { name: "Players" }).getByRole("button", { name: new RegExp(`^${name}`) });
}

async function openLog(page: Page) {
  await button(page, /(See|Edit) log$/).click();
  return page.getByRole("dialog", { name: "Game log" });
}

async function expectLogged(page: Page, text: string, amount: string) {
  const log = await openLog(page);
  await expect(log.getByRole("listitem").filter({ hasText: text })).toContainText(amount);
  await button(log, "Close").click();
}

async function openTable(page: Page, requestBuyIn: boolean) {
  await page.goto("/create");
  await page.locator("#create-name").fill(host);
  await page.locator("#create-game-name").fill("Room edit recovery");
  await fillBuyIn(page, "20");
  await button(page, "Start game").click();
  await expect(button(page, "On this device")).toBeVisible();
  const url = page.url();
  const hostSession = await page.evaluate(() => localStorage.getItem("ante_session_id")!);
  const guestSession = await page.evaluate(() => {
    const id = crypto.randomUUID();
    localStorage.setItem("ante_session_id", id);
    localStorage.removeItem("ante_player_name");
    return id;
  });
  await page.goto(url);
  await page.getByLabel("Your name", { exact: true }).fill(guest);
  await button(page, "Join without a buy-in").click();
  await expect(button(page, "Buy in for $20")).toBeVisible();
  if (requestBuyIn) {
    await button(page, "Buy in for $20").click();
    await button(page.getByRole("dialog", { name: "Buy in" }), `Ask ${host} to approve`).click();
    await expect(page.getByText(`Waiting for ${host} to approve $20`)).toBeVisible();
  }
  async function switchSeat(session: string) {
    await page.evaluate((id) => localStorage.setItem("ante_session_id", id), session);
    await page.goto(url);
  }
  await switchSeat(hostSession);
  await expect(button(page, "On this device")).toBeVisible();
  return { asGuest: () => switchSeat(guestSession), asOriginalHost: () => switchSeat(hostSession) };
}

async function expectAmountError(field: Locator, message = maxError) {
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(field).toHaveAccessibleDescription(message);
  await expect(field).toBeFocused();
  await expect.poll(() => field.evaluate((element) => {
    const { top, bottom, x, y, width, height } = element.getBoundingClientRect();
    const dock = document.querySelector('[data-focus-obstacle="bottom"]');
    const dialog = element.closest('dialog, [role="dialog"]');
    const visibleBottom = dialog ? Math.min(innerHeight, dialog.getBoundingClientRect().bottom)
      : dock && !dock.contains(element) ? dock.getBoundingClientRect().top : innerHeight;
    const errorId = element.getAttribute("aria-describedby");
    const error = errorId ? document.getElementById(errorId) : null;
    const errorBounds = error?.getBoundingClientRect();
    const text = document.createRange();
    if (error) text.selectNodeContents(error);
    return {
      fieldVisible: top >= (dialog?.getBoundingClientRect().top ?? 0) && bottom <= visibleBottom,
      errorVisible: error?.getAttribute("role") === "alert" && errorBounds !== undefined
        && errorBounds.bottom <= visibleBottom
        && Array.from(text.getClientRects()).every((bounds) => bounds.left >= errorBounds.left && bounds.right <= errorBounds.right),
      fieldTargetable: document.elementFromPoint(x + width / 2, y + height / 2) === element,
    };
  })).toEqual({ fieldVisible: true, errorVisible: true, fieldTargetable: true });
}

async function expectAmountFits(field: Locator, value: string, hasPrefix: boolean) {
  await field.fill(value);
  // Measure the full value without starting native Home/End scrolling.
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(value);
  expect(await field.evaluate((element, expectsPrefix) => {
    const style = getComputedStyle(element);
    const bounds = element.getBoundingClientRect();
    const left = bounds.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
    const right = bounds.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight);
    const measure = document.createElement("span");
    Object.assign(measure.style, { position: "fixed", visibility: "hidden", whiteSpace: "pre", font: style.font,
      fontVariantNumeric: style.fontVariantNumeric, fontFeatureSettings: style.fontFeatureSettings, letterSpacing: style.letterSpacing });
    measure.textContent = (element as HTMLInputElement).value;
    document.body.append(measure);
    const width = measure.getBoundingClientRect().width;
    measure.remove();
    const prefix = element.parentElement?.querySelector('span[aria-hidden="true"]');
    return {
      fits: width <= right - left,
      prefixClear: expectsPrefix ? prefix?.textContent === "$" && prefix.getBoundingClientRect().right <= left : !prefix,
    };
  }, hasPrefix)).toEqual({ fits: true, prefixClear: true });
}

async function failNextLedgerWrite(page: Page) {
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
}

async function useLargeRoomText(page: Page) {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.addInitScript(() => {
    if (document.documentElement) {
      document.documentElement.style.fontSize = "200%";
    } else {
      const observer = new MutationObserver(() => {
        if (!document.documentElement) return;
        document.documentElement.style.fontSize = "200%";
        observer.disconnect();
      });
      observer.observe(document, { childList: true });
    }
  });
}

test.describe("room amount and seat recovery", () => {
  test.beforeEach(async ({ page }) => useLargeRoomText(page));

  test("pending correction associates the amount error, resets on cancel, and retries at the cent limit", async ({ page }) => {
    await openTable(page, true);
    await expect(page.locator("html")).toHaveCSS("font-size", "32px");
    const queue = page.getByRole("region", { name: "Requests" });
    const edit = button(queue, /^Change .*buy-in$/);
    const field = queue.getByRole("textbox", { name: "Correct amount" });
    const save = button(queue, "Save and approve");
    await edit.press("Enter");
    await expectAmountFits(field, maxAmount, true);
    await expectAmountFits(field, overLimit, true);
    await save.evaluate((element) => element.scrollIntoView({ block: "center", behavior: "instant" }));
    await save.press("Enter");
    await expectAmountError(field);
    await button(queue, "Cancel").click();
    await edit.click();
    await expect(field).toHaveValue("20");
    await expect(field).not.toHaveAttribute("aria-invalid");
    await field.fill(maxAmount);
    await failNextLedgerWrite(page);
    await save.click();
    await expect(queue.getByRole("alert").filter({ hasText: storageError })).toBeVisible();
    await expect(field).not.toHaveAttribute("aria-invalid");
    await expect(field).toHaveValue(maxAmount);
    await save.click();
    await expect(queue).toHaveCount(0);
    await page.reload();
    await expectLogged(page, `${host} changed it from $20`, maxLabel);
  });

  test("Manage player recovers from invalid amounts and records the cent limit immediately", async ({ page }) => {
    await openTable(page, false);
    const manage = seat(page, guest);
    const dialog = page.getByRole("dialog", { name: guest });
    const field = dialog.getByRole("textbox", { name: "Amount" });
    const save = button(dialog, "Add");
    await manage.click();
    await button(dialog, "Add a different amount").press("Enter");
    await expectAmountFits(field, maxAmount, true);
    await expectAmountFits(field, overLimit, true);
    await save.click();
    await expectAmountError(field);
    await button(dialog, "Close").click();
    await manage.click();
    await button(dialog, "Add a different amount").press("Enter");
    await expect(field).toHaveValue("20");
    await expect(field).not.toHaveAttribute("aria-invalid");
    await field.fill(maxAmount);
    await failNextLedgerWrite(page);
    await save.press("Enter");
    await expect(dialog.getByRole("alert")).toContainText(storageError);
    await expect(field).not.toHaveAttribute("aria-invalid");
    await save.click();
    await expect(dialog).toHaveCount(0);
    await expectLogged(page, `${guest} bought in`, maxLabel);
    await page.reload();
    await expectLogged(page, `${guest} bought in`, maxLabel);
    await expect(page.getByRole("region", { name: "Requests" })).toHaveCount(0);
  });

  test("a log correction keeps the field and its error in view and resets when the sheet closes", async ({ page }) => {
    await openTable(page, true);
    const queue = page.getByRole("region", { name: "Requests" });
    await button(queue, /^Approve /).click();
    await expect(queue).toHaveCount(0);
    await page.reload();
    let log = await openLog(page);
    const edit = button(page.getByRole("dialog", { name: "Game log" }), new RegExp(`^Edit: ${guest}`));
    const field = page.getByRole("spinbutton", { name: `${guest}’s buy-in amount` });
    const save = button(page.getByRole("dialog", { name: "Game log" }), "Save");
    await edit.click();
    await expectAmountFits(field, maxAmount, true);
    await expectAmountFits(field, overLimit, true);
    await save.click();
    await expectAmountError(field);
    await page.keyboard.press("Escape");
    await expect(log).toHaveCount(0);
    log = await openLog(page);
    await edit.press("Enter");
    await expect(field).not.toHaveAttribute("aria-invalid");
    await expect(field).toHaveValue("20");
    await field.fill(overLimit);
    await field.press("Enter");
    await expectAmountError(field);
    await field.fill(maxAmount);
    await expect(field).not.toHaveAttribute("aria-invalid");
    await failNextLedgerWrite(page);
    await save.click();
    await expect(log.getByRole("alert").filter({ hasText: storageError })).toBeVisible();
    await expect(field).not.toHaveAttribute("aria-invalid");
    await save.press("Enter");
    await expect(log.getByRole("listitem").filter({ hasText: "changed it from $20" })).toContainText(maxLabel);
    await expect(field).toHaveCount(0);
    await page.reload();
    await expectLogged(page, `${host} changed it from $20`, maxLabel);
  });

  test("invalid guest rebuy focuses its full amount and error, then submits the exact corrected request", async ({ page }) => {
    const seats = await openTable(page, true);
    const queue = page.getByRole("region", { name: "Requests" });
    await button(queue, /^Approve /).click();
    await expect(queue).toHaveCount(0);
    await seats.asGuest();
    await button(page, "Rebuy").click();
    const dialog = page.getByRole("dialog", { name: "Rebuy" });
    const field = dialog.getByRole("spinbutton", { name: "Rebuy amount" });
    const submit = button(dialog, `Ask ${host} to approve`);
    await expectAmountFits(field, maxAmount, true);
    await expectAmountFits(field, overLimit, true);
    await submit.press("Enter");
    await expectAmountError(field);
    await field.fill(maxAmount);
    await expect(field).not.toHaveAttribute("aria-invalid");
    await submit.click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText(`Waiting for ${host} to approve ${maxLabel}`)).toBeVisible();
  });

  for (const role of ["host", "guest"] as const) {
    test(`blank ${role} rebuy shows a linked error and accepts one corrected entry`, async ({ page }, info) => {
      const seats = await openTable(page, role === "guest");
      if (role === "guest") {
        const queue = page.getByRole("region", { name: "Requests" });
        await button(queue, /^Approve /).click();
        await expect(queue).toHaveCount(0);
        await seats.asGuest();
      }
      const open = role === "guest" ? button(page, "Rebuy") : seat(page, host);
      const dialog = page.getByRole("dialog", { name: role === "guest" ? "Rebuy" : host });
      const field = role === "guest"
        ? dialog.getByRole("spinbutton", { name: "Rebuy amount" })
        : dialog.getByRole("textbox", { name: "Amount" });
      const submit = button(dialog, role === "guest" ? `Ask ${host} to approve` : "Add");
      const stored = () => page.evaluate(() => localStorage.getItem("ante_store"));
      const before = await stored();
      const openEditor = async () => {
        await expect(dialog).toBeVisible();
        if (role === "host") await button(dialog, "Add a different amount").press("Enter");
      };
      await open.press("Enter");
      await openEditor();
      await tabTo(page, field);
      await expect(dialog.getByRole("alert")).toHaveCount(0);
      await field.fill("");
      if (await field.evaluate((element: HTMLInputElement) => element.type === "number")) {
        await page.keyboard.insertText("abc");
        await expect(field).toHaveValue("");
      }
      await expect(field).not.toHaveAttribute("aria-invalid");
      await tabTo(page, submit);
      await page.keyboard.press("Enter");
      await expect(field).toBeFocused();
      await page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      });
      await page.screenshot({ path: info.outputPath("blank-rebuy-after-enter.png"), scale: "css" });
      await expectAmountError(field, "Enter an amount.");
      expect(await stored()).toBe(before);

      await page.keyboard.press("Escape");
      await expect(open).toBeFocused();
      await page.keyboard.press("Enter");
      await openEditor();
      await expect(field).toHaveValue("20");
      await expect(dialog.getByRole("alert")).toHaveCount(0);
      await field.fill("");
      await tabTo(page, submit);
      await page.keyboard.press("Enter");
      await expectAmountError(field, "Enter an amount.");
      expect(await stored()).toBe(before);

      await page.keyboard.insertText("19.99");
      await expect(field).not.toHaveAttribute("aria-invalid");
      await tabTo(page, submit);
      await page.keyboard.press("Enter");
      await expect(dialog).toHaveCount(0);
      await page.reload();
      if (role === "guest") {
        await expect(page.getByText(`Waiting for ${host} to approve $19.99`)).toBeVisible();
      } else {
        const log = await openLog(page);
        await expect(log.getByRole("listitem").filter({ hasText: `${host} rebought` }).filter({ hasText: "$19.99" })).toHaveCount(1);
      }
    });
  }

  test("after a host handoff only the current host can remove the returned seat", async ({ page }) => {
    const seats = await openTable(page, false);
    const returned = `${host} returned to the table`;
    await seat(page, guest).click();
    await button(page.getByRole("dialog", { name: guest }), "Make host").press("Enter");
    await button(page.getByRole("dialog", { name: `Make ${guest} the host?` }), `Make ${guest} host`).press("Enter");
    await button(page, "Leave").click();
    await button(page.getByRole("dialog", { name: "Leave the game?" }), "Leave now, count me at the end").press("Enter");
    await expectLogged(page, `made ${guest} the host`, host);
    await seats.asGuest();
    await expect(button(page, "End game")).toBeVisible();
    await button(page, `Return ${host} to table`).click();
    await expect(button(page, `Add $20 for ${host}`)).toBeVisible();
    await expectLogged(page, returned, host);
    await seats.asOriginalHost();
    await expect(page.getByRole("list", { name: "Players" }).getByRole("button")).toHaveCount(0);
    const log = await openLog(page);
    await expect(log.getByText(returned, { exact: true })).toBeVisible();
    await expect(log.getByRole("button")).toHaveText(["Close"]);
    await seats.asGuest();
    await page.reload();
    await seat(page, host).press("Enter");
    const sheet = page.getByRole("dialog", { name: host });
    await button(sheet, "Remove from game").press("Enter");
    const confirm = page.getByRole("dialog", { name: `Remove ${host}?` });
    await expect(button(confirm, "Cancel")).toBeFocused();
    await page.keyboard.press("Enter");
    await button(sheet, "Remove from game").click();
    await button(confirm, "Remove").click();
    await expect(seat(page, host)).toHaveCount(0);
    await expectLogged(page, `removed ${host} from the table`, guest);
  });
});

async function tabTo(page: Page, target: Locator) {
  for (let index = 0; index < 8; index++) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  await expect(target).toBeFocused();
}

async function settledAmountPosition(page: Page, field: Locator) {
  // Capture after the browser's native Home/End animation would have completed.
  await page.waitForTimeout(440);
  await expectAmountError(field);
  return field.evaluate((element) => {
    const dialog = element.closest('dialog, [role="dialog"]');
    const message = document.getElementById(element.getAttribute("aria-describedby") ?? "")!;
    const fieldBounds = element.getBoundingClientRect();
    const errorBounds = message.getBoundingClientRect();
    function hit(target: Element, rect: DOMRect) {
      const center = (rect.left + rect.right) / 2;
      return [rect.top + 2, rect.bottom - 2].every((y) => target.contains(document.elementFromPoint(center, y)));
    }
    return {
      documentTop: window.scrollY,
      sheetTop: dialog?.scrollTop ?? null,
      fieldHit: hit(element, fieldBounds),
      errorHit: hit(message, errorBounds),
    };
  });
}

test.describe("room amount Home and End", () => {
  test("Rebuy handles Home and End only when it can move the number caret", async ({ page }) => {
    const seats = await openTable(page, true);
    const queue = page.getByRole("region", { name: "Requests" });
    await button(queue, /^Approve /).click();
    await expect(queue).toHaveCount(0);
    await seats.asGuest();
    const open = button(page, "Rebuy");
    const field = page.getByRole("dialog", { name: "Rebuy" }).getByRole("spinbutton", { name: "Rebuy amount" });
    await open.press("Enter");
    await tabTo(page, field);
    const textEditor = await field.getAttribute("type") === "text";
    await page.keyboard.press("ArrowUp");
    await expect(field).toHaveValue("20.01");
    await page.keyboard.press("ArrowDown");
    await expect(field).toHaveValue("20");
    await page.keyboard.insertText("3");
    await page.keyboard.press("Home");
    if (textEditor) {
      await page.keyboard.press("ControlOrMeta+z");
      await expect(field).toHaveValue("20");
    }
    await page.keyboard.press("Escape");
    await expect(open).toBeFocused();

    for (const support of ["native", "missing", "no-op"] as const) {
      if (support !== "native") {
        await page.evaluate((mode) => {
          Object.defineProperty(Selection.prototype, "modify", {
            configurable: true,
            value: mode === "missing" ? undefined : () => {},
          });
        }, support);
      }
      for (const [key, expected] of [[null, "230"], ["Home", "320"], ["End", "203"]] as const) {
        await open.press("Enter");
        await tabTo(page, field);
        await expect(field).toHaveValue("20");
        await page.keyboard.press("ControlOrMeta+a");
        await page.keyboard.press("ArrowRight");
        await page.keyboard.press("ArrowLeft");
        await field.evaluate((element) => {
          window.addEventListener("keydown", (event) => {
            if (event.target === element && (event.key === "Home" || event.key === "End")) {
              element.setAttribute("data-caret-default-prevented", String(event.defaultPrevented));
            }
          });
        });
        if (key) {
          await page.keyboard.press(key);
          if (support !== "native" && !textEditor) await expect(field).toHaveAttribute("data-caret-default-prevented", "false");
        }
        await page.keyboard.insertText("3");
        if (support === "native" || textEditor || !key) await expect(field).toHaveValue(expected);
        await page.keyboard.press("Escape");
        await expect(field).toHaveCount(0);
        await expect(open).toBeFocused();
      }
    }
  });

  for (const largeText of [false, true]) {
    for (const editor of ["Pending", "Manage", "Log", "Rebuy"]) {
      test(`${editor} keeps the amount and its error in view at ${largeText ? "200% on 320px" : "default text"}`, async ({ page }) => {
        if (largeText) await useLargeRoomText(page);
        else await page.setViewportSize({ width: 390, height: 844 });
        const seats = await openTable(page, editor !== "Manage");
        const queue = page.getByRole("region", { name: "Requests" });
        let field: Locator;
        let save: Locator;
        let savedText: string | null;
        if (editor === "Pending") {
          await button(queue, /^Change .*buy-in$/).press("Enter");
          field = queue.getByRole("textbox", { name: "Correct amount" });
          save = button(queue, "Save and approve");
          savedText = `${guest} bought in`;
        } else if (editor === "Manage") {
          await seat(page, guest).press("Enter");
          const sheet = page.getByRole("dialog", { name: guest });
          await button(sheet, "Add a different amount").press("Enter");
          field = sheet.getByRole("textbox", { name: "Amount" });
          save = button(sheet, "Add");
          savedText = `${guest} bought in`;
        } else {
          await button(queue, /^Approve /).click();
          await expect(queue).toHaveCount(0);
          if (editor === "Log") {
            await page.reload();
            const log = await openLog(page);
            await button(log, new RegExp(`^Edit: ${guest}`)).press("Enter");
            field = log.getByRole("spinbutton", { name: `${guest}’s buy-in amount` });
            save = button(log, "Save");
            savedText = "changed it from";
          } else {
            await seats.asGuest();
            await button(page, "Rebuy").press("Enter");
            const sheet = page.getByRole("dialog", { name: "Rebuy" });
            field = sheet.getByRole("spinbutton", { name: "Rebuy amount" });
            save = button(sheet, `Ask ${host} to approve`);
            savedText = null;
          }
        }
        await tabTo(page, field);
        await page.keyboard.press("ControlOrMeta+a");
        await page.keyboard.insertText(overLimit);
        await tabTo(page, save);
        await page.keyboard.press("Enter");
        const start = await settledAmountPosition(page, field);
        expect(start).toMatchObject({ fieldHit: true, errorHit: true });
        for (const key of ["Home", "End"]) {
          await page.keyboard.press(key);
          expect(await settledAmountPosition(page, field)).toEqual(start);
        }
        await page.keyboard.press("Home");
        await page.keyboard.insertText("2");
        await expect(field).toHaveValue(`2${overLimit}`);
        await page.keyboard.press("End");
        await page.keyboard.insertText("3");
        await expect(field).toHaveValue(`2${overLimit}3`);
        await page.keyboard.press("Shift+ArrowLeft");
        await page.keyboard.insertText("4");
        await expect(field).toHaveValue(`2${overLimit}4`);

        await page.keyboard.press("ControlOrMeta+a");
        await page.keyboard.insertText(maxAmount);
        await tabTo(page, save);
        await page.keyboard.press("Enter");
        await expect(field).toHaveCount(0);
        if (savedText === null) await expect(page.getByText(`Waiting for ${host} to approve ${maxLabel}`)).toBeVisible();
        else if (editor === "Log") await expect(page.getByRole("listitem").filter({ hasText: savedText })).toContainText(maxLabel);
        else await expectLogged(page, savedText, maxLabel);
        if (editor === "Rebuy") {
          const open = button(page, "Rebuy");
          await open.press("Enter");
          await tabTo(page, field);
          await page.keyboard.press("Escape");
          await expect(field).toHaveCount(0);
          await expect(open).toBeFocused();
        }
      });
    }
  }

  test("modified and composing keys pass through, and Home and End still navigate ordinary pages", async ({ page }) => {
    async function observeNavigationKeys(field: Locator) {
      await field.evaluate((element) => {
        window.addEventListener("keydown", (event) => {
          if (event.target === element && (event.key === "Home" || event.key === "End")) {
            element.setAttribute("data-last-key-cancelled", String(event.defaultPrevented));
          }
        });
      });
    }
    await page.goto("/create");
    const gameName = page.locator("#create-game-name");
    await gameName.fill("Keyboard navigation");
    await observeNavigationKeys(gameName);
    await page.keyboard.press("Home");
    await expect(gameName).toHaveAttribute("data-last-key-cancelled", "false");

    await openTable(page, true);
    const queue = page.getByRole("region", { name: "Requests" });
    await button(queue, /^Change .*buy-in$/).press("Enter");
    const amount = queue.getByRole("textbox", { name: "Correct amount" });
    await tabTo(page, amount);
    await observeNavigationKeys(amount);
    for (const key of ["Shift+Home", "Control+End", "Alt+Home", "Meta+End"]) {
      await amount.evaluate((element) => element.removeAttribute("data-last-key-cancelled"));
      await page.keyboard.press(key);
      await expect(amount).toHaveAttribute("data-last-key-cancelled", "false");
    }
    await amount.evaluate((element) => {
      element.removeAttribute("data-last-key-cancelled");
      element.dispatchEvent(new KeyboardEvent("keydown", {
        key: "Home", bubbles: true, cancelable: true, isComposing: true,
      }));
    });
    await expect(amount).toHaveAttribute("data-last-key-cancelled", "false");

    await page.goto("/privacy");
    await page.keyboard.press("End");
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
    await page.waitForTimeout(440);
    await page.keyboard.press("Home");
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  });
});
