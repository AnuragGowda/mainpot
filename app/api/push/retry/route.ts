import { createHmac, timingSafeEqual } from "node:crypto";
import { deliverQueuedPush } from "@/lib/push-delivery";
import { getPushAdminClient } from "@/lib/push-server";

export const maxDuration = 30;

function verifiedCronRequest(request: Request, secret: string): boolean {
  const authorization = request.headers.get("authorization") ?? "";
  const match = authorization.match(/^MainpotPush (\d{10})\.([0-9a-f]{64})$/);
  if (!match) return false;
  const [, timestamp, signature] = match;
  const ageSeconds = Math.floor(Date.now() / 1000) - Number(timestamp);
  if (ageSeconds < -5 || ageSeconds > 90) return false;

  const expected = createHmac("sha256", secret).update(`mainpot-push-retry:${timestamp}`).digest();
  return timingSafeEqual(Buffer.from(signature, "hex"), expected);
}

export async function POST(request: Request) {
  const secret = process.env.MAINPOT_PUSH_RETRY_SECRET;
  if (!secret || secret.length < 32) return new Response(null, { status: 503 });
  if (!verifiedCronRequest(request, secret)) return new Response(null, { status: 401 });

  const admin = getPushAdminClient();
  if (!admin) return new Response(null, { status: 503 });
  try {
    return Response.json(await deliverQueuedPush(admin), { headers: { "cache-control": "no-store" } });
  } catch {
    console.error("Mainpot could not process the push delivery queue");
    return new Response(null, { status: 503 });
  }
}
