import { expect, test, type Page } from "@playwright/test";

/** How far the card's drawing is below the window it peeks from; zero or less means some of it shows. */
const hidden = (page: Page) => page.locator(".hp-ace").evaluate((window) => {
  const drawing = window.querySelector("svg g");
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

interface Move { at: number; kind: string; lean: number; lift: number }

/** Notes each thing the hero's card does: a run of redraws with no long pause inside it. */
const watch = (page: Page) => page.addInitScript(() => {
  const moves: (Move & { last: number; eye?: DOMRect })[] = [];
  Object.assign(window, { aceMoves: moves });
  new MutationObserver((records) => {
    const svg = document.querySelector(".hp-ace svg");
    if (!svg || !records.some((record) => svg.contains(record.target))) return;
    const group = svg.querySelector("g")!;
    const eye = group.children[3]?.getAttribute("d") ? (group.children[3] as SVGPathElement).getBBox() : undefined;
    if (!eye) return;
    const [, x, y, r] = (group.getAttribute("transform") ?? "").match(/translate\((\S+) (\S+)\) rotate\((\S+)/)!.map(Number);
    const now = performance.now();
    let move = moves.at(-1);
    // A move may hold its pose for under a second; 2s of quiet ends it.
    if (!move || now - move.last > 2000) moves.push(move = { at: now, last: now, kind: "blink", lean: 0, lift: 0, eye });
    move.last = now;
    move.lean = Math.max(move.lean, Math.abs(r));
    move.lift = Math.max(move.lift, -y, Math.abs(x));
    if (move.lean) move.kind = "lean";
    else if (move.lift) move.kind = "hop";
    else if (Math.abs(eye.x - move.eye!.x) > 6) move.kind = "glance";
  }).observe(document, { subtree: true, childList: true, attributes: true });
});
const moves = (page: Page) => page.evaluate(() => (window as unknown as { aceMoves: Move[] }).aceMoves.map(({ at, kind, lean, lift }) => ({ at, kind, lean, lift })));

test("while idle he is mostly still, with one small move now and then", async ({ page }) => {
  await page.clock.install();
  await watch(page);
  await page.goto("/");
  await expect(page.locator(".hp-ace svg path").first()).toHaveAttribute("d", /M/);
  // Past his arrival, which waits for the hero's own animations in real time.
  await expect.poll(() => page.locator(".hp-hero").evaluate((hero) => hero.getAnimations({ subtree: true })
    .filter((animation) => animation.playState !== "finished").length)).toBe(0);
  await page.clock.runFor(8_000);
  const before = (await moves(page)).length;
  await page.clock.runFor(120_000);
  const seen = (await moves(page)).slice(before);
  expect(seen.length).toBeGreaterThanOrEqual(12);
  expect(seen.length).toBeLessThanOrEqual(30);
  for (const [i, move] of seen.entries()) {
    // In drawing units, of which he is 378 tall.
    expect(move.lean).toBeLessThanOrEqual(1.5);
    expect(move.lift).toBeLessThanOrEqual(8);
    if (!i) continue;
    expect(move.kind).not.toBe(seen[i - 1].kind);
    expect(move.at - seen[i - 1].at).toBeGreaterThanOrEqual(4_000);
    expect(move.at - seen[i - 1].at).toBeLessThanOrEqual(10_000);
  }
  expect(new Set(seen.map((move) => move.kind)).size).toBeGreaterThanOrEqual(3);
  expect(await page.locator(".hp-ace svg").evaluate((svg) => svg.getAnimations({ subtree: true }).length)).toBe(0);

  await page.locator("footer").scrollIntoViewIfNeeded();
  // The browser reports the scroll on its next frame, in real time.
  await page.waitForTimeout(500);
  await page.clock.runFor(2_000);
  const gone = (await moves(page)).length;
  await page.clock.runFor(30_000);
  expect((await moves(page)).length).toBe(gone);
});

test("with reduced motion everything shows at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.locator(".hp-ace svg path").first()).toBeAttached();
  expect(await hidden(page)).toBeLessThan(0);
  expect(await page.locator(".hp-hero").evaluate((hero) => hero.getAnimations({ subtree: true }).length)).toBe(0);
  const still = await page.locator(".hp-ace svg").innerHTML();
  await page.waitForTimeout(9_000);
  expect(await page.locator(".hp-ace svg").innerHTML()).toBe(still);
});
