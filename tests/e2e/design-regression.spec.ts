import { expect, test, type Locator } from "@playwright/test";
import { createDeviceContext } from "./device-context";

const sizes = [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 1440, height: 900 }];

function isUnobscured(control: Locator) {
  return control.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const points = [0.15, 0.5, 0.85];
    return points.every((x) => points.every((y) =>
      element.contains(document.elementFromPoint(rect.x + rect.width * x, rect.y + rect.height * y)),
    ));
  });
}

for (const viewport of sizes) {
  test(`entry controls stay readable and reachable at ${viewport.width}px`, async ({ browser, baseURL }) => {
    const mobile = viewport.width < 600;
    const context = await createDeviceContext(browser, { baseURL, viewport, hasTouch: mobile, isMobile: mobile, reducedMotion: "reduce" });
    const page = await context.newPage();
    try {
      await page.goto("/create");
      const submit = page.getByRole("button", { name: "Create game", exact: true });
      const name = page.getByLabel("Your name", { exact: true });
      const buyIn = page.getByLabel("Buy-in amount", { exact: true });
      await expect(submit).toBeEnabled();
      if (mobile) {
        const bounds = (await submit.boundingBox())!;
        expect(bounds.y + bounds.height).toBeLessThanOrEqual(viewport.height);
      }
      const openingBuyIn = page.locator("label").filter({ hasText: "Add my opening buy-in" });
      expect((await openingBuyIn.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect((await page.getByText("Guest game limits", { exact: true }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await openingBuyIn.click();
      await expect(openingBuyIn.getByRole("checkbox")).not.toBeChecked();

      const contrast = await buyIn.evaluate((input) => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        const context = canvas.getContext("2d")!;
        function luminance(color: string) {
          context.fillStyle = color;
          context.fillRect(0, 0, 1, 1);
          const channels = Array.from(context.getImageData(0, 0, 1, 1).data.slice(0, 3), (byte) => {
            const value = byte / 255;
            return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
        }
        const style = getComputedStyle(input);
        const background = luminance(style.backgroundColor);
        function againstField(color: string) {
          const foreground = luminance(color);
          return (Math.max(background, foreground) + 0.05) / (Math.min(background, foreground) + 0.05);
        }
        return {
          hint: againstField(getComputedStyle(input, "::placeholder").color),
          boundary: againstField(style.borderColor),
        };
      });
      expect(contrast.hint).toBeGreaterThanOrEqual(4.5);
      expect(contrast.boundary).toBeGreaterThanOrEqual(3);

      await submit.click();
      await expect(name).toBeFocused();
      await expect(name).toHaveAccessibleDescription("Enter your name.");
      await expect.poll(() => isUnobscured(name)).toBe(true);

      await page.goto("/join");
      const code = page.getByLabel("Room code", { exact: true });
      await page.getByLabel("Your name", { exact: true }).fill("Jordan");
      await expect(code).toHaveAccessibleDescription(/six characters/i);
      await code.fill("O0I1");
      await expect(code).toHaveValue("");
      await expect(code).toHaveAccessibleDescription(/some characters were removed/i);
      await code.fill("de");
      await expect(code).toHaveValue("DE");
      await expect(code).not.toHaveAccessibleDescription(/some characters were removed/i);
      await code.fill(`${baseURL}/game/DEF234`);
      await expect(code).toHaveValue("DEF234");
      await page.getByRole("button", { name: "View table details", exact: true }).click();
      await expect(code).toHaveAccessibleDescription(/game not found/i);
      await expect(code).toHaveValue("DEF234");
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);

      await page.goto("/");
      const samChips = page.getByRole("textbox", { name: "Final chips for Sam" });
      await expect(samChips).toBeVisible();
      expect((await samChips.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
    } finally {
      await context.close();
    }
  });
}

for (const viewport of [...sizes, { width: 767, height: 844 }, { width: 768, height: 844 }]) {
  test(`the landing example updates live without layout jump at ${viewport.width}px`, async ({ browser, baseURL }) => {
    const mobile = viewport.width < 600;
    const context = await createDeviceContext(browser, { baseURL, viewport, hasTouch: mobile, isMobile: mobile, reducedMotion: "no-preference" });
    const page = await context.newPage();
    try {
      await page.goto("/");
      const demo = page.getByRole("region", { name: "Example game" });
      const sam = demo.getByRole("textbox", { name: "Final chips for Sam" });
      const jordan = demo.getByRole("textbox", { name: "Final chips for Jordan" });
      const alex = demo.getByRole("textbox", { name: "Final chips for Alex" });
      const morgan = demo.getByRole("textbox", { name: "Final chips for Morgan" });
      const status = demo.getByRole("status");
      const payments = demo.getByRole("list", { name: "Suggested payments" }).getByRole("listitem");
      const pause = demo.getByRole("button", { name: "Pause" });
      await demo.scrollIntoViewIfNeeded();
      await expect(pause).toBeVisible();
      const playingHeight = (await demo.boundingBox())!.height;
      await sam.focus();
      await expect(pause).toHaveCount(0);
      await expect(sam).toBeFocused();
      for (const [input, value] of [[alex, "20"], [morgan, "60"], [sam, "30"], [jordan, "50"]] as const) {
        await expect(input).toHaveValue(value);
      }
      expect(Math.abs((await demo.boundingBox())!.height - playingHeight)).toBeLessThanOrEqual(0.5);
      await expect(status).toHaveCount(1);
      await expect(status).toContainText("Even");
      await expect(payments).toHaveText([/Alex pays Morgan.*\$20/, /Sam pays Jordan.*\$10/]);

      const h1 = page.getByRole("heading", { level: 1 });
      const documentTop = (locator: typeof h1) =>
        locator.evaluate((element) => element.getBoundingClientRect().top + window.scrollY);
      const beforeHeight = (await demo.boundingBox())!.height;
      const beforeH1Top = await documentTop(h1);
      await sam.fill("25");
      await expect(status).toContainText("$5 short");
      await expect(demo.getByText("Totals must match before settling up.", { exact: true })).toBeVisible();
      expect(Math.abs((await demo.boundingBox())!.height - beforeHeight)).toBeLessThanOrEqual(0.5);
      expect(Math.abs((await documentTop(h1)) - beforeH1Top)).toBeLessThanOrEqual(0.5);

      await sam.fill("10");
      await jordan.fill("60");
      await alex.fill("35");
      await morgan.fill("55");
      await expect(status).toContainText("Even");
      await expect(payments).toHaveText([
        /Sam pays Jordan.*\$20/,
        /Sam pays Morgan.*\$10/,
        /Alex pays Morgan.*\$5/,
      ]);
      expect(Math.abs((await demo.boundingBox())!.height - beforeHeight)).toBeLessThanOrEqual(0.5);
      expect(Math.abs((await documentTop(h1)) - beforeH1Top)).toBeLessThanOrEqual(0.5);

      await demo.getByRole("button", { name: "Reset" }).click();
      await expect(status).toContainText("Even");
      await expect(payments).toHaveText([/Alex pays Morgan.*\$20/, /Sam pays Jordan.*\$10/]);
      expect(Math.abs((await demo.boundingBox())!.height - beforeHeight)).toBeLessThanOrEqual(0.5);
      expect(Math.abs((await documentTop(h1)) - beforeH1Top)).toBeLessThanOrEqual(0.5);
    } finally {
      await context.close();
    }
  });
}

test("public home keeps its hero controls within the screen at 200% text", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.addStyleTag({ content: "html { font-size: 200%; }" });
  await expect(page.locator("html")).toHaveCSS("font-size", "32px");
  await expect(page.getByRole("heading", { level: 1 })).toHaveCSS("opacity", "1");
  const demo = page.getByRole("region", { name: "Example game" });
  const sam = demo.getByRole("textbox", { name: "Final chips for Sam" });
  await sam.scrollIntoViewIfNeeded();
  for (const control of [demo, sam]) {
    const bounds = (await control.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(320);
  }
  await expect(sam).toBeInViewport();
});

test("public planner shows stack results before inventory and prints the selected plan", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => { window.print = () => { document.documentElement.dataset.printRequested = "true"; }; });
  await page.goto("/poker-night-planner");
  const print = page.getByRole("button", { name: "Print host sheet" });
  const summary = page.getByRole("status").filter({ hasText: /8 stacks/ });
  await expect(summary).toHaveText("8 stacks · $40.00 each");
  const inventory = page.getByRole("group", { name: "Chip inventory" });
  expect((await summary.boundingBox())!.y).toBeLessThan((await inventory.boundingBox())!.y);
  await expect(print).toBeInViewport();
  await expect(print).toHaveAccessibleDescription("Stacks and host checklist.");

  const blinds = page.locator("#tournament-blinds");
  await expect(blinds).not.toHaveAttribute("open", "");
  await page.getByRole("link", { name: "Blind schedule", exact: true }).click();
  await expect(page).toHaveURL(/#tournament-blinds$/);
  await expect(blinds).toHaveAttribute("open", "");
  await expect(blinds.getByLabel("Opening small blind")).toBeVisible();
  await expect(blinds.getByLabel("Chip increment", { exact: true })).toBeHidden();
  await blinds.getByText("Advanced settings", { exact: true }).press("Enter");
  await expect(blinds.getByLabel("Chip increment", { exact: true })).toBeVisible();

  await page.getByRole("radio", { name: "Tournament", exact: true }).check();
  await expect(blinds).toHaveAttribute("open", "");
  await expect(print).toHaveAccessibleDescription("Stacks, blinds and host checklist.");
  await page.getByLabel("Minutes per level").fill("");
  await expect(print).toBeDisabled();
  await page.getByLabel("Minutes per level").fill("12");
  await expect(print).toBeEnabled();
  await print.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("data-print-requested", "true");
  await page.emulateMedia({ media: "print" });
  const sheet = page.getByRole("article", { name: "Poker night host sheet" });
  await expect(sheet).toContainText("10,000 points each");
  await expect(sheet).toContainText("12 min per level");
  await expect(print).toBeHidden();
});

test("public worksheet holds payments beside the mismatch until correction or an agreed adjustment", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/poker-settlement-calculator");
  const worksheet = page.getByRole("region", { name: "Settlement worksheet" });
  const results = page.getByRole("complementary", { name: "Settlement results" });
  const casey = page.getByLabel("Money in for Casey");
  await expect(results.getByRole("listitem")).toHaveCount(4);
  await casey.fill("40");
  await expect(results.getByRole("status")).toContainText("Payments on hold");
  await expect(results.getByRole("status")).toContainText("Final stacks exceed total buy-ins by $10.00");
  await expect(results.getByRole("listitem")).toHaveCount(0);
  await expect(results.getByRole("radio")).toHaveCount(0);

  const correction = results.getByRole("link", { name: "Review entries", exact: true });
  await correction.press("Enter");
  await expect(worksheet.locator("#calculator-entries")).toBeFocused();
  const adjustment = results.getByText("Agreed adjustment", { exact: true });
  await adjustment.press("Space");
  await results.getByRole("radio", { name: /Enter exact amounts/ }).check();
  await results.getByRole("textbox", { name: "Exact discrepancy adjustment for Morgan" }).fill("10");
  await expect(results.getByRole("heading", { name: "Adjusted payment preview" })).toBeVisible();
  const payments = results.getByRole("listitem");
  await expect(payments.filter({ hasText: /Alex.*Morgan.*\$61\.25/ })).toHaveCount(1);
  await casey.fill("50");
  await expect(results.getByRole("status")).toHaveText("Totals match");
  await expect(results.getByRole("heading", { name: "Payment list" })).toBeVisible();
  await expect(payments).toHaveText([
    /Alex.*Morgan.*\$61\.25/,
    /Casey.*Morgan.*\$31\.00/,
    /Sam.*Jordan.*\$21\.50/,
    /Casey.*Jordan.*\$19\.00/,
  ]);
  await casey.fill("40");
  await expect(results.getByRole("status")).toContainText("Payments on hold");
  await expect(payments).toHaveCount(0);
  await expect(results.getByRole("radio")).toHaveCount(0);

  const add = worksheet.getByRole("button", { name: "Add player" });
  expect((await add.boundingBox())!.y).toBeGreaterThan((await worksheet.getByRole("textbox", { name: /^Final stack for/ }).last().boundingBox())!.y);
  await add.press("Enter");
  await expect(worksheet.getByRole("textbox", { name: "Player 6", exact: true })).toBeFocused();
});

test("the activity count uses the singular label for one event", async ({ page }) => {
  await page.goto("/create");
  await page.getByLabel("Your name", { exact: true }).fill("Casey");
  await page.getByLabel("Game name", { exact: true }).fill("Activity example");
  await page.getByLabel("Buy-in amount", { exact: true }).fill("20");
  await page.getByRole("button", { name: "Create game", exact: true }).click();
  const activity = page.getByRole("region", { name: "Activity" });
  await expect(activity.getByText("3 events", { exact: true })).toBeVisible();
  await page.evaluate(() => {
    const store = JSON.parse(localStorage.getItem("ante_store")!);
    store.events = store.events.slice(0, 1);
    localStorage.setItem("ante_store", JSON.stringify(store));
  });
  await page.reload();
  await expect(activity.getByText("1 event", { exact: true })).toBeVisible();
});

test("keyboard focus clears the room and cash-out docks at 390px", async ({ browser, baseURL }) => {
  const context = await createDeviceContext(browser, { baseURL, viewport: sizes[1], hasTouch: true, isMobile: true, reducedMotion: "reduce" });
  const page = await context.newPage();
  try {
    await page.goto("/create");
    await page.getByLabel("Your name", { exact: true }).fill("Casey");
    await page.getByLabel("Game name", { exact: true }).fill("Seven seats");
    await page.getByLabel("Buy-in amount", { exact: true }).fill("20");
    await page.getByRole("button", { name: "Create game", exact: true }).click();
    const table = page.getByRole("region", { name: "At the table" });
    const add = table.getByRole("button", { name: "Add player", exact: true });
    for (const name of ["Jordan", "Taylor", "Morgan", "Ari", "Riley", "Sasha"]) {
      await add.click();
      const dialog = page.getByRole("dialog", { name: "Add a player" });
      await dialog.getByRole("textbox", { name: "Player name" }).fill(name);
      await dialog.getByRole("button", { name: "Add player", exact: true }).click();
      await expect(dialog).toBeHidden();
    }
    await expect(page.locator(".app-toast")).not.toContainText("Table updated");
    await add.focus();
    await page.evaluate(() => window.scrollTo(0, 0));
    for (const name of ["Jordan", "Taylor", "Morgan", "Ari", "Riley", "Sasha"]) {
      await page.keyboard.press("Tab");
      const manage = table.getByRole("button", { name: `Manage ${name}`, exact: true });
      await expect(manage).toBeFocused();
      await expect.poll(() => isUnobscured(manage)).toBe(true);
    }

    await page.getByRole("button", { name: "End game", exact: true }).click();
    await page.getByRole("button", { name: "Start cash-outs", exact: true }).click();
    await expect(page.locator(".app-toast")).not.toContainText(/game ended/i);
    await page.getByRole("spinbutton", { name: "Cash-out amount for Casey" }).focus();
    for (const name of ["Jordan", "Taylor", "Morgan", "Ari", "Riley", "Sasha"]) {
      await page.keyboard.press("Tab");
      const amount = page.getByRole("spinbutton", { name: `Cash-out amount for ${name}` });
      await expect(amount).toBeFocused();
      await expect.poll(() => isUnobscured(amount)).toBe(true);
    }
    const dock = page.getByRole("button", { name: "Review settlement", exact: true });
    const notice = page.locator(".app-toast > *");
    await expect(notice).toHaveCount(0);
    await expect(dock).toBeInViewport();
  } finally {
    await context.close();
  }
});
