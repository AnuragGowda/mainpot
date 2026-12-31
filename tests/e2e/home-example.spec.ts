import { expect, test, type Page } from "@playwright/test";

const phone = { width: 390, height: 664 };
const firstStep = "Everyone pays Sam to buy in.";
const example = (page: Page) => {
  const card = page.locator(".hp .st");
  return { card, caption: card.locator(".cap"), total: card.locator(".mid"), clock: card.locator(".clk") };
};
const see = (page: Page) => page.getByRole("link", { name: "See an example" });

/** Puts the top `shown` pixels of the example at the bottom of the screen, or leaves it where it starts. */
const showTop = (page: Page, shown: number) => example(page).card
  .evaluate((card, pixels) => window.scrollBy(0, card.getBoundingClientRect().top - innerHeight + pixels), shown);
const showAll = (page: Page) => example(page).card.evaluate((card) => card.scrollIntoView({ block: "center" }));

for (const viewport of [phone, { width: 1280, height: 600 }]) {
  test(`at ${viewport.width}px the example holds its first picture while only its top is on screen`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/");
    await showTop(page, 90);
    const { caption, total, clock } = example(page);
    await expect(caption).toHaveText(firstStep);
    await page.waitForTimeout(3_000);
    await expect(caption).toHaveText(firstStep);
    await expect(clock).toHaveText("8:10 PM");
    await expect(total).toHaveClass(/\boff\b/);
  });
}

test("See an example brings the whole card into view and starts it from the first step", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto("/");
  const { card, caption, total } = example(page);
  await see(page).click();
  await expect(page.getByRole("heading", { name: "An example night" })).toBeFocused();
  await expect(card).toBeInViewport({ ratio: 0.99 });
  await expect(total).toContainText("$160");
  await expect(caption).toHaveText("The night gets busy.");

  await page.evaluate(() => window.scrollTo(0, 0));
  await see(page).click();
  await expect(caption).toHaveText(firstStep, { timeout: 1_000 });
  await expect(card).toBeInViewport({ ratio: 0.99 });
});

test("the example pauses out of view, goes on from where it was, and stays paused if asked", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto("/");
  const { caption, clock } = example(page);
  await showAll(page);
  await expect(clock).not.toHaveText("8:10 PM");

  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(500);
  const left = (await clock.textContent())!;
  await page.waitForTimeout(1_500);
  await expect(clock).toHaveText(left);

  await showAll(page);
  await expect(clock).not.toHaveText(left);
  await expect(caption).not.toHaveText(firstStep);

  await page.getByRole("button", { name: "Pause" }).click();
  const held = (await clock.textContent())!;
  await page.evaluate(() => window.scrollTo(0, 0));
  await showAll(page);
  await page.waitForTimeout(1_000);
  await expect(clock).toHaveText(held);
  await expect(page.getByRole("button", { name: "Play" })).toBeVisible();
});

test("a tab tapped where the example peeks brings it into view", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto("/");
  await page.getByRole("button", { name: "With Mainpot" }).click();
  await expect(example(page).card).toBeInViewport({ ratio: 0.99 });
  await expect(example(page).caption).toHaveText("Everyone scans Sam’s code.");
});

/** The pulse on the link: its delay, length and count. */
const pulses = (page: Page) => see(page).evaluate((link) => link.getAnimations({ subtree: true }).map((animation) => {
  const { delay, duration, iterations } = animation.effect!.getTiming();
  return { delay: delay!, duration: Number(duration), iterations: iterations! };
}));

test("See an example pulses three times, and not again after a scroll or a tap", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto("/");
  const [pulse, ...more] = await pulses(page);
  expect(more).toEqual([]);
  expect(pulse.delay).toBe(1_500);
  expect(pulse.iterations).toBe(3);
  expect(pulse.delay + pulse.duration * pulse.iterations).toBeLessThan(5_000);
  await page.evaluate(() => window.scrollBy(0, 20));
  await expect.poll(() => pulses(page)).toEqual([]);

  await page.evaluate(() => window.scrollTo(0, 0));
  await page.reload();
  await expect.poll(() => pulses(page)).toHaveLength(1);
  await page.getByRole("heading", { level: 1 }).click();
  await expect.poll(() => pulses(page)).toEqual([]);
});

test("on a phone Ace is standing there from the start, not once the pulse is over", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto("/");
  await expect(page.locator(".hp-ace svg > g")).toHaveAttribute("transform", /^translate\(0\.0 0\.0\)/, { timeout: 3_000 });
});

test("with reduced motion there is no pulse",async ({ page }) => {
  await page.setViewportSize(phone);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(see(page)).toBeVisible();
  expect(await pulses(page)).toEqual([]);
});

for (const [width, height] of [[320, 568], [375, 548], [390, 664], [390, 844], [430, 932]]) {
  test(`at ${width}x${height} the plum stops short of the bottom, over the top of the example`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const box = async (selector: string) => (await page.locator(selector).boundingBox())!;
    const [hero, join, link, ace, tabs] = await Promise.all(
      [".hp-hero", ".hp-join", ".hp-see", ".hp-ace", ".hp .tabs"].map(box));
    const left = height - hero.y - hero.height;
    expect(left).toBeGreaterThanOrEqual(56);
    expect(left).toBeLessThanOrEqual(72);
    expect(tabs.y + tabs.height).toBeLessThanOrEqual(height);
    // Ace stands on the plum's edge at the right, under the buttons.
    expect(ace.y).toBeGreaterThanOrEqual(join.y + join.height);
    expect(Math.abs(ace.y + ace.height - hero.y - hero.height)).toBeLessThan(1);
    expect(ace.x).toBeGreaterThan(width / 2);
    expect(ace.height).toBeLessThanOrEqual(80);
    expect(link.x + link.width).toBeLessThanOrEqual(ace.x);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

    await see(page).click();
    await expect(page.locator(".hp .st")).toBeInViewport({ ratio: 0.99 });
    await expect(page.locator(".hp-back a").first()).toBeInViewport({ ratio: 0.99 });
  });
}

test("on a computer the hero buttons stand clear of the striped edge", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  // Without it the buttons are still on their way in.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(see(page)).toBeHidden();
  expect(await page.locator(".hp-hero").evaluate((hero) => hero.getBoundingClientRect().bottom
    - parseFloat(getComputedStyle(hero, "::after").height)
    - hero.querySelector(".hp-actions a")!.getBoundingClientRect().bottom)).toBeGreaterThanOrEqual(32);
});
