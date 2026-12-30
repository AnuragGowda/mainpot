import { beforeEach, describe, expect, it, vi } from "vitest";
import { addBuyIn, createGame, endGame, getGameSnapshot, joinGame, removeBuyIn } from "./data";
import { randomUUID } from "./session";

vi.mock("./supabase", () => ({ isSupabaseConfigured: false }));
vi.mock("./product-ops", () => ({ productOpsEnabled: () => false, trackProductOpsEvent: vi.fn() }));

beforeEach(() => {
  const entries = new Map<string, string>();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => entries.set(key, value),
      removeItem: (key: string) => entries.delete(key),
    },
  });
});

describe("the host's opening buy-in", () => {
  it("is always recorded with the new game", async () => {
    const game = await createGame("Friday", "Casey", 20);
    const snapshot = await getGameSnapshot(game.gameId);

    expect(snapshot.buyIns).toMatchObject([
      { amount: 20, type: "buy_in", verified: true },
    ]);
    expect(snapshot.events.map((event) => event.event_type)).toContain("buy_in_added");
  });

  it("can be removed by a host who is not playing, who then counts as zero", async () => {
    const game = await createGame("Friday", "Casey", 20);
    const [opening] = (await getGameSnapshot(game.gameId)).buyIns;
    await removeBuyIn(opening.id);

    await endGame(game.gameId);
    const counted = await getGameSnapshot(game.gameId);
    expect(counted.buyIns).toEqual([]);
    expect(counted.cashOuts).toMatchObject([{ player_id: opening.player_id, amount: 0 }]);
  });
});

describe("opening currency validation", () => {
  it.each([0, -20, 0.001, 1.234, Infinity, NaN, 100_000_000])("rejects invalid opening amounts before storage: %s", async (amount) => {
    await expect(createGame("Friday", "Casey", amount)).rejects.toThrow();

  });

  it("preserves the cent boundary", async () => {
    const game = await createGame("Friday", "Casey", 0.01);
    const snapshot = await getGameSnapshot(game.gameId);
    expect(snapshot.game.buy_in_amount).toBe(0.01);
    expect(snapshot.buyIns[0].amount).toBe(0.01);
  });
});

describe("joining before buying in", () => {
  it("joins without a ledger entry, reuses the seat on retry, and can request chips later", async () => {
    const game = await createGame("Friday", "Casey", 20);
    window.localStorage.setItem("ante_session_id", randomUUID());
    const joinWithoutBuyIn = { requestOpeningBuyIn: false };
    await expect(joinGame(game.code, "CASEY", null, joinWithoutBuyIn)).rejects.toThrow("already used");
    const [guest, retry] = await Promise.all([
      joinGame(game.code, "Taylor", null, joinWithoutBuyIn),
      joinGame(game.code, "Taylor", null, joinWithoutBuyIn),
    ]);
    expect(retry).toEqual(guest);
    expect(await joinGame(game.code, "Taylor")).toEqual(guest);
    const joinedSnapshot = await getGameSnapshot(game.gameId);
    expect(joinedSnapshot.players).toHaveLength(2);
    const own = () => getGameSnapshot(game.gameId).then(({ buyIns }) => buyIns.filter((entry) => entry.player_id === guest.playerId));
    expect(await own()).toEqual([]);

    const requestKey = randomUUID();
    await addBuyIn(game.gameId, guest.playerId, 20, "buy_in", null, requestKey);
    await addBuyIn(game.gameId, guest.playerId, 20, "buy_in", null, requestKey);
    expect(await own()).toMatchObject([{ amount: 20, verified: false }]);
  });
});
