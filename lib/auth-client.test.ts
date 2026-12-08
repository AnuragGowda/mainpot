import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ getUser: vi.fn(), signInAnonymously: vi.fn(), getSession: vi.fn(), signOut: vi.fn() }));
vi.mock("./supabase-browser", () => ({ getBrowserSupabase: () => ({ auth }) }));
import { ensureCurrentUser, signOutUser } from "./auth-client";

describe("secure session recovery", () => {
  beforeEach(() => vi.resetAllMocks());
  it("preserves the existing authenticated identity", async () => {
    auth.getUser.mockResolvedValue({ data: { user: { id: "existing" } }, error: null });
    expect(await ensureCurrentUser()).toEqual({ id: "existing" });
    expect(auth.signInAnonymously).not.toHaveBeenCalled();
  });
  it("starts a guest identity only when there is no session", async () => {
    auth.getUser.mockResolvedValue({ data: { user: null }, error: { name: "AuthSessionMissingError" } });
    auth.signInAnonymously.mockResolvedValue({ data: { user: { id: "guest" } }, error: null });
    expect(await ensureCurrentUser()).toEqual({ id: "guest" });
    expect(auth.signInAnonymously).toHaveBeenCalledOnce();
  });
  it("does not replace an identity when auth verification fails", async () => {
    auth.getUser.mockResolvedValue({ data: { user: null }, error: { name: "AuthRetryableFetchError", message: "Network unavailable" } });
    await expect(ensureCurrentUser()).rejects.toThrow("Could not check your secure session");
    expect(auth.signInAnonymously).not.toHaveBeenCalled();
  });
});

describe("sign-out recovery", () => {
  const current = { refresh_token: "original" };
  const sessionResult = (session: typeof current | null, error: unknown = null) => ({ data: { session }, error });
  beforeEach(() => vi.resetAllMocks());

  it("reports confirmed global sign-out", async () => {
    auth.getSession.mockResolvedValue(sessionResult(current));
    auth.signOut.mockResolvedValue({ error: null });
    await expect(signOutUser()).resolves.toBe("signed-out");
    expect(auth.signOut).toHaveBeenCalledTimes(1);
  });

  it("recognizes a session already cleared after a global failure", async () => {
    auth.getSession.mockResolvedValueOnce(sessionResult(current)).mockResolvedValueOnce(sessionResult(null));
    auth.signOut.mockResolvedValue({ error: new Error("offline") });
    await expect(signOutUser()).resolves.toBe("local-only");
    expect(auth.signOut).toHaveBeenCalledTimes(1);
  });

  it("clears the retained session locally even when revocation also fails", async () => {
    auth.getSession.mockResolvedValueOnce(sessionResult(current)).mockResolvedValueOnce(sessionResult(current)).mockResolvedValueOnce(sessionResult(null));
    auth.signOut.mockResolvedValue({ error: new Error("offline") });
    await expect(signOutUser()).resolves.toBe("local-only");
    expect(auth.signOut).toHaveBeenLastCalledWith({ scope: "local" });
  });

  it("does not clear a replacement session", async () => {
    auth.getSession.mockResolvedValueOnce(sessionResult(current)).mockResolvedValueOnce(sessionResult({ refresh_token: "replacement" }));
    auth.signOut.mockResolvedValue({ error: new Error("offline") });
    await expect(signOutUser()).rejects.toThrow("Could not sign out");
    expect(auth.signOut).toHaveBeenCalledTimes(1);
  });

  it("does not report local sign-out when the session remains", async () => {
    auth.getSession.mockResolvedValue(sessionResult(current));
    auth.signOut.mockResolvedValue({ error: new Error("offline") });
    await expect(signOutUser()).rejects.toThrow("Could not sign out");
    expect(auth.signOut).toHaveBeenLastCalledWith({ scope: "local" });
  });
});
