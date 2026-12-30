import { expect, test, type Locator } from "@playwright/test";
import { fillBuyIn, openAddPlayer, players, seat } from "./room-helpers";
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
      const submit = page.getByRole("button", { name: "Start game", exact: true });
      const name = page.getByLabel("Your name", { exact: true });
      const buyIn = page.getByLabel("Buy-in amount", { exact: true });
      await expect(submit).toBeEnabled();
      if (mobile) {
        const bounds = (await submit.boundingBox())!;
        expect(bounds.y + bounds.height).toBeLessThanOrEqual(viewport.height);
      }
      for (const amount of ["$20", "$40", "$60", "Other"]) {
        expect((await page.getByRole("button", { name: amount, exact: true }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
      await page.getByText("More options", { exact: true }).click();
      const openingBuyIn = page.locator("label").filter({ hasText: "Add my opening buy-in" });
      expect((await openingBuyIn.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await openingBuyIn.click();
      await expect(openingBuyIn.getByRole("checkbox")).not.toBeChecked();
      await page.getByRole("button", { name: "Other", exact: true }).click();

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
      await expect(code).toHaveAccessibleDescription(/six characters/i);
      await code.fill("O0I1");
      await expect(code).toHaveValue("");
      await expect(code).toHaveAccessibleDescription(/some characters were removed/i);
      await code.fill("de");
      await expect(code).toHaveValue("DE");
      await expect(code).not.toHaveAccessibleDescription(/some characters were removed/i);
      await code.fill(`${baseURL}/game/DEF234`);
      await expect(code).toHaveValue("DEF234");
      await page.getByRole("button", { name: "Join", exact: true }).click();
      await expect(code).toHaveAccessibleDescription(/game not found/i);
      await expect(code).toHaveValue("DEF234");
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);

      await page.goto("/");
      await expect(page.getByRole("link", { name: "Host a game" })).toBeInViewport();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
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
  for (const control of [page.getByRole("link", { name: "Host a game" }), page.getByRole("link", { name: "Join a game" }), page.getByRole("group", { name: "Example" })]) {
    await control.scrollIntoViewIfNeeded();
    const bounds = (await control.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(320);
    await expect(control).toBeInViewport();
  }
});

test("keyboard focus clears the room and cash-out docks at 390px", async ({ browser, baseURL }) => {
  const context = await createDeviceContext(browser, { baseURL, viewport: sizes[1], hasTouch: true, isMobile: true, reducedMotion: "reduce" });
  const page = await context.newPage();
  try {
    await page.goto("/create");
    await page.getByLabel("Your name", { exact: true }).fill("Casey");
    await page.getByLabel("Name", { exact: true }).fill("Seven seats");
    await fillBuyIn(page, "20");
    await page.getByRole("button", { name: "Start game", exact: true }).click();
    for (const name of ["Jordan", "Taylor", "Morgan", "Ari", "Riley", "Sasha"]) {
      const dialog = await openAddPlayer(page);
      await dialog.getByRole("textbox", { name: "Player name" }).fill(name);
      await dialog.getByRole("button", { name: "Add player", exact: true }).click();
      await expect(dialog).toBeHidden();
    }
    await expect(page.locator(".app-toast")).not.toContainText("Table updated");
    await players(page).getByRole("button", { name: "Add $20 for Casey" }).focus();
    await page.evaluate(() => window.scrollTo(0, 0));
    for (const name of ["Jordan", "Taylor", "Morgan", "Ari", "Riley", "Sasha"]) {
      for (const control of [seat(page, name), players(page).getByRole("button", { name: `Add $20 for ${name}` })]) {
        await page.keyboard.press("Tab");
        await expect(control).toBeFocused();
        await expect.poll(() => isUnobscured(control)).toBe(true);
      }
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
    const dock = page.getByRole("button", { name: "See who pays", exact: true });
    const notice = page.locator(".app-toast > *");
    await expect(notice).toHaveCount(0);
    await expect(dock).toBeInViewport();
  } finally {
    await context.close();
  }
});
