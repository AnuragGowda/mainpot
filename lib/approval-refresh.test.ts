import { beforeEach, expect, it, vi } from "vitest";
import * as data from "./data";

const db = vi.hoisted(() => ({ written: false, hold: Promise.resolve(), answer: Promise.resolve() }));
vi.mock("./supabase", () => ({ isSupabaseConfigured: true }));
vi.mock("./product-ops", async (actual) => ({ ...await actual<object>(), trackProductOpsEvent: vi.fn() }));
vi.mock("./push-client", () => ({ dispatchGamePush: vi.fn() }));
vi.mock("./supabase-browser", () => {
  // Rows are read when the query is sent; the answer can arrive later.
  const from = (table: string) => {
    const rows = table === "games" ? { id: "g", status: "active" } : table === "buy_ins" ? [{ id: "b", amount: 20, verified: db.written }] : [];
    const held = db.hold;
    const query = new Proxy({} as Record<string, unknown>, {
      get: (_, key) => key === "then"
        ? (done: (answer: unknown) => unknown) => held.then(() => done({ data: rows, error: null }))
        : () => query,
    });
    return query;
  };
  const rpc = () => {
    db.written = true;
    const query = new Proxy({} as Record<string, unknown>, {
      get: (_, key) => key === "then"
        ? (done: (answer: unknown) => unknown) => db.answer.then(() => done({ data: [{ amount: 20 }], error: null }))
        : () => query,
    });
    return query;
  };
  return { getBrowserSupabase: () => ({ from, rpc }) };
});

const key = "00000000-0000-4000-8000-000000000000";
const writes: [string, () => Promise<unknown>][] = [
  ["add", () => data.addBuyIn("g", "p", 20, "buy_in", null, key)],
  ["approve", () => data.verifyBuyIn("b")],
  ["unapprove", () => data.unverifyBuyIn("b")],
  ["correct", () => data.updateBuyIn("b", 25, key)],
  ["remove", () => data.removeBuyIn("b")],
  ["withdraw", () => data.withdrawBuyIn("b")],
  ["repaid", () => data.markBuyInAdvanceRepaid("b")],
  ["count", () => data.addCashOut("g", "p", 5, key)],
  ["add player", () => data.addHostPlayer("g", "Sam", 20, key)],
  ["join", () => data.joinGame("ABC234", "Sam")],
  ["remove player", () => data.removePlayer("p")],
  ["leave", () => data.leaveGame("p")],
  ["ask to cash out", () => data.requestEarlyCashOut("g", "p", 5)],
  ["cancel cash out", () => data.cancelEarlyCashOut("e")],
  ["approve cash out", () => data.approveEarlyCashOut("e")],
  ["pass host", () => data.transferHost("g", "p")],
  ["end", () => data.endGame("g")],
  ["resume", () => data.resumeGame("g")],
  ["reopen", () => data.reopenCount("g")],
  ["lock", () => data.markEnded("g")],
  ["split", () => data.saveDiscrepancyAllocation("g", { method: "proportional", amount: 1, player_ids: [] })],
];

beforeEach(() => {
  db.written = false;
  db.hold = Promise.resolve();
  db.answer = Promise.resolve();
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
});

vi.mock("./auth-client", () => ({ requireSessionUser: async () => ({ id: "host" }), ensureCurrentUser: async () => ({ id: "host" }) }));

it.each(writes)("does not answer with rows read before this write: %s", async (_, write) => {
  let release = () => {};
  db.hold = new Promise((done) => { release = done; });
  const late = data.getGameSnapshot("g");
  // Lets the read send its queries.
  await new Promise((done) => setTimeout(done, 0));
  db.hold = Promise.resolve();
  await write();
  release();
  expect((await late).buyIns[0].verified).toBe(true);
});

it("reads again when a write is never answered", async () => {
  vi.useFakeTimers();
  db.answer = new Promise(() => {});
  void data.removePlayer("p");
  await vi.advanceTimersByTimeAsync(0);
  const read = data.getGameSnapshot("g");
  await vi.advanceTimersByTimeAsync(15_000);
  await expect(read).resolves.toMatchObject({ game: { id: "g" } });
  vi.useRealTimers();
});
