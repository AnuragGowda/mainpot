import { describe, expect, it } from "vitest";
import { buildGameLog } from "./game-log";
import type { BuyIn, GameEvent, GameSnapshot, Player } from "./types";

const player = (id: string, name: string, isHost = false): Player => ({
  id, game_id: "g", session_id: id, user_id: null, name, is_host: isHost, joined_at: "2026-12-28T20:00:00Z", left_at: null,
});
const buyIn = (id: string, playerId: string, amount: number, extra: Partial<BuyIn> = {}): BuyIn => ({
  id, game_id: "g", player_id: playerId, amount, type: "rebuy", fronted_by_player_id: null, verified: true, created_at: "2026-12-28T21:00:00Z", ...extra,
});
const event = (minute: number, type: GameEvent["event_type"], actor: string, subject: string, amount: number, metadata: GameEvent["metadata"]): GameEvent => ({
  id: `e${minute}`, game_id: "g", event_type: type, actor_player_id: actor, subject_player_id: subject, amount,
  metadata: { player_name: subject === "jordan" ? "Jordan" : "Alex", buy_in_type: "rebuy", ...metadata },
  created_at: `2026-12-28T21:${String(minute).padStart(2, "0")}:00Z`,
});
const snapshot = (buyIns: BuyIn[], events: GameEvent[]): GameSnapshot => ({
  game: { id: "g", status: "active" } as GameSnapshot["game"],
  players: [player("sam", "Sam", true), player("alex", "Alex"), player("jordan", "Jordan")],
  buyIns, events, cashOuts: [], earlyCashOuts: [],
});

describe("game log", () => {
  it("says who changed an entry and from what, and says nothing once it is changed back", () => {
    const events = [
      event(1, "buy_in_added", "sam", "jordan", 40, { buy_in_id: "a" }),
      event(2, "buy_in_updated", "sam", "jordan", 20, { buy_in_id: "a", previous_amount: 40 }),
    ];
    expect(buildGameLog(snapshot([buyIn("a", "jordan", 20)], events))[0]).toMatchObject({ text: "Jordan rebought $20", note: "Sam changed it from $40" });
    const restored = [...events, event(3, "buy_in_updated", "sam", "jordan", 40, { buy_in_id: "a", previous_amount: 20 })];
    expect(buildGameLog(snapshot([buyIn("a", "jordan", 40)], restored))[0].note).toBeUndefined();
  });

  it("keeps a removed entry and offers to put it back once, with its type and payer", () => {
    const events = [
      event(1, "buy_in_added", "sam", "alex", 40, { buy_in_id: "a", fronted_by_name: "Jordan" }),
      event(2, "buy_in_removed", "sam", "alex", 40, { buy_in_id: "a", fronted_by_name: "Jordan" }),
    ];
    expect(buildGameLog(snapshot([], events))[0]).toMatchObject({
      removed: true,
      note: "removed by Sam",
      restore: { playerId: "alex", amount: 40, type: "rebuy", frontedByPlayerId: "jordan", operationKey: "a" },
    });
    // Once a matching entry exists again, even after it too is removed, only the newest removal can come back.
    const again = [...events,
      event(3, "buy_in_added", "sam", "alex", 40, { buy_in_id: "b", fronted_by_name: "Jordan" }),
      event(4, "buy_in_removed", "sam", "alex", 40, { buy_in_id: "b", fronted_by_name: "Jordan" })];
    expect(buildGameLog(snapshot([], again)).map((entry) => entry.restore?.operationKey)).toEqual(["b", undefined]);
  });

  it("leaves pending requests out and records a declined one without controls", () => {
    const opened = event(0, "game_created", "sam", "sam", 0, {});
    const asked = event(1, "buy_in_added", "jordan", "jordan", 40, { buy_in_id: "a" });
    expect(buildGameLog(snapshot([buyIn("a", "jordan", 40, { verified: false })], [opened, asked]))).toEqual([]);
    const [declined] = buildGameLog(snapshot([], [opened, asked, event(2, "buy_in_removed", "sam", "jordan", 40, { buy_in_id: "a" })]));
    expect(declined.text).toBe("Sam said no to Jordan’s $40 rebuy");
    expect(declined.restore).toBeUndefined();
    const [cancelled] = buildGameLog(snapshot([], [opened, asked, event(2, "buy_in_removed", "jordan", "jordan", 40, { buy_in_id: "a", withdrawn: true })]));
    expect(cancelled.text).toBe("Jordan cancelled their $40 rebuy request");
    expect(cancelled.restore).toBeUndefined();
  });
});
