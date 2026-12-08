import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

const send = vi.hoisted(() => vi.fn());
vi.mock("./push-server", () => ({ sendWebPush: send }));

import { deliverQueuedPush } from "./push-delivery";

function delivery(id: string, endpoint = `https://web.push.apple.com/${id}`) {
  return {
    delivery_id: id, lease_token: `lease-${id}`, subscription_updated_at: "2026-12-07T12:00:00Z",
    endpoint, p256dh: "key", auth: "auth",
    dispatch_id: "10000000-0000-4000-8000-000000000000", event_type: "player_joined",
    game_id: "game-id", game_code: "ABCDEF", game_name: "Friday game", subject_name: "Chris",
    player_count: 3, ttl_seconds: 525,
  };
}

describe("queued push delivery", () => {
  const rpc = vi.fn();
  const admin = { rpc } as unknown as SupabaseClient;

  beforeEach(() => {
    rpc.mockReset();
    send.mockReset();
  });

  it("acknowledges successes, transient and expired devices independently", async () => {
    const accepted = delivery("accepted");
    const transient = delivery("transient");
    const expired = delivery("expired");
    const untrusted = delivery("untrusted", "https://127.0.0.1/untrusted");
    rpc.mockResolvedValueOnce({ data: [accepted, transient, expired, untrusted] }).mockResolvedValue({});
    send.mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce({ statusCode: 503 })
      .mockRejectedValueOnce({ statusCode: 410 });

    await expect(deliverQueuedPush(admin, "dispatch")).resolves.toEqual({ sent: 1, retryableFailures: 1 });
    expect(rpc).toHaveBeenCalledWith("claim_push_deliveries", { input_dispatch_id: "dispatch" });
    expect(send).toHaveBeenCalledTimes(3);
    expect(send).toHaveBeenCalledWith(
      accepted,
      expect.objectContaining({ title: "Chris joined Friday game", body: "3 players are at the table.", url: "/game/ABCDEF" }),
      525, "10000000000040008000000000000000",
    );
    for (const [item, outcome] of [[accepted, "sent"], [transient, "retry"], [expired, "expired"], [untrusted, "discarded"]] as const) {
      expect(rpc).toHaveBeenCalledWith("finish_push_delivery", {
        input_delivery_id: item.delivery_id, input_lease_token: item.lease_token,
        input_subscription_updated_at: item.subscription_updated_at, input_outcome: outcome,
      });
    }
  });

  it("leaves a failed acknowledgement to recover via its lease and waits for the other acknowledgements", async () => {
    let finishSibling: (() => void) | undefined;
    rpc.mockResolvedValueOnce({ data: [delivery("first"), delivery("sibling")] })
      .mockResolvedValueOnce({ error: {} })
      .mockImplementationOnce(() => new Promise(resolve => { finishSibling = () => resolve({}); }));
    const work = deliverQueuedPush(admin);
    const assertion = expect(work).rejects.toThrow("acknowledgement failed");
    await vi.waitFor(() => expect(finishSibling).toBeTypeOf("function"));
    finishSibling?.();
    await assertion;
  });
});
