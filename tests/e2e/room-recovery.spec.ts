import { expect, test, type BrowserContext } from "@playwright/test";

/** A room being counted against the fake Supabase of the password config: $10 more chips than money. */
const api = "http://127.0.0.1:3198";
const userId = "aeeec311-9e36-4896-a87c-1ea14bb20db1";
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

async function openCount(context: BrowserContext, baseURL: string, guest = false, newcomer = false) {
  const at = new Date().toISOString();
  const user = { id: userId, email: "maya@example.invalid", is_anonymous: guest, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: at };
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const session = { access_token: `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: userId, exp })}.c3ln`, token_type: "bearer", refresh_token: "fixture", expires_in: 3600, expires_at: exp, user };
  if (!newcomer) await context.addCookies([{
    name: "sb-127-auth-token",
    value: `base64-${encode(session)}`,
    url: baseURL,
  }]);
  const game = {
    id: "g", code: "ABC234", name: "Friday", status: "settling", buy_in_amount: 20, host_name: "Maya", host_user_id: userId, settlement_mode: "min", created_at: at, ended_at: null, expires_at: null,
    // Saved for a $5 difference, so it no longer fits.
    discrepancy_allocation: { method: "proportional", amount: 5, player_ids: ["p2", "p3"] },
  };
  const seats = [["p1", "Maya", userId, 0], ["p2", "Riley", "u2", 40], ["p3", "Sam", "u3", 30]] as const;
  const calls = { reads: 0, signups: 0 };
  const rows: Record<string, unknown> = {
    "rpc/get_game_by_code": [game],
    games: [game],
    players: seats.map(([id, name, user_id]) => ({ id, game_id: "g", name, user_id, is_host: id === "p1", left_at: null, joined_at: at })),
    buy_ins: seats.map(([id]) => ({ id: `b${id}`, game_id: "g", player_id: id, amount: 20, type: "buy_in", verified: true, created_at: at })),
    cash_outs: seats.map(([id, , , amount]) => ({ id: `c${id}`, game_id: "g", player_id: id, amount, created_at: at })),
  };
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
  // Live updates stay silent, so the two-second polling is what refreshes the room.
  await context.routeWebSocket(/127\.0\.0\.1:3198/, () => {});
  await context.route(`${api}/**`, async (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const path = new URL(route.request().url()).pathname.replace("/rest/v1/", "");
    if (path === "/auth/v1/signup") {
      calls.signups++;
      return route.fulfill({ headers: cors, json: session });
    }
    if (path === "players") calls.reads++;
    const row = path === "games" ? game : rows[path] ?? [];
    return route.fulfill({ headers: cors, json: path === "/auth/v1/user" ? user : row });
  });
  return calls;
}

test("a refresh leaves the host's choice of who covers the difference alone", async ({ page, context, baseURL }) => {
  test.setTimeout(90_000);
  const calls = await openCount(context, baseURL!);
  await page.goto("/game/ABC234");
  await page.getByRole("button", { name: /^Split the \$/ }).click({ timeout: 60_000 });
  await page.getByRole("button", { name: "Choose who instead" }).click();
  const choice = page.getByRole("radio", { name: /Just some of them/ });
  await choice.check();
  const seen = calls.reads;
  await expect.poll(() => calls.reads).toBeGreaterThan(seen + 1);
  await expect(choice).toBeChecked();
});

for (const guest of [false, true]) {
  test(`an open room whose ${guest ? "guest" : "account"} session ends says so`, async ({ page, context, baseURL }) => {
    const calls = await openCount(context, baseURL!, guest);
    await page.goto("/game/ABC234");
    await expect(page.getByRole("heading", { name: "Count chips" })).toBeVisible({ timeout: 60_000 });
    await context.clearCookies();
    await expect(page.getByRole("heading", { name: guest ? "You were signed out of your seat" : "Sign in again to get your seat back" })).toBeVisible();
    // The game is being counted, so a guest has no seat left to join.
    await expect(page.getByRole("link", { name: guest ? "Back home" : "Sign in", exact: true })).toBeVisible();
    expect(calls.signups).toBe(0);
  });
}

test("a first visit starts one guest and is not told a session ended", async ({ page, context, baseURL }) => {
  const calls = await openCount(context, baseURL!, true, true);
  await page.goto("/game/ABC234");
  await expect(page.getByRole("heading", { name: "Count chips" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("heading", { name: "You were signed out of your seat" })).toHaveCount(0);
  expect(calls.signups).toBe(1);
});
