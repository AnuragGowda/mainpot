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
      const play = page.getByRole("button", { name: "Play demo" });
      await expect(play).toBeVisible();
      expect((await play.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
    } finally {
      await context.close();
    }
  });
}

for (const viewport of [...sizes, { width: 767, height: 844 }, { width: 768, height: 844 }]) {
  test(`the landing example has one stage, pauses and holds its final payments at ${viewport.width}px`, async ({ browser, baseURL }) => {
    const mobile = viewport.width < 600;
    const context = await createDeviceContext(browser, { baseURL, viewport, hasTouch: mobile, isMobile: mobile, reducedMotion: "no-preference" });
    const page = await context.newPage();
    try {
      await page.clock.install();
      await page.goto("/");
      const demo = page.getByRole("region", { name: "Example game" });
      const play = demo.getByRole("button", { name: "Play demo" });
      const pause = demo.getByRole("button", { name: "Pause demo" });
      const replay = demo.getByRole("button", { name: "Replay demo" });
      const stage = demo.locator(`[id="${await play.getAttribute("aria-controls")}"]`);
      const stageLabels = ["Check the count before settling up.", "Sam found a $5 chip. His cash-out goes from $25 to $30.", "Both totals are $160. The table can settle up.", "Players send these payments directly."];

      async function expectPhase(index: number, status: string) {
        await expect(demo.getByRole("status")).toHaveText(status);
        await expect(stage.getByText(stageLabels[index], { exact: true })).toBeVisible();
        for (const label of stageLabels.filter((_, i) => i !== index)) {
          await expect(stage.getByText(label, { exact: true })).toHaveCount(0);
        }
      }

      await expect(play).toHaveAttribute("aria-controls", (await stage.getAttribute("id"))!);
      await play.scrollIntoViewIfNeeded();
      await expect(play).toBeInViewport();
      await page.clock.fastForward(4400);
      await expectPhase(0, "$5 short");
      await play.focus();
      await page.keyboard.press("Enter");
      await expect(pause).toBeFocused();
      await page.clock.fastForward(3900);
      await expectPhase(1, "$5 short");
      await page.keyboard.press("Space");
      await expect(play).toBeFocused();
      await page.clock.fastForward(5000);
      await expectPhase(1, "$5 short");
      await page.keyboard.press("Enter");
      await expect(pause).toBeFocused();
      await page.clock.fastForward(2600);
      await expectPhase(2, "Balanced");
      const progress = demo.locator("[style*=animation-play-state]");
      await expect(progress).toHaveCSS("animation-play-state", "running");
      await page.keyboard.press("Space");
      await expect(progress).toHaveCSS("animation-play-state", "paused");
      await page.clock.fastForward(1600);
      await expectPhase(2, "Balanced");
      await page.keyboard.press("Enter");
      await expect(progress).toHaveCSS("animation-play-state", "running");
      await page.clock.fastForward(1300);
      await expectPhase(3, "Balanced");
      await expect(replay).toBeFocused();

      const rows = stage.getByRole("listitem");
      await expect(rows).toHaveCount(2);
      await expect(rows).toHaveText([/Alex pays Morgan.*\$20/, /Sam pays Jordan.*\$10/]);
      await page.clock.fastForward(12_000);
      await expectPhase(3, "Balanced");
      await page.keyboard.press("Enter");
      await expect(pause).toBeFocused();
      await expectPhase(0, "$5 short");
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
  const play = demo.getByRole("button", { name: "Play demo" });
  await play.scrollIntoViewIfNeeded();
  for (const control of [demo, play]) {
    const bounds = (await control.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(320);
  }
  await expect(play).toBeInViewport();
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
