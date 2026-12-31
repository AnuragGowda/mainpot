import { expect, test, type Page } from "@playwright/test";

/** How far the card's drawing is below the window it peeks from; zero or less means some of it shows. */
const hidden = (page: Page) => page.locator(".hp-ace").evaluate((window) => {
  const drawing = window.querySelector("svg g g");
  return drawing ? drawing.getBoundingClientRect().top - window.getBoundingClientRect().bottom : 1;
});

test("the card waits for the rest of the hero, and the buttons work from the start", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".hp-ace svg path").first()).toBeAttached();
  expect(await hidden(page)).toBeGreaterThanOrEqual(0);
  await expect.poll(() => hidden(page)).toBeLessThan(0);
  const settled = await page.locator(".hp-hero").evaluate((hero) => hero.getAnimations({ subtree: true })
    .filter((animation) => animation.playState === "running" && animation.effect!.getComputedTiming().endTime !== Infinity).length);
  expect(settled).toBe(0);

  await page.goto("/");
  await page.locator(".hp-host").click();
  await expect(page).toHaveURL(/\/create/);
});

/** The idle bounce's running state: "none" when he has no bounce at all. */
const bounce = (page: Page) => page.locator(".hp-ace .ace-bounce").evaluate((group) => {
  const style = getComputedStyle(group);
  return style.animationName === "none" ? "none" : style.animationPlayState;
});

test("he bounces while idle and holds still off screen", async ({ page }) => {
  await page.goto("/");
  await expect.poll(() => bounce(page), { timeout: 15_000 }).toBe("running");
  await page.locator("footer").scrollIntoViewIfNeeded();
  await expect.poll(() => bounce(page)).toBe("paused");
});

test("with reduced motion everything shows at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.locator(".hp-ace svg path").first()).toBeAttached();
  expect(await hidden(page)).toBeLessThan(0);
  expect(await page.locator(".hp-hero").evaluate((hero) => hero.getAnimations({ subtree: true }).length)).toBe(0);
  expect(await bounce(page)).toBe("none");
});
