import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getPushAdminClient: vi.fn(), deliverQueuedPush: vi.fn() }));
vi.mock("@/lib/push-server", () => ({ getPushAdminClient: mocks.getPushAdminClient }));
vi.mock("@/lib/push-delivery", () => ({ deliverQueuedPush: mocks.deliverQueuedPush }));
import { POST } from "../app/api/push/retry/route";

const secret = "x".repeat(32);
function request(authorization?: string) {
  return new Request("https://mainpot.app/api/push/retry", {
    method: "POST", headers: authorization ? { authorization } : undefined,
  });
}

function signedHeader(key = secret, offset = 0) {
  const timestamp = Math.floor(Date.now() / 1000) + offset;
  const signature = createHmac("sha256", key).update(`mainpot-push-retry:${timestamp}`).digest("hex");
  return `MainpotPush ${timestamp}.${signature}`;
}

describe("scheduled push retry", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("MAINPOT_PUSH_RETRY_SECRET", secret);
  });
  afterEach(() => vi.unstubAllEnvs());

  it("rejects missing, invalid, stale, and future signatures", async () => {
    const unauthorized = [undefined, `Bearer ${secret}`, signedHeader("bad key"), signedHeader(secret, -120), signedHeader(secret, 30)];
    for (const authorization of unauthorized) {
      expect((await POST(request(authorization))).status).toBe(401);
    }
    expect(mocks.getPushAdminClient).not.toHaveBeenCalled();
  });

  it("processes the global due queue with the app-scoped signature and no browser session", async () => {
    const admin = {};
    mocks.getPushAdminClient.mockReturnValue(admin);
    mocks.deliverQueuedPush.mockResolvedValue({ sent: 1, retryableFailures: 0 });
    const response = await POST(request(signedHeader()));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ sent: 1, retryableFailures: 0 });
    expect(mocks.deliverQueuedPush).toHaveBeenCalledWith(admin);
  });
});
