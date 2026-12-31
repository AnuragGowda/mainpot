import { createClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { computeUserStats, getFriendResults, getFriendsStats, getPlayedGames, getUserGames, type PlayedGame } from "./stats";
import { getBrowserSupabase } from "./supabase-browser";

vi.mock("./supabase-browser", () => ({ getBrowserSupabase: vi.fn() }));

const game = (net: number, moneyIn = 20, hours: number | null = 4): PlayedGame => ({
  net, moneyIn, startedAt: "2026-03-06T19:00:00Z",
  endedAt: hours === null ? null : new Date(Date.parse("2026-03-06T19:00:00Z") + hours * 3_600_000).toISOString(),
});

describe("computeUserStats", () => {
  it("has nothing to say with no games", () => {
    expect(computeUserStats([])).toEqual({ running: [], gamesPlayed: 0, totalPL: 0, moneyIn: 0, winningNights: 0, bestNight: null, worstNight: null, hours: null });
  });

  it("totals wins, losses and a break-even night", () => {
    expect(computeUserStats([game(145, 40), game(-30, 60), game(0, 20)])).toMatchObject({
      gamesPlayed: 3, totalPL: 115, moneyIn: 120, winningNights: 1, bestNight: { net: 145 }, worstNight: { net: -30 },
    });
  });

  it("has no best night when every night lost, and no worst when none did", () => {
    expect(computeUserStats([game(-30), game(-20)])).toMatchObject({ totalPL: -50, winningNights: 0, bestNight: null });
    expect(computeUserStats([game(30), game(0)])).toMatchObject({ worstNight: null });
  });

  it("dates the best and worst nights, and keeps each night's own result", () => {
    const on = (day: number, net: number) => ({ ...game(net), startedAt: `2026-03-0${day}T19:00:00Z`, endedAt: null });
    const stats = computeUserStats([on(3, -30), on(1, 40), on(2, 5)]);
    expect(stats.bestNight).toEqual({ net: 40, at: "2026-03-01T19:00:00Z" });
    expect(stats.worstNight).toEqual({ net: -30, at: "2026-03-03T19:00:00Z" });
    expect(stats.running.map((point) => point.net)).toEqual([40, 5, -30]);
  });

  it("dates a night by when it ended, as Past games does", () => {
    const late: PlayedGame = { net: -5, moneyIn: 20, startedAt: "2026-03-06T19:00:00Z", endedAt: "2026-03-07T06:00:00Z" };
    expect(computeUserStats([late]).worstNight).toEqual({ net: -5, at: "2026-03-07T06:00:00Z" });
  });

  it("counts a game with nothing put in", () => {
    expect(computeUserStats([game(0, 0)])).toMatchObject({ gamesPlayed: 1, moneyIn: 0, totalPL: 0 });
  });

  it("adds cents exactly over 40 games", () => {
    expect(computeUserStats(Array.from({ length: 40 }, () => game(0.1, 0.2)))).toMatchObject({ totalPL: 4, moneyIn: 8, winningNights: 40 });
  });

  it("runs the total game by game in date order", () => {
    const on = (day: number, net: number) => ({ ...game(net), startedAt: `2026-03-0${day}T19:00:00Z`, endedAt: null });
    expect(computeUserStats([on(3, -30), on(1, -10), on(2, 5.5)]).running.map((point) => point.total)).toEqual([-10, -4.5, -34.5]);
  });

  it("times only games that ended within 16 hours", () => {
    const stats = computeUserStats([game(10, 20, 4), game(10, 20, 5), game(10, 20, 16), game(500, 20, 17), game(500, 20, null)]);
    expect(stats.hours).toBe(25);
  });

  it("says nothing about time with fewer than three timed games", () => {
    expect(computeUserStats([game(10), game(10), game(10, 20, 30), game(10, 20, null)]).hours).toBeNull();
    expect(computeUserStats([game(10, 20, 0.01), game(10, 20, 0.01), game(10, 20, 0.01)]).hours).toBeNull();
  });
});

function fakeSupabase(answer: (url: URL) => Response) {
  vi.mocked(getBrowserSupabase).mockReturnValue(createClient("https://fixture.invalid", "fixture", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input) => answer(new URL(String(input))) },
  }));
}

describe("getPlayedGames", () => {
  const row = { game_id: "g1", net_result: "-10.00", games: { created_at: "2026-03-06T19:00:00Z", ended_at: null } };
  const older = { ...row, game_id: "g2" };
  /** Two players in each game, but one in `solo`. */
  const answer = (rows: unknown[], money: Response, range = `0-0/${rows.length}`, solo = "") => fakeSupabase((url) => {
    if (url.pathname.endsWith("/players")) return Response.json(["g1", "g2", "g1", "g2"].filter((id, i) => id !== solo || i < 2).map((game_id) => ({ game_id })));
    return url.pathname.endsWith("/get_my_money_in") ? money.clone() : Response.json(rows, { headers: { "content-range": range } });
  });

  it("leaves out a game nobody else was in", async () => {
    answer([row, older], Response.json([{ game_id: "g2", money_in: 40 }]), undefined, "g1");
    expect(computeUserStats(await getPlayedGames("user"))).toMatchObject({ gamesPlayed: 1, moneyIn: 40, totalPL: -10 });
  });

  it("takes money in from the account's own totals, whatever rooms it can open", async () => {
    answer([row, older], Response.json([{ game_id: "g1", money_in: "32.50" }, { game_id: "g2", money_in: "40.00" }]));
    const games = await getPlayedGames("user");
    expect(games.map((game) => game.moneyIn)).toEqual([32.5, 40]);
    expect(computeUserStats(games).moneyIn).toBe(72.5);
  });

  it("gives no money in rather than a short one", async () => {
    answer([row, older], Response.json([{ game_id: "g1", money_in: 32.5 }]));
    expect(computeUserStats(await getPlayedGames("user"))).toMatchObject({ moneyIn: null, totalPL: -20 });
    answer([row], Response.json({ message: "Could not find the function" }, { status: 404 }));
    expect(computeUserStats(await getPlayedGames("user")).moneyIn).toBeNull();
  });

  it("refuses to total a cut-off list or an unreadable game", async () => {
    answer([row], Response.json([]), "0-0/2");
    await expect(getPlayedGames("user")).rejects.toThrow("Not every result");
    answer([{ ...row, games: null }], Response.json([]));
    await expect(getPlayedGames("user")).rejects.toThrow("Not every result");
  });
});

describe("getUserGames", () => {
  it("counts players for a long history a few games at a time", async () => {
    const asked: number[] = [];
    fakeSupabase((url) => {
      if (url.pathname.endsWith("/game_participants")) {
        return Response.json(Array.from({ length: 120 }, (_, i) => ({
          game_id: `g${i}`, net_result: 1,
          games: { id: `g${i}`, code: "ABC234", name: "Night", buy_in_amount: 20, ended_at: "2026-03-06T23:00:00Z", created_at: "2026-03-06T19:00:00Z" },
        })));
      }
      const ids = url.searchParams.get("game_id")!.slice(4, -1).split(",");
      asked.push(ids.length);
      return Response.json(ids.flatMap((game_id) => (game_id === "g0" ? [{ game_id }] : [{ game_id }, { game_id }])));
    });
    const games = await getUserGames("user", 1000);
    // g0 had one player.
    expect(games).toHaveLength(119);
    expect(games.every((item) => item.playerCount === 2)).toBe(true);
    expect(asked).toEqual([50, 50, 20]);
  });
});

describe("friends' results", () => {
  const answer = (rows: Record<string, { ended_at: string; net_result: string }[]>) => vi.mocked(getBrowserSupabase).mockReturnValue({
    rpc: async (_name: string, { input_friend_id: id }: { input_friend_id: string }) =>
      id in rows ? { data: rows[id], error: null } : { data: null, error: { message: "Could not find the function" } },
  } as unknown as ReturnType<typeof getBrowserSupabase>);
  const night = (net: string) => ({ ended_at: "2026-03-06T23:00:00Z", net_result: net });

  it("reads one friend's nights with no money in and no hours", async () => {
    answer({ riley: [night("-12.50")] });
    expect(await getFriendResults("riley")).toEqual([{ net: -12.5, moneyIn: null, startedAt: "2026-03-06T23:00:00Z", endedAt: null }]);
  });

  it("totals the same nights for the leaderboard, a friend with none at zero", async () => {
    answer({ riley: [night("0.10"), night("0.20")], sam: [] });
    expect(await getFriendsStats(["riley", "sam"])).toEqual({ riley: 0.3, sam: 0 });
  });

  it("throws rather than total some friends and not others", async () => {
    answer({ riley: [] });
    await expect(getFriendsStats(["riley", "sam"])).rejects.toThrow();
  });
});
