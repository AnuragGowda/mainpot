import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  approveEarlyCashOut, createGame, endGame, getGameSnapshot, joinGame, requestEarlyCashOut,
  transferHost, undoEarlyCashOut, verifyBuyIn,
} from "./data";
import { buildGameLog } from "./game-log";
import { setEarlyCashOutPaymentStatus } from "./payments";
import { getEarlyCashOutTransfer } from "./settlement";

vi.mock("./supabase", () => ({ isSupabaseConfigured: false }));
vi.mock("./supabase-browser", () => ({ getBrowserSupabase: () => null }));
vi.mock("./product-ops", () => ({ productOpsEnabled: () => false, trackProductOpsEvent: vi.fn() }));

let session: string;

beforeEach(() => {
  const storage = () => {
    const map = new Map<string, string>();
    return {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => void map.set(key, value),
      removeItem: (key: string) => void map.delete(key),
    };
  };
  vi.stubGlobal("window", { localStorage: storage(), sessionStorage: storage(), dispatchEvent: () => true });
  session = "";
});

/** Changes whose device this is. */
function as(next: string) {
  if (!session) session = window.localStorage.getItem("ante_session_id")!;
  window.localStorage.setItem("ante_session_id", next);
}

async function table() {
  const game = await createGame("Friday", "Sam", 20);
  const hostSession = window.localStorage.getItem("ante_session_id")!;
  as("alex-phone");
  const alex = await joinGame(game.code, "Alex");
  as(hostSession);
  for (const entry of (await getGameSnapshot(game.gameId)).buyIns.filter((row) => !row.verified)) await verifyBuyIn(entry.id);
  const hostId = (await getGameSnapshot(game.gameId)).players.find((player) => player.is_host)!.id;
  return { gameId: game.gameId, hostId, alexId: alex.playerId, hostSession };
}

async function leave(gameId: string, playerId: string, chips: number) {
  const request = await requestEarlyCashOut(gameId, playerId, chips);
  return approveEarlyCashOut(request.id);
}

const seat = async (gameId: string, playerId: string) => {
  const snapshot = await getGameSnapshot(gameId);
  return {
    left: Boolean(snapshot.players.find((player) => player.id === playerId)!.left_at),
    status: snapshot.earlyCashOuts.find((item) => item.player_id === playerId)!.status,
    cashOuts: snapshot.cashOuts.filter((item) => item.player_id === playerId).length,
  };
};

describe("taking back an early leave on this device", () => {
  it("seats them again with the same buy-ins, logs it, and lets them leave again", async () => {
    const { gameId, alexId } = await table();
    const before = (await getGameSnapshot(gameId)).buyIns;
    const exit = await leave(gameId, alexId, 35);
    await undoEarlyCashOut(exit.id, exit.updated_at);

    expect(await seat(gameId, alexId)).toEqual({ left: false, status: "cancelled", cashOuts: 0 });
    const snapshot = await getGameSnapshot(gameId);
    expect(snapshot.buyIns).toEqual(before);
    expect(buildGameLog(snapshot).map((entry) => entry.text)).toContain("Alex returned to the table");
    const log = buildGameLog(await getGameSnapshot(gameId)).map((entry) => entry.text);
    expect(log).toContain("Sam cancelled Alex’s early cash-out");
    // The line under the table no longer says who pays Alex.
    expect(buildGameLog(snapshot).find((entry) => entry.money)!.text).toBe("Sam cancelled Alex’s early cash-out");
    // A retry after a lost reply.
    await undoEarlyCashOut(exit.id, exit.updated_at);
    expect((await getGameSnapshot(gameId)).events).toEqual(snapshot.events);

    vi.setSystemTime(Date.now() + 1000);
    await leave(gameId, alexId, 10);
    await expect(undoEarlyCashOut(exit.id, exit.updated_at)).rejects.toThrow("This cash-out changed");
    expect(await seat(gameId, alexId)).toEqual({ left: true, status: "locked", cashOuts: 1 });
    vi.useRealTimers();
  });

  it("is for the host, and waits for the payment to be unticked", async () => {
    const { gameId, alexId, hostSession } = await table();
    const exit = await leave(gameId, alexId, 35);
    as("alex-phone");
    await expect(undoEarlyCashOut(exit.id, exit.updated_at)).rejects.toThrow("Only the host");
    as(hostSession);

    const transfer = getEarlyCashOutTransfer(exit, (await getGameSnapshot(gameId)).players)!;
    await setEarlyCashOutPaymentStatus(exit, transfer, true);
    await expect(undoEarlyCashOut(exit.id, exit.updated_at)).rejects.toThrow("Untick the payment first.");
    expect(await seat(gameId, alexId)).toEqual({ left: true, status: "locked", cashOuts: 1 });
    await setEarlyCashOutPaymentStatus(exit, transfer, false);
    await undoEarlyCashOut(exit.id, exit.updated_at);
  });

  it("takes back a later leaver's exit before the one it carried", async () => {
    const { gameId, hostId, alexId, hostSession } = await table();
    const first = await leave(gameId, alexId, 35);
    as("jo-phone");
    const jo = await joinGame((await getGameSnapshot(gameId)).game.code, "Jo");
    as(hostSession);
    for (const entry of (await getGameSnapshot(gameId)).buyIns.filter((row) => !row.verified)) await verifyBuyIn(entry.id);
    await transferHost(gameId, jo.playerId);
    as("jo-phone");
    const second = await leave(gameId, hostId, 5);

    await expect(undoEarlyCashOut(first.id, first.updated_at)).rejects.toThrow("Bring Sam back first.");
    await undoEarlyCashOut(second.id, second.updated_at);
    await undoEarlyCashOut(first.id, first.updated_at);
    expect(await seat(gameId, alexId)).toMatchObject({ left: false, cashOuts: 0 });
  });

  it("refuses a full table and a closed one", async () => {
    const { gameId, alexId, hostSession } = await table();
    const code = (await getGameSnapshot(gameId)).game.code;
    const exit = await leave(gameId, alexId, 35);
    for (let index = 0; index < 11; index++) {
      as(`guest-${index}`);
      await joinGame(code, `Guest ${index}`);
    }
    as(hostSession);
    await expect(undoEarlyCashOut(exit.id, exit.updated_at)).rejects.toThrow("maximum number of players");
    expect(await seat(gameId, alexId)).toEqual({ left: true, status: "locked", cashOuts: 1 });

    for (const entry of (await getGameSnapshot(gameId)).buyIns.filter((row) => !row.verified)) await verifyBuyIn(entry.id);
    await endGame(gameId);
    await expect(undoEarlyCashOut(exit.id, exit.updated_at)).rejects.toThrow();
  });
});
