import { createClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { withinOpenWindow } from "./game-open";
import { getRecentPaymentProgress } from "./stats";
import { getBrowserSupabase } from "./supabase-browser";

vi.mock("./supabase-browser", () => ({ getBrowserSupabase: vi.fn() }));

const row = {
  id: "old", settlement_mode: "min", settlement_bank_player_id: null, discrepancy_allocation: null,
  players: [{ id: "a", name: "Ana" }, { id: "b", name: "Ben" }],
  buyIns: [{ player_id: "a", amount: 20, verified: true, fronted_by_player_id: null }],
  cashOuts: [{ player_id: "a", amount: 20 }], earlyCashOuts: [], payments: [],
};
const read = (response: () => Response) => {
  vi.mocked(getBrowserSupabase).mockReturnValue(createClient("https://fixture.invalid", "fixture", {
    auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: async () => response() },
  }));
  return getRecentPaymentProgress([{ gameId: "old", playerCount: 2 }], new AbortController().signal);
};

describe("the payment line on a past game", () => {
  it("is only for a game that can still be paid", () => {
    const now = Date.parse("2026-12-30T12:00:00Z");
    expect(withinOpenWindow(new Date("2026-12-29T12:00:00Z"), now)).toBe(true);
    expect(withinOpenWindow(new Date("2026-10-01T12:00:00Z"), now)).toBe(false);
  });

  it("says nothing about a game with a player who was never counted", async () => {
    expect((await read(() => Response.json([row]))).get("old")).toBeNull();
  });

  it("fails only when the read did", async () => {
    await expect(read(() => Response.json({ message: "down" }, { status: 400 }))).rejects.toThrow("could not load");
    expect((await read(() => Response.json([]))).has("old")).toBe(false);
  });
});
