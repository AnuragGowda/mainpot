import { beforeEach, expect, it, vi } from "vitest";
import { joinGame } from "./data";

const rpc = vi.hoisted(() => vi.fn());
const seats = vi.hoisted(() => ({ rows: [] as object[] }));
vi.mock("./supabase", () => ({ isSupabaseConfigured: true }));
vi.mock("./product-ops", () => ({ productOpsEnabled: () => false, trackProductOpsEvent: vi.fn() }));
vi.mock("./push-client", () => ({ dispatchGamePush: vi.fn() }));
vi.mock("./auth-client", () => ({
  ensureCurrentUser: async () => ({ id: "guest" }),
  requireSessionUser: async () => ({ id: "guest" }),
  getCurrentUserId: async () => "guest",
  SessionEndedError: class extends Error {},
}));
vi.mock("./supabase-browser", () => ({
  getBrowserSupabase: () => ({
    rpc,
    from: (table: string) => {
      const answer = { data: table === "games" ? { id: "g", buy_in_amount: 20 } : table === "players" ? seats.rows : [], error: null };
      const query: Record<string, unknown> = new Proxy({}, {
        get: (_, key) => key === "then" ? (done: (value: unknown) => unknown) => done(answer)
          : key === "maybeSingle" ? async () => answer : () => query,
      });
      return query;
    },
  }),
}));

const joinReply = vi.fn();

beforeEach(() => {
  seats.rows = [];
  const storage = new Map<string, string>();
  vi.stubGlobal("window", { setTimeout, clearTimeout, localStorage: { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) } });
  rpc.mockImplementation((name: string) => name === "get_game_by_code"
    ? { maybeSingle: async () => ({ data: { id: "g", buy_in_amount: 20 }, error: null }) }
    : { abortSignal: () => ({ single: joinReply }) });
});

it("goes on into the seat when only the reply to a join was lost", async () => {
  joinReply.mockImplementation(async () => {
    seats.rows = [{ id: "seat", user_id: "guest", session_id: "x" }];
    throw new TypeError("Failed to fetch");
  });
  await expect(joinGame("ABC234", "Jo")).resolves.toEqual({ gameId: "g", playerId: "seat" });
});

it("says the join did not go through when no seat was saved", async () => {
  joinReply.mockImplementation(async () => { throw new TypeError("Failed to fetch"); });
  await expect(joinGame("ABC234", "Jo")).rejects.toThrow("That didn’t go through");
});

it("tells someone whose name is taken how to get their seat", async () => {
  joinReply.mockResolvedValue({ data: null, error: { code: "23505", message: "duplicate name" } });
  await expect(joinGame("ABC234", "Jo")).rejects.toThrow("There’s already a Jo here. If that’s you, ask the host.");
});
