import type { SupabaseClient } from "@supabase/supabase-js";
import type { GamePushEvent } from "./push-client";
import { isTrustedPushEndpoint } from "./push-endpoint";
import { sendWebPush } from "./push-server";

interface PushDelivery {
  delivery_id: string;
  lease_token: string;
  subscription_updated_at: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  dispatch_id: string;
  event_type: GamePushEvent;
  game_id: string;
  game_code: string;
  game_name: string;
  subject_name: string | null;
  player_count: number;
  ttl_seconds: number;
}

type Outcome = "sent" | "expired" | "discarded" | "retry";

function payloadFor(delivery: PushDelivery) {
  const content = delivery.event_type === "player_joined"
    ? {
        title: `${delivery.subject_name ?? "A player"} joined ${delivery.game_name}`,
        body: `${delivery.player_count} ${delivery.player_count === 1 ? "player is" : "players are"} at the table.`,
      }
    : delivery.event_type === "game_settling"
      ? { title: "Cash-outs are ready", body: `${delivery.game_name} is moving to settlement.` }
      : { title: "Settlement is ready", body: `${delivery.game_name}’s final payments are ready to review.` };
  return {
    ...content,
    icon: "/mainpot-ace-192.png",
    badge: "/mainpot-ace-badge.png",
    tag: `mainpot-${delivery.game_id}-${delivery.event_type}`,
    url: `/game/${delivery.game_code}`,
  };
}

async function sendDelivery(delivery: PushDelivery): Promise<Outcome> {
  if (delivery.ttl_seconds < 1 || !isTrustedPushEndpoint(delivery.endpoint)) return "discarded";

  try {
    // The provider can coalesce a repeat if its first acceptance was lost
    // before Postgres could record it.
    const topic = delivery.dispatch_id.replaceAll("-", "");
    await sendWebPush(delivery, payloadFor(delivery), delivery.ttl_seconds, topic);
    return "sent";
  } catch (cause) {
    const status = (cause as { statusCode?: number } | null)?.statusCode;
    if (status === 404 || status === 410) return "expired";
    if (status === 400 || status === 413) return "discarded";
    return "retry";
  }
}

export async function deliverQueuedPush(admin: SupabaseClient, dispatchId?: string) {
  const { data, error } = await admin.rpc("claim_push_deliveries", {
    input_dispatch_id: dispatchId ?? null,
  });
  if (error) throw new Error("Push delivery claim failed");

  // Acknowledge devices independently so a failed send or write cannot replay
  // the other devices after their own successes have been committed.
  const results = await Promise.allSettled((data as PushDelivery[]).map(async (delivery) => {
    const outcome = await sendDelivery(delivery);
    const { error: finishError } = await admin.rpc("finish_push_delivery", {
      input_delivery_id: delivery.delivery_id,
      input_lease_token: delivery.lease_token,
      input_outcome: outcome,
      input_subscription_updated_at: delivery.subscription_updated_at,
    });
    if (finishError) throw new Error("Push delivery acknowledgement failed");
    return outcome;
  }));
  if (results.some((result) => result.status === "rejected")) {
    throw new Error("Push delivery acknowledgement failed");
  }

  return {
    sent: results.filter((result) => result.status === "fulfilled" && result.value === "sent").length,
    retryableFailures: results.filter((result) => result.status === "fulfilled" && result.value === "retry").length,
  };
}
