import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ getUser: vi.fn(), signInAnonymously: vi.fn(), getSession: vi.fn(), signOut: vi.fn() }));
vi.mock("./supabase-browser", () => ({ getBrowserSupabase: () => ({ auth }) }));
import { ensureCurrentUser, signOutUser } from "./auth-client";

describe("secure session recovery", () => {
  beforeEach(() => vi.resetAllMocks());
  it("preserves the existing authenticated identity", async () => {
    auth.getSession.mockResolvedValue({ data: { session: { user: { id: "existing" } } }, error: null });
    expect(await ensureCurrentUser()).toEqual({ id: "existing" });
    expect(auth.signInAnonymously).not.toHaveBeenCalled();
  });
  it("starts a guest identity only when there is no session", async () => {
    auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    auth.signInAnonymously.mockResolvedValue({ data: { user: { id: "guest" } }, error: null });
    expect(await ensureCurrentUser()).toEqual({ id: "guest" });
    expect(auth.signInAnonymously).toHaveBeenCalledOnce();
  });
  it("does not replace an identity when auth verification fails", async () => {
    auth.getSession.mockResolvedValue({ data: { session: null }, error: { name: "AuthRetryableFetchError", message: "Network unavailable" } });
    await expect(ensureCurrentUser()).rejects.toThrow("Could not check your secure session");
    expect(auth.signInAnonymously).not.toHaveBeenCalled();
  });
});

describe("sign-out", () => {
  const session = { data: { session: { user: { id: "me" } } }, error: null };
  beforeEach(() => vi.resetAllMocks());
  afterEach(() => vi.useRealTimers());

  it("ends the session on this device only", async () => {
    auth.signOut.mockResolvedValue({ error: null });
    await expect(signOutUser()).resolves.toBe("signed-out");
    expect(auth.signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
  });
  it("completes without signal once the stored session is gone", async () => {
    auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    auth.signOut.mockResolvedValue({ error: new Error("offline") });
    await expect(signOutUser()).resolves.toBe("signed-out");
  });
  it("completes when the server never answers", async () => {
    vi.useFakeTimers();
    auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    auth.signOut.mockReturnValue(new Promise(() => {}));
    const outcome = signOutUser();
    await vi.advanceTimersByTimeAsync(5_000);
    await expect(outcome).resolves.toBe("signed-out");
  });
  it("stops this device's alerts, without needing signal", async () => {
    const unsubscribe = vi.fn().mockResolvedValue(true);
    vi.stubGlobal("navigator", { serviceWorker: { getRegistration: async () => ({ pushManager: { getSubscription: async () => ({ unsubscribe }) } }) } });
    auth.signOut.mockResolvedValue({ error: null });
    await signOutUser();
    expect(unsubscribe).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });
  it("does not claim a sign-out while the session remains", async () => {
    auth.getSession.mockResolvedValue(session);
    auth.signOut.mockResolvedValue({ error: new Error("offline") });
    await expect(signOutUser()).rejects.toThrow("Could not sign out");
  });
});
