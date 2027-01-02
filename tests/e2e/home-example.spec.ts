import { expect, test, type Page } from "@playwright/test";

const phone = { width: 390, height: 664 };
const firstStep = "Everyone pays Sam to buy in.";
const secondStep = "Rebuys come by text.";
const example = (page: Page) => {
  const card = page.locator(".hp .st");
  return { card, caption: card.locator(".cap"), total: card.locator(".mid"), control: card.locator(".ctl") };
};
const see = (page: Page) => page.getByRole("link", { name: "See an example" });

/** Puts the top `shown` pixels of the example at the bottom of the screen. */
const showTop = (page: Page, shown: number) => example(page).card
  .evaluate((card, pixels) => window.scrollBy(0, card.getBoundingClientRect().top - innerHeight + pixels), shown);
/** Leaves the example's last `hidden` pixels below the screen. */
const showAllBut = (page: Page, hidden: number) => example(page).card
  .evaluate((card, pixels) => window.scrollBy(0, card.getBoundingClientRect().bottom - innerHeight - pixels), hidden);
const showAll = (page: Page) => example(page).card.evaluate((card) => card.scrollIntoView({ block: "center" }));

/** The one icon the control shows. */
const icon = (page: Page) => example(page).control.locator("svg:visible");
/** How many pixels of chip the canvas holds. */
const chips = (page: Page) => page.locator(".hp .st canvas").evaluate((canvas: HTMLCanvasElement) => {
  const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
  let count = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i] > 250 && data[i + 1] > 245 && data[i + 2] > 240 && data[i + 3] === 255) count++;
  return count;
});

for (const viewport of [phone, { width: 1280, height: 720 }]) {
  test(`at ${viewport.width}px the example waits until its table is all on screen`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/");
    const { caption, total, control } = example(page);
    for (const scroll of [() => showTop(page, 90), () => showAllBut(page, 110)]) {
      await scroll();
      await expect(caption).toHaveText(firstStep);
      await page.waitForTimeout(2_000);
      await expect(caption).toHaveText(firstStep);
    }
    // Still, with its chips down, and not claiming to play.
    await expect(total).toContainText("$160");
    expect(await chips(page)).toBeGreaterThan(500);
    await expect(control).toHaveAccessibleName("Play");
    await expect(icon(page)).toHaveClass(/lucide-play/);

    await showAllBut(page, 8);
    await expect(control).toHaveAccessibleName("Pause");
    await expect(caption).toHaveText(secondStep);
  });
}

test("See an example brings the whole card into view and starts it from the first step", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto("/");
  const { card, caption } = example(page);
  await see(page).click();
  await expect(page.getByRole("heading", { name: "An example night" })).toBeFocused();
  await expect(card).toBeInViewport({ ratio: 0.99 });
  await expect(caption).toHaveText(secondStep);

  await page.evaluate(() => window.scrollTo(0, 0));
  await see(page).click();
  await expect(caption).toHaveText(firstStep, { timeout: 1_000 });
  await expect(card).toBeInViewport({ ratio: 0.99 });
});

test("See an example starts it on a phone held sideways", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/");
  await expect(example(page).total).toContainText("$160");
  await see(page).click();
  await expect(example(page).control).toHaveAccessibleName("Pause");
  await expect(example(page).caption).toHaveText(secondStep);
});

test("the example pauses once scrolled away, goes on from where it was, and stays paused if asked", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto("/");
  const { caption, control } = example(page);
  await showAll(page);
  await expect(caption).toHaveText(secondStep);

  await showAllBut(page, 150);
  await expect(control).toHaveAccessibleName("Play");
  await page.waitForTimeout(3_000);
  await expect(caption).toHaveText(secondStep);

  await showAll(page);
  await expect(control).toHaveAccessibleName("Pause");
  await expect(caption).toHaveText("Sam pays out from texts.");

  await control.click();
  await showTop(page, 90);
  await showAll(page);
  await page.waitForTimeout(2_000);
  await expect(caption).toHaveText("Sam pays out from texts.");
  await expect(control).toHaveAccessibleName("Play");
  await expect(icon(page)).toHaveClass(/lucide-play/);
  const size = (await control.boundingBox())!;
  expect(Math.min(size.width, size.height)).toBeGreaterThanOrEqual(44);
});

test("the example pauses as soon as its caption has left the screen", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto("/");
  const { caption, control } = example(page);
  await showAll(page);
  await expect(control).toHaveAccessibleName("Pause");
  await caption.evaluate((words) => window.scrollBy(0, words.getBoundingClientRect().bottom + 4));
  await expect(caption).not.toBeInViewport();
  await expect(control).toHaveAccessibleName("Play");
});

for (const [name, tap] of [["Play", "Play"], ["a tab", "With Mainpot"]]) {
  test(`${name} tapped where the example peeks brings it into view`, async ({ page }) => {
    await page.setViewportSize(phone);
    await page.goto("/");
    // Its first frame: the script is there to hear the tap.
    await expect(example(page).total).toContainText("$160");
    await page.getByRole("button", { name: tap }).click();
    await expect(example(page).card).toBeInViewport({ ratio: 0.99 });
    await expect(example(page).control).toHaveAccessibleName("Pause");
    await expect(icon(page)).toHaveClass(/lucide-pause/);
  });
}

interface Shown { words: string; kind: "caption" | "text"; from: number; to: number; lines: number; over: boolean }

/** Plays the whole example on a stopped clock and notes every caption and text message. */
async function playThrough(page: Page) {
  await page.clock.install();
  await page.goto("/");
  await page.addStyleTag({ content: ".hp .t { transition: none !important }" });
  await showAll(page);
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    const stage = document.querySelector(".hp .st")!;
    const start = performance.now();
    const seen: Shown[] = [];
    let withFrom = 0, end = 0;
    const open = new Map<string, Shown>();
    const read = () => {
      const now = performance.now() - start;
      const visible = [...stage.querySelectorAll(".cap, .say")].filter((element) => !element.classList.contains("off"));
      const boxes = visible.map((element) => element.getBoundingClientRect());
      const names = new Set<string>();
      visible.forEach((element, i) => {
        const kind = element.classList.contains("cap") ? "caption" : "text";
        const key = `${kind}:${element.textContent}`;
        names.add(key);
        const lines = Math.round(element.clientHeight / parseFloat(getComputedStyle(element).lineHeight));
        const over = boxes.some((other, k) => k !== i && boxes[i].left < other.right && other.left < boxes[i].right && boxes[i].top < other.bottom && other.top < boxes[i].bottom);
        const item = open.get(key) ?? { words: element.textContent!, kind, from: now, to: now, lines, over: false };
        item.to = now;
        item.over ||= over;
        if (!open.has(key)) { open.set(key, item); seen.push(item); }
      });
      for (const key of open.keys()) if (!names.has(key)) open.delete(key);
      if (!withFrom && stage.querySelector('.tabs [aria-pressed="true"]')?.textContent === "With Mainpot") withFrom = now;
      if (!end && stage.querySelector(".ctl")!.getAttribute("aria-label") === "Replay") end = now;
      Object.assign(window, { story: { seen, withFrom, end } });
    };
    // From the first step again, now that someone is listening.
    document.querySelector("#example-heading")!.dispatchEvent(new Event("restart", { bubbles: true }));
    // Ten looks a second: measuring on every frame is too slow in WebKit.
    setInterval(read, 100);
    read();
  });
  await page.clock.runFor(24_000);
  return page.evaluate(() => (window as unknown as { story: { seen: Shown[]; withFrom: number; end: number } }).story);
}

for (const viewport of [{ width: 320, height: 568 }, phone]) test.describe(() => {
  // A phone’s 3x canvas makes the replay too slow in WebKit, and nothing here looks at it.
  test.use({ deviceScaleFactor: 1 });
  test(`at ${viewport.width}px both halves are short and every word can be read`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const { seen, withFrom, end } = await playThrough(page);
    expect(withFrom).toBeGreaterThan(0);
    expect(withFrom).toBeLessThanOrEqual(7_500);
    expect(end).toBeGreaterThan(withFrom);
    expect(end).toBeLessThanOrEqual(21_000);
    expect(seen.filter((item) => item.kind === "text").map((item) => item.words)).toEqual(["rebuy, venmoed u", "110, gn!!", "oops, it’s 90"]);
    for (const item of seen) {
      expect(item.over, `${item.words} is covered`).toBe(false);
      if (item.kind === "caption") expect(item.lines, `${item.words} wraps`).toBe(1);
      // At least 1.2s, seen ten times a second.
      expect(item.to - item.from, `${item.words} is too quick`).toBeGreaterThanOrEqual(1_100);
    }
  });
});

test("the result is not drawn over the table as it leaves", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.clock.install();
  await page.goto("/");
  await showAll(page);
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    const end = document.querySelector(".hp .end")!;
    const watch = new MutationObserver(() => {
      if (end.classList.contains("off")) return;
      watch.disconnect();
      Object.assign(window, { atOnce: [...end.querySelectorAll(".how, .pays div, .tr")].map((part) => getComputedStyle(part).opacity) });
    });
    watch.observe(end, { attributes: true });
  });
  await page.clock.runFor(24_000);
  expect(await page.evaluate(() => (window as unknown as { atOnce: string[] }).atOnce)).toEqual(Array(8).fill("0"));
});

test("the last step says how to pay", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(example(page).card.getByText("Venmo, Zelle or cash.")).toBeVisible();
  await expect(example(page).control).toHaveAccessibleName("Replay");
  await expect(icon(page)).toHaveClass(/lucide-rotate-ccw/);
});

/** What moves on the link: its delay, length and count. */
const dips = (page: Page) => see(page).evaluate((link) => link.getAnimations({ subtree: true }).map((animation) => {
  const { delay, duration, iterations } = animation.effect!.getTiming();
  return { delay: delay!, duration: Number(duration), iterations: iterations! };
}));

/** How far down the hero's card has been drawn, each time he is drawn: 0 is standing. */
const noteAce = (page: Page) => page.addInitScript(() => {
  const heights: { at: number; y: number }[] = [];
  Object.assign(window, { aceHeights: heights });
  new MutationObserver(() => {
    const y = document.querySelector(".hp-ace svg > g")?.getAttribute("transform")?.match(/translate\(\S+ (\S+)\)/)?.[1];
    if (y !== undefined && heights.at(-1)?.y !== Number(y)) heights.push({ at: performance.now(), y: Number(y) });
  }).observe(document, { subtree: true, childList: true, attributes: true });
});

for (const viewport of [phone, { width: 1280, height: 720 }]) {
  test(`at ${viewport.width}px Ace pops up from below soon after the page shows, and nothing waits for him`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await noteAce(page);
    await page.goto("/");
    const join = page.getByRole("link", { name: "Join a game" });
    await page.waitForTimeout(1_300);
    const before = await join.boundingBox();
    await page.waitForTimeout(1_200);
    expect(await join.boundingBox()).toEqual(before);
    const heights = await page.evaluate(() => (window as unknown as { aceHeights: { at: number; y: number }[] }).aceHeights);
    const down = heights.findIndex((height) => height.y >= 400);
    expect(down).toBeGreaterThanOrEqual(0);
    const rise = heights.slice(down);
    // A small overshoot, then he stands, within half a second or so of starting.
    expect(Math.min(...rise.map((height) => height.y))).toBeLessThan(-15);
    expect(rise.at(-1)!.y).toBe(0);
    const started = rise.find((height) => height.y < 400)!.at;
    expect(started).toBeLessThan(1_500);
    expect(rise.find((height, i) => i && height.y === 0)!.at - started).toBeLessThan(800);
  });
}

test("See an example's arrow dips twice once Ace has landed, and not again after a scroll or a tap", async ({ page }) => {
  await page.setViewportSize(phone);
  await noteAce(page);
  await page.goto("/");
  expect(await dips(page)).toEqual([]);
  await expect.poll(() => dips(page)).toHaveLength(1);
  expect(await page.locator(".hp-ace svg > g").getAttribute("transform")).toContain("translate(0.0 0.0)");
  const [dip] = await dips(page);
  expect(dip.iterations).toBe(2);
  expect(dip.delay + dip.duration * dip.iterations).toBeLessThan(2_000);
  expect(await see(page).evaluate((link) => link.getAnimations({ subtree: true }).map((animation) =>
    (animation.effect as KeyframeEffect).target?.tagName))).toEqual(["svg"]);
  await page.evaluate(() => window.scrollBy(0, 20));
  await expect.poll(() => dips(page)).toEqual([]);

  await page.evaluate(() => window.scrollTo(0, 0));
  await page.reload();
  await expect.poll(() => dips(page)).toHaveLength(1);
  await page.getByRole("heading", { level: 1 }).click();
  await expect.poll(() => dips(page)).toEqual([]);
});

test.describe(() => {
  test.use({ javaScriptEnabled: false });
  test("without script Ace simply stands there", async ({ page }) => {
    await page.setViewportSize(phone);
    await page.goto("/");
    await expect(page.locator(".hp-ace svg path").first()).toBeVisible();
    const [ace, drawing] = await Promise.all([".hp-ace", ".hp-ace svg path"].map((part) => page.locator(part).first().boundingBox()));
    expect(Math.abs(drawing!.y + drawing!.height - ace!.y - ace!.height)).toBeLessThan(4);
  });
});

test("with reduced motion there is no pulse", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(see(page)).toBeVisible();
  expect(await dips(page)).toEqual([]);
});

for (const [width, height] of [[320, 568], [375, 548], [390, 664], [390, 844], [430, 932]]) {
  test(`at ${width}x${height} the plum stops short of the bottom, and the example fills a screen of its own`, async ({ page }) => {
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
    const [card, host] = [page.locator(".hp .st"), page.locator(".hp-example").getByRole("link", { name: "Host a game" })];
    await expect(card).toBeInViewport({ ratio: 0.99 });
    await expect(host).toBeInViewport({ ratio: 0.99 });
    expect((await host.boundingBox())!.width).toBeCloseTo((await card.boundingBox())!.width, 0);
    expect(await page.evaluate(() => [...document.querySelectorAll("main a, main button, main p, main .st, footer a, footer p")]
      .filter((element) => {
        const { top, bottom, height: tall } = element.getBoundingClientRect();
        return tall && top < innerHeight - 0.5 && bottom > innerHeight + 0.5;
      }).map((element) => element.textContent!.slice(0, 40)))).toEqual([]);
  });
}

for (const viewport of [phone, { width: 1280, height: 720 }]) {
  test(`at ${viewport.width}px nothing follows the example but the footer`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/");
    await expect(page.getByRole("link", { name: "Top" })).toHaveCount(0);
    await expect(page.getByText(/Scan to join|Pay at the end$|Pay how you like/)).toHaveCount(0);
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

test("the strip behind the notch has the colour of the page under it", async ({ page }) => {
  await page.setViewportSize(phone);
  const topPixel = async (path: string) => {
    await page.goto(path);
    await page.addStyleTag({ content: ":root { --safe-area-top: 59px !important; }" });
    return (await page.screenshot({ clip: { x: 0, y: 0, width: 1, height: 1 } })).toString("base64");
  };
  const painted = (color: string) => page.evaluate((fill) => {
    document.body.innerHTML = "";
    document.documentElement.style.background = document.body.style.background = fill;
  }, color).then(async () => (await page.screenshot({ clip: { x: 0, y: 0, width: 1, height: 1 } })).toString("base64"));
  expect(await topPixel("/")).toBe(await painted("#5a2a6b"));
  expect(await topPixel("/join")).toBe(await painted("#fff"));
  // black-translucent draws a white clock over these white pages.
  await expect(page.locator('meta[name="apple-mobile-web-app-status-bar-style"]')).not.toHaveAttribute("content", "black-translucent");
});
