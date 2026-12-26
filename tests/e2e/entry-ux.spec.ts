import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createDeviceContext } from "./device-context";
import type { BuyIn, Game, GameEvent, Player } from "../../lib/types";

test.describe("entry and calculator safeguards", () => {
  test.use({ serviceWorkers: "block" });

  test("keeps wrapped roster names aligned with their checkboxes", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/create");
    await page.getByText("Add regulars (optional)", { exact: true }).press("Enter");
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
    const create = page.getByRole("button", { name: "Create game", exact: true });
    const host = page.getByLabel("Your name");
    const draft = page.getByLabel("New player");
    await host.fill("Casey");
    await page.locator("#create-game-name").fill("Friday");
    await page.locator("#create-buy-in").fill("20.005");
    await expect(page.locator("#host-playing-help")).toHaveCount(0);
    await page.locator("#create-buy-in").fill("20.05");
    const summary = page.getByText("Add regulars (optional)", { exact: true });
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
    await expect(page.getByText(/Use Manage to record/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Manage Taylor" })).toBeVisible();
    await expect(page.locator("#player-list li").filter({ hasText: "Taylor" })).toContainText("$0.00");
    await expect(page.locator("#player-list li").filter({ hasText: "Casey" })).toContainText("$20.05");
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
    const create = page.getByRole("button", { name: "Create game", exact: true });
    await page.getByLabel("Your name").fill("Casey");
    await page.locator("#create-game-name").fill("Friday");
    await page.locator("#create-buy-in").fill("20");
    await create.click();
    await expect(page.getByRole("alert").filter({ hasText: /not saved/ })).toBeFocused();
    await expect(page).toHaveURL(/\/create$/);
    await page.evaluate(() => sessionStorage.setItem("retry", "true"));
    await create.click();
    await expect(page).toHaveURL(/\/game\/[A-Z0-9]+$/);
    await expect(page.getByText(/Bookmark this page/)).toBeVisible();
    await page.reload();
    await expect(page.locator("#player-list")).toContainText("$20.00");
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
    const submit = page.getByRole("button", { name: "View table details", exact: true });
    await expect(submit).toBeEnabled();

    const code = "HTTP27";
    const title = "Invite regression table";
    const local = await page.getByText(/Only tables saved in this browser/).isVisible();
    const lookups: string[] = [];
    if (local) {
      await page.goto("/create");
      await page.getByLabel("Your name", { exact: true }).fill("Casey");
      await page.getByLabel("Game name", { exact: true }).fill(title);
      await page.getByLabel("Buy-in amount", { exact: true }).fill("20");
      await page.getByRole("button", { name: "Create game", exact: true }).click();
      await expect(page).toHaveURL(/\/game\/[A-Z0-9]+$/);
      await page.evaluate((roomCode) => {
        const store = JSON.parse(localStorage.getItem("ante_store")!) as { games: Game[] };
        store.games[0].code = roomCode;
        localStorage.setItem("ante_store", JSON.stringify(store));
      }, code);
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
    await page.getByLabel("Your name", { exact: true }).fill("Jordan");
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
    await expect(page.getByRole("heading", { name: "Confirm your table" })).toHaveCount(0);
    expect(lookups).toEqual([]);

    await room.pressSequentially(code.toLowerCase());
    await expect(room).toHaveValue(code);
    await room.press("Enter");
    await expect(page.getByRole("heading", { name: title, exact: true })).toBeFocused();
    if (!local) expect(lookups).toEqual([code]);

    await page.getByRole("button", { name: "Change code" }).press("Enter");
    await expect(room).toBeFocused();
    await room.fill("");
    await page.keyboard.insertText(`mainpot.app/game/${code}/?from=fixture`);
    await expect(room).toBeFocused();
    await expect(room).not.toHaveAttribute("aria-invalid", "true");
    if (!local) expect(lookups).toEqual([code]);
    await expect(room).toHaveValue(code);
    await room.press("Enter");
    await expect(page.getByRole("heading", { name: title, exact: true })).toBeFocused();
    if (!local) expect(lookups).toEqual([code, code]);
  });

  test("puts Resume first and opens a fresh table deliberately without losing its draft", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/create");
    const create = page.getByRole("button", { name: "Create game", exact: true });
    const openRoster = page.getByText("Add regulars (optional)", { exact: true });
    await expect(page.getByLabel("New player")).toBeHidden();
    await openRoster.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByLabel("New player")).toBeVisible();
    await expect(page.getByText("0 of 11 additional seats selected")).toHaveClass("sr-only");

    await page.locator("#create-name").fill("Casey");
    await page.locator("#create-game-name").fill("Unfinished table");
    await page.locator("#create-buy-in").fill("20");
    await create.click();
    await expect(page).toHaveURL(/\/game\/[A-Z0-9]+$/);
    const original = page.url();

    await page.goto("/create");
    const resume = page.getByRole("button", { name: "Resume game" });
    const start = page.getByRole("button", { name: "Start a new table" });
    await expect(resume).toBeVisible();
    await expect(create).toBeHidden();
    await expect(page.locator("[data-focus-obstacle=bottom]:visible")).toHaveCount(0);
    await start.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("#create-name")).toBeFocused();
    await expect(resume).toBeHidden();
    await expect(create).toBeInViewport();
    await page.locator("#create-game-name").fill("Second table draft");
    await page.getByRole("button", { name: "Back to unfinished tables" }).click();
    await expect(start).toBeFocused();
    await start.click();
    await expect(page.locator("#create-game-name")).toHaveValue("Second table draft");
    await page.getByRole("button", { name: "Back to unfinished tables" }).click();
    await resume.click();
    await expect(page).toHaveURL(original);

    await page.goto("/create?name=Second%20table&buyin=20");
    await expect(page.locator("#create-game-name")).toHaveValue("Second table");
    await expect(page.locator("#create-buy-in")).toHaveValue("20");
    await create.click();
    await expect(page.getByRole("heading", { name: "Second table" })).toBeVisible();
    await page.goto("/create");
    await expect(page.getByRole("region", { name: "Resume active game" })).toHaveCount(2);
    await page.getByRole("button", { name: "Resume Unfinished table", exact: true }).click();
    await expect(page).toHaveURL(original);
  });

  test("creates a rematch with selected regulars and a newcomer, each with zero opening entries", async ({ page }) => {
    await page.goto("/create");
    await page.getByLabel("Your name").fill("Casey");
    await page.locator("#create-game-name").fill("Friday night");
    await page.locator("#create-buy-in").fill("20");
    await page.getByText("Add regulars (optional)", { exact: true }).click();
    for (const name of ["Jordan", "Alex"]) {
      await page.getByLabel("New player").fill(name);
      await page.getByRole("button", { name: "Include player" }).click();
    }
    await page.getByRole("button", { name: "Create game" }).click();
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
    await expect(page.getByRole("heading", { name: "Set up a rematch", exact: true })).toBeVisible();
    await expect(page.getByText("From Friday night.", { exact: true })).toBeVisible();
    const create = page.getByRole("button", { name: "Create game", exact: true });
    await expect(page.getByText("0 returning players", { exact: true })).toBeVisible();
    await expect(create).toHaveAccessibleDescription("0 returning players selected");
    await page.getByRole("button", { name: "Choose returning players", exact: true }).press("Enter");
    await expect(page.locator("summary#returning-players")).toBeFocused();
    await expect(page.getByLabel("Game name", { exact: true })).toHaveValue("Friday again");
    await expect(page.getByRole("checkbox", { name: "Alex", exact: true })).not.toBeChecked();
    await page.getByRole("checkbox", { name: "Jordan", exact: true }).check();
    await page.getByRole("checkbox", { name: "Jordan", exact: true }).uncheck();
    await page.getByRole("checkbox", { name: "Jordan", exact: true }).check();
    await expect(page.getByText("1 returning player", { exact: true })).toBeVisible();
    await expect(create).toHaveAccessibleDescription("1 returning player selected");
    const alex = page.getByRole("checkbox", { name: "Alex", exact: true });
    await alex.check();
    await expect(page.getByText("2 returning players", { exact: true })).toBeVisible();
    await expect(create).toHaveAccessibleDescription("2 returning players selected");
    await alex.uncheck();
    await page.getByLabel("New player").fill("Ｊｏｒｄａｎ");
    await page.getByRole("button", { name: "Include player" }).click();
    await expect(page.getByText("This player is already included.")).toBeVisible();
    await page.getByLabel("New player").fill("Taylor");
    await page.getByLabel("New player").press("Enter");
    await page.getByLabel("Add my opening buy-in").uncheck();
    await page.getByRole("button", { name: "Create game" }).click();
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
    const game = page.getByRole("textbox", { name: "Game name", exact: true });
    await expect(host).toHaveAttribute("autocomplete", "name");
    await expect(game).toHaveValue(overlongName);
    await host.fill("Morgan");
    await host.press("Tab");
    await expect(game).toBeFocused();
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
    await page.locator("#create-buy-in").fill("20");
    await page.getByRole("button", { name: "Create game" }).click();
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
    const jump = page.getByRole("button", { name: "Choose players", exact: true });
    const create = page.getByRole("button", { name: "Create game", exact: true });
    await expect(jump).toHaveAccessibleDescription("0 returning players selected");
    for (const button of [jump, create]) {
      await expect(button).toBeInViewport({ ratio: 1 });
      await expect.poll(() => button.evaluate((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return element.contains(document.elementFromPoint(x + width / 2, y + height / 2));
      })).toBe(true);
    }
    expect(await page.evaluate(() => window.scrollY)).toBe(0);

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
    await expect(page.getByText("1 returning player", { exact: true })).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("button", { name: "Create game", exact: true })).toBeInViewport({ ratio: 1 });
    await jump.press("Enter");
    const summary = page.locator("summary#returning-players");
    await expect(summary).toBeFocused();
    await expect.poll(() => summary.evaluate((element) => {
      const dock = document.querySelector('[data-focus-obstacle="bottom"]');
      const bounds = element.getBoundingClientRect();
      return Boolean(dock && bounds.top >= 0 && bounds.bottom <= dock.getBoundingClientRect().top);
    })).toBe(true);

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
    await page.locator("#create-buy-in").fill("20");
    await page.getByLabel("Add my opening buy-in").uncheck();
    await page.getByText("Add regulars (optional)", { exact: true }).click();
    await page.getByLabel("New player").fill("Jordan Doe");
    await page.getByRole("button", { name: "Include player" }).click();
    await page.getByRole("button", { name: "Create game" }).click();
    await expect(page).toHaveURL(/\/game\/[A-Z0-9]+$/);
    const code = page.url().split("/").at(-1)!;
    await page.evaluate(() => localStorage.setItem("ante_session_id", crypto.randomUUID()));
    await page.goto(`/game/${code}`);
    await expect(page.getByText(/use your private link/i)).toBeVisible();
    await page.getByLabel("Your name").fill("JORDAN  DOE");
    await page.getByRole("button", { name: "Join without a buy-in" }).click();
    await expect(page.getByText(/that name is already used/i)).toBeVisible();
    await page.getByLabel("Your name").fill("Taylor");
    await page.getByRole("button", { name: "Join without a buy-in" }).click();
    await expect(page.getByRole("button", { name: "Request buy-in · $20.00" })).toBeVisible();
    expect((await readLocalLedger(page, code)).buyIns).toEqual([]);

    await page.goto("/join");
    await page.getByLabel("Room code").fill(code);
    await page.getByRole("button", { name: "View table details" }).click();
    await page.getByRole("button", { name: "Join and request $20.00 buy-in" }).click();
    await expect(page.getByRole("button", { name: "Request buy-in · $20.00" })).toBeVisible();
    expect((await readLocalLedger(page, code)).buyIns).toEqual([]);

    await page.evaluate(() => localStorage.setItem("ante_session_id", crypto.randomUUID()));
    await page.goto("/join");
    await page.getByLabel("Your name").fill("Sam");
    await page.getByLabel("Room code").fill(code);
    await page.getByRole("button", { name: "View table details" }).click();
    await page.getByRole("button", { name: "Join without a buy-in" }).click();
    await expect(page.getByRole("button", { name: "Request buy-in · $20.00" })).toBeVisible();
    expect((await readLocalLedger(page, code)).buyIns).toEqual([]);
    await page.getByRole("button", { name: "Request buy-in · $20.00" }).click();
    await page.getByRole("button", { name: "Request buy-in", exact: true }).click();
    await expect(page.getByText("$20.00 awaiting host confirmation")).toBeVisible();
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
      await host.locator("#create-buy-in").fill("20");
      await host.getByRole("button", { name: "Create game" }).click();
      await expect(host).toHaveURL(/\/game\/[A-Z0-9]+$/);
      const code = host.url().split("/").at(-1)!;

      await guest.goto("/join");
      await guest.locator("#join-name").fill("Jordan");
      await guest.locator("#join-code").fill(code);
      const localScope = guest.getByRole("form", { name: "Join a game" }).getByText(
        "Only tables saved in this browser work here. To join from another device, ask the host for a table with live sync.",
        { exact: true },
      );
      await expect(localScope).toBeVisible();
      expect(await localScope.evaluate((notice) => notice.nextElementSibling?.textContent)).toBe("View table details");
      await guest.getByRole("button", { name: "View table details" }).click();
      await expect(guest.getByRole("alert").filter({ hasText: "Game not found" })).toContainText("Game not found. Check the code and try again.");
      await expect(guest.locator("#join-code")).toBeFocused();
      await expect(guest.locator("#join-name")).toHaveValue("Jordan");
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
    await page.locator("#create-buy-in").fill("37");
    await page.getByRole("button", { name: "Create game" }).click();
    await expect(page).toHaveURL(/\/game\/[A-Z0-9]+$/);
    const code = page.url().split("/").at(-1)!;

    await page.evaluate(() => localStorage.setItem("ante_session_id", crypto.randomUUID()));
    await page.goto("/join");
    await page.locator("#join-name").fill("Jordan");
    await page.locator("#join-code").fill(code);
    await expect(page.getByRole("form", { name: "Join a game" }).getByText(
      "Only tables saved in this browser work here. To join from another device, ask the host for a table with live sync.",
      { exact: true },
    )).toBeVisible();
    await page.getByRole("button", { name: "View table details" }).click();

    const preview = page.getByRole("region", { name: "Confirm table details" });
    await expect(preview.getByText("Both options join in this browser only. Other devices won’t sync.", { exact: true })).toBeVisible();
    await expect(preview.getByRole("button", { name: "Join without a buy-in", exact: true })).toBeEnabled();
    await expect(preview.getByRole("button", { name: "Join and request $37.00 buy-in", exact: true })).toBeEnabled();
    await expect(preview).toContainText("Preview required");
    await expect(preview).toContainText("Casey");
    await expect(preview).toContainText("$37.00");
    await expect(preview).toContainText("The host approves buy-in requests.");
    await expect(page).toHaveURL(/\/join$/);
    await expect(page.getByRole("heading", { name: "Preview required" })).toBeFocused();
    await expect(page.getByLabel("Room code")).toHaveCount(0);
    await page.getByLabel("Your name").press("Enter");
    expect((await readLocalLedger(page, code)).players.map((player) => player.name)).toEqual(["Casey"]);
    await page.screenshot({ path: testInfo.outputPath("join-preview.png"), fullPage: true });

    await preview.getByRole("button", { name: "Change code" }).click();
    await expect(page.locator("#join-code")).toBeFocused();
    await expect(page.locator("#join-code")).toHaveValue(code);
    await expect(page.locator("#join-name")).toHaveValue("Jordan");
    await expect(page.getByRole("textbox", { name: "Room code", exact: true }))
      .toHaveAccessibleDescription("Six characters like ABC234. No 0, 1, I or O.");
    await page.locator("#join-code").fill("DEF234");
    await expect(preview).toHaveCount(0);
    await expect(page.getByRole("button", { name: "View table details" })).toBeVisible();

    await page.locator("#join-code").fill(code);
    await page.getByRole("button", { name: "View table details" }).click();
    await page.getByRole("button", { name: "Join and request $37.00 buy-in" }).click();
    await expect(page).toHaveURL(new RegExp(`/game/${code}$`));
    const pending = page.getByRole("region", { name: "At the table" }).getByRole("listitem").filter({ hasText: "Jordan" });
    await expect(pending).toContainText("Jordan");
    await expect(pending).toContainText("$37.00 awaiting host confirmation");
  });

  test("does not create payment-ready results until every amount is explicit", async ({ page }) => {
    await page.goto("/poker-settlement-calculator");
    await page.getByRole("button", { name: "Clear example" }).click();
    const results = page.locator("#calculator-results");

    await page.getByLabel("Money in for player 1", { exact: true }).fill("20");
    await page.getByLabel("Final stack for player 1", { exact: true }).fill("40");
    await page.getByLabel("Money in for player 2", { exact: true }).fill("20");
    await expect(results).toContainText("Enter money in and a final stack for every player.");
    await expect(results).not.toContainText("Totals match");
    await expect(results).not.toContainText("Payment list");
    await page.screenshot({ path: test.info().outputPath("calculator-incomplete.png"), fullPage: true });

    await page.getByLabel("Final stack for player 2", { exact: true }).fill("0");
    await expect(results).toContainText("Totals match");
    await expect(results).toContainText("Player 2");
    await expect(results).toContainText("$20.00");
  });

  test("shows the same example payments and holds results for an unresolved discrepancy", async ({ page }) => {
    await page.goto("/poker-settlement-calculator");
    const results = page.locator("#calculator-results");
    const payments = results.locator("ol").getByRole("listitem");
    const guide = page.locator("#payments");
    await page.getByRole("tab", { name: "Settle" }).click();
    const walkthrough = page.getByRole("tabpanel");

    for (const [from, to, amount] of [
      ["Alex", "Morgan", "61.25"],
      ["Casey", "Morgan", "31.00"],
      ["Sam", "Jordan", "21.50"],
      ["Casey", "Jordan", "19.00"],
    ]) {
      const payment = new RegExp(`${from}[^$]*${to}[^$]*\\$${amount.replace(".", "\\.")}`);
      await expect(payments.filter({ hasText: payment })).toHaveCount(1);
      await expect(guide.getByRole("listitem").filter({ hasText: payment })).toHaveCount(1);
      await expect(walkthrough).toContainText(payment);
    }

    const caseyBuyIns = page.getByRole("textbox", { name: "Money in for Casey" });
    await caseyBuyIns.fill("40");
    await expect(results).toContainText("Final stacks exceed total buy-ins by $10.00");
    await expect(payments).toHaveCount(0);
    await expect(results.locator("input[type=radio]:checked")).toHaveCount(0);

    await results.getByText("Agreed adjustment", { exact: true }).click();
    await results.getByRole("radio", { name: /adjust all winners proportionally/i }).check();
    await expect(results).toContainText("Adjusted payment preview");
    await expect(payments).toHaveCount(4);

    await caseyBuyIns.fill("50");
    await expect(results).toContainText("Totals match");
    await caseyBuyIns.fill("40");
    await expect(payments).toHaveCount(0);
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
