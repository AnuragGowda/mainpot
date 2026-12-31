import { expect, test, type Page } from "@playwright/test";
import type { BuyIn, CashOut, EarlyCashOut, Game, Player } from "../../lib/types";

test.use({ viewport: { width: 390, height: 664 } });

const HOUR = 60 * 60 * 1000;

interface Table {
  code: string;
  name: string;
  status: Game["status"];
  hoursAgo?: number;
  /** Cash-outs by seat, for a finished table. */
  chips?: number[];
  unverified?: boolean;
  leftEarly?: boolean;
  hostSitsOut?: boolean;
}

function rows({ code, name, status, hoursAgo = 1, chips, unverified, leftEarly, hostSitsOut }: Table) {
  const at = new Date(Date.now() - hoursAgo * HOUR).toISOString();
  const ended = status === "ended";
  const game: Game = {
    id: code, code, name, host_name: "Maya", host_session_id: "seat-0", host_user_id: null, host_is_anonymous: false,
    buy_in_amount: 20, status, created_at: at, expires_at: null, ended_at: ended ? at : null,
    settlement_mode: "min", settlement_bank_player_id: null,
  };
  const players: Player[] = ["Maya", "Sam", "Jordan"].map((player, seat) => ({
    id: `${code}-${seat}`, game_id: code, name: player, joined_at: at, is_host: seat === 0, left_at: null,
    session_id: `seat-${seat}`, user_id: null,
  }));
  const buyIns: BuyIn[] = players.slice(hostSitsOut ? 1 : 0).map(({ id }, seat) => ({
    id: `in-${id}`, game_id: code, player_id: id, amount: 20, type: "buy_in", verified: !(unverified && id.endsWith("-2")),
    fronted_by_player_id: null, created_at: at,
  }));
  const cashOuts: CashOut[] = (chips ?? []).map((amount, seat) => ({
    id: `out-${players[seat].id}`, game_id: code, player_id: players[seat].id, amount, created_at: at,
  }));
  const earlyCashOuts = leftEarly ? [{
    id: `early-${code}`, game_id: code, player_id: players[2].id, bank_player_id: players[0].id, amount: 30,
    net_amount: 10, status: "locked", requested_at: at, locked_at: at, created_at: at,
  } as unknown as EarlyCashOut] : [];
  return { game, players, buyIns, cashOuts, earlyCashOuts };
}

/** Keeps these tables on the device, as the player in `seat`. */
async function seed(page: Page, tables: Table[], seat = 0) {
  const all = tables.map(rows);
  await page.addInitScript(({ store, codes, session }) => {
    if (localStorage.getItem("ante_store")) return;
    localStorage.setItem("ante_store", JSON.stringify(store));
    localStorage.setItem("ante_session_id", session);
    localStorage.setItem("ante_active_games", JSON.stringify(codes));
  }, {
    store: {
      games: all.map((table) => table.game), players: all.flatMap((table) => table.players),
      buyIns: all.flatMap((table) => table.buyIns), cashOuts: all.flatMap((table) => table.cashOuts),
      earlyCashOuts: all.flatMap((table) => table.earlyCashOuts), events: [], feedback: [],
    },
    codes: tables.map((table) => table.code),
    session: `seat-${seat}`,
  });
}

const friday: Table = { code: "FRI234", name: "Friday Night", status: "ended", chips: [60, 0, 0] };
const running: Table = { code: "RUN234", name: "Friday Night", status: "active" };
const heading = (page: Page, name: string) => page.getByRole("heading", { name });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const form = (page: Page) => page.getByRole("form", { name: "Game details" });
const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("ante_store")!));
const oneScreen = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBe(0);

test("a finished game with payments left is closed before the next one, and can be unmarked", async ({ page }) => {
  await seed(page, [friday]);
  await page.goto("/create?name=Again&buyin=50");
  await expect(heading(page, "Friday Night is still open")).toBeVisible();
  await expect(page.getByText("Close it before you host another. 2 payments aren't marked paid yet.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Open Friday Night" })).toHaveAttribute("href", "/game/FRI234");
  await expect(form(page)).toHaveCount(0);
  await oneScreen(page);

  await button(page, "Mark all paid and close").click();
  await expect(page.getByRole("textbox", { name: "Name", exact: true })).toHaveValue("Again");
  await expect(button(page, "$50")).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/\/create\?name=Again&buyin=50$/);

  await page.goto("/game/FRI234");
  await button(page, "Payments").click();
  await expect(button(page, "Fix a count")).toHaveCount(0);
  const marked = page.getByRole("checkbox", { checked: true });
  for (const left of [1, 0]) {
    await marked.first().click();
    await expect(marked).toHaveCount(left);
  }
  await expect(button(page, "Fix a count")).toBeVisible();
});

test("a game you only joined does not stop you hosting", async ({ page }) => {
  await seed(page, [friday, running], 1);
  await page.goto("/create");
  await expect(button(page, "Start game")).toBeEnabled();
  await expect(page.getByText("is still open")).toHaveCount(0);
});

test("a forgotten game closes even, after asking once, and the count can still be fixed", async ({ page }) => {
  await seed(page, [running]);
  await page.goto("/create");
  await expect(heading(page, "Friday Night is still open")).toBeVisible();
  await expect(page.getByRole("link", { name: "Open Friday Night" })).toBeVisible();

  await button(page, "Close it, nobody won or lost").click();
  await expect(page.getByText("Everyone gets back what they put in.")).toBeVisible();
  await oneScreen(page);
  await button(page, "Keep it open").click();
  expect((await stored(page)).games[0].status).toBe("active");

  await button(page, "Close it, nobody won or lost").click();
  await button(page, "Close it").click();
  await expect(form(page)).toBeVisible();
  const store = await stored(page);
  expect(store.games[0].status).toBe("ended");
  expect(store.cashOuts.map((row: CashOut) => row.amount)).toEqual([20, 20, 20]);

  await page.goto("/game/RUN234");
  await expect(button(page, "Fix a count")).toBeVisible();
});

for (const [why, table] of [
  ["a request is waiting", { ...running, unverified: true }],
  ["someone left early", { ...running, leftEarly: true }],
] as const) {
  test(`when ${why}, the only way on is to open the game`, async ({ page }) => {
    await seed(page, [table]);
    await page.goto("/create");
    await expect(page.getByRole("link", { name: "Open Friday Night" })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expect(button(page, "Close it, nobody won or lost")).toHaveCount(0);
  });
}

test("two old games are closed newest first", async ({ page }) => {
  await seed(page, [{ ...friday, code: "OLD234", name: "Older Night", hoursAgo: 20 }, { ...friday, name: "Newer Night" }]);
  await page.goto("/create");
  await expect(heading(page, "Newer Night is still open")).toBeVisible();
  await button(page, "Mark all paid and close").click();
  await expect(heading(page, "Older Night is still open")).toBeVisible();
  await button(page, "Mark all paid and close").click();
  await expect(form(page)).toBeVisible();
});

test("a game that cannot be read never locks you out", async ({ page }) => {
  await seed(page, [friday]);
  await page.addInitScript(() => {
    const read = Storage.prototype.getItem;
    // Its payment marks cannot be read.
    Storage.prototype.getItem = function (key) {
      return key.includes("FRI234") ? "{" : read.call(this, key);
    };
  });
  await page.goto("/create");
  await page.locator("#create-name").fill("Maya");
  await button(page, "Start game").click();
  await expect(page).toHaveURL(/\/game\/(?!FRI234)[A-Z0-9]+$/);
});

test("Start checks once more", async ({ page }) => {
  await page.goto("/create");
  await page.locator("#create-name").fill("Maya");
  await expect(button(page, "Start game")).toBeEnabled();
  // Hosted meanwhile, in another tab.
  const elsewhere = rows(running);
  await page.evaluate((table) => {
    localStorage.setItem("ante_session_id", "seat-0");
    localStorage.setItem("ante_store", JSON.stringify({
      games: [table.game], players: table.players, buyIns: table.buyIns, cashOuts: [], earlyCashOuts: [], events: [], feedback: [],
    }));
    localStorage.setItem("ante_active_games", JSON.stringify([table.game.code]));
  }, elsewhere);
  await button(page, "Start game").click();
  await expect(heading(page, "Friday Night is still open")).toBeVisible();
  expect((await stored(page)).games).toHaveLength(1);
});

const panel = (page: Page, name: string) => page.getByRole("region", { name });

test("Home shows the game you host in place of Host a game, and closing it brings that back", async ({ page }) => {
  await seed(page, [running]);
  await page.goto("/");
  const own = panel(page, "Friday Night");
  await expect(own).toContainText("Still open");
  await expect(button(page, "Start")).toHaveCount(0);
  await expect(panel(page, "Open games")).toHaveCount(0);
  await button(page, "Close it, nobody won or lost").click();
  await expect(page.getByRole("dialog")).toContainText("Everyone gets back what they put in.");
  await button(page, "Keep it open").click();
  await button(page, "Close it, nobody won or lost").click();
  await button(page, "Close it").click();
  await expect(button(page, "Start")).toBeVisible();
  await expect(own).toHaveCount(0);
});

test("Home marks what is left paid and closes", async ({ page }) => {
  await seed(page, [friday]);
  await page.goto("/");
  await expect(panel(page, "Friday Night")).toContainText("Still open, 2 payments left");
  await button(page, "Mark all paid and close").click();
  await expect(button(page, "Start")).toBeVisible();
});

test("a game you only joined leaves Home's Start, which makes one game under this device's name", async ({ page }) => {
  await seed(page, [running], 1);
  await page.addInitScript(() => localStorage.setItem("ante_player_name", "Sam"));
  await page.goto("/");
  await expect(panel(page, "Open games")).toContainText("Friday Night");
  await button(page, "$50").click();
  await button(page, "Start").dblclick();
  await expect(page).toHaveURL(/\/game\/(?!RUN234)[A-Z0-9]{6}$/);
  const { games, players } = await stored(page);
  expect(games).toHaveLength(2);
  expect(games[1].buy_in_amount).toBe(50);
  expect(players.at(-1).name).toBe("Sam");
});

test("Home's Start with no name yet goes to /create with the buy-in", async ({ page }) => {
  await seed(page, [running], 1);
  await page.goto("/");
  await button(page, "$10").click();
  await button(page, "Start").click();
  await expect(page).toHaveURL(/\/create\?buyin=10$/);
  await expect(button(page, "$10")).toHaveAttribute("aria-pressed", "true");
});

const marksKey = "ante_settlement_payments_FRI234";
const earlier = `min:FRI234-1:FRI234-0:20.00`;
const marks = (page: Page) => page.evaluate((key) => (JSON.parse(localStorage.getItem(key) ?? "[]") as { key: string; settled: boolean }[])
  .filter((mark) => mark.settled).map((mark) => mark.key), marksKey);

for (const [where, path] of [["/create", "/create"], ["Home", "/"]]) {
  test(`on ${where}, Undo after Mark all paid and close unmarks only what that tap marked`, async ({ page }) => {
    await page.addInitScript(({ key, mark }) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify([{ key: mark, settled: true }]));
    }, { key: marksKey, mark: earlier });
    await seed(page, [friday]);
    await page.goto(path);
    await button(page, "Mark all paid and close").click();
    await expect(page.getByText("Friday Night closed, 1 payment marked paid")).toBeVisible();
    const next = where === "Home" ? button(page, "Start") : button(page, "Start game");
    // The bar stays, and covers neither the button nor the next step.
    await page.waitForTimeout(7_000);
    await next.click({ trial: true });
    await button(page, "Undo").click();
    await expect(where === "Home" ? panel(page, "Friday Night") : heading(page, "Friday Night is still open")).toContainText(where === "Home" ? "Still open, 1 payment left" : "Friday Night");
    expect(await marks(page)).toEqual([earlier]);
    expect(await page.evaluate(() => localStorage.getItem("ante_active_games"))).toContain("FRI234");
    await expect(button(page, "Undo")).toHaveCount(0);
  });
}

for (const [where, path] of [["/create", "/create"], ["Home", "/"]]) {
  test(`on ${where}, marks that stopped halfway can be undone too`, async ({ page }) => {
    await seed(page, [friday]);
    await page.addInitScript((key) => {
      const write = Storage.prototype.setItem;
      let writes = 0;
      Storage.prototype.setItem = function (name, value) {
        if (name === key && ++writes === 2) throw new Error("Connection lost.");
        write.call(this, name, value);
      };
    }, marksKey);
    await page.goto(path);
    await button(page, "Mark all paid and close").click();
    await expect(page.getByText("1 of 2 payments marked paid")).toBeVisible();
    expect(await marks(page)).toHaveLength(1);
    // The game is still open, and the bar does not cover the way back into it.
    const open = where === "Home" ? button(page, "Open") : page.getByRole("link", { name: "Open Friday Night" });
    await open.click({ trial: true });
    await button(page, "Undo").click();
    await expect.poll(() => marks(page)).toEqual([]);
    await expect(button(page, "Undo")).toHaveCount(0);
  });
}

for (const [who, table, offered] of [
  ["someone who bought in counted at $0", { chips: [0] }, 0],
  ["someone counted at $10", { chips: [10] }, 0],
  ["only a host who never bought in at $0", { chips: [0], hostSitsOut: true }, 1],
] as const) {
  test(`with ${who}, the quick close is offered ${offered} times`, async ({ page }) => {
    await seed(page, [{ ...running, status: "settling", ...table, chips: [...table.chips] }]);
    await page.goto("/create");
    await expect(page.getByRole("link", { name: "Open Friday Night" })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expect(button(page, "Close it, nobody won or lost")).toHaveCount(offered);
  });
}
