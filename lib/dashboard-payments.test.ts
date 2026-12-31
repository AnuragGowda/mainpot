import { createClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getUserGames } from "./stats";
import { getBrowserSupabase } from "./supabase-browser";

vi.mock("./supabase-browser", () => ({ getBrowserSupabase: vi.fn() }));

const requests: URL[] = [];
let history: unknown[];

// Exercise the real query builder with a synthetic PostgREST response.
beforeEach(() => {
  requests.length = 0;
  history = [];
  vi.mocked(getBrowserSupabase).mockReturnValue(createClient("https://fixture.invalid", "fixture", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input) => {
      const url = new URL(String(input));
      requests.push(url);
      if (url.pathname.endsWith("/game_participants")) return Response.json(history);
      if (url.pathname.endsWith("/players")) return Response.json(["recent", "recent", "old", "old"].map((game_id) => ({ game_id })));
      return Response.json([]);
    } },
  }));
});

describe("a page of past games", () => {
  it("cuts the page after counting players, so games nobody else was in take no place", async () => {
    history = ["old", "recent"].map((id, index) => ({
      game_id: id, net_result: 5,
      games: { id, code: "ABC234", name: id, buy_in_amount: 20, ended_at: `2026-12-0${index + 1}T12:00:00Z` },
    }));
    const page = await getUserGames("host", 1);
    expect(page).toMatchObject([{ gameId: "recent", playerCount: 2 }]);
    expect(requests.map((url) => url.pathname)).toEqual(["/rest/v1/game_participants", "/rest/v1/players"]);
    expect(requests[1].searchParams.get("game_id")).toBe("in.(recent,old)");
  });

});
