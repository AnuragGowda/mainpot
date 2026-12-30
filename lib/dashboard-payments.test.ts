import { createClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getRecentPaymentProgress, getUserGames } from "./stats";
import { getBrowserSupabase } from "./supabase-browser";

vi.mock("./supabase-browser", () => ({ getBrowserSupabase: vi.fn() }));

const requests: URL[] = [];
let plans: unknown[];
let history: unknown[];
let fail: boolean;

// Exercise the real query builder with a synthetic PostgREST response.
beforeEach(() => {
  requests.length = 0;
  plans = [];
  history = [];
  fail = false;
  vi.mocked(getBrowserSupabase).mockReturnValue(createClient("https://fixture.invalid", "fixture", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input) => {
      const url = new URL(String(input));
      requests.push(url);
      if (fail) return Response.json({ message: "Fixture failure" }, { status: 400 });
      if (url.pathname.endsWith("/game_participants")) return Response.json(history);
      if (url.pathname.endsWith("/players")) return Response.json([{ game_id: "recent" }]);
      return Response.json(plans);
    } },
  }));
});

function plan(id: string) {
  return {
    id, settlement_mode: "min", discrepancy_allocation: null,
    players: [{ id: "a", name: "Alex" }, { id: "b", name: "Bob" }],
    buyIns: ["a", "b"].map((player_id) => ({ player_id, amount: "20.00", verified: true, fronted_by_player_id: null })),
    cashOuts: [{ player_id: "a", amount: "30.00" }, { player_id: "b", amount: "10.00" }],
    earlyCashOuts: [],
    payments: [{ mode: "min", from_player_id: "b", to_player_id: "a", amount: "10.00", settled: true }],
  };
}

const visible = (gameId: string) => ({ gameId, playerCount: 2 });
const signal = new AbortController().signal;

describe("recent game payments", () => {
  it("returns the page before requesting progress and only counts players for visible games", async () => {
    history = ["old", "recent"].map((id, index) => ({
      game_id: id, net_result: 5,
      games: { id, code: "ABC234", name: id, buy_in_amount: 20, ended_at: `2026-12-0${index + 1}T12:00:00Z` },
    }));
    const page = await getUserGames("host", 1);
    expect(page).toMatchObject([{ gameId: "recent", playerCount: 1 }]);
    expect(page[0].paymentProgress).toBeUndefined();
    expect(requests.map((url) => url.pathname)).toEqual(["/rest/v1/game_participants", "/rest/v1/players"]);
    expect(requests[1].searchParams.get("game_id")).toBe("in.(recent)");
  });

  it("uses one request for eight games and omits activity, profile and session fields", async () => {
    const games = Array.from({ length: 8 }, (_, i) => visible(`g${i}`));
    plans = games.map(({ gameId }) => plan(gameId));
    const result = await getRecentPaymentProgress(games, signal);
    expect(requests).toHaveLength(1);
    const query = requests[0].searchParams;
    expect(query.get("id")).toBe("in.(g0,g1,g2,g3,g4,g5,g6,g7)");
    expect(query.get("select")).toContain("payments:settlement_payments");
    expect(query.get("select")).not.toMatch(/game_events|session_id|user_id|\*/);
    expect(query.get("players.order")).toBe("joined_at.asc,id.asc");
    expect(result.size).toBe(8);
    expect(result.get("g7")).toEqual({ total: 1, markedSent: 1 });
  });

  it("distinguishes missing rows, an unsent plan, a paid early exit and an even game", async () => {
    plans = [
      { ...plan("incomplete"), cashOuts: [] },
      { ...plan("pending"), payments: [] },
      { ...plan("early"), earlyCashOuts: [
        { player_id: "b", bank_player_id: "a", net_amount: "-10.00", status: "locked", locked_at: "2026-12-23" },
      ], payments: [{ ...plan("early").payments[0], mode: "early_exit" }] },
      { ...plan("even"), cashOuts: ["a", "b"].map((player_id) => ({ player_id, amount: "20" })) },
    ];
    const result = await getRecentPaymentProgress(["missing", "incomplete", "pending", "early", "even"].map(visible), signal);
    expect([...result]).toEqual([
      ["incomplete", null], ["pending", { total: 1, markedSent: 0 }], ["early", { total: 1, markedSent: 1 }],
      ["even", { total: 0, markedSent: 0 }],
    ]);
  });

  it("skips empty pages and propagates a failed read so it can be retried", async () => {
    await getRecentPaymentProgress([], signal);
    expect(requests).toHaveLength(0);
    fail = true;
    await expect(getRecentPaymentProgress([visible("x")], signal)).rejects.toThrow("could not load");
  });
});
