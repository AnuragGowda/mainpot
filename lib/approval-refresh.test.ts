import { expect, it, vi } from "vitest";
import { getGameSnapshot, verifyBuyIn } from "./data";

const db = vi.hoisted(() => ({ verified: false, hold: Promise.resolve() }));
vi.mock("./supabase", () => ({ isSupabaseConfigured: true }));
vi.mock("./auth-client", () => ({ requireSessionUser: async () => ({ id: "host" }) }));
vi.mock("./supabase-browser", () => {
  // Rows are read when the query is sent; the answer can arrive later.
  const from = (table: string) => {
    const rows = table === "games" ? { id: "g" } : table === "buy_ins" ? [{ id: "b", amount: 20, verified: db.verified }] : [];
    const held = db.hold;
    const query = new Proxy({} as Record<string, unknown>, {
      get: (_, key) => key === "then"
        ? (done: (answer: unknown) => unknown) => held.then(() => done({ data: rows, error: null }))
        : () => query,
    });
    return query;
  };
  const rpc = () => ({ abortSignal: async () => { db.verified = true; return { error: null }; } });
  return { getBrowserSupabase: () => ({ from, rpc }) };
});

it("does not answer with rows read before an approval went through", async () => {
  vi.stubGlobal("window", globalThis);
  let release = () => {};
  db.hold = new Promise((done) => { release = done; });
  const late = getGameSnapshot("g");
  // Lets the read send its queries.
  await new Promise((done) => setTimeout(done, 0));
  db.hold = Promise.resolve();
  await verifyBuyIn("b");
  release();
  expect((await late).buyIns[0].verified).toBe(true);
});
