import { expect, test, type Locator, type Page } from "@playwright/test";
import { signInWithFixture } from "./account-fixture";

test.use({ viewport: { width: 390, height: 664 } });

const home = (page: Page) => page.locator("[data-account-home]");
const host = (page: Page) => page.getByRole("link", { name: "Host a game" });
const code = (page: Page) => page.getByRole("textbox", { name: "Room code" });
const openGames = (page: Page) => page.getByRole("region", { name: "Open games" });
const join = (page: Page) => page.getByRole("region", { name: "Join with a code" });

/** How many things on Home are filled with the brand's purple. */
const purple = (page: Page) => home(page).evaluate((root) => [...root.querySelectorAll("*")]
  .filter((element) => getComputedStyle(element).backgroundColor === "rgb(90, 42, 107)").length);

async function fitsOneScreen(page: Page, ...parts: Locator[]) {
  expect((await home(page).boundingBox())!.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  for (const part of parts) await expect(part).toBeInViewport({ ratio: 1 });
}

test("is Host and Join on one screen, with no past games and one purple thing", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!, { games: 13 });
  await page.goto("/");
  await expect(page.getByRole("link", { name: "You", exact: true })).toHaveAttribute("href", "/dashboard");
  await fitsOneScreen(page, host(page), code(page));
  await page.waitForTimeout(1_000);
  await expect(page.getByText(/Friday game|Last games|Hi,|Hi there/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Join", exact: true })).toHaveCount(0);
  // Host takes the room that is left; Join is only as tall as what is in it.
  const [big, small] = [(await host(page).boundingBox())!, (await join(page).boundingBox())!];
  expect(small.height).toBeLessThan(150);
  expect(big.height).toBeGreaterThan(400);
  expect(small.y).toBeCloseTo(big.y + big.height + 12, 0);
  expect(await purple(page)).toBe(1);
  await host(page).click();
  await expect(page).toHaveURL(`${baseURL}/create`);
});

test("puts an open game first, as the one purple thing, still on one screen", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!, { games: 3, open: "Friday game" });
  await page.goto("/");
  await expect(openGames(page)).toBeVisible();
  await fitsOneScreen(page, openGames(page), host(page), code(page));
  expect((await openGames(page).boundingBox())!.y).toBeLessThan((await host(page).boundingBox())!.y);
  expect(await purple(page)).toBe(1);
});

test("lists two open games in one card above Host", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!, { open: "Friday game", openCount: 2 });
  await page.goto("/");
  await expect(openGames(page)).toHaveCount(1);
  await expect(openGames(page).getByRole("button")).toHaveCount(2);
  await expect(page.getByRole("link", { name: /another/i })).toHaveCount(0);
  expect(await purple(page)).toBe(1);
  await openGames(page).getByRole("button").first().click();
  await expect(page).toHaveURL(`${baseURL}/game/OPN234`);
});

test("scrolls three open games inside their box", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!, { open: "Friday game", openCount: 3 });
  await page.goto("/");
  await expect(openGames(page).getByRole("button")).toHaveCount(3);
  expect(await openGames(page).evaluate((box) => box.scrollHeight - box.clientHeight)).toBeGreaterThan(0);
  await fitsOneScreen(page, openGames(page), host(page), code(page));
});

test("opens the game at the sixth character", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!);
  await page.goto("/");
  await expect(code(page)).toBeVisible();
  await code(page).pressSequentially("k7q0o1i");
  await expect(code(page)).toHaveValue("K7Q");
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(`${baseURL}/`);
  await expect(home(page).getByRole("alert")).toHaveCount(0);
  await code(page).press("Enter");
  await expect(home(page).getByRole("alert")).toHaveText("Enter the six-character code.");
  await code(page).pressSequentially("m2p");
  await expect(page).toHaveURL(`${baseURL}/game/K7QM2P`);
});

test("opens a pasted game link, and a seat link with its claim", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!);
  const paste = async (text: string) => {
    await page.goto("/");
    await code(page).focus();
    await code(page).evaluate((input, text) => {
      const data = new DataTransfer();
      data.setData("text", text);
      input.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    }, text);
  };
  await paste(`${baseURL}/game/ABC234`);
  await expect(page).toHaveURL(`${baseURL}/game/ABC234`);
  const seat = `${baseURL}/game/ABC234#seat=${"A".repeat(43)}`;
  await paste(seat);
  await expect(page).toHaveURL(seat);
  await paste(`Join Friday on Mainpot. Room code: ABC234 ${baseURL}/game/ABC234`);
  await expect(page).toHaveURL(`${baseURL}/game/ABC234`);
  await paste(`Your seat at Friday: ${seat}`);
  await expect(page).toHaveURL(seat);
  await paste("https://example.invalid/nothing");
  await expect(home(page).getByRole("alert")).toContainText("That link has no room code.");
});

test("keeps the code boxes above the keyboard", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!);
  await page.goto("/");
  await code(page).focus();
  await page.setViewportSize({ width: 390, height: 364 });
  await expect(code(page)).toBeInViewport({ ratio: 1 });
});

test("cuts Ace off above his legs, in both panels and at every size", async ({ page, context, baseURL }) => {
  // How far down his drawing the panel's edge falls, of 378. The legs start about 285, and a hop lifts him 8.
  const cut = () => page.locator("[data-account-home]").evaluate((root) => {
    const ace = root.querySelector(".ace")!.getBoundingClientRect();
    const panel = root.querySelector('a[href="/create"]')!.getBoundingClientRect();
    return (panel.bottom - ace.top) / ace.height * 378;
  });
  for (const open of [undefined, "Friday game"]) {
    await context.unrouteAll();
    await signInWithFixture(context, baseURL!, { open });
    for (const [width, height] of [[390, 664], [390, 844], [320, 568], [1280, 800]]) {
      await page.setViewportSize({ width, height });
      await page.goto("/");
      if (open) await expect(openGames(page)).toBeVisible();
      await expect(page.locator("[data-account-home] .ace")).toBeVisible();
      await expect.poll(cut).toBeGreaterThan(200);
      expect(await cut()).toBeLessThanOrEqual(262);
    }
  }
});

test("keeps Start on one line at 320 wide", async ({ page, context, baseURL }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await signInWithFixture(context, baseURL!);
  await page.goto("/");
  const start = page.getByText("Start", { exact: true });
  await expect(start).toBeVisible();
  // One line of text is one box; a broken word is two.
  expect(await start.evaluate((button) => {
    const text = document.createRange();
    text.selectNodeContents(button);
    return text.getClientRects().length;
  })).toBe(1);
});

test("gives Ace the room beside Start without touching it, bigger on a tall phone", async ({ page, context, baseURL }) => {
  const boxes = () => page.locator("[data-account-home]").evaluate((root) => {
    const ace = root.querySelector(".ace")!.getBoundingClientRect();
    const start = [...root.querySelectorAll('span[aria-hidden="true"]')].find((span) => span.textContent === "Start")!.getBoundingClientRect();
    return { width: ace.width, gap: ace.left - start.right };
  });
  for (const [open, sizes] of [[undefined, [[390, 664, 200], [390, 844, 230], [320, 568], [430, 932, 230]]], ["Friday game", [[390, 664, 175], [320, 568], [430, 932]]]] as const) {
    await context.unrouteAll();
    await signInWithFixture(context, baseURL!, { open });
    for (const [width, height, wide] of sizes) {
      await page.setViewportSize({ width, height });
      await page.goto("/");
      if (open) await expect(openGames(page)).toBeVisible();
      await expect(page.locator("[data-account-home] .ace")).toBeVisible();
      await expect.poll(async () => (await boxes()).width).toBeGreaterThan(100);
      const { width: drawn, gap } = await boxes();
      expect(gap).toBeGreaterThanOrEqual(8);
      if (wide) expect(Math.abs(drawn - wide)).toBeLessThanOrEqual(6);
    }
  }
});
