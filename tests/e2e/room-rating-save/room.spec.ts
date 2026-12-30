import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { rolldown } from "rolldown";

let script: string;

test.beforeAll(async () => {
  const app = process.cwd();
  const bundle = await rolldown({
    input: path.join(app, "tests/e2e/room-rating-save/fixture.tsx"),
    platform: "browser",
    moduleTypes: { ".css": "empty" },
    resolve: { alias: { "@": app } },
    // The component saves through the stub, so the test decides when a save lands.
    plugins: [{
      name: "stub-data",
      resolveId: (id: string) => (id === "@/lib/data" ? path.join(app, "tests/e2e/room-rating-save/data-stub.ts") : null),
    }],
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

async function openFixture(page: Page, baseURL: string) {
  const origin = new URL(baseURL).origin;
  await page.route("**/*", (route) => {
    switch (route.request().url()) {
      case origin + "/__rating-fixture":
        return route.fulfill({ contentType: "text/html", body: `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="fixture"></div><script>window.process={env:{},browser:true}</script><script src="/__rating-fixture.js"></script></html>` });
      case origin + "/__rating-fixture.js":
        return route.fulfill({ contentType: "text/javascript", body: script });
      default:
        return route.abort();
    }
  });
  await page.clock.install();
  await page.goto("/__rating-fixture");
}

test("shows a rating saving, stops waiting on a stalled save and retries with the same id", async ({ page, baseURL }) => {
  await openFixture(page, baseURL!);
  const scores = page.getByRole("group", { name: "Ease of use score" }).getByRole("button");
  const saves = () => page.evaluate(() => window.ratingSaves);
  const thanks = page.getByText("Thanks for the rating.");

  await scores.nth(3).press("Enter");
  await expect(page.getByRole("status").filter({ hasText: "Saving your rating…" })).toBeVisible();
  await expect(scores).toHaveCount(5);
  for (const score of await scores.all()) await expect(score).toBeDisabled();
  await expect(scores.nth(3)).toBeFocused();
  await scores.nth(4).evaluate((button: HTMLButtonElement) => button.click());
  expect(await saves()).toHaveLength(1);

  await page.clock.runFor(15_000);
  await expect(page.getByText("Saving your rating is taking too long. Tap a score to try again.")).toBeVisible();
  await expect(page.getByText("Saving your rating…")).toHaveCount(0);
  await expect(scores.nth(4)).toBeEnabled();
  await expect(thanks).toHaveCount(0);

  await page.reload();
  await scores.nth(4).click();
  const [first] = await page.evaluate(() => [sessionStorage.getItem("ante_game_rating_id_game-1")]);
  expect(await saves()).toEqual([{ score: 5, id: first }]);
  await page.evaluate(() => window.finishRating(false));
  await expect(page.getByText("Couldn't save your rating. Tap a score to try again.")).toBeVisible();
  await scores.nth(4).click();
  await page.evaluate(() => window.finishRating(true));
  await expect(thanks).toBeVisible();
  expect((await saves()).map((save) => save.id)).toEqual([first, first]);
});

test("says nothing about a save that fails after the prompt was dismissed", async ({ page, baseURL }) => {
  await openFixture(page, baseURL!);
  await page.getByRole("button", { name: "4 of 5", exact: true }).click();
  await page.getByRole("button", { name: "Dismiss feedback prompt" }).click();
  await page.evaluate(() => window.finishRating(false));
  await page.waitForTimeout(500);
  // Counted once: a retrying assertion would outlast the toast.
  expect(await page.getByText(/your rating/).count()).toBe(0);
});
