import { createClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { submitGameFeedback } from "./data";
import { trackProductOpsEvent } from "./product-ops";
import { getBrowserSupabase } from "./supabase-browser";

vi.mock("./supabase", () => ({ isSupabaseConfigured: true }));
vi.mock("./supabase-browser", () => ({ getBrowserSupabase: vi.fn() }));
vi.mock("./auth-client", () => ({ requireSessionUser: async () => ({ id: "user-1" }) }));
vi.mock("./product-ops", () => ({ productOpsEnabled: () => false, trackProductOpsEvent: vi.fn() }));

const inserts: unknown[] = [];
const changes: unknown[] = [];
let conflict: string | null;

beforeEach(() => {
  inserts.length = 0;
  changes.length = 0;
  conflict = null;
  vi.mocked(trackProductOpsEvent).mockClear();
  vi.mocked(getBrowserSupabase).mockReturnValue(createClient("https://fixture.invalid", "fixture", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/players")) return Response.json([{ id: "p1", user_id: "user-1", session_id: "s1" }]);
      if (init?.method === "PATCH") {
        changes.push(JSON.parse(String(init.body)));
        return new Response(null, { status: 204 });
      }
      inserts.push(JSON.parse(String(init?.body)));
      if (conflict) return Response.json({ code: "23505", message: `duplicate key value violates unique constraint "${conflict}"` }, { status: 409 });
      return new Response(null, { status: 201 });
    } },
  }));
});

describe("game rating saves", () => {
  it("sends the client's id with the rating", async () => {
    await submitGameFeedback("game-1", 4, "rating-1");
    expect(inserts).toEqual([{ id: "rating-1", game_id: "game-1", player_id: "p1", score: 4 }]);
    expect(trackProductOpsEvent).toHaveBeenCalledTimes(1);
  });

  it("changes the score of the same rating, without reporting it twice", async () => {
    conflict = "game_feedback_pkey";
    await expect(submitGameFeedback("game-1", 4, "rating-1")).resolves.toBeUndefined();
    expect(changes).toEqual([{ score: 4 }]);
    expect(trackProductOpsEvent).not.toHaveBeenCalled();
  });

  it("still fails on any other conflict", async () => {
    conflict = "game_feedback_other_key";
    await expect(submitGameFeedback("game-1", 4, "rating-1")).rejects.toMatchObject({ code: "23505" });
  });
});
