import { expect, type Page } from "@playwright/test";
import type { BuyIn, CashOut, Game, Player } from "../../lib/types";

const NAMES = ["Maya", "Sam", "Jordan", "Riley", "Alex", "Priya", "Chen", "Diego", "Noor", "Kofi", "Ana", "Ben", "Yuki", "Omar", "Lena", "Ravi", "Tess", "Marco", "Ines", "Paul", "Zuri", "Ivan", "Hana", "Theo", "Mina"];
const DAY = 24 * 60 * 60 * 1000;

export type Screen = "live" | "count" | "mismatch" | "payments" | "guest payments" | "result" | "past";

/** A table kept on this device, seeded at one screen: everyone put in $20, half finished with nothing and half doubled. */
export async function openTable(page: Page, screen: Screen, size: number) {
  const names = NAMES.slice(0, size);
  const ended = screen !== "live" && screen !== "count" && screen !== "mismatch";
  const at = new Date(Date.now() - (screen === "past" ? 5 * DAY : 0)).toISOString();
  const bank = screen === "payments";
  const game: Game = {
    id: "lists", code: "LST234", name: "Friday Night", host_name: names[0], host_session_id: "seat-0", host_user_id: null,
    host_is_anonymous: false, buy_in_amount: 20, status: ended ? "ended" : screen === "live" ? "active" : "settling", created_at: at, expires_at: null,
    ended_at: ended ? at : null, settlement_mode: ended ? (bank ? "bank" : "min") : null,
    settlement_bank_player_id: bank ? "0" : null,
  };
  const players: Player[] = names.map((name, index) => ({
    id: String(index), game_id: game.id, name, joined_at: at, is_host: index === 0, left_at: null,
    session_id: `seat-${index}`, user_id: null,
  }));
  const buyIns: BuyIn[] = players.map(({ id }) => ({
    id: `in-${id}`, game_id: game.id, player_id: id, amount: 20, type: "buy_in", verified: true, fronted_by_player_id: null, created_at: at,
  }));
  // The last of an odd table breaks even, as does player 1, who then has nothing to pay.
  const even = new Set(screen === "result" ? [1, 2] : size % 2 ? [size - 1] : []);
  const playing = players.map((_, index) => index).filter((index) => !even.has(index));
  const chips = (index: number) => even.has(index) ? 20 : playing.indexOf(index) % 2 ? 0 : 40;
  const counted = screen === "live" ? 0 : screen === "count" ? Math.floor(size / 2) : size;
  const cashOuts: CashOut[] = players.slice(0, counted).map(({ id }, index) => ({
    id: `out-${id}`, game_id: game.id, player_id: id, amount: chips(index) + (screen === "mismatch" && index === 0 ? 20 : 0), created_at: at,
  }));
  const viewer = screen === "guest payments" || screen === "result" ? 1 : 0;
  await page.addInitScript(({ store, session }) => {
    if (localStorage.getItem("ante_store")) return;
    localStorage.setItem("ante_store", JSON.stringify(store));
    localStorage.setItem("ante_session_id", session);
    localStorage.setItem("mainpot_worked_out_lists", "1");
  }, { store: { games: [game], players, buyIns, earlyCashOuts: [], cashOuts, events: [], feedback: [] }, session: `seat-${viewer}` });
  await page.goto("/game/LST234");
  await expect(page.locator("#active-table-heading")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}
