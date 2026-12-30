import { createClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { computeUserStats, getPlayedGames, getUserGames, type PlayedGame } from "./stats";
import { getBrowserSupabase } from "./supabase-browser";

vi.mock("./supabase-browser", () => ({ getBrowserSupabase: vi.fn() }));

const game = (net: number, moneyIn = 20, hours: number | null = 4): PlayedGame => ({
  net, moneyIn, startedAt: "2026-03-06T19:00:00Z",
  endedAt: hours === null ? null : new Date(Date.parse("2026-03-06T19:00:00Z") + hours * 3_600_000).toISOString(),
});

describe("computeUserStats", () => {
  it("has nothing to say with no games", () => {
    expect(computeUserStats([])).toEqual({ gamesPlayed: 0, totalPL: 0, moneyIn: 0, winningNights: 0, bestNight: 0, timed: null });
  });

  it("totals wins, losses and a break-even night", () => {
    expect(computeUserStats([game(145, 40), game(-30, 60), game(0, 20)])).toMatchObject({
      gamesPlayed: 3, totalPL: 115, moneyIn: 120, winningNights: 1, bestNight: 145,
    });
  });

  it("has no best night when every night lost", () => {
    expect(computeUserStats([game(-30), game(-20)])).toMatchObject({ totalPL: -50, winningNights: 0, bestNight: 0 });
  });

  it("counts a game with nothing put in", () => {
    expect(computeUserStats([game(0, 0)])).toMatchObject({ gamesPlayed: 1, moneyIn: 0, totalPL: 0 });
  });

  it("adds cents exactly over 40 games", () => {
    expect(computeUserStats(Array.from({ length: 40 }, () => game(0.1, 0.2)))).toMatchObject({ totalPL: 4, moneyIn: 8, winningNights: 40 });
  });

  it("times only games that ended within 16 hours", () => {
    const stats = computeUserStats([game(10, 20, 4), game(10, 20, 5), game(10, 20, 16), game(500, 20, 17), game(500, 20, null)]);
    expect(stats.timed).toEqual({ hours: 25, perHour: 1.2 });
  });

  it("says nothing about time with fewer than three timed games", () => {
    expect(computeUserStats([game(10), game(10), game(10, 20, 30), game(10, 20, null)]).timed).toBeNull();
    expect(computeUserStats([game(10, 20, 0.01), game(10, 20, 0.01), game(10, 20, 0.01)]).timed).toBeNull();
  });
});

function fakeSupabase(answer: (url: URL) => Response) {
  vi.mocked(getBrowserSupabase).mockReturnValue(createClient("https://fixture.invalid", "fixture", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input) => answer(new URL(String(input))) },
  }));
}

describe("getPlayedGames", () => {
  const row = {
    net_result: "-10.00", player_id: "me",
    games: { created_at: "2026-03-06T19:00:00Z", ended_at: null, buy_ins: [
      { player_id: "me", amount: "20.00" }, { player_id: "other", amount: "99.00" }, { player_id: "me", amount: "12.50" },
    ] },
  };

  it("puts in only the player's own buy-ins", async () => {
    fakeSupabase(() => Response.json([row], { headers: { "content-range": "0-0/1" } }));
    expect(await getPlayedGames("user")).toEqual([{ net: -10, moneyIn: 32.5, startedAt: row.games.created_at, endedAt: null }]);
  });

  it("refuses to total a cut-off list or an unreadable game", async () => {
    fakeSupabase(() => Response.json([row], { headers: { "content-range": "0-0/2" } }));
    await expect(getPlayedGames("user")).rejects.toThrow("Not every result");
    fakeSupabase(() => Response.json([{ ...row, games: null }]));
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
      return Response.json(ids.map((game_id) => ({ game_id })));
    });
    const games = await getUserGames("user", 1000);
    expect(games).toHaveLength(120);
    expect(games.every((item) => item.playerCount === 1)).toBe(true);
    expect(asked).toEqual([50, 50, 20]);
  });
});
