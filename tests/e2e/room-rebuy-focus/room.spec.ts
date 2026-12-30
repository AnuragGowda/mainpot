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

// The sheet disables everything while sending, so there is nowhere else to move focus.
test("delayed rebuy failure keeps the sheet, the amount, the operation key and focus", async ({ page, baseURL }) => {
    await openFixture(page, baseURL!);

    const trigger = page.getByRole("button", { name: "Rebuy", exact: true });
    const dialog = page.getByRole("dialog", { name: "Rebuy" });
    const field = dialog.getByRole("spinbutton", { name: "Rebuy amount" });
    const submit = dialog.getByRole("button", { name: "Ask Casey to approve" });
    const requests = () => page.evaluate(() => window.rebuyRequests);
    await trigger.press("Enter");
    await field.fill("19.99");
    await submit.press("Enter");
    await expect(submit).toBeDisabled();
    await submit.evaluate((button: HTMLButtonElement) => button.click());
    // A sheet with a write in flight stays open.
    await page.keyboard.press("Escape");
    await page.mouse.click(160, 5);
    await expect(dialog).toBeVisible();
    expect(await requests()).toHaveLength(1);

    await page.evaluate(() => window.finishRebuy(false));
    await expect(submit).toBeEnabled();
    await expect(field).toHaveValue("19.99");
    await expect(submit).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(submit).toBeDisabled();
    const attempts = await requests();
    expect(attempts).toHaveLength(2);
    expect(attempts[1]).toEqual(attempts[0]);
    await page.evaluate(() => window.finishRebuy(true));
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });
