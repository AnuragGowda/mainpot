import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { rolldown } from "rolldown";

let script: string;

test.beforeAll(async () => {
  const app = process.cwd();
  const bundle = await rolldown({
    input: path.join(app, "tests/e2e/room-rebuy-focus/fixture.tsx"),
    platform: "browser",
    moduleTypes: { ".css": "empty" },
    resolve: { alias: { "@": app } },
    transform: {
      jsx: "react-jsx",
      define: { "process.env.NODE_ENV": '"production"' },
    },
    onLog(level, log, handle) {
      if (log.code !== "MODULE_LEVEL_DIRECTIVE") handle(level, log);
    },
  });
  try {
    const { output } = await bundle.generate({ format: "iife" });
    script = output[0].code;
  } finally {
    await bundle.close();
  }
});

async function openFixture(page: Page, baseURL: string) {
  const origin = new URL(baseURL).origin;
  await page.setViewportSize({ width: 320, height: 568 });
  await page.route("**/*", (route) => {
    switch (route.request().url()) {
      case origin + "/__rebuy-fixture":
        return route.fulfill({ contentType: "text/html", body: `<!doctype html><html lang="en" style="font-size: 200%"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="fixture"></div><script>window.process={env:{},browser:true}</script><script src="/__rebuy-fixture.js"></script></html>` });
      case origin + "/__rebuy-fixture.js":
        return route.fulfill({ contentType: "text/javascript", body: script });
      default:
        return route.abort();
    }
  });
  await page.goto("/__rebuy-fixture");
}

for (const intent of ["stay", "hold Enter", "repeat Enter", "tab", "Enter then tab", "click away", "scroll", "Space scroll"] as const) {
  test(`delayed rebuy failure with keyboard intent to ${intent}`, async ({ page, baseURL }) => {
    await openFixture(page, baseURL!);

    const trigger = page.getByRole("button", { name: "Request a rebuy", exact: true });
    const dialog = page.getByRole("dialog", { name: "Request a rebuy" });
    const field = dialog.getByRole("spinbutton", { name: "Rebuy amount" });
    const submit = dialog.getByRole("button", { name: "Request rebuy" });
    const requests = () => page.evaluate(() => window.rebuyRequests);
    await trigger.press("Enter");
    await expect(field).toBeFocused();
    await field.fill("19.99");
    await submit.press("Enter");
    await expect(submit).toBeDisabled();
    await submit.evaluate((button: HTMLButtonElement) => button.click());
    await expect(dialog).toBeVisible();
    expect(await requests()).toHaveLength(1);

    if (intent === "hold Enter") {
      await expect(page.locator("body")).toBeFocused();
      await page.keyboard.down("Enter");
      await page.keyboard.down("Enter");
      await page.keyboard.down("Enter");
      await page.keyboard.up("Enter");
    } else if (intent === "repeat Enter" || intent === "Enter then tab") {
      await expect(page.locator("body")).toBeFocused();
      for (let press = 0; press < 3; press++) await page.keyboard.press("Enter");
    }

    if (intent === "tab" || intent === "Enter then tab") {
      await page.keyboard.press("Tab");
      await expect(page.locator("body")).not.toBeFocused();
    } else if (intent === "click away") {
      await page.mouse.click(316, 100);
      await expect(page.locator("body")).toBeFocused();
    } else if (intent === "Space scroll") {
      await expect(page.locator("body")).toBeFocused();
      const before = await page.evaluate(() => scrollY);
      await page.keyboard.press("Space");
      await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before);
      const settled = await page.evaluate(async () => {
        let previous = scrollY;
        let steady = 0;
        for (let frame = 0; frame < 60 && steady < 5; frame++) {
          await new Promise<void>((next) => requestAnimationFrame(() => next()));
          steady = scrollY === previous ? steady + 1 : 0;
          previous = scrollY;
        }
        return steady === 5;
      });
      expect(settled).toBe(true);
    } else if (intent === "scroll") {
      const before = await page.evaluate(() => scrollY);
      await page.keyboard.press("End");
      await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before);
      await expect.poll(() => page.evaluate(() => scrollY + innerHeight))
        .toBe(await page.evaluate(() => document.documentElement.scrollHeight));
    }
    expect(await requests()).toHaveLength(1);
    const chosenFocus = await page.evaluateHandle(() => document.activeElement);
    await page.evaluate(() => window.finishRebuy(false));
    await expect(submit).toBeEnabled();
    await expect(field).toHaveValue("19.99");
    if (intent === "stay" || intent === "hold Enter" || intent === "repeat Enter") {
      await expect(submit).toBeFocused();
    } else {
      expect(await chosenFocus.evaluate((element) => element === document.activeElement)).toBe(true);
      await expect(submit).not.toBeFocused();
      await submit.focus();
    }
    await page.keyboard.press("Enter");
    await expect(submit).toBeDisabled();
    const attempts = await requests();
    expect(attempts).toHaveLength(2);
    expect(attempts[1]).toEqual(attempts[0]);
    await page.evaluate(() => window.finishRebuy(true));
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(field).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
  });
}

test("delayed rebuy success returns focus after content above moves the page", async ({ page, baseURL }) => {
  await openFixture(page, baseURL!);
  const trigger = page.getByRole("button", { name: "Request a rebuy", exact: true });
  const dialog = page.getByRole("dialog", { name: "Request a rebuy" });
  const submit = dialog.getByRole("button", { name: "Request rebuy" });
  await trigger.press("Enter");
  await expect(dialog.getByRole("spinbutton", { name: "Rebuy amount" })).toBeFocused();
  await page.evaluate(() => scrollTo(0, 200));
  await submit.press("Enter");
  await expect(submit).toBeDisabled();

  // Another row arriving above moves the page by scroll anchoring, with no input from the visitor.
  const [before, after] = await page.evaluate(async () => {
    const frame = () => new Promise<void>((next) => requestAnimationFrame(() => next()));
    await frame();
    const start = scrollY;
    const row = document.createElement("div");
    row.style.height = "80px";
    document.querySelector("main")!.prepend(row);
    await frame();
    await frame();
    return [start, scrollY];
  });
  expect(after).toBeGreaterThan(before);

  await page.evaluate(() => window.finishRebuy(true));
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});
