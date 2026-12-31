import { beforeEach, describe, expect, it, vi } from "vitest";
import { addFriend, getIncomingRequests, getOutgoingRequests } from "./friends";

type Row = Record<string, string>;
const db = vi.hoisted(() => ({ rows: [] as Record<string, string>[], me: "a", deletes: "work" as "work" | "error" | "ignored" }));

vi.mock("./auth-client", () => ({ getCurrentUser: async () => ({ id: db.me }), getCurrentUserId: async () => db.me }));
// The friendships table as the database keeps it: one row for each asker and asked.
vi.mock("./supabase-browser", () => ({
  getBrowserSupabase: () => ({
    from: () => {
      const filters: ((row: Row) => boolean)[] = [];
      let removing = false;
      const run = () => {
        const found = db.rows.filter((row) => filters.every((keeps) => keeps(row)));
        if (!removing) return { data: found.map((row) => ({ ...row, profiles: {} })), error: null };
        if (db.deletes === "error") return { data: null, error: { message: "refused" } };
        // A rule that forbids a delete reports no error and deletes nothing.
        if (db.deletes === "work") db.rows = db.rows.filter((row) => !found.includes(row));
        return { data: null, error: null };
      };
      const query = {
        select: () => query,
        delete: () => { removing = true; return query; },
        eq: (column: string, value: string) => { filters.push((row) => row[column] === value); return query; },
        or: (pairs: string) => {
          const either = [...pairs.matchAll(/and\(requester_id\.eq\.(\w+),addressee_id\.eq\.(\w+)\)/g)];
          filters.push((row) => either.some(([, from, to]) => row.requester_id === from && row.addressee_id === to));
          return query;
        },
        limit: () => query,
        maybeSingle: async () => ({ data: run().data?.[0] ?? null, error: null }),
        insert: async (row: Row) => {
          if (db.rows.some((old) => old.requester_id === row.requester_id && old.addressee_id === row.addressee_id)) return { error: { code: "23505", message: "duplicate" } };
          db.rows.push({ id: `new-${db.rows.length}`, ...row });
          return { error: null };
        },
        then: (done: (result: ReturnType<typeof run>) => void) => done(run()),
      };
      return query;
    },
  }),
}));

const declined = (from: string, to: string) => ({ id: `${from}${to}`, requester_id: from, addressee_id: to, status: "declined" });

describe("asking again after a No", () => {
  beforeEach(() => {
    db.rows = [declined("a", "b")];
    db.deletes = "work";
  });

  it.each([["a", "b", "the one who was turned down"], ["b", "a", "the one who said no"]])("%s asks %s: %s", async (asker, other) => {
    db.me = asker;
    expect(await addFriend(asker, other)).toBe(false);
    expect((await getIncomingRequests(other)).map((item) => item.friendship.requester_id)).toEqual([asker]);
    expect((await getOutgoingRequests(asker)).map((item) => item.friendship.addressee_id)).toEqual([other]);
    expect(db.rows).toHaveLength(1);
  });

  it("clears a No from each side", async () => {
    db.rows.push(declined("b", "a"));
    db.me = "a";
    await addFriend("a", "b");
    expect(db.rows).toEqual([expect.objectContaining({ requester_id: "a", status: "pending" })]);
  });

  it.each(["error", "ignored"] as const)("says so when the old request cannot be removed (%s)", async (deletes) => {
    db.me = "a";
    db.deletes = deletes;
    await expect(addFriend("a", "b")).rejects.toThrow("Couldn't ask again");
  });
});
