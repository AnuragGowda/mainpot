import { describe, expect, it, vi } from "vitest";

vi.mock("./supabase-browser", () => ({ getBrowserSupabase: () => ({ rpc: () => new Promise(() => undefined) }) }));
import { setEarlyCashOutPaymentStatus, setSettlementPaymentStatus } from "./payments";
import type { EarlyCashOut } from "./types";

const transfer = { from: "Sam", to: "Maya", fromPlayerId: "1", toPlayerId: "0", amount: 10 };

describe("a payment save that never answers", () => {
  it.each([
    ["final", () => setSettlementPaymentStatus("game", "min", transfer, true)],
    ["early", () => setEarlyCashOutPaymentStatus({ id: "early", game_id: "game" } as EarlyCashOut, transfer, true)],
  ])("fails for a %s payment instead of holding the screen", async (_, save) => {
    vi.useFakeTimers();
    const failed = expect(save()).rejects.toThrow("may not have saved");
    await vi.advanceTimersByTimeAsync(20_000);
    await failed;
    vi.useRealTimers();
  });
});
