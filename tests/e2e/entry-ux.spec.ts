import { expect, test } from "@playwright/test";
import { seat, fillBuyIn } from "./room-helpers";
import { readFileSync } from "node:fs";
import { createDeviceContext } from "./device-context";
import type { BuyIn, Game, GameEvent, Player } from "../../lib/types";

test.describe("entry safeguards", () => {
  test.use({ serviceWorkers: "block" });

  test("keeps wrapped roster names aligned with their checkboxes", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/create");
    await openRegulars(page);
    await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
    const name = "Alexandria Fitzsimons-Waterson";
    const draft = page.getByLabel("New player", { exact: true });
    await draft.fill(name);
    await draft.press("Enter");
    const check = page.getByRole("checkbox", { name, exact: true });
    await expect(check).toBeChecked();
    await check.focus();
    await expect(check).toBeFocused();
    // Sample both rectangles in the same viewport before focus scrolling can move either.
    const geometry = await check.evaluate((input) => {
      const name = input.closest("label")?.querySelector("bdi");
      if (!name) throw new Error("The roster checkbox must label a player name.");
      const checkbox = input.getBoundingClientRect();
      const playerName = name.getBoundingClientRect();
      return {
        checkboxTop: checkbox.top,
        nameTop: playerName.top,
        nameHeight: playerName.height,
        scrollY: window.scrollY,
        scrollWidth: document.documentElement.scrollWidth,
      };
    });
    expect(geometry.nameHeight).toBeGreaterThan(40);
    expect(Math.abs(geometry.checkboxTop - geometry.nameTop), JSON.stringify(geometry)).toBeLessThan(16);
    expect(geometry.scrollWidth).toBe(320);
    await check.press("Space");
    await expect(check).not.toBeChecked();
  });

  test("protects a collapsed draft and a renamed host before opening a table", async ({ page }) => {
    await page.goto("/create");
    const create = page.getByRole("button", { name: "Start game", exact: true });
    const host = page.getByLabel("Your name");
    const draft = page.getByLabel("New player");
    await host.fill("Casey");
    await page.locator("#create-game-name").fill("Friday");
    await fillBuyIn(page, "20.005");
    await fillBuyIn(page, "20.05");
    const summary = page.getByText("Add regulars (optional)", { exact: true });
    await page.getByText("More options", { exact: true }).click();
    await summary.click();
    await draft.fill("Taylor");
    await summary.click();
    await create.click();
    await expect(draft).toBeFocused();
    await expect(draft).toHaveAccessibleDescription(/Include player/);
    await draft.press("Enter");
    await host.fill("ＴＡＹＬＯＲ");
    await create.click();
    await expect(host).toBeFocused();
    await expect(host).toHaveAccessibleDescription(/host seat/);
    await host.fill("Casey");
    await create.click();
    await expect(seat(page, "Taylor")).toContainText("$0");
    await expect(seat(page, "Casey")).toContainText("$20.05");
  });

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

  test("creates a rematch with selected regulars and a newcomer, each with zero opening entries", async ({ page }) => {
    await page.goto("/create");
    await page.getByLabel("Your name").fill("Casey");
    await page.locator("#create-game-name").fill("Friday night");
    await fillBuyIn(page, "20");
    await openRegulars(page);
    for (const name of ["Jordan", "Alex"]) {
      await page.getByLabel("New player").fill(name);
      await page.getByRole("button", { name: "Include player" }).click();
    }
    await page.getByRole("button", { name: "Start game" }).click();
    await expect(page).toHaveURL(/\/game\/[A-Z0-9]+$/);
    const oldCode = page.url().split("/").at(-1)!;

    // Use a finished local fixture with an old verified money entry. The
    // rematch must carry names only from this game.
    await page.evaluate((code) => {
      const store = JSON.parse(localStorage.getItem("ante_store")!) as {
        games: Game[]; players: Player[]; buyIns: BuyIn[];
      };
      const game = store.games.find((item) => item.code === code)!;
      game.status = "ended";
      game.ended_at = new Date().toISOString();
      const player = store.players.find((item) => item.game_id === game.id && item.name === "Jordan")!;
      store.buyIns.push({
        id: crypto.randomUUID(), game_id: game.id, player_id: player.id, amount: 60,
        type: "buy_in", fronted_by_player_id: null, verified: true, created_at: game.ended_at,
      });
      localStorage.setItem("ante_store", JSON.stringify(store));
    }, oldCode);

    await page.goto(`/create?name=Friday%20again&buyin=20&rematch=${oldCode}`);
    await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Friday again");
    await expect(page.getByRole("checkbox", { name: "Alex", exact: true })).not.toBeChecked();
    await page.getByRole("checkbox", { name: "Jordan", exact: true }).check();
    await page.getByRole("checkbox", { name: "Jordan", exact: true }).uncheck();
    await page.getByRole("checkbox", { name: "Jordan", exact: true }).check();
    const alex = page.getByRole("checkbox", { name: "Alex", exact: true });
    await alex.check();
    await alex.uncheck();
    await page.getByLabel("New player").fill("Ｊｏｒｄａｎ");
    await page.getByRole("button", { name: "Include player" }).click();
    await expect(page.getByText("This player is already included.")).toBeVisible();
    await page.getByLabel("New player").fill("Taylor");
    await page.getByLabel("New player").press("Enter");
    await page.getByLabel("Add my opening buy-in").uncheck();
    await page.getByRole("button", { name: "Start game" }).click();
    await expect(page).toHaveURL(/\/game\/[A-Z0-9]+$/);
    const code = page.url().split("/").at(-1)!;
    const ledger = await readLocalLedger(page, code);
    expect(ledger.players.map((player) => player.name).sort()).toEqual(["Casey", "Jordan", "Taylor"]);
    expect(ledger.players.filter((player) => !player.is_host)).toMatchObject([
      { user_id: null, session_id: null },
      { user_id: null, session_id: null },
    ]);
    expect(ledger.buyIns).toEqual([]);
    expect(ledger.events.filter((event) => event.event_type === "buy_in_added")).toEqual([]);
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

  test("keeps all eleven rematch suggestions within 320px and selects long names with the keyboard", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/create");
    await page.locator("#create-name").fill("Casey");
    await page.locator("#create-game-name").fill("Rematch setup");
    await fillBuyIn(page, "20");
    await page.getByRole("button", { name: "Start game" }).click();
    await expect(page).toHaveURL(/\/game\/[A-Z0-9]+$/);
    const code = page.url().split("/").at(-1)!;
    const names = [
      "KonstantinOberhauserWettstenWren", "KonstantinOberhauserWettstenWolf",
      "نور الهدى عبد الرحمن", "Đặng Thị Ngọc Hân", "王秀英", "Jo", "👩🏽‍💻 Priya",
      "Seán O'Brien-Ó Súilleabháin", "María José de la Cruz", "Ólafur Darri Ólafsson", "🦊 Fox",
    ];
    await page.evaluate(({ code, names }) => {
      const store = JSON.parse(localStorage.getItem("ante_store")!) as { games: Game[]; players: Player[] };
      const game = store.games.find((item) => item.code === code)!;
      game.status = "ended";
      game.ended_at = new Date().toISOString();
      for (const name of names) {
        store.players.push({
          id: crypto.randomUUID(), game_id: game.id, name, is_host: false,
          user_id: null, session_id: null, joined_at: game.created_at, left_at: null,
        });
      }
      localStorage.setItem("ante_store", JSON.stringify(store));
    }, { code, names });

    await page.goto(`/create?name=Rematch%20setup&buyin=20&rematch=${code}`);
    await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
    const roster = page.getByRole("group", { name: "Players tonight" });
    await expect(roster.getByRole("checkbox")).toHaveCount(11);
    const first = roster.getByRole("checkbox", { name: names[0], exact: true });
    await first.focus();
    await page.keyboard.press("Space");
    await expect(first).toBeChecked();
    await expect(roster.getByRole("checkbox", { name: names[1], exact: true })).not.toBeChecked();
    await expect(roster.locator("[aria-live=polite]")).toContainText("1 of 11 additional seats selected");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

    await expect(page.locator("html")).toHaveCSS("font-size", "32px");
    await expect(page.getByLabel("Your name", { exact: true })).toHaveValue("Casey");
    await expect(page.getByRole("button", { name: "Start game", exact: true })).toBeInViewport({ ratio: 1 });

    const name = page.getByLabel("New player", { exact: true });
    await name.press("Enter");
    await expect(name).toBeFocused();
    await expect(name).toHaveAccessibleDescription("Enter a player name.");
    const message = page.locator("#create-regular-error");
    await expect.poll(() => message.evaluate((element) => {
      const dock = document.querySelector('[data-focus-obstacle="bottom"]');
      const bounds = element.getBoundingClientRect();
      return Boolean(dock && bounds.top >= 0 && bounds.bottom <= dock.getBoundingClientRect().top);
    })).toBe(true);
  });

  test("allows direct and code guests to join before a buy-in, with only one later request", async ({ page }) => {
    await page.goto("/create");
    await page.locator("#create-name").fill("Casey");
    await page.locator("#create-game-name").fill("Seat first");
    await fillBuyIn(page, "20");
    await page.getByText("More options", { exact: true }).click();
    await page.getByLabel("Add my opening buy-in").uncheck();
    await page.getByText("Add regulars (optional)", { exact: true }).click();
    await page.getByLabel("New player").fill("Jordan Doe");
    await page.getByRole("button", { name: "Include player" }).click();
    await page.getByRole("button", { name: "Start game" }).click();
    await expect(page).toHaveURL(/\/game\/[A-Z0-9]+$/);
    const code = page.url().split("/").at(-1)!;
    await page.evaluate(() => localStorage.setItem("ante_session_id", crypto.randomUUID()));
    await page.goto(`/game/${code}`);
    await page.getByLabel("Your name").fill("JORDAN  DOE");
    await page.getByRole("button", { name: "Join without a buy-in" }).click();
    await expect(page.getByText(/that name is already used/i)).toBeVisible();
    await page.getByLabel("Your name").fill("Taylor");
    await page.getByRole("button", { name: "Join without a buy-in" }).click();
    await expect(page.getByRole("button", { name: "Buy in for $20" })).toBeVisible();
    expect((await readLocalLedger(page, code)).buyIns).toEqual([]);

    await page.goto("/join");
    await page.getByLabel("Room code").fill(code);
    await page.getByRole("button", { name: "Join", exact: true }).click();
    await expect(page.getByRole("button", { name: "Buy in for $20" })).toBeVisible();
    expect((await readLocalLedger(page, code)).buyIns).toEqual([]);

    await page.evaluate(() => localStorage.setItem("ante_session_id", crypto.randomUUID()));
    await page.goto("/join");
    await page.getByLabel("Room code").fill(code);
    await page.getByRole("button", { name: "Join", exact: true }).click();
    await page.getByLabel("Your name").fill("Sam");
    await page.getByRole("button", { name: "Join without a buy-in" }).click();
    await expect(page.getByRole("button", { name: "Buy in for $20" })).toBeVisible();
    expect((await readLocalLedger(page, code)).buyIns).toEqual([]);
    await page.getByRole("button", { name: "Buy in for $20" }).click();
    await page.getByRole("button", { name: "Ask Casey to approve" }).click();
    await expect(page.getByText("Waiting for Casey to approve $20")).toBeVisible();
    const ledger = await readLocalLedger(page, code);
    expect(ledger.players.map((player) => player.name).sort()).toEqual(["Casey", "Jordan Doe", "Sam", "Taylor"]);
    expect(ledger.buyIns).toMatchObject([
      { player_id: ledger.players.find((player) => player.name === "Sam")?.id, amount: 20, verified: false },
    ]);
    expect(ledger.events.filter((event) => event.event_type === "buy_in_added")).toHaveLength(1);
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
    await expect(page.getByText("They got your request on their phone.")).toBeVisible();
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

async function openRegulars(page: import("@playwright/test").Page) {
  await page.getByText("More options", { exact: true }).click();
  await page.getByText("Add regulars (optional)", { exact: true }).click();
}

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
