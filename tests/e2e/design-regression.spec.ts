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

for (const viewport of sizes) {
  test(`the landing example keeps its status clear and pauses at ${viewport.width}px`, async ({ browser, baseURL }) => {
    const mobile = viewport.width < 768;
    const context = await createDeviceContext(browser, { baseURL, viewport, hasTouch: mobile, isMobile: mobile, reducedMotion: "no-preference" });
    const page = await context.newPage();
    try {
      await page.clock.install();
      await page.goto("/");
      const play = page.getByRole("button", { name: "Play demo" });
      const pause = page.getByRole("button", { name: "Pause demo" });
      const demo = page.locator(".ante-demo-card");
      const spade = page.locator(".ante-suit-card-one .ante-suit-card-surface");

      async function expectPhase(panel: string, status: string) {
        await expect(demo.locator(panel)).toHaveAttribute("aria-hidden", "false");
        const badge = demo.getByText(status, { exact: true });
        await expect(badge).toBeVisible();
        if (mobile) {
          await expect(spade).toBeHidden();
        } else {
          await expect(spade).toBeVisible();
          const [symbol, label] = await Promise.all([spade.boundingBox(), badge.boundingBox()]);
          expect(symbol!.x >= label!.x + label!.width || symbol!.y + symbol!.height <= label!.y).toBe(true);
        }
      }

      await expect(play).toBeVisible();
      await page.clock.fastForward(4400);
      await expectPhase(".ante-demo-live", "Live");
      await play.scrollIntoViewIfNeeded();
      await play.focus();
      await page.keyboard.press("Enter");
      await expect(pause).toBeFocused();
      await page.clock.fastForward(3900);
      await expectPhase(".ante-demo-settling", "Settling");
      await page.keyboard.press("Space");
      await expect(play).toBeFocused();
      await page.clock.fastForward(5000);
      await expectPhase(".ante-demo-settling", "Settling");
      await page.keyboard.press("Enter");
      await page.clock.fastForward(2300);
      await expectPhase(".ante-demo-balancing", "Settling");
      await page.clock.fastForward(1200);
      await expectPhase(".ante-demo-settlement", "Settled");
      await expect(demo.getByRole("img", { name: /copy room code|show room qr code/i })).toHaveCount(0);
    } finally {
      await context.close();
    }
  });
}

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
