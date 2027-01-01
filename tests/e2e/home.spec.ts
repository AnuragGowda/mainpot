import { expect, test, type Locator, type Page } from "@playwright/test";
import { signInWithFixture } from "./account-fixture";

test.use({ viewport: { width: 390, height: 664 } });

const home = (page: Page) => page.locator("[data-account-home]");
const host = (page: Page) => page.getByRole("region", { name: "Host a game" });
const start = (page: Page) => page.getByRole("button", { name: "Start", exact: true });
const you = (page: Page) => page.getByRole("link", { name: "You", exact: true });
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
  await expect(you(page)).toHaveAttribute("href", "/dashboard");
  await expect(you(page).locator("svg")).toBeVisible();
  await expect(you(page)).toHaveText("");
  const target = (await you(page).boundingBox())!;
  expect(Math.min(target.width, target.height)).toBeGreaterThanOrEqual(44);
  await fitsOneScreen(page, host(page), code(page));
  await page.waitForTimeout(1_000);
  await expect(page.getByText(/Friday game|Last games|Hi,|Hi there/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Join", exact: true })).toHaveCount(0);
  // Host takes the room that is left; Join is only as tall as what is in it.
  const [big, small] = [(await host(page).boundingBox())!, (await join(page).boundingBox())!];
  expect(small.height).toBeLessThan(150);
  expect(big.height).toBeGreaterThan(380);
  expect(small.y).toBeCloseTo(big.y + big.height + 12, 0);
  expect(await purple(page)).toBe(1);
});

test("Start makes one game at the chosen buy-in under the account's name, and goes there", async ({ page, context, baseURL }) => {
  const { writes } = await signInWithFixture(context, baseURL!);
  await page.goto("/");
  await expect(page.getByRole("button", { name: "$20" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "$50" }).click();
  await start(page).dblclick();
  await expect(page).toHaveURL(`${baseURL}/game/NEW234`);
  const made = writes.filter((write) => write.path === "rpc/create_game_idempotent");
  expect(made).toHaveLength(1);
  expect(made[0].body).toMatchObject({ input_buy_in: 50, input_host_name: "Maya", input_game_name: expect.stringMatching(/day Night$/) });
});

test("takes another amount as /create does", async ({ page, context, baseURL }) => {
  const { writes } = await signInWithFixture(context, baseURL!);
  await page.goto("/");
  await page.getByRole("button", { name: "Other" }).click();
  await start(page).click();
  await expect(host(page).getByRole("alert")).toHaveText("Enter the buy-in.");
  const amount = page.getByRole("textbox", { name: "Buy-in amount" });
  await amount.pressSequentially("35");
  await amount.press("Enter");
  await expect(page).toHaveURL(`${baseURL}/game/NEW234`);
  expect(writes.find((write) => write.path === "rpc/create_game_idempotent")!.body).toMatchObject({ input_buy_in: 35 });
});

test("sends an account with no name yet to /create with the buy-in filled in", async ({ page, context, baseURL }) => {
  const { writes } = await signInWithFixture(context, baseURL!, { name: " " });
  await page.goto("/");
  await expect(you(page).locator("svg")).toBeVisible();
  await page.getByRole("button", { name: "$10" }).click();
  await start(page).click();
  await expect(page).toHaveURL(`${baseURL}/create?buyin=10`);
  await expect(page.getByRole("button", { name: "$10" })).toHaveAttribute("aria-pressed", "true");
  expect(writes.filter((write) => write.path.startsWith("rpc/create_game"))).toHaveLength(0);
});

test("keeps the title and Ace apart at every width, open game or not", async ({ page, context, baseURL }) => {
  // The shortest distance between the words of the panel's top and Ace's card.
  const apart = () => page.locator("[data-account-home]").evaluate((root) => {
    const card = root.querySelector(".ace path")!.getBoundingClientRect();
    const lines = [...root.querySelectorAll("#home-host, #home-host ~ p")].flatMap((words) => {
      const range = document.createRange();
      range.selectNodeContents(words);
      // Without the lines a long name is cut before.
      const shown = words.getBoundingClientRect();
      return [...range.getClientRects()].filter((line) => line.top < shown.bottom - 1);
    });
    return Math.min(...lines.map((line) => Math.hypot(Math.max(0, card.left - line.right, line.left - card.right), Math.max(0, card.top - line.bottom, line.top - card.bottom))));
  });
  for (const open of [undefined, "Friday game", "The Extraordinarily Long Thursday Night Home Game"]) {
    await context.unrouteAll();
    await signInWithFixture(context, baseURL!, { open });
    for (const [width, height] of [[320, 568], [375, 548], [390, 664], [390, 844], [430, 932], [1280, 800]]) {
      await page.setViewportSize({ width, height });
      await page.goto("/");
      if (open) await expect(page.getByRole("button", { name: "Open", exact: true })).toBeVisible();
      else await expect(start(page)).toBeVisible();
      await expect.poll(async () => (await page.locator("[data-account-home] .ace path").first().boundingBox())?.width ?? 0).toBeGreaterThan(40);
      expect(await apart(), `${open} at ${width}x${height}`).toBeGreaterThanOrEqual(16);
      if (width > 320) await fitsOneScreen(page, code(page), page.locator("#home-host"));
    }
  }
});

test("shows the game this account hosts in the panel, with no card for it", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!, { games: 3, open: "Friday game" });
  await page.goto("/");
  const own = page.getByRole("region", { name: "Friday game" });
  await expect(own).toContainText("Still open");
  await expect(openGames(page)).toHaveCount(0);
  await expect(start(page)).toHaveCount(0);
  expect(await purple(page)).toBe(1);
  await own.getByRole("button", { name: "Open", exact: true }).click();
  await expect(page).toHaveURL(`${baseURL}/game/OPN234`);
});

test("keeps the Host panel under a game this account only joined", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!, { open: "Friday game", joined: true });
  await page.goto("/");
  await expect(openGames(page).getByRole("button")).toHaveCount(1);
  await expect(start(page)).toBeVisible();
  await fitsOneScreen(page, openGames(page), start(page), code(page));
  expect((await openGames(page).boundingBox())!.y).toBeLessThan((await host(page).boundingBox())!.y);
});

test("puts older hosted games in one card above the newest", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!, { open: "Friday game", openCount: 4 });
  await page.goto("/");
  await expect(openGames(page).getByRole("button")).toHaveCount(3);
  expect(await openGames(page).evaluate((box) => box.scrollHeight - box.clientHeight)).toBeGreaterThan(0);
  expect(await purple(page)).toBe(1);
  await openGames(page).getByRole("button").first().click();
  await expect(page).toHaveURL(`${baseURL}/game/OPN345`);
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
  // How far down his drawing the lower part's edge falls, of 378. The legs start about 285.
  const cut = () => page.locator("[data-account-home]").evaluate((root) => {
    const ace = root.querySelector(".ace")!.getBoundingClientRect();
    const lower = root.querySelector('section[aria-labelledby="home-host"] > div:last-child')!.getBoundingClientRect();
    return (lower.top - ace.top) / ace.height * 378;
  });
  for (const open of [undefined, "Friday game"]) {
    await context.unrouteAll();
    await signInWithFixture(context, baseURL!, { open });
    for (const [width, height] of [[390, 664], [390, 844], [320, 568], [1280, 800]]) {
      await page.setViewportSize({ width, height });
      await page.goto("/");
      // Not the panel that waits, which the open game replaces.
      if (open) await expect(page.getByRole("button", { name: "Open", exact: true })).toBeVisible();
      await expect(page.locator("[data-account-home] .ace path").first()).toBeAttached();
      await expect.poll(cut).toBeGreaterThan(200);
      expect(await cut()).toBeLessThanOrEqual(262);
    }
  }
});

test("keeps the buy-ins and Start on one line at 320 wide", async ({ page, context, baseURL }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await signInWithFixture(context, baseURL!);
  await page.goto("/");
  const tops = await page.locator('section[aria-labelledby="home-host"] fieldset button').evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().top));
  expect(new Set(tops).size).toBe(1);
  expect((await start(page).boundingBox())!.height).toBe(54);
});

test.describe("the home screen line", () => {
  test.use({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)" });
  const line = (page: Page) => page.getByRole("button", { name: "Add Mainpot to your home screen" });

  test("shows signed in, opens the three steps, and is gone for good after Not now", async ({ page, context, baseURL }) => {
    await signInWithFixture(context, baseURL!);
    await page.goto("/");
    await fitsOneScreen(page, code(page), line(page));
    await line(page).click();
    const sheet = page.getByRole("dialog", { name: "Add to your home screen" });
    await expect(sheet.getByRole("listitem")).toHaveText(["Tap Share", "Choose Add to Home Screen", "Tap Add"]);
    await sheet.getByRole("button", { name: "Close" }).click();
    const not = page.getByRole("button", { name: "Not now" });
    expect((await not.boundingBox())!.width).toBeGreaterThanOrEqual(44);
    await not.click();
    await expect(line(page)).toHaveCount(0);
    await page.reload();
    await expect(code(page)).toBeVisible();
    await page.waitForTimeout(1_000);
    await expect(line(page)).toHaveCount(0);
  });

  test("is left out on a short screen", async ({ page, context, baseURL }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await signInWithFixture(context, baseURL!);
    await page.goto("/");
    await fitsOneScreen(page, code(page));
    await expect(line(page)).toBeHidden();
  });

  for (const [name, open, installed, signedIn] of [
    ["a guest", undefined, false, false],
    ["someone with a game open", "Friday game", false, true],
    ["the installed app", undefined, true, true],
  ] as const) {
    test(`never shows to ${name}`, async ({ page, context, baseURL }) => {
      if (installed) await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
      if (signedIn) await signInWithFixture(context, baseURL!, { open });
      await page.goto("/");
      if (open) await expect(page.getByRole("button", { name: "Open", exact: true })).toBeVisible();
      await page.waitForTimeout(2_000);
      await expect(line(page)).toHaveCount(0);
    });
  }
});

test("opens the browser's own install prompt from the home screen line", async ({ page, context, baseURL }) => {
  await page.addInitScript(() => {
    window.__mainpotInstallPrompt = Object.assign(new Event("beforeinstallprompt"), {
      prompt: async () => window.sessionStorage.setItem("asked", "yes"),
      userChoice: Promise.resolve({ outcome: "accepted" as const, platform: "web" }),
    });
  });
  await signInWithFixture(context, baseURL!);
  await page.goto("/");
  const line = page.getByRole("button", { name: "Add Mainpot to your home screen" });
  await line.click();
  await expect(line).toHaveCount(0);
  expect(await page.evaluate(() => sessionStorage.getItem("asked"))).toBe("yes");
});
