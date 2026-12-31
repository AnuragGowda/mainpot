import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { signInWithFixture } from "./account-fixture";

test.use({ serviceWorkers: "block" });

const friends = [{ name: "Aleksandra Wiśniewska-Kowalczyk", net: 900, games: 12 }, { name: "Riley", net: -40, games: 3 }];
const fitsWidth = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);

/** Records whether the landing headline or a stand-in title is ever on screen. */
async function watchForStandIns(context: BrowserContext) {
  await context.addInitScript(() => {
    const seen: string[] = [];
    Object.assign(window, { standIns: seen });
    new MutationObserver(() => {
      for (const heading of document.querySelectorAll("h1")) {
        const text = heading.textContent?.replace(/\s+/g, " ").trim() ?? "";
        if (text === "You" || text.startsWith("Enjoy poker night")) seen.push(text);
      }
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
}
const standIns = (page: Page) => page.evaluate(() => (window as unknown as { standIns: string[] }).standIns);
const slow = (context: BrowserContext) => context.route("http://127.0.0.1:3198/**", async (route) => {
  await new Promise((resolve) => setTimeout(resolve, 700));
  await route.fallback();
});

test("shows one card, four friends and the finished games for a long history", async ({ page, context, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 660 });
  const many = [...friends, { name: "Sam", net: 800, games: 2 }, { name: "Jo", net: 700, games: 2 }, { name: "Kim", net: 600, games: 2 }];
  await signInWithFixture(context, baseURL!, { games: 40, friends: many, name: "Maximiliana Vanderbilt-Oyelaran" });
  await page.goto("/dashboard");

  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Maximiliana Vanderbilt-Oyelaran");
  const card = page.getByRole("region", { name: "Your results" }).getByRole("link");
  // One $145 night, 26 of $10 and 13 lost $20 ones, $40 in each time.
  await expect(card).toContainText("Your total+$14540 games, 9% return on $1,600 in");
  await expect(page.getByRole("region", { name: "Your results" }).locator(".ace")).toHaveCount(0);
  // About five games show, and the list scrolls by itself to the very first one.
  const past = page.getByRole("region", { name: "Past games" });
  await expect(past.getByRole("link").first()).toHaveAttribute("href", "/game/ABC234");
  const last = past.getByRole("link", { name: /Friday game 1(?!\d)/ });
  await expect(last).toHaveCount(0);
  const box = (await past.getByRole("list").boundingBox())!.height;
  const row = (await past.getByRole("listitem").first().boundingBox())!.height;
  // What the screen has left on a short phone: two rows and part of the next, even under a two-line name.
  expect(box / row).toBeGreaterThan(2.5);
  expect(box / row).toBeLessThan(3.7);
  // The long name is as tall as the next.
  const height = async (i: number) => (await past.getByRole("listitem").nth(i).boundingBox())!.height;
  expect(await height(1)).toBe(await height(2));
  // The foot fades while there is more below, and not at the end.
  await expect(past.getByRole("list")).toHaveCSS("mask-image", /gradient/);
  await expect(async () => {
    await past.getByRole("list").evaluate((list) => { list.scrollTop = list.scrollHeight; });
    await expect(last).toBeInViewport({ timeout: 100 });
  }).toPass();
  await expect(past.getByRole("list")).toHaveCSS("mask-image", "none");
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await fitsWidth(page);

  const section = page.getByRole("region", { name: "Friends" });
  await expect(section.getByRole("link", { name: "You’re 5th of 6" })).toHaveAttribute("href", "/dashboard/stats");
  await expect(section.getByRole("list", { name: "Leaderboard" })).toHaveCount(0);
  // Ace stands on the line under the heading.
  const ace = (await section.locator(".ace").boundingBox())!;
  const line = (await section.getByRole("heading", { name: "Friends" }).locator("..").boundingBox())!;
  expect(ace.y + ace.height).toBeCloseTo(line.y + line.height - 1, 0);
  expect(ace.width).toBeGreaterThan(64);

  await card.click();
  await expect(page).toHaveURL(/\/dashboard\/stats$/);
  await expect(page.getByRole("slider", { name: /^Total profit over 40 games .* now \+\$145/ })).toBeVisible();
  await expect(page.locator("dl > div")).toHaveText(["Games40", "Winning nights27 of 40", /^Best night, Mar 6(, 2026)?\+\$145$/, /^Worst night, \w{3} \d+(, \d{4})?−\$20$/, "Average night+$3.63", "Time played160 hours"]);
  await expect(page.getByRole("list", { name: "Leaderboard" }).getByRole("listitem")).toHaveText([/^1Aleksandra/, /^2Sam/, /^3Jo/, /^4Kim/, /^5Maximiliana.*\(you\)\+\$145$/, /^6Riley/]);
});

test("counts and lists only games someone else was in", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!, { games: 3, solo: 1 });
  await page.goto("/dashboard");
  await expect(page.getByRole("region", { name: "Your results" }).getByRole("link")).toContainText("2 games");
  // Two rows fit, so nothing fades.
  await expect(page.getByRole("region", { name: "Past games" }).getByRole("list")).toHaveCSS("mask-image", "none");
  await expect(page.getByRole("region", { name: "Past games" }).getByRole("link")).toHaveText([/Long Thursday/, /^Friday game 1/]);
});

test("reaches the last game by keyboard, and scrolls the whole page with large text", async ({ page, context, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 660 });
  await signInWithFixture(context, baseURL!, { games: 25 });
  await page.goto("/dashboard");
  const links = page.getByRole("region", { name: "Past games" }).getByRole("link");
  await links.first().focus();
  for (let i = 1; i < 25; i++) {
    await page.keyboard.press("Tab");
    await expect(links.nth(i)).toBeFocused();
  }
  await expect(page.getByRole("link", { name: /Friday game 1(?!\d)/ })).toBeFocused();

  // The browser's own text size, which the height rule follows.
  await (await context.newCDPSession(page)).send("Page.setFontSizes", { fontSizes: { standard: 32 } });
  await expect(page.getByRole("region", { name: "Past games" }).getByRole("list")).toHaveCSS("overflow-y", "visible");
  await fitsWidth(page);
});

test("leaves a game still being paid to Home", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!, { games: 2, recent: true, owes: true });
  await page.goto("/dashboard");
  const past = page.getByRole("region", { name: "Past games" }).getByRole("listitem");
  await expect(past).toHaveCount(1);
  await page.getByRole("link", { name: "Home", exact: true }).click();
  await expect(page.getByRole("region", { name: "Open games" })).toContainText("Owed game");
});

test("moving between Home and You shows no stand-in while the account is slow", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!, { games: 3 });
  await watchForStandIns(context);
  await slow(context);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Last games" })).toBeVisible();
  await page.getByRole("link", { name: "You", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Maya");
  await page.getByRole("link", { name: "Home", exact: true }).click();
  // What was loaded is there at once, before the slow refresh answers.
  await expect(page.getByRole("heading", { name: "Last games" })).toBeVisible({ timeout: 500 });
  await page.getByRole("link", { name: "You", exact: true }).click();
  await expect(page.getByRole("region", { name: "Past games" })).toBeVisible({ timeout: 500 });
  await page.reload();
  await page.getByRole("link", { name: "Home", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Last games" })).toBeVisible();
  expect(await standIns(page)).toEqual([]);
});

test("keeps what home showed when a refresh fails", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!, { games: 3 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Hi, Maya" })).toBeVisible();
  await page.getByRole("link", { name: "You", exact: true }).click();
  await expect(page.getByRole("region", { name: "Past games" })).toBeVisible();
  let failed = 0;
  await context.route(/game_participants|get_my_profile/, (route) => {
    failed += 1;
    return route.fulfill({ status: 400, headers: { "access-control-allow-origin": "*" }, json: { message: "down" } });
  });
  await page.getByRole("link", { name: "Home", exact: true }).click();
  await expect.poll(() => failed).toBeGreaterThanOrEqual(2);
  // Time for the failed reads to reach the page.
  await page.waitForTimeout(1500);
  await expect(page.getByRole("heading", { name: "Hi, Maya" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Last games" })).toBeVisible();

  // The check of who is signed in can fail too.
  await page.getByRole("link", { name: "You", exact: true }).click();
  await expect(page.getByRole("region", { name: "Past games" })).toBeVisible();
  let refused = 0;
  await context.route("**/auth/v1/user", (route) => {
    refused += 1;
    return route.fulfill({ status: 400, headers: { "access-control-allow-origin": "*" }, json: { message: "down" } });
  });
  await page.getByRole("link", { name: "Home", exact: true }).click();
  await expect.poll(() => refused).toBeGreaterThanOrEqual(1);
  await page.waitForTimeout(1500);
  await expect(page.getByRole("heading", { name: "Hi, Maya" })).toBeVisible();
});

test("tries for your link again when the sheet is opened again", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!);
  let down = true;
  await context.route("**/rpc/get_my_profile", (route) => (down ? route.abort() : route.fallback()));
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Add friends" }).click();
  const sheet = page.getByRole("dialog", { name: "Add friends" });
  await expect(sheet.getByText("Your link could not load. Close this and try again.")).toBeVisible();
  await sheet.getByRole("button", { name: "Close" }).click();
  down = false;
  await page.getByRole("button", { name: "Add friends" }).click();
  await expect(sheet.getByRole("img", { name: "QR code of your friend link" })).toBeVisible();
});

test("shows nothing of the account after signing out", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!, { games: 3 });
  await page.goto("/");
  await page.getByRole("link", { name: "You", exact: true }).click();
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Enjoy poker night");
  await expect(page.getByText(/Friday game|Last games/)).toHaveCount(0);
  await page.goBack();
  await expect(page.getByText(/Friday game|Last games/)).toHaveCount(0);
});

test("opens a game closed by time on its result, with nothing to pay", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!, { owes: true, closed: true });
  await page.goto("/game/OWE234");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Down $20");
  await expect(page.getByRole("button", { name: /^I paid/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Play again" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Feedback" })).toHaveCount(0);
});

test("says so in one line before the first game", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!);
  await page.goto("/dashboard");
  await expect(page.getByText("No games yet. Finished games land here.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Your results" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Past games" })).toHaveCount(0);
  const section = page.getByRole("region", { name: "Friends" });
  await expect(section.getByText("See how you compare with friends.")).toBeVisible();
  await expect(section.getByRole("button", { name: "Add friends" })).toBeVisible();
  await expect(section.locator(".ace")).toHaveAttribute("data-ace", "glad");
  await expect(page.locator("main .ace")).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Friends" })).toHaveCount(0);
});

test("keeps the profile and the account rows in Settings, and leaves the saved bio alone", async ({ page, context, baseURL }) => {
  const { writes } = await signInWithFixture(context, baseURL!);
  await page.goto("/dashboard");
  // Nothing of the account is left on You.
  await expect(page.getByRole("button", { name: /Sign out|Delete account|Export my data/ })).toHaveCount(0);
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Settings");
  const name = page.getByLabel("Name", { exact: true });
  await expect(name).toHaveValue("Maya");
  await expect(name).toHaveAccessibleDescription("What people see at the table.");
  await expect(page.getByLabel("Username")).toHaveAccessibleDescription("Friends use this to add you.");
  const save = page.getByRole("button", { name: "Save" });
  const color = () => save.evaluate((button) => getComputedStyle(button).backgroundColor);
  const quiet = await color();
  await name.fill("Maya R");
  // Save stands out once something changed, and settles once it is saved.
  await expect.poll(color).not.toBe(quiet);
  await save.click();
  await expect(page.getByText("Profile saved")).toBeVisible();
  await page.mouse.move(0, 0);
  await expect.poll(color).toBe(quiet);
  const saved = writes.find((write) => write.method === "PATCH")!.body as Record<string, unknown>;
  expect(saved).toMatchObject({ display_name: "Maya R" });
  const account = page.getByRole("list", { name: "Account" });
  await expect(account.getByRole("listitem")).toHaveText(["Feedback", "Privacy", "Terms", "Export my data", "Delete account", "Sign out"]);
  await expect(account.getByRole("link", { name: "Privacy" })).toHaveAttribute("href", "/privacy");
  // Values saved before are left as they are.
  expect(saved).not.toHaveProperty("venmo_handle");
  expect(saved).not.toHaveProperty("zelle_handle");
  expect(saved).not.toHaveProperty("bio");
});

test("goes to the stats and back, with the back arrow or the phone's own back", async ({ page, context, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signInWithFixture(context, baseURL!, { games: 3 });
  await slow(context);
  await page.goto("/dashboard");
  const card = page.getByRole("region", { name: "Your results" }).getByRole("link");
  const past = page.getByRole("region", { name: "Past games" });
  await card.click();
  // What You loaded is there at once, before the slow refresh answers.
  await expect(page.getByRole("slider", { name: /^Total profit over 3 games/ })).toBeVisible({ timeout: 500 });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await fitsWidth(page);
  await page.goBack();
  await expect(past).toBeVisible({ timeout: 500 });
  await card.click();
  await page.getByRole("link", { name: "Back to you" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(past).toBeVisible({ timeout: 500 });
});

test("asks for deletion in a sheet over Settings and takes it back there", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!);
  await page.goto("/dashboard/settings");
  await page.getByRole("button", { name: "Delete account" }).click();
  const sheet = page.getByRole("dialog", { name: "Delete account" });
  await sheet.getByRole("button", { name: "Request deletion" }).click();
  await expect(sheet.getByRole("status").first()).toContainText("pending");
  await sheet.getByRole("button", { name: "Cancel deletion request" }).click();
  await expect(sheet.getByRole("status").first()).toContainText("cancelled");
  await expect(sheet.getByRole("button", { name: "Request deletion" })).toBeVisible();
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(/\/dashboard\/settings$/);
});

test("removes a friend from their page, with Undo before anything is written", async ({ page, context, baseURL }) => {
  const { writes } = await signInWithFixture(context, baseURL!, { friends });
  const deletes = () => writes.filter((write) => write.method === "DELETE").length;
  await page.goto("/dashboard/stats");
  const rows = page.getByRole("list", { name: "Leaderboard" }).getByRole("link");
  const remove = async () => {
    await rows.filter({ hasText: "Riley" }).click();
    await page.getByRole("button", { name: "Remove friend" }).click();
    await expect(page).toHaveURL(/\/dashboard\/stats$/);
    await expect(rows).toHaveCount(1);
  };
  await expect(rows).toHaveCount(2);
  await remove();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(rows).toHaveCount(2);
  expect(deletes()).toBe(0);
  await remove();
  expect(deletes()).toBe(0);
  // Leaving the page ends the chance to undo.
  await page.getByRole("link", { name: "Back to you" }).click();
  await expect.poll(deletes).toBe(1);
});

test("puts requests to answer first and waiting ones last", async ({ page, context, baseURL }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  const { writes } = await signInWithFixture(context, baseURL!, { games: 2, friends, incoming: ["Anurag", "Devi"], outgoing: ["Sam"] });
  await page.goto("/dashboard");
  const section = page.getByRole("region", { name: "Friends" });
  const requests = section.getByRole("list", { name: "Friend requests" }).getByRole("listitem");
  const waiting = section.getByRole("list", { name: "Waiting requests" }).getByRole("listitem");
  await expect(section.getByRole("list")).toHaveCount(2);
  await expect(section.getByRole("list").first()).toHaveAccessibleName("Friend requests");
  await expect(section.getByRole("list").last()).toHaveAccessibleName("Waiting requests");
  await fitsWidth(page);

  await requests.filter({ hasText: "Devi" }).getByRole("button", { name: "No" }).click();
  await expect(requests).toHaveCount(1);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(requests).toHaveCount(2);
  expect(writes.filter((write) => write.path.startsWith("rpc/respond"))).toEqual([]);

  await requests.filter({ hasText: "Anurag" }).getByRole("button", { name: "Accept" }).click();
  await expect(section.getByRole("link", { name: /of 4$/ })).toBeVisible();
  await expect(requests).toHaveCount(1);
  expect(writes.find((write) => write.path === "rpc/respond_to_friend_request")!.body).toMatchObject({ input_friendship_id: "f-asker0", input_status: "accepted" });

  await waiting.getByRole("button", { name: "Cancel friend request to Sam" }).click();
  await expect(waiting).toHaveCount(0);
  await page.getByRole("link", { name: "Home", exact: true }).click();
  await expect.poll(() => writes.filter((write) => write.method === "DELETE").length).toBe(1);
});

test("adds friends from one sheet: your code, your link, or a username", async ({ page, context, baseURL }) => {
  await page.addInitScript(() => Object.assign(navigator, { share: async (data: ShareData) => { Object.assign(window, { shared: data.url }); } }));
  const { writes } = await signInWithFixture(context, baseURL!, { players: [{ username: "riley", name: "Riley" }] });
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Add friends" }).click();
  const sheet = page.getByRole("dialog", { name: "Add friends" });
  await expect(sheet.getByRole("img", { name: "QR code of your friend link" })).toBeVisible();
  await sheet.getByRole("button", { name: "Send your link" }).click();
  expect(await page.evaluate(() => (window as unknown as { shared: string }).shared)).toBe(`${baseURL}/friends?find=maya`);
  await sheet.getByLabel("Or find by username").fill("@riley");
  await sheet.getByRole("button", { name: "Search" }).click();
  await sheet.getByRole("button", { name: "Add", exact: true }).click();
  await expect(sheet.getByRole("list", { name: "Search results" })).toContainText("Sent");
  expect(writes.find((write) => write.path === "friendships")!.body).toMatchObject({ addressee_id: "player0", status: "pending" });
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("list", { name: "Waiting requests" })).toContainText("Riley");
});

test("picks a username in the sheet before there is a link", async ({ page, context, baseURL }) => {
  const { writes } = await signInWithFixture(context, baseURL!, { profile: { username: null } });
  // From the invite sheet of a game.
  await page.goto("/dashboard#add-friends");
  const sheet = page.getByRole("dialog", { name: "Add friends" });
  await expect(sheet.getByRole("button", { name: "Send your link" })).toHaveCount(0);
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet.getByText("Pick a username.")).toBeVisible();
  await sheet.getByLabel("Pick a username").fill("Maya_R");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet.getByRole("img", { name: "QR code of your friend link" })).toBeVisible();
  expect(writes.find((write) => write.method === "PATCH")!.body).toEqual({ username: "maya_r" });
  expect(new URL(page.url()).hash).toBe("");
});

test("asks one question at a friend's link, then shows You", async ({ page, context, baseURL }) => {
  const { writes } = await signInWithFixture(context, baseURL!, { players: [{ username: "anurag", name: "Anurag" }] });
  await page.goto("/friends?find=Anurag");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Add Anurag?");
  await expect(page.getByRole("main").getByRole("button")).toHaveText(["Add friend"]);
  expect(writes.filter((write) => write.path === "friendships")).toEqual([]);
  await page.getByRole("button", { name: "Add friend" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("list", { name: "Waiting requests" })).toContainText("Anurag");
  expect(writes.find((write) => write.path === "friendships")!.body).toMatchObject({ addressee_id: "player0" });
  // Opened again, there is nothing left to ask.
  await page.goto("/friends?find=anurag");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Waiting for Anurag to answer.");
});

test("says yes at the link of someone who already asked", async ({ page, context, baseURL }) => {
  const { writes } = await signInWithFixture(context, baseURL!, { incoming: ["Anurag"] });
  await page.goto("/friends?find=asker0");
  await page.getByRole("button", { name: "Add friend" }).click();
  await expect(page.getByRole("region", { name: "Friends" }).getByRole("link", { name: "You’re tied for 1st of 2" })).toBeVisible();
  expect(writes.some((write) => write.path === "friendships")).toBe(false);
  await page.goto("/friends?find=asker0");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("You and Anurag are already friends.");
});

test("has nothing to add at your own link or an unknown one", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!, { players: [{ username: "maya", name: "Maya" }] });
  await page.goto("/friends?find=nobody");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("No player with that username.");
  await page.getByRole("button", { name: "Go to You" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/friends");
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("sends a signed-out visitor of a friend link through sign-in and back", async ({ page }) => {
  await page.goto("/friends?find=anurag");
  await expect(page).toHaveURL("/signin?next=%2Ffriends%3Ffind%3Danurag");
});

test("shows on home a game the account hosts that this browser never saved", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!, { open: "Elsewhere game" });
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Open games" })).toContainText("Elsewhere game");
});

test("marks a payment paid and takes it back", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!, { owes: true });
  await page.goto("/game/OWE234");
  const paid = page.getByRole("button", { name: "I paid Riley $20" });
  await paid.click();
  await expect(page.getByText("Paid Riley $20", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(paid).toBeVisible();
});

test("greets by first name, with the actions and the games on a short phone's first screen", async ({ page, context, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 660 });
  await signInWithFixture(context, baseURL!, { games: 13, name: "Maya Rodriguez" });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hi, Maya");
  await expect(page.getByRole("link", { name: "Host a game" })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("button", { name: "Join", exact: true })).toBeInViewport({ ratio: 1 });
  const last = page.getByRole("region", { name: "Last games" });
  await expect(last.getByRole("link").first()).toBeInViewport({ ratio: 1 });
  // Three rows and about half of the next.
  const box = (await last.getByRole("list").boundingBox())!.height;
  const row = (await last.getByRole("listitem").first().boundingBox())!.height;
  expect(box / row).toBeGreaterThan(3.3);
  expect(box / row).toBeLessThan(3.7);
  await fitsWidth(page);
});

test("tells two open games of one name apart, and has no list before the first game", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!, { open: "Friday game", twin: true, profile: { display_name: null } });
  // With past games too, both still show.
  const busy = await context.browser()!.newContext({ baseURL, serviceWorkers: "block" });
  await signInWithFixture(busy, baseURL!, { games: 3, open: "Friday game" });
  const other = await busy.newPage();
  await other.goto("/");
  await expect(other.getByRole("region", { name: "Open games" })).toContainText("Friday game");
  await expect(other.getByRole("region", { name: "Last games" })).toBeVisible();
  await busy.close();
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hi there");
  const rows = page.getByRole("region", { name: "Open games" }).getByRole("button");
  await expect(rows).toHaveText([/Still open, started \w{3} \d+, \d+:\d\d [AP]MOpen$/, /Still open, started \w{3} \d+, \d+:\d\d [AP]MOpen$/]);
  expect(new Set(await rows.allInnerTexts()).size).toBe(2);
  await expect(page.getByRole("heading", { name: "Last games" })).toHaveCount(0);
});

test("has Ace on the signed-in home, with or without an open game", async ({ page, context, baseURL }) => {
  const ace = page.locator("[data-account-home] .ace");
  await signInWithFixture(context, baseURL!, { games: 2 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Last games" })).toBeVisible();
  await expect(ace).toHaveCount(1);
  await expect(ace).toBeVisible();
  await context.unrouteAll();
  await signInWithFixture(context, baseURL!, { open: "Friday game" });
  await page.reload();
  await expect(page.getByRole("region", { name: "Open games" })).toBeVisible();
  await expect(ace).toHaveCount(1);
  await expect(ace).toBeVisible();
});

test("puts the past games beside the total on a wide window, lined up with the home page", async ({ page, context, baseURL }) => {
  await page.setViewportSize({ width: 1694, height: 1050 });
  await signInWithFixture(context, baseURL!, { games: 3, friends });
  await page.goto("/");
  const logo = (await page.getByRole("link", { name: /mainpot/i }).first().boundingBox())!;
  await page.getByRole("link", { name: "You", exact: true }).click();
  const card = (await page.getByRole("region", { name: "Your results" }).boundingBox())!;
  const past = (await page.getByRole("region", { name: "Past games" }).boundingBox())!;
  expect(card.x).toBeCloseTo(logo.x, 0);
  expect(past.x).toBeGreaterThan(card.x + card.width);
  expect(past.y).toBeLessThan(card.y + card.height);
  expect((await page.getByRole("region", { name: "Friends" }).boundingBox())!.x).toBeCloseTo(card.x, 0);
  await fitsWidth(page);
});

test("centres a sheet on a wide window, without a handle, and keeps it at the bottom of a phone", async ({ page, context, baseURL }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await signInWithFixture(context, baseURL!);
  await page.goto("/dashboard/settings");
  await page.getByRole("button", { name: "Delete account" }).click();
  const sheet = page.getByRole("dialog", { name: "Delete account" });
  const box = (await sheet.boundingBox())!;
  expect(box.y + box.height / 2).toBeCloseTo(400, 0);
  await expect(sheet.locator(".rounded-full")).toBeHidden();
  // A tap below it closes it, as one above does.
  await page.mouse.click(640, box.y + box.height + 40);
  await expect(sheet).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Delete account" }).click();
  const low = (await sheet.boundingBox())!;
  expect(low.y + low.height).toBeCloseTo(844, 0);
  await expect(sheet.locator(".rounded-full")).toBeVisible();
});

test("a past game has a back arrow that returns to You with the list where it was", async ({ page, context, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 660 });
  await signInWithFixture(context, baseURL!, { games: 40, owes: true, closed: true });
  await page.goto("/dashboard");
  const list = page.getByRole("region", { name: "Past games" }).getByRole("list");
  const read = () => list.evaluate((node) => node.scrollTop);
  // Far enough down that rows drawn after the first ten are showing.
  await expect(async () => {
    await list.evaluate((node) => { node.scrollTop = 900; });
    expect(await read()).toBe(900);
  }).toPass();

  await list.getByRole("link").nth(15).click();
  await expect(page.getByRole("list", { name: "Results" })).toBeVisible();
  await page.getByRole("link", { name: "Back" }).click();
  await expect(page).toHaveURL(`${baseURL}/dashboard`);
  await expect.poll(read).toBe(900);
});

test("a result opened from a link has a back arrow to the home page", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!, { owes: true, closed: true });
  await page.goto("/game/OWE234");
  await page.getByRole("link", { name: "Back" }).click();
  await expect(page).toHaveURL(`${baseURL}/`);
});

for (const { screen, fixture, button, open } of [
  { screen: "live table", fixture: { status: "active" as const }, button: "End game" },
  { screen: "chip count", fixture: { status: "settling" as const }, button: "See who pays" },
  { screen: "review", fixture: { status: "settling" as const }, button: "Looks right", open: ["See who pays"] },
  { screen: "split chooser", fixture: { status: "settling" as const, short: true }, button: "Check who pays", open: ["Split the $10", "Choose who instead"] },
  { screen: "payments", fixture: {}, button: "I paid Riley $20" },
  { screen: "result", fixture: { closed: true }, button: "Play again" },
]) {
  test(`the reconnecting notice leaves the ${screen}'s bottom button in view`, async ({ page, context, baseURL }) => {
    await page.setViewportSize({ width: 390, height: 660 });
    await signInWithFixture(context, baseURL!, { owes: true, ...fixture });
    await page.goto("/game/OWE234");
    for (const name of open ?? []) await page.getByRole("button", { name }).click();
    await expect(page.getByRole("button", { name: button, exact: true })).toBeVisible();
    const main = page.locator("#main-content");
    const before = await main.boundingBox();
    await context.setOffline(true);
    const notice = page.getByRole("status").filter({ hasText: "You’re offline." });
    await expect(notice).toBeVisible();
    const action = page.getByRole("button", { name: button, exact: true });
    await expect(action).toBeInViewport({ ratio: 1 });
    // It sits under the content, just above the button, so nothing above it moves.
    expect((await main.boundingBox())!.y).toBe(before!.y);
    const [heading, banner, below] = await Promise.all([page.locator("h1"), notice, action].map((part) => part.boundingBox()));
    expect(banner!.y).toBeGreaterThan(heading!.y + heading!.height);
    expect(banner!.y + banner!.height).toBeLessThanOrEqual(below!.y);
  });
}

test("keeps the games box short enough on a phone to scroll past it", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!, { games: 50, friends });
  for (const [width, height, outside] of [[390, 660, 1 / 3], [320, 568, 2 / 3]]) {
    await page.setViewportSize({ width, height });
    for (const [path, title] of [["/dashboard", "Past games"], ["/", "Last games"]]) {
      await page.goto(path);
      const box = (await page.getByRole("region", { name: title }).getByRole("list").boundingBox())!;
      expect(box.height).toBeLessThanOrEqual(height * (1 - outside));
      if (path === "/dashboard" && height === 660) await expect(page.getByRole("heading", { name: "Friends" })).toBeInViewport({ ratio: 1 });
    }
  }
});

test("adds the open game under Host and Join, so nothing moves when it arrives", async ({ page, context, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 660 });
  await signInWithFixture(context, baseURL!, { games: 3, open: "Friday game" });
  await slow(context);
  await page.goto("/");
  const actions = [page.getByRole("link", { name: "Host a game" }), page.getByRole("button", { name: "Join", exact: true })];
  await expect(actions[0]).toBeVisible();
  const open = page.getByRole("region", { name: "Open games" });
  await expect(open).toHaveCount(0);
  const before = await Promise.all(actions.map((action) => action.boundingBox()));
  await expect(open).toBeVisible();
  expect(await Promise.all(actions.map((action) => action.boundingBox()))).toEqual(before);
  await expect(open).toBeInViewport({ ratio: 1 });
  await expect(open.getByText("Open", { exact: true })).toHaveClass(/app-primary-action/);
});

test("says in one plain sentence that a change did not reach the server", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!, { games: 2, incoming: ["Devi"] });
  await page.goto("/dashboard");
  const accept = page.getByRole("list", { name: "Friend requests" }).getByRole("button", { name: "Accept" });
  await expect(accept).toBeVisible();
  await context.route("http://127.0.0.1:3198/**", (route) => route.abort("internetdisconnected"));
  await accept.click();
  await expect(page.getByText("Lost connection. Check your signal.", { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/TypeError|Failed to/)).toHaveCount(0);
  await page.getByRole("button", { name: "Add friends" }).click();
  const sheet = page.getByRole("dialog", { name: "Add friends" });
  await sheet.getByLabel("Or find by username").fill("riley");
  await sheet.getByRole("button", { name: "Search" }).click();
  await expect(sheet.getByRole("status")).toHaveText("Lost connection. Check your signal.");
});

test("shows the date and total of the game under the finger, and today again on letting go", async ({ page, context, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await signInWithFixture(context, baseURL!, { games: 3 });
  await page.goto("/dashboard/stats");
  const chart = page.getByRole("slider", { name: /^Total profit over 3 games/ });
  const head = page.getByTestId("total");
  await expect(head).toContainText("Your total+$135");
  await expect(head).not.toContainText("that night");
  const graph = page.getByTestId("graph");
  await expect(graph).toHaveCSS("touch-action", "pan-y");
  const box = (await graph.boundingBox())!;
  const top = async () => (await graph.boundingBox())!.y;
  const before = await top();
  // Oldest first: −$20, +$10, +$145.
  await page.mouse.move(box.x + box.width / 3, box.y + box.height / 2);
  await expect(head).toContainText("Feb 20, 2026−$20");
  await expect(head).toContainText("−$20 that night");
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.65, box.y + 10);
  await expect(head).toContainText("Feb 27, 2026−$10");
  await expect(head).toContainText("+$10 that night");
  expect(await top()).toBe(before);
  await page.mouse.up();
  await page.mouse.move(0, 0);
  await expect(head).toContainText("Your total+$135");

  await chart.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(chart).toHaveAttribute("aria-valuetext", "Feb 27, 2026: total −$10, +$10 that night");
  await page.keyboard.press("Home");
  await expect(head).toContainText("Feb 20, 2026−$20");
  await chart.blur();
  await expect(head).toContainText("Your total+$135");
});

test("a touch drag along the graph follows the finger and ends on today", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, hasTouch: true, isMobile: true, viewport: { width: 320, height: 568 }, serviceWorkers: "block" });
  await signInWithFixture(context, baseURL!, { games: 3 });
  const page = await context.newPage();
  await page.goto("/dashboard/stats");
  const graph = page.getByTestId("graph");
  const head = page.getByTestId("total");
  await expect(graph).toBeVisible();
  const before = (await graph.boundingBox())!;
  const session = await context.newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", x: number) =>
    session.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y: before.y + before.height / 2 }] });
  await touch("touchStart", before.x + before.width / 3);
  await expect(head).toContainText("Feb 20, 2026");
  for (const part of [0.45, 0.55, 0.65]) await touch("touchMove", before.x + before.width * part);
  await expect(head).toContainText("Feb 27, 2026");
  expect((await graph.boundingBox())!.y).toBe(before.y);
  await touch("touchEnd", 0);
  await expect(head).toContainText("Your total");
  await fitsWidth(page);
  await context.close();
});

test("opens a friend's stats from the leaderboard, with only what a friend may see", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!, { games: 3, friends });
  await page.goto("/dashboard/stats");
  await page.getByRole("list", { name: "Leaderboard" }).getByRole("link", { name: /Aleksandra/ }).click();
  await expect(page).toHaveURL(/\/dashboard\/stats\/friend0$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Aleksandra Wiśniewska-Kowalczyk");
  await expect(page.getByTestId("total")).toContainText("Total+$900");
  await expect(page.getByRole("slider", { name: /^Total profit over 12 games/ })).toBeVisible();
  await expect(page.locator("dl > div")).toHaveText(["Games12", "Winning nights1 of 12", /^Best night, Mar 6(, 2026)?\+\$900$/, "Average night+$75"]);
  await expect(page.getByRole("button", { name: "Remove friend" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Leaderboard" })).toHaveCount(0);
  await fitsWidth(page);
  await page.getByRole("link", { name: "Back to your stats" }).click();
  await expect(page).toHaveURL(/\/dashboard\/stats$/);
});

test("has the plain problem screen for someone who is not a friend", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!, { friends, outgoing: ["Sam"] });
  for (const id of ["asked0", "nobody"]) {
    await page.goto(`/dashboard/stats/${id}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Page not found");
  }
});

test("keeps the rest of the page when a friend's results cannot be read", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!, { games: 2, friends, noFriendResults: true });
  await page.goto("/dashboard");
  await expect(page.getByRole("region", { name: "Friends" }).getByRole("link", { name: "Leaderboard" })).toBeVisible();
  await page.goto("/dashboard/stats");
  await expect(page.getByTestId("total")).toContainText("+$155");
  await expect(page.getByText("Friends’ totals could not load.")).toBeVisible();
  await page.getByRole("list", { name: "Leaderboard" }).getByRole("link", { name: /Riley/ }).click();
  await expect(page.getByText("Their results could not load.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove friend" })).toBeVisible();
});

test("has no footer on a signed-in phone, and keeps Feedback in Settings", async ({ page, context, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await signInWithFixture(context, baseURL!, { games: 2 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Hi, Maya" })).toBeVisible();
  await expect(page.getByRole("contentinfo")).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.getByRole("contentinfo")).toBeVisible();
  await page.goto("/dashboard/settings");
  await expect(page.getByRole("list", { name: "Account" }).getByRole("link", { name: "Feedback" })).toHaveAttribute("href", "/feedback");
  await context.clearCookies();
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto("/");
  await expect(page.getByRole("contentinfo").getByRole("link", { name: "Privacy" })).toBeVisible();
});

for (const height of [664, 844]) {
  test(`fits You, Stats, a friend's page and Settings on one ${height}px screen`, async ({ page, context, baseURL }) => {
    await page.setViewportSize({ width: 390, height });
    const many = [...friends, ...["Sam", "Jo", "Kim", "Lee"].map((name, i) => ({ name, net: 500 - i, games: 4 }))];
    await signInWithFixture(context, baseURL!, { games: 40, friends: many, incoming: ["Anurag", "Devi"], outgoing: ["Ravi", "Noor"] });
    const fits = async () => {
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0);
      await fitsWidth(page);
    };
    const rowsShown = async (list: ReturnType<Page["getByRole"]>) =>
      (await list.boundingBox())!.height / (await list.getByRole("listitem").first().boundingBox())!.height;

    await page.goto("/dashboard");
    await expect(page.getByRole("list", { name: "Waiting requests" })).toBeAttached();
    await expect(page.getByRole("region", { name: "Past games" }).getByRole("link").first()).toBeVisible();
    await fits();
    await expect(page.getByRole("region", { name: "Friends" }).locator("[data-scroll-list]")).toHaveCSS("mask-image", /gradient/);
    expect(await rowsShown(page.getByRole("region", { name: "Past games" }).getByRole("list"))).toBeGreaterThanOrEqual(2.4);
    await expect(page.getByRole("button", { name: "Add friends" })).toBeInViewport({ ratio: 1 });

    await page.goto("/dashboard/stats");
    const board = page.getByRole("list", { name: "Leaderboard" });
    await expect(board).toBeVisible();
    await fits();
    expect(await rowsShown(board)).toBeGreaterThanOrEqual(2.5);
    expect(await board.evaluate((list) => list.scrollHeight > list.clientHeight)).toBe(true);
    await expect(board).toHaveCSS("mask-image", /gradient/);

    await board.getByRole("link", { name: /Riley/ }).click();
    await expect(page.getByRole("button", { name: "Remove friend" })).toBeInViewport({ ratio: 1 });
    await fits();

    await page.goto("/dashboard/settings");
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
    await fits();
  });
}
