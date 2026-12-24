import { expect, test } from "@playwright/test";

test.describe("public calculator safety and narrow readability", () => {
  test("does not publish ambiguous payments and recovers after a rename", async ({ page }) => {
    await page.goto("/poker-settlement-calculator");
    await page.getByRole("button", { name: "Clear example" }).click();
    const names = page.locator('input[placeholder^="Player"]');
    await names.nth(0).fill(" Alex ");
    await names.nth(1).fill("alex");
    await page.getByLabel("Money in for  Alex ").fill("40");
    await page.getByLabel("Final stack for  Alex ").fill("0");
    await page.getByLabel("Money in for alex").fill("0");
    await page.getByLabel("Final stack for alex").fill("40");
    await expect(page.getByRole("alert")).toContainText("Choose a different name");
    await expect(page.getByText("Alex", { exact: true }).last()).toBeVisible();
    await names.nth(1).fill("Jordan");
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.getByText("Alex", { exact: true }).last()).toBeVisible();
  });

  test("holds mismatch adjustments when names collide, and has no 320px overflow at 200% root text", async ({ page }) => {
    await page.goto("/poker-settlement-calculator");
    await page.getByRole("button", { name: "Clear example" }).click();
    const names = page.locator('input[placeholder^="Player"]');
    await names.nth(0).fill("Sam");
    await names.nth(1).fill("ＳＡＭ");
    await page.getByLabel("Money in for Sam").fill("40");
    await page.getByLabel("Final stack for Sam").fill("0");
    await page.getByLabel("Money in for ＳＡＭ").fill("0");
    await page.getByLabel("Final stack for ＳＡＭ").fill("30");
    await expect(page.getByRole("alert")).toContainText("Choose a different name");
    await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
    for (const path of ["/", "/feedback", "/poker-settlement-calculator"]) {
      await page.goto(path);
      await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    }
    await expect(page.getByRole("heading", { name: "Poker settlement calculator" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Settlement worksheet" })).toBeVisible();
  });
});
