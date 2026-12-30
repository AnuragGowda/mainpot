import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { rolldown } from "rolldown";

let script: string;

test.beforeAll(async () => {
  const app = process.cwd();
  const stub = path.join(app, "tests/e2e/room-back-to-game/data-stub.ts");
  const bundle = await rolldown({
    input: path.join(app, "tests/e2e/room-back-to-game/fixture.tsx"),
    platform: "browser",
    resolve: { alias: { "@": app } },
    plugins: [
      { name: "stub-data", resolveId: (id: string) => (id === "@/lib/data" ? stub : null) },
      // CSS modules need a class map, not an empty module.
      { name: "css-modules", load: (id: string) => (id.endsWith(".css") ? { code: "export default {}", moduleType: "js" } : null) },
    ],
    transform: { jsx: "react-jsx", define: { "process.env.NODE_ENV": '"production"' } },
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

async function openAs(page: Page, baseURL: string, seat: "host" | "riley") {
  const origin = new URL(baseURL).origin;
  await page.route("**/*", (route) => {
    switch (route.request().url()) {
      case origin + "/__back-fixture":
        return route.fulfill({ contentType: "text/html", body: `<!doctype html><html lang="en"><meta charset="utf-8"><div id="fixture"></div><script>window.process={env:{},browser:true}</script><script src="/__back-fixture.js"></script></html>` });
      case origin + "/__back-fixture.js":
        return route.fulfill({ contentType: "text/javascript", body: script });
      default:
        return route.abort();
    }
  });
  page.on("pageerror", (error) => console.log("pageerror", error.message));
  await page.goto(`/__back-fixture#${seat}`);
}

const warning = "These counts are from before you went back. Check each one.";

test("waits for a count being saved, and stays if the save fails", async ({ page, baseURL }) => {
  await openAs(page, baseURL!, "host");
  const back = page.getByRole("button", { name: "Back to game" });
  const calls = () => page.evaluate(() => window.calls);

  await page.getByLabel("Cash-out amount for Sam").fill("15");
  await back.click();
  await expect.poll(calls).toEqual(["save 15"]);
  await page.evaluate(() => window.finishSave(false));
  await expect(page.getByRole("button", { name: "Retry cash-out save for Sam" })).toBeVisible();
  await expect(back).toBeEnabled();
  expect(await calls()).toEqual(["save 15"]);

  await page.getByRole("button", { name: "Retry cash-out save for Sam" }).click();
  await back.click();
  await expect.poll(calls).toEqual(["save 15", "save 15"]);
  await page.evaluate(() => window.finishSave(true));
  await expect.poll(calls).toEqual(["save 15", "save 15", "resume"]);
});

test("asks the host to check a restored count", async ({ page, baseURL }) => {
  await openAs(page, baseURL!, "host");
  await expect(page.getByText(warning)).toBeVisible();
  await expect(page.getByText("Check this count")).toBeVisible();
  await page.getByRole("button", { name: "Confirm cash-out for Riley" }).click();
  await expect.poll(() => page.evaluate(() => window.calls)).toEqual(["save 20"]);
});

test("offers a player no way back", async ({ page, baseURL }) => {
  await openAs(page, baseURL!, "riley");
  await expect(page.getByRole("heading", { name: "Your cash-out" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Back to game" })).toHaveCount(0);
  await expect(page.getByText(warning)).toHaveCount(0);
});
