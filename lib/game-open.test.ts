import { describe, expect, it } from "vitest";
import { closingDay, gameOpenState } from "./game-open";
import { settlementPaymentKey } from "./payments";
import { buildSettlementPlan } from "./settlement-plan";
import type { GameSnapshot } from "./types";

const LOCKED = "2026-12-18T22:00:00.000Z";
const hour = 60 * 60 * 1000;

/** Alex bought in for $40 twice and finished with nothing; Maya and Sam won $40 each. */
function snapshot(status: GameSnapshot["game"]["status"] = "ended"): GameSnapshot {
  const seat = (id: string, name: string, is_host = false) =>
    ({ id, game_id: "g", session_id: id, user_id: null, name, is_host, joined_at: LOCKED, left_at: null });
  const buy = (player_id: string, amount: number) =>
    ({ id: `${player_id}-${amount}`, game_id: "g", player_id, amount, type: "buy_in" as const, fronted_by_player_id: null, verified: true, created_at: LOCKED });
  const out = (player_id: string, amount: number) => ({ id: `out-${player_id}`, game_id: "g", player_id, amount, created_at: LOCKED });
  return {
    game: {
      id: "g", code: "ABC234", name: "Friday Night", host_user_id: null, host_session_id: "sam", host_name: "Sam",
      buy_in_amount: 40, status, host_is_anonymous: true, expires_at: null, created_at: LOCKED,
      ended_at: status === "ended" ? LOCKED : null,
    },
    players: [seat("sam", "Sam", true), seat("alex", "Alex"), seat("maya", "Maya")],
    buyIns: [buy("sam", 40), buy("alex", 80), buy("maya", 40)],
    cashOuts: [out("sam", 80), out("alex", 0), out("maya", 80)],
    earlyCashOuts: [],
    events: status === "ended"
      ? [{ id: "e", game_id: "g", event_type: "game_finalized", actor_player_id: "sam", subject_player_id: null, amount: null, metadata: {}, created_at: LOCKED }]
      : [],
  };
}

const keys = (game: GameSnapshot, count: number) => new Set(buildSettlementPlan(game).payments.slice(0, count)
  .map(({ mode, transfer }) => settlementPaymentKey(mode, transfer)));

describe("open or closed", () => {
  const at = (ms: number) => Date.parse(LOCKED) + ms;

  it("stays open with unmarked payments until 48 hours after the count was locked", () => {
    const game = snapshot();
    expect(gameOpenState(game, new Set(), at(48 * hour - 1))).toEqual({ open: true, left: 2 });
    expect(gameOpenState(game, new Set(), at(48 * hour))).toEqual({ open: false, left: 2 });
  });

  it("closes as soon as every payment is marked, and reopens when one is unmarked", () => {
    const game = snapshot();
    expect(gameOpenState(game, keys(game, 2), at(hour))).toEqual({ open: false, left: 0 });
    expect(gameOpenState(game, keys(game, 1), at(hour))).toEqual({ open: true, left: 1 });
  });

  it("is open while still being played or counted", () => {
    expect(gameOpenState(snapshot("active"), new Set(), at(500 * hour)).open).toBe(true);
    expect(gameOpenState(snapshot("settling"), new Set(), at(500 * hour)).open).toBe(true);
  });

  it("names the evening a late closing time belongs to", () => {
    expect(closingDay(new Date(2026, 11, 20, 22, 0))).toBe("Sunday night");
    expect(closingDay(new Date(2026, 11, 21, 1, 0))).toBe("Sunday night");
    expect(closingDay(new Date(2026, 11, 20, 9, 0))).toBe("Sunday morning");
    expect(closingDay(new Date(2026, 11, 20, 14, 0))).toBe("Sunday afternoon");
  });
});
