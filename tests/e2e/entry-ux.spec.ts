import { expect, test, type Locator } from "@playwright/test";
import { seat, fillBuyIn } from "./room-helpers";
import { readFileSync } from "node:fs";
import { createDeviceContext } from "./device-context";
import type { BuyIn, Game, GameEvent, Player } from "../../lib/types";

test.describe("entry safeguards", () => {
  test.use({ serviceWorkers: "block" });

  test("a failed ledger write allows retry, a missing shortcut never creates a second table", async ({ page }) => {
    await page.addInitScript(() => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (["ante_active_game", "ante_active_games", "ante_post_create_source_game"].includes(key)
          || (key === "ante_store" && !sessionStorage.getItem("retry"))) {
          throw new DOMException("Storage full", "QuotaExceededError");
        }
        write.call(this, key, value);
      };
    });
    await page.goto("/create");
    const create = page.getByRole("button", { name: "Start game", exact: true });
    await page.getByLabel("Your name").fill("Casey");
    await page.locator("#create-game-name").fill("Friday");
    await fillBuyIn(page, "20");
    await create.click();
    await expect(page.getByRole("alert").filter({ hasText: /not saved/ })).toBeFocused();
    await expect(page).toHaveURL(/\/create$/);
    await page.evaluate(() => sessionStorage.setItem("retry", "true"));
    await create.click();
    await expect(page).toHaveURL(/\/game\/[A-Z0-9]+$/);
    await expect(page.getByText(/Bookmark this page/)).toBeVisible();
    await page.reload();
    await expect(seat(page, "Casey")).toContainText("$20");
    const store = await page.evaluate(() => JSON.parse(localStorage.getItem("ante_store")!));
    expect(store.games).toHaveLength(1);
    expect(store.buyIns).toMatchObject([{ amount: 20 }]);
  });

  test("shows the two funding results in the isolated settlement example", async ({ page }) => {
    await page.setContent(readFileSync("docs/design/settlement-funding-example.html", "utf8"));
    const payments = page.getByRole("listitem");
    await expect(payments).toHaveText(["Jordan pays Alex $10.00"]);
    await page.getByRole("button", { name: "Host collected buy-ins" }).click();
    await expect(payments).toHaveText(["Host pays Alex $30.00", "Host pays Jordan $10.00"]);
    await expect(page.getByRole("row", { name: "Alex $20.00 $30.00 $10.00" })).toBeVisible();
    await expect(page.getByRole("row", { name: "Jordan $20.00 $10.00 -$10.00" })).toBeVisible();
    await page.getByRole("button", { name: "Pay after play" }).click();
    await expect(payments).toHaveText(["Jordan pays Alex $10.00"]);
  });

  test("pasting a private seat link keeps its claim on the game route", async ({ page }) => {
    await page.goto("/join");
    const origin = new URL(page.url()).origin;
    const token = "A".repeat(43);
    await page.getByLabel("Room code").fill(`${origin}/game/ABC234#seat=${token}`);
    await page.getByRole("button", { name: "Open private seat link" }).click();
    await expect(page).toHaveURL(`${origin}/game/ABC234#seat=${token}`);
    await page.goto("/join");
    const room = page.getByLabel("Room code");
    await room.fill(`https://example.invalid/game/ABC234#seat=${token}`);
    await expect(room).toHaveAccessibleDescription(/This seat link is invalid here/);
    await room.press("Enter");
    await expect(room).toBeFocused();
    await expect(room).toHaveAccessibleDescription(/This seat link is invalid here/);
    await expect(page.getByRole("button", { name: "Open private seat link" })).toHaveCount(0);
  });

  test("accepts a bare-host invite without looking up a fabricated room code", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/join");
    await expect(page.getByRole("button", { name: "Join", exact: true })).toBeEnabled();

    const code = "HTTP27";
    const title = "Invite regression table";
    const local = await page.getByText(/Only tables saved in this browser/).isVisible();
    const lookups: string[] = [];
    if (local) {
      await page.goto("/create");
      await page.getByLabel("Your name", { exact: true }).fill("Casey");
      await page.getByLabel("Name", { exact: true }).fill(title);
      await fillBuyIn(page, "20");
      await page.getByRole("button", { name: "Start game", exact: true }).click();
      await expect(page).toHaveURL(/\/game\/[A-Z0-9]+$/);
      await page.evaluate((roomCode) => {
        const store = JSON.parse(localStorage.getItem("ante_store")!) as { games: Game[] };
        store.games[0].code = roomCode;
        localStorage.setItem("ante_store", JSON.stringify(store));
      }, code);
      await page.evaluate(() => localStorage.setItem("ante_session_id", crypto.randomUUID()));
      await page.goto("/join");
    } else {
      const user = {
        id: "aeeec311-9e36-4896-a87c-1ea14bb20db1",
        is_anonymous: true,
        aud: "authenticated",
        role: "authenticated",
        app_metadata: {},
        user_metadata: {},
        created_at: "2026-01-01T00:00:00Z",
      };
      const exp = Math.floor(Date.now() / 1000) + 3600;
      const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
      await page.route("**/auth/v1/signup", (route) => route.fulfill({ json: {
        access_token: `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: user.id, role: user.role, exp })}.c3ludGhldGlj`,
        token_type: "bearer",
        refresh_token: "fixture",
        expires_in: 3600,
        expires_at: exp,
        user,
      } }));
      await page.route("**/auth/v1/user", (route) => route.fulfill({ json: user }));
      await page.route("**/rest/v1/rpc/get_game_by_code", async (route) => {
        if (route.request().method() !== "POST") {
          await route.continue();
          return;
        }
        const { input_code: roomCode } = route.request().postDataJSON();
        lookups.push(roomCode);
        await route.fulfill({
          json: roomCode === code ? { code, name: title, status: "active", host_name: "Casey", buy_in_amount: 20 } : null,
        });
      });
    }

    await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
    const room = page.getByRole("textbox", { name: "Room code", exact: true });
    await room.focus();
    await page.keyboard.insertText(`${new URL(page.url()).origin}/01`);
    await expect(room).toHaveValue("");
    await expect(room).toBeFocused();
    await expect(room).toHaveAttribute("aria-invalid", "true");
    await expect(room).toHaveAccessibleDescription(/That link has no room code/);
    await room.press("Enter");
    await expect(room).toBeFocused();
    await expect(room).toHaveAccessibleDescription(/Paste the full invite link/);
    expect(lookups).toEqual([]);

    await room.pressSequentially(code.toLowerCase());
    await expect(room).toHaveValue(code);
    await room.press("Enter");
    await expect(page.getByRole("heading", { name: `Join ${title}` })).toBeVisible();

    await page.goto("/join");
    await room.focus();
    await page.keyboard.insertText(`mainpot.app/game/${code}/?from=fixture`);
    await expect(room).toBeFocused();
    await expect(room).not.toHaveAttribute("aria-invalid", "true");
    await expect(room).toHaveValue(code);
    await room.press("Enter");
    await expect(page.getByRole("heading", { name: `Join ${title}` })).toBeVisible();
  });

  test("starts with the last buy-in this phone used, unless the link names one", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    const buttons = page.getByRole("group", { name: "Buy-in" }).getByRole("button");
    const row = async (amounts: string[], chosen: string) => {
      await expect(buttons).toHaveText([...amounts, "Other"]);
      await expect(page.getByRole("button", { name: chosen, exact: true })).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByLabel("Buy-in amount")).toHaveCount(0);
      expect(new Set(await buttons.evaluateAll((all) => all.map((button) => button.getBoundingClientRect().top))).size).toBe(1);
    };
    const host = async () => {
      await page.getByRole("button", { name: "Start game" }).click();
      await expect(page).toHaveURL(/\/game\/[A-Z0-9]+$/);
      // Another host next, as one host has one open game.
      await page.evaluate(() => localStorage.removeItem("ante_session_id"));
      await page.goto("/create");
    };

    await page.goto("/create");
    await row(["$10", "$20", "$50"], "$20");
    await page.locator("#create-name").fill("Casey");
    await fillBuyIn(page, "35");
    await host();
    await row(["$10", "$35", "$50"], "$35");

    await page.getByRole("button", { name: "$10", exact: true }).click();
    await page.getByRole("button", { name: "$35", exact: true }).click();
    await row(["$10", "$35", "$50"], "$35");
    await page.getByRole("button", { name: "Other", exact: true }).click();
    await expect(page.getByLabel("Buy-in amount")).toBeFocused();

    await page.goto("/create?name=Again&buyin=100");
    await row(["$10", "$20", "$100"], "$100");
    await page.goto("/create?buyin=12.5");
    await row(["$12.50", "$20", "$50"], "$12.50");

    await page.goto("/create");
    await fillBuyIn(page, "20");
    await host();
    await row(["$10", "$20", "$50"], "$20");
  });

  test("shows and submits the full setup game name at large text", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    const longName = "Thursday at Morgan’s East Village Table";
    const overlongName = "i".repeat(80);
    await page.goto(`/create?buyin=20&name=${overlongName}`);
    await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
    const host = page.getByRole("textbox", { name: "Your name", exact: true });
    const game = page.getByRole("textbox", { name: "Name", exact: true });
    await expect(host).toHaveAttribute("autocomplete", "name");
    await expect(game).toHaveValue(overlongName);
    await host.fill("Morgan");
    await game.focus();
    await game.press("Enter");
    await expect(game).toHaveAccessibleDescription("Game name must be 40 characters or fewer.");
    await expect(game).toHaveValue(overlongName);

    await game.fill(longName);
    await game.press("Tab");
    await expect.poll(() => game.evaluate((field) => field.scrollHeight <= field.clientHeight + 1)).toBe(true);
    await expect(game).toHaveValue(longName);
    await game.press("Enter");
    await expect(page.getByRole("heading", { name: longName, exact: true })).toBeVisible();
  });

  test("allows direct and code guests to join before a buy-in, with only one later request", async ({ page }) => {
    await page.goto("/create");
    await page.locator("#create-name").fill("Casey");
    await page.locator("#create-game-name").fill("Seat first");
    await fillBuyIn(page, "20");
    await page.getByRole("button", { name: "Start game" }).click();
    await expect(page).toHaveURL(/\/game\/[A-Z0-9]+$/);
    const code = page.url().split("/").at(-1)!;
    await page.evaluate(() => localStorage.setItem("ante_session_id", crypto.randomUUID()));
    await page.goto(`/game/${code}`);
    await page.getByLabel("Your name").fill("CASEY");
    await page.getByRole("button", { name: "Join without a buy-in" }).click();
    await expect(page.getByText(/there’s already a casey here/i)).toBeVisible();
    await page.getByLabel("Your name").fill("Taylor");
    await page.getByRole("button", { name: "Join without a buy-in" }).click();
    await expect(page.getByRole("button", { name: "Buy in for $20" })).toBeVisible();
    // Only the host's own opening entry.
    expect((await readLocalLedger(page, code)).buyIns).toHaveLength(1);

    await page.goto("/join");
    await page.getByLabel("Room code").fill(code);
    await page.getByRole("button", { name: "Join", exact: true }).click();
    await expect(page.getByRole("button", { name: "Buy in for $20" })).toBeVisible();
    // Only the host's own opening entry.
    expect((await readLocalLedger(page, code)).buyIns).toHaveLength(1);

    await page.evaluate(() => localStorage.setItem("ante_session_id", crypto.randomUUID()));
    await page.goto("/join");
    await page.getByLabel("Room code").fill(code);
    await page.getByRole("button", { name: "Join", exact: true }).click();
    await page.getByLabel("Your name").fill("Sam");
    await page.getByRole("button", { name: "Join without a buy-in" }).click();
    await expect(page.getByRole("button", { name: "Buy in for $20" })).toBeVisible();
    // Only the host's own opening entry.
    expect((await readLocalLedger(page, code)).buyIns).toHaveLength(1);
    await page.getByRole("button", { name: "Buy in for $20" }).click();
    await page.getByRole("button", { name: "Ask Casey to approve" }).click();
    await expect(page.getByText("Waiting for Casey to approve $20")).toBeVisible();
    const ledger = await readLocalLedger(page, code);
    expect(ledger.players.map((player) => player.name).sort()).toEqual(["Casey", "Sam", "Taylor"]);
    expect(ledger.buyIns).toMatchObject([
      { verified: true },
      { player_id: ledger.players.find((player) => player.name === "Sam")?.id, amount: 20, verified: false },
    ]);
    expect(ledger.events.filter((event) => event.event_type === "buy_in_added")).toHaveLength(2);
  });

  test("keeps local-only failures actionable without discarding a typed join request", async ({ browser, baseURL }) => {
    const hostContext = await createDeviceContext(browser, { baseURL });
    const guestContext = await createDeviceContext(browser, { baseURL });
    const host = await hostContext.newPage();
    const guest = await guestContext.newPage();
    try {
      await host.goto("/create");
      await host.locator("#create-name").fill("Casey");
      await host.locator("#create-game-name").fill("Host browser only");
      await fillBuyIn(host, "20");
      await host.getByRole("button", { name: "Start game" }).click();
      await expect(host).toHaveURL(/\/game\/[A-Z0-9]+$/);
      const code = host.url().split("/").at(-1)!;

      await guest.goto("/join");
      await guest.locator("#join-code").fill(code);
      const localScope = guest.getByRole("form", { name: "Join a game" }).getByText(
        "Only tables saved in this browser work here. To join from another device, ask the host for a table with live sync.",
        { exact: true },
      );
      await expect(localScope).toBeVisible();
      expect(await localScope.evaluate((notice) => notice.nextElementSibling?.textContent)).toBe("Join");
      await guest.getByRole("button", { name: "Join", exact: true }).click();
      await expect(guest.getByRole("alert").filter({ hasText: "Game not found" })).toContainText("Game not found. Check the code and try again.");
      await expect(guest.locator("#join-code")).toBeFocused();
      await expect(guest.locator("#join-code")).toHaveValue(code);
    } finally {
      await guestContext.close();
      await hostContext.close();
    }
  });

  for (const remembered of [null, "Robin"]) {
    test(`keeps a name typed the instant the box appears, ${remembered ? "over a remembered name" : "on a new phone"}`, async ({ page }) => {
      await page.goto("/create");
      await page.locator("#create-name").fill("Casey");
      await page.locator("#create-game-name").fill("Quick fingers");
      await fillBuyIn(page, "20");
      await page.getByRole("button", { name: "Start game" }).click();
      await expect(page).toHaveURL(/\/game\/[A-Z0-9]+$/);
      const url = page.url();
      await page.evaluate((used) => {
        localStorage.setItem("ante_session_id", crypto.randomUUID());
        if (used) localStorage.setItem("ante_player_name", used);
        else localStorage.removeItem("ante_player_name");
      }, remembered);

      // Types as the box is added to the page, before the screen has done anything else with it.
      await page.addInitScript(() => {
        const observer = new MutationObserver(() => {
          const input = document.querySelector<HTMLInputElement>("#join-prompt-name");
          if (!input) return;
          observer.disconnect();
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Jordan");
          input.dispatchEvent(new Event("input", { bubbles: true }));
        });
        observer.observe(document, { childList: true, subtree: true });
      });
      await page.goto(url);

      // By the time Join answers, the screen has finished setting itself up.
      await expect(page.getByLabel("Your name")).toHaveValue("Jordan");
      await page.getByRole("button", { name: "Join for $20" }).click();
      await expect(page.getByRole("heading", { name: "Waiting for Casey" })).toBeVisible();
      expect((await readLocalLedger(page, url.split("/").at(-1)!)).players.map((player) => player.name)).toEqual(["Casey", "Jordan"]);
    });
  }

  test("requires a table preview before recording a pending opening buy-in", async ({ page }, testInfo) => {
    await page.goto("/create");
    await page.locator("#create-name").fill("Casey");
    await page.locator("#create-game-name").fill("Preview required");
    await fillBuyIn(page, "37");
    await page.getByRole("button", { name: "Start game" }).click();
    await expect(page).toHaveURL(/\/game\/[A-Z0-9]+$/);
    const code = page.url().split("/").at(-1)!;

    await page.evaluate(() => localStorage.setItem("ante_session_id", crypto.randomUUID()));
    await page.goto("/join");
    await page.locator("#join-code").fill(code);
    await page.getByRole("button", { name: "Join", exact: true }).click();

    await expect(page.getByRole("heading", { name: "Join Preview required" })).toBeVisible();
    await expect(page.getByText("Casey is hosting, 1 player")).toBeVisible();
    await expect(page.getByText("Buy-in is $37. Casey approves it on their phone.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Join without a buy-in" })).toBeEnabled();
    await page.getByLabel("Your name").press("Enter");
    expect((await readLocalLedger(page, code)).players.map((player) => player.name)).toEqual(["Casey"]);
    await page.screenshot({ path: testInfo.outputPath("join-preview.png"), fullPage: true });

    await page.getByLabel("Your name").fill("Jordan");
    await page.getByRole("button", { name: "Join for $37" }).click();
    await expect(page).toHaveURL(new RegExp(`/game/${code}$`));
    await expect(page.getByRole("heading", { name: "Waiting for Casey" })).toBeVisible();
    await expect(page.getByText("Ask them to tap Approve.")).toBeVisible();
    await expect(page.locator('[data-ace="wait"]')).toBeVisible();

    // The host's answer, written the way another phone would leave it.
    const answer = async (verified: boolean | null) => {
      await page.evaluate((approve) => {
        const store = JSON.parse(localStorage.getItem("ante_store")!);
        store.buyIns = approve === null ? [] : store.buyIns.map((entry: BuyIn) => ({ ...entry, verified: approve }));
        localStorage.setItem("ante_store", JSON.stringify(store));
      }, verified);
      await page.reload();
    };
    await answer(null);
    await expect(page.getByRole("heading", { name: "Casey said no" })).toBeVisible();
    await expect(page.locator("svg.ace")).toHaveAttribute("data-ace", "worry");
    await page.getByRole("button", { name: "Ask again for $37" }).click();
    await expect(page.getByRole("heading", { name: "Waiting for Casey" })).toBeVisible();

    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("button", { name: "Buy in for $37" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Preview required" })).toBeFocused();
    const ledger = await readLocalLedger(page, code);
    expect(ledger.buyIns).toEqual([]);
    expect(ledger.events.at(-1)).toMatchObject({ event_type: "buy_in_removed", metadata: { withdrawn: true } });

    // Once at the table, a later request is answered there.
    await page.getByRole("button", { name: "Buy in for $37" }).click();
    await page.getByRole("dialog", { name: "Buy in" }).getByRole("button", { name: "Ask Casey to approve" }).click();
    await expect(page.getByText("Waiting for Casey to approve $37")).toBeVisible();
    await answer(true);
    await expect(page.getByRole("button", { name: "Rebuy" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Waiting for Casey" })).toHaveCount(0);

    // An approval the host takes back leaves them waiting again, not refused.
    await page.evaluate(() => localStorage.setItem("ante_session_id", crypto.randomUUID()));
    await page.goto(`/game/${code}`);
    await page.getByLabel("Your name").fill("Robin");
    await page.getByRole("button", { name: "Join for $37" }).click();
    await expect(page.getByRole("heading", { name: "Waiting for Casey" })).toBeVisible();
    const approve = async (approved: boolean) => {
      await page.evaluate((verified) => {
        const store = JSON.parse(localStorage.getItem("ante_store")!);
        const entry = store.buyIns.at(-1);
        entry.verified = verified;
        store.events = store.events.filter((event: GameEvent) => event.event_type !== "buy_in_verified");
        if (verified) store.events.push({ id: "approval", game_id: entry.game_id, event_type: "buy_in_verified", actor_player_id: null,
          subject_player_id: entry.player_id, amount: entry.amount, metadata: { buy_in_id: entry.id }, created_at: new Date().toISOString() });
        localStorage.setItem("ante_store", JSON.stringify(store));
      }, approved);
      await page.reload();
    };
    await approve(true);
    await expect(page.getByRole("button", { name: "Rebuy" })).toBeVisible();
    await approve(false);
    await expect(page.getByRole("heading", { name: "Waiting for Casey" })).toBeVisible();
  });

});

async function readLocalLedger(page: import("@playwright/test").Page, code: string) {
  return page.evaluate((gameCode) => {
    const store = JSON.parse(localStorage.getItem("ante_store")!) as {
      games: Game[]; players: Player[]; buyIns: BuyIn[]; events: GameEvent[];
    };
    const gameId = store.games.find((game) => game.code === gameCode)?.id;
    return {
      players: store.players.filter((player) => player.game_id === gameId),
      buyIns: store.buyIns.filter((buyIn) => buyIn.game_id === gameId),
      events: store.events.filter((event) => event.game_id === gameId),
    };
  }, code);
}

test("the table edge with Ace takes only spare room, under everything else", async ({ page }) => {
  const scene = page.locator(".ace-scene");
  const ace = scene.locator(".ace");
  const start = page.getByRole("button", { name: "Start game", exact: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/create");
  await expect(ace).toBeVisible();
  await expect(page.locator("svg.ace")).toHaveCount(1);
  const below = (await start.boundingBox())!;
  expect((await ace.boundingBox())!.y).toBeGreaterThan(below.y + below.height);
  // It adds no scrolling of its own.
  expect(await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight])).toEqual([390, 844]);

  for (const height of [568, 330]) {
    await page.setViewportSize({ width: 320, height });
    await expect(ace).toBeHidden();
  }
});

test("/join has one Ace, under everything else, larger on a tall phone and on a wide screen", async ({ page }) => {
  const ace = page.locator(".ace-scene .ace");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/join");
  await expect(ace).toBeVisible();
  await expect(page.locator("svg.ace")).toHaveCount(1);
  const above = (await page.getByRole("button", { name: "Join", exact: true }).boundingBox())!;
  expect((await ace.boundingBox())!.y).toBeGreaterThan(above.y + above.height);
  expect((await ace.boundingBox())!.width).toBeGreaterThanOrEqual(128);
  expect(await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight])).toEqual([390, 844]);

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(async () => (await ace.boundingBox())!.width).toBeGreaterThan(140);
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(800);
});

test("a room that crashes offers to try again, then to update the app, and both lead back", async ({ page }) => {
  // Money can be made to fail to format, which throws while the room draws.
  await page.addInitScript(() => {
    const real = Object.getOwnPropertyDescriptor(Intl.NumberFormat.prototype, "format")!;
    Object.defineProperty(Intl.NumberFormat.prototype, "format", {
      configurable: true,
      get() {
        if (sessionStorage.getItem("broken")) throw new Error("broken");
        return real.get!.call(this);
      },
    });
  });
  await page.goto("/create");
  await page.getByLabel("Your name").fill("Sam");
  await page.getByRole("button", { name: "Start game", exact: true }).click();
  await page.waitForURL(/\/game\/[A-Z0-9]{6}$/);
  const room = page.url();
  const crashed = page.getByRole("heading", { name: "The game could not load" });
  const inPlay = page.getByText("in play");
  const crash = async () => {
    await page.evaluate(() => sessionStorage.setItem("broken", "1"));
    await page.reload();
    await expect(crashed).toBeVisible();
  };
  const mend = () => page.evaluate(() => sessionStorage.removeItem("broken"));

  await crash();
  await expect(page.getByText(/Support code: mp-room-screen-/)).toBeVisible();
  await expect(page.locator("svg.ace")).toHaveAttribute("data-ace", "worry");
  await mend();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(inPlay.first()).toBeVisible();

  await crash();
  await page.getByRole("link", { name: "Still not working? Update the app" }).click();
  await mend();
  await page.getByRole("button", { name: "Refresh and resume game" }).click();
  await expect(inPlay.first()).toBeVisible();
  expect(page.url().startsWith(`${room}?recovery=`)).toBe(true);
});

test("with two games hosted, the newest fills the panel and the older one keeps a plain card", async ({ page }) => {
  const fill = (locator: Locator) => locator.evaluate((element) => getComputedStyle(element).backgroundColor);
  const chip = (game: string) => page.getByRole("button", { name: `Open ${game}` }).getByText("Open", { exact: true });
  const plum = "rgb(90, 42, 107)";
  for (const game of ["Older night", "Newer night"]) {
    await page.goto("/create");
    await page.getByLabel("Name", { exact: true }).fill(game);
    await page.getByLabel("Your name").fill("Sam");
    await page.getByRole("button", { name: "Start game", exact: true }).click();
    await page.waitForURL(/\/game\/[A-Z0-9]{6}$/);
    // Another host for the next one, as one host has one open game.
    await page.evaluate(() => localStorage.removeItem("ante_session_id"));
  }
  await page.goto("/");
  // Signed out, the device hosted both under different seats, so both are joined games here.
  await expect(page.getByRole("button", { name: /^Open / })).toHaveCount(2);
  await expect.poll(() => fill(chip("Newer night"))).toBe(plum);
  expect(await fill(chip("Older night"))).not.toBe(plum);
});
