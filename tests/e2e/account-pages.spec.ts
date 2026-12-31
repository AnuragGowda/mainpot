import { expect, test, type Page } from "@playwright/test";
import { signInWithFixture } from "./account-fixture";

test.use({ serviceWorkers: "block" });

const friends = [{ name: "Aleksandra Wiśniewska-Kowalczyk", net: 900, games: 12 }, { name: "Riley", net: -40, games: 3 }];
const fitsWidth = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);

test("shows the numbers, the leaderboard and five past games for a long history", async ({ page, context, baseURL }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await signInWithFixture(context, baseURL!, { games: 40, friends, name: "Maximiliana Vanderbilt-Oyelaran" });
  await page.goto("/dashboard");

  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Maximiliana Vanderbilt-Oyelaran");
  const results = page.getByRole("region", { name: "Your results" });
  // One $145 night, 26 of $10 and 13 lost $20 ones, $40 in each time.
  await expect(results).toContainText("You’re up$1459% return on $1,600 in");
  await expect(results.locator("dl > div")).toHaveText(["Games40", "Winning nights27 of 40", "Best night+$145", "Time played160 hours", "Per hour+$1"]);

  const board = page.getByRole("region", { name: "Friends" }).getByRole("listitem");
  await expect(board).toHaveText([/^1Aleksandra.*12 games\+\$900$/, /^2Maximiliana.*\(you\)40 games\+\$145$/, /^3Riley3 games−\$40$/]);
  await expect(page.getByRole("link", { name: "Add friends" })).toHaveAttribute("href", "/friends");

  const past = page.getByRole("region", { name: "Past games" }).getByRole("listitem");
  await expect(past).toHaveCount(5);
  await expect(past.first().getByRole("link")).toHaveAttribute("href", "/game/ABC234");
  await expect(page.getByRole("link", { name: /Play .* again/ })).toHaveCount(0);
  await page.getByRole("button", { name: "See all" }).click();
  await expect(past).toHaveCount(40);
  await fitsWidth(page);
  await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
  await fitsWidth(page);
});

test("says so in one line before the first game", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!);
  await page.goto("/dashboard");
  await expect(page.getByText("No games yet. Finished games land here.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Your results" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Past games" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Add friends" })).toBeVisible();
});

test("edits the profile in a sheet and leaves the saved bio alone", async ({ page, context, baseURL }) => {
  const { writes } = await signInWithFixture(context, baseURL!);
  await page.goto("/dashboard");
  const edit = page.getByRole("button", { name: "Edit", exact: true });
  await edit.click();
  const sheet = page.getByRole("dialog", { name: "Edit profile" });
  await expect(sheet.getByLabel("Name", { exact: true })).toBeFocused();
  await expect(sheet.getByText("Shown to people who owe you")).toBeVisible();
  await sheet.getByLabel("Zelle").fill("nonsense");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet.getByRole("alert")).toBeVisible();
  await sheet.getByLabel("Zelle").fill("maya@example.invalid");
  await sheet.getByLabel("Venmo").fill("maya-pays");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(edit).toBeFocused();
  const saved = writes.find((write) => write.method === "PATCH")!.body as Record<string, unknown>;
  expect(saved).toMatchObject({ venmo_handle: "maya-pays", zelle_handle: "maya@example.invalid" });
  expect(saved).not.toHaveProperty("bio");
});

test("asks for deletion in a sheet and takes it back there", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!);
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Delete account" }).click();
  const sheet = page.getByRole("dialog", { name: "Delete account" });
  await sheet.getByRole("button", { name: "Request deletion" }).click();
  await expect(sheet.getByRole("status").first()).toContainText("pending");
  await sheet.getByRole("button", { name: "Cancel deletion request" }).click();
  await expect(sheet.getByRole("status").first()).toContainText("cancelled");
  await expect(sheet.getByRole("button", { name: "Request deletion" })).toBeVisible();
});

test("removes a friend behind a tap, with Undo before anything is written", async ({ page, context, baseURL }) => {
  const { writes } = await signInWithFixture(context, baseURL!, { friends });
  const deletes = () => writes.filter((write) => write.method === "DELETE").length;
  await page.goto("/friends");
  const list = page.getByRole("region", { name: "Your friends" }).getByRole("listitem");
  const remove = async () => {
    await list.first().getByRole("button").click();
    await page.getByRole("dialog").getByRole("button", { name: "Remove friend" }).click();
    await expect(list).toHaveCount(1);
  };
  await expect(list).toHaveCount(2);
  await remove();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(list).toHaveCount(2);
  expect(deletes()).toBe(0);
  await remove();
  expect(deletes()).toBe(0);
  // Leaving the page ends the chance to undo.
  await page.getByRole("link", { name: "Back to you" }).click();
  await expect.poll(deletes).toBe(1);
});

test("searches for the name in a sent link", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!);
  await page.goto("/friends?find=riley");
  await expect(page.getByLabel("Find a player by username")).toHaveValue("riley");
  await expect(page.getByText("No player found. Guests need an account first.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Send your link" })).toBeVisible();
});

test("shows on home a game the account hosts that this browser never saved", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!, { open: "Elsewhere game" });
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Open games" })).toContainText("Elsewhere game");
});

test("puts one small line under a payment when the person owed saved Venmo or Zelle", async ({ page, context, baseURL }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await signInWithFixture(context, baseURL!, { owes: { venmo: "riley-pays", zelle: "riley@example.invalid" } });
  await page.goto("/game/OWE234");
  const venmo = page.getByRole("link", { name: "Pay on Venmo, Riley" });
  await expect(venmo).toHaveAttribute("href", /^https:\/\/venmo\.com\/riley-pays\?.*amount=20\.00/);
  await page.getByRole("button", { name: "Copy Zelle for Riley" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("riley@example.invalid");
  await expect(page.getByRole("button", { name: "Payment details" })).toHaveCount(0);
});

test("shows no payment shortcut inside the Android app", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!, { owes: { venmo: "riley-pays", zelle: null } });
  await page.goto("/game/OWE234?source=play");
  await expect(page.getByRole("checkbox", { name: /^Pay Riley/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "Pay on Venmo, Riley" })).toHaveCount(0);
});

test("leaves the return out when the money in cannot be read", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!, { games: 3, noMoneyIn: true });
  await page.goto("/dashboard");
  await expect(page.getByRole("region", { name: "Your results" })).toContainText("You’re up");
  await expect(page.getByText(/return on/)).toHaveCount(0);
});

test("fills in the account's name when joining, on a phone that has used none", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!, { open: "Friday game" });
  await page.goto("/game/OPN234");
  await expect(page.getByLabel("Your name")).toHaveValue("Maya");
  await page.getByLabel("Your name").fill("May");
  await expect(page.getByLabel("Your name")).toHaveValue("May");
});

test("keeps what was typed when the account's name arrives late", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!, { open: "Friday game" });
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await context.route("**/rest/v1/rpc/get_my_profile**", async (route) => { await held; await route.fallback(); });
  await page.goto("/game/OPN234");
  await page.getByLabel("Your name").fill("Jo");
  const answered = page.waitForResponse("**/rest/v1/rpc/get_my_profile**");
  release();
  await answered;
  await expect(page.getByLabel("Your name")).toHaveValue("Jo");
});

test("keeps the name this phone already used", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!, { open: "Friday game" });
  await context.addInitScript(() => localStorage.setItem("ante_player_name", "Em"));
  await page.goto("/game/OPN234");
  await page.waitForLoadState("networkidle");
  await expect(page.getByLabel("Your name")).toHaveValue("Em");
});
