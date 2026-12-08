import { requestIsSameOrigin } from "@/lib/request-origin";
import { createServerSupabase } from "@/lib/supabase-server";
import { getPushAdminClient, pushIsConfigured } from "@/lib/push-server";
import { deliverQueuedPush } from "@/lib/push-delivery";
import type { GamePushEvent } from "@/lib/push-client";

export const maxDuration = 30;

const allowedEvents = new Set<GamePushEvent>([
  "player_joined",
  "game_settling",
  "game_finalized",
]);

interface DispatchBody {
  gameId?: unknown;
  event?: unknown;
  subjectPlayerId?: unknown;
}

function isUuid(value: unknown): value is string {
  return typeof value === "string"
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export async function POST(request: Request) {
  if (!pushIsConfigured()) return new Response(null, { status: 204 });
  if (!requestIsSameOrigin(request)) return new Response(null, { status: 403 });

  const client = await createServerSupabase();
  const admin = getPushAdminClient();
  if (!client || !admin) return new Response(null, { status: 204 });
  const { data: { user }, error: authError } = await client.auth.getUser();
  if (authError || !user) return new Response(null, { status: 401 });

  const body = await request.json().catch(() => null) as DispatchBody | null;
  if (!body || !isUuid(body.gameId)
    || typeof body.event !== "string"
    || !allowedEvents.has(body.event as GamePushEvent)) {
    return new Response(null, { status: 400 });
  }

  const subjectPlayerId = body.event === "player_joined" ? body.subjectPlayerId : null;
  if (body.event === "player_joined" && !isUuid(subjectPlayerId)) {
    return new Response(null, { status: 400 });
  }

  const { data: dispatchId, error } = await admin.rpc("enqueue_push_dispatch", {
    input_game_id: body.gameId,
    input_event: body.event,
    input_sender_user_id: user.id,
    input_subject_player_id: subjectPlayerId,
  });
  if (error) return new Response(null, { status: error.code === "42501" ? 403 : 503 });
  if (!dispatchId) return new Response(null, { status: 204 });

  try {
    const { sent } = await deliverQueuedPush(admin, dispatchId);
    return Response.json({ sent }, { status: 202 });
  } catch {
    // The durable event can still be expanded or retried by the worker.
    console.error("Mainpot could not process an accepted push dispatch");
    return Response.json({ queued: true }, { status: 202 });
  }
}
