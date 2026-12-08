import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createServerSupabase: vi.fn(), rpc: vi.fn(), deliverQueuedPush: vi.fn(),
}));
vi.mock("@/lib/request-origin", async () => import("./request-origin"));
vi.mock("@/lib/supabase-server", () => ({ createServerSupabase: mocks.createServerSupabase }));
vi.mock("@/lib/push-server", () => ({ pushIsConfigured: () => true, getPushAdminClient: () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/push-delivery", () => ({ deliverQueuedPush: mocks.deliverQueuedPush }));
import { POST } from "../app/api/push/dispatch/route";

const gameId = "10000000-0000-4000-8000-000000000000";
const subjectPlayerId = "20000000-0000-4000-8000-000000000000";
const body = { gameId, event: "player_joined", subjectPlayerId, senderUserId: "forged-sender" };

function request(origin = "http://127.0.0.1:3110", host = "127.0.0.1:3110", input = {}) {
  return new Request("http://localhost:3110/api/push/dispatch", {
    method: "POST", headers: { host, origin, "content-type": "application/json" }, body: JSON.stringify(input),
  });
}

describe("push dispatch authorization and queueing", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.createServerSupabase.mockResolvedValue({ auth: { getUser: async () => ({ data: { user: { id: "user-id" } }, error: null }) } });
  });

  it("accepts the actual host and proceeds to authenticated body validation", async () => {
    expect((await POST(request())).status).toBe(400);
    expect(mocks.createServerSupabase).toHaveBeenCalledOnce();
  });

  it.each(["http://localhost:3110", "http://evil.example"])("rejects unrelated origin %s before authentication", async origin => {
    expect((await POST(request(origin))).status).toBe(403);
    expect(mocks.createServerSupabase).not.toHaveBeenCalled();
  });

  it("rejects malformed Host headers", async () => {
    expect((await POST(request("http://127.0.0.1:3110", "user@evil.example"))).status).toBe(403);
    expect(mocks.createServerSupabase).not.toHaveBeenCalled();
  });

  it("requires authentication before enqueuing", async () => {
    mocks.createServerSupabase.mockResolvedValue({ auth: { getUser: async () => ({ data: { user: null } }) } });
    expect((await POST(request(undefined, undefined, body))).status).toBe(401);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("enqueues with the authenticated identity and then tries immediate delivery", async () => {
    mocks.rpc.mockResolvedValue({ data: "dispatch-id", error: null });
    mocks.deliverQueuedPush.mockResolvedValue({ sent: 2 });
    const response = await POST(request(undefined, undefined, body));
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ sent: 2 });
    expect(mocks.rpc).toHaveBeenCalledWith("enqueue_push_dispatch", {
      input_game_id: gameId, input_event: "player_joined", input_sender_user_id: "user-id",
      input_subject_player_id: subjectPlayerId,
    });
    expect(mocks.deliverQueuedPush).toHaveBeenCalledWith({ rpc: mocks.rpc }, "dispatch-id");
  });

  it.each([
    [{ data: null, error: null }, 204],
    [{ error: { code: "42501" } }, 403],
    [{ error: { code: "08006" } }, 503],
  ])("skips delivery when enqueue reports %o", async (result, status) => {
    mocks.rpc.mockResolvedValue(result);
    expect((await POST(request(undefined, undefined, body))).status).toBe(status);
    expect(mocks.deliverQueuedPush).not.toHaveBeenCalled();
  });

  it("keeps an accepted event queued when the first attempt cannot read recipients", async () => {
    mocks.rpc.mockResolvedValue({ data: "dispatch-id", error: null });
    mocks.deliverQueuedPush.mockRejectedValue(new Error("database failed after enqueue"));
    const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const response = await POST(request(undefined, undefined, body));
      expect(response.status).toBe(202);
      expect(await response.json()).toEqual({ queued: true });
    } finally {
      report.mockRestore();
    }
  });
});
