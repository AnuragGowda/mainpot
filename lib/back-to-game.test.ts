import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  addBuyIn, addCashOut, approveEarlyCashOut, createGame, endGame, getGameSnapshot, joinGame,
  markEnded, removePlayer, requestEarlyCashOut, resumeGame, verifyBuyIn, removeBuyIn } from "./data";
import { uncheckedCashOutPlayerIds } from "./game";
import { buildGameLog } from "./game-log";
import { randomUUID } from "./session";

vi.mock("./supabase", () => ({ isSupabaseConfigured: false }));
vi.mock("./product-ops", () => ({ productOpsEnabled: () => false, trackProductOpsEvent: vi.fn() }));

let entries: Map<string, string>;
let session: Map<string, string>;

beforeEach(() => {
  entries = new Map();
  session = new Map();
  const storage = (map: Map<string, string>) => ({
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  });
  vi.stubGlobal("window", { localStorage: storage(entries), sessionStorage: storage(session) });
});

async function asGuest<T>(work: () => Promise<T>): Promise<T> {
  const host = new Map(entries);
  const hostSession = new Map(session);
  for (const map of [entries, session]) {
    for (const key of map.keys()) if (key !== "ante_store") map.delete(key);
  }
  const result = await work();
  const ledger = entries.get("ante_store")!;
  entries.clear();
  session.clear();
  for (const [key, value] of host) entries.set(key, value);
  for (const [key, value] of hostSession) session.set(key, value);
  entries.set("ante_store", ledger);
  return result;
}

async function countedTable(observerHost = false) {
  const game = await createGame("Friday", "Sam", 20);
  if (observerHost) await removeBuyIn((await getGameSnapshot(game.gameId)).buyIns[0].id);
  const guest = await asGuest(() => joinGame(game.code, "Guest"));
  for (const pending of (await getGameSnapshot(game.gameId)).buyIns.filter((row) => !row.verified)) {
    await verifyBuyIn(pending.id);
  }
  const hostId = (await getGameSnapshot(game.gameId)).players.find((player) => player.is_host)!.id;
  await endGame(game.gameId);
  if (!observerHost) await addCashOut(game.gameId, hostId, 15);
  await addCashOut(game.gameId, guest.playerId, 25);
  return { gameId: game.gameId, hostId, guestId: guest.playerId };
}

const amounts = async (gameId: string) =>
  Object.fromEntries((await getGameSnapshot(gameId)).cashOuts.map((row) => [row.player_id, row.amount]));

describe("going back to the game on this device", () => {
  it("reopens the table, keeps the counts for the next end and logs it once", async () => {
    const { gameId, hostId, guestId } = await countedTable();
    await resumeGame(gameId);
    await resumeGame(gameId);

    const active = await getGameSnapshot(gameId);
    expect(active.game).toMatchObject({ status: "active", ended_at: null, discrepancy_allocation: null });
    expect(active.cashOuts).toEqual([]);
    expect(active.events.filter((event) => event.event_type === "game_resumed")).toHaveLength(1);

    await addBuyIn(gameId, guestId, 10, "rebuy", null, randomUUID());
    await endGame(gameId);
    expect(await amounts(gameId)).toEqual({ [hostId]: 15, [guestId]: 25 });
  });

  it("asks for restored counts to be checked until each is saved again", async () => {
    const { gameId, hostId, guestId } = await countedTable();
    const unchecked = async () => [...uncheckedCashOutPlayerIds(await getGameSnapshot(gameId))].sort();
    expect(await unchecked()).toEqual([]);
    await resumeGame(gameId);
    await endGame(gameId);
    expect(await unchecked()).toEqual([hostId, guestId].sort());
    await addCashOut(gameId, hostId, 15);
    await addCashOut(gameId, guestId, 40);
    expect(await unchecked()).toEqual([]);
  });

  it("does not hold on to the zero entry of a host who was not playing", async () => {
    const { gameId, hostId, guestId } = await countedTable(true);
    await resumeGame(gameId);
    await addBuyIn(gameId, hostId, 20, "buy_in", null, randomUUID());
    await endGame(gameId);
    expect(await amounts(gameId)).toEqual({ [guestId]: 25 });
  });

  it("lets a counted player cash out early or be removed after going back", async () => {
    const early = await countedTable();
    await resumeGame(early.gameId);
    const request = await requestEarlyCashOut(early.gameId, early.guestId, 30);
    await approveEarlyCashOut(request.id);
    await endGame(early.gameId);
    expect((await amounts(early.gameId))[early.guestId]).toBe(30);

    const removed = await countedTable();
    await resumeGame(removed.gameId);
    await removePlayer(removed.guestId);
    await endGame(removed.gameId);
    expect(await amounts(removed.gameId)).toEqual({ [removed.hostId]: 15 });
  });

  it("is refused to players and after the settlement is locked", async () => {
    const { gameId } = await countedTable();
    await asGuest(() => expect(resumeGame(gameId)).rejects.toThrow("Only the host"));
    await addCashOut(gameId, (await getGameSnapshot(gameId)).players[1].id, 25);
    await markEnded(gameId);
    await expect(resumeGame(gameId)).rejects.toThrow("read-only");
  });

  it("names the host in the activity log", async () => {
    const { gameId } = await countedTable();
    await resumeGame(gameId);
    const lines = buildGameLog(await getGameSnapshot(gameId)).map((entry) => entry.text);
    expect(lines).toContain("Sam went back to the game");
  });
});

describe("a forgotten rebuy found at the count, on this device", () => {
  it("adds it, keeps the typed counts and logs it once", async () => {
    const { gameId, guestId } = await countedTable();
    const before = await amounts(gameId);
    const key = randomUUID();
    await addBuyIn(gameId, guestId, 20, "rebuy", null, key);
    await addBuyIn(gameId, guestId, 20, "rebuy", null, key);
    const snapshot = await getGameSnapshot(gameId);
    expect(snapshot.game.status).toBe("settling");
    expect(await amounts(gameId)).toEqual(before);
    expect(snapshot.buyIns.filter((entry) => entry.operation_key === key))
      .toMatchObject([{ player_id: guestId, amount: 20, type: "rebuy", verified: true }]);
    expect(snapshot.events.filter((event) => event.event_type === "buy_in_added" && event.metadata.buy_in_id === snapshot.buyIns.at(-1)!.id)).toHaveLength(1);
    expect(buildGameLog(snapshot, new Set())[0].text).toContain("Guest rebought $20");
    expect(uncheckedCashOutPlayerIds(snapshot).size).toBe(0);
  });

  it("refuses anyone but the host, and a locked result", async () => {
    const { gameId, guestId } = await countedTable();
    await asGuest(() => expect(addBuyIn(gameId, guestId, 20, "rebuy", null, randomUUID())).rejects.toThrow("Only the host"));
    await addCashOut(gameId, guestId, 5);
    await markEnded(gameId);
    await expect(addBuyIn(gameId, guestId, 20, "rebuy", null, randomUUID())).rejects.toThrow();
    expect((await getGameSnapshot(gameId)).buyIns).toHaveLength(2);
  });
});
