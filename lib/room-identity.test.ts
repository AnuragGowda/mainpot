import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { addBuyIn, createGame, getGame, openGame, subscribeToGame } from "./data";
import SessionEnded from "../components/GameRoom/SessionEnded";

const auth = vi.hoisted(() => ({ getUser: vi.fn(), getSession: vi.fn(), signInAnonymously: vi.fn() }));
const rpc = vi.hoisted(() => vi.fn());
vi.mock("./supabase", () => ({ isSupabaseConfigured: true }));
vi.mock("./realtime-subscription", () => ({ subscribeWithPollingFallback: () => vi.fn() }));
vi.mock("./product-ops", async (actual) => ({ ...await actual<object>(), trackProductOpsEvent: vi.fn() }));
vi.mock("./supabase-browser", () => {
  const query: Record<string, unknown> = new Proxy({}, {
    get: (_, key) => key === "then"
      ? (done: (answer: unknown) => unknown) => done({ data: null, error: null })
      : () => query,
  });
  return { getBrowserSupabase: () => ({ auth, rpc, from: () => query }) };
});

const session = (id: string | null) => ({ data: { session: id ? { user: { id } } : null }, error: null });

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  const storage = new Map<string, string>();
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("window", Object.assign(new EventTarget(), {
    setInterval, clearInterval, setTimeout, clearTimeout,
    localStorage: { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) },
  }));
  vi.stubGlobal("document", new EventTarget());
  auth.getSession.mockResolvedValue(session(null));
  auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
  auth.signInAnonymously.mockImplementation(async () => {
    auth.getSession.mockResolvedValue(session("guest"));
    return { data: { user: { id: "guest" } }, error: null };
  });
  rpc.mockReturnValue({
    maybeSingle: async () => ({ data: null, error: null }),
    abortSignal: () => ({ single: async () => ({ data: { code: "ABC234", game_id: "g" }, error: null }) }),
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("stops a room whose session ended without starting a new guest", async () => {
  const onStatusChange = vi.fn();
  const unsubscribe = subscribeToGame("g", vi.fn(), { onStatusChange });
  await vi.advanceTimersByTimeAsync(10_000);
  expect(onStatusChange).toHaveBeenLastCalledWith("signed-out");
  expect(auth.getSession).toHaveBeenCalledTimes(1);
  expect(auth.signInAnonymously).not.toHaveBeenCalled();
  unsubscribe();
});

it("refuses a ledger write or a saved-table lookup without a session", async () => {
  await expect(addBuyIn("g", "p", 20, "buy_in", null, "key")).rejects.toThrow("Sign in again");
  await expect(getGame("ABC234")).rejects.toThrow("Sign in again");
  expect(auth.signInAnonymously).not.toHaveBeenCalled();
});

it("explains the lookup limit and leaves other failures to the page", async () => {
  auth.getSession.mockResolvedValue(session("host"));
  const failing = (message: string) => {
    rpc.mockReturnValue({ maybeSingle: async () => ({ data: null, error: { message } }) });
    return getGame("ABC234").catch((error: unknown) => error);
  };
  expect(await failing("Too many requests. Please wait and try again.")).toEqual(new Error("Too many requests. Please wait and try again."));
  // Pages print an Error's message and use their own words for anything else.
  expect(await failing("permission denied")).not.toBeInstanceOf(Error);
  expect(await failing("TypeError: Failed to fetch")).toEqual(new Error("Not sure that went through. Check your connection."));
});

it("starts a guest when a game is opened or created", async () => {
  await openGame("ABC234");
  expect(auth.signInAnonymously).toHaveBeenCalledOnce();
  auth.getSession.mockResolvedValue(session(null));
  await createGame("Friday", "Casey", 20);
  expect(auth.signInAnonymously).toHaveBeenCalledTimes(2);
});

it("does not ask the auth server who the player is on every read", async () => {
  auth.getSession.mockResolvedValue(session("host"));
  await getGame("ABC234");
  await openGame("ABC234");
  expect(auth.getUser).not.toHaveBeenCalled();
});

it("tells a guest something true and an account holder to sign in", () => {
  const screen = (guest: boolean, over = false) => renderToStaticMarkup(createElement(SessionEnded, { code: "ABC234", guest, over, onRejoin: vi.fn() }));
  expect(screen(false)).toContain("Sign in again to get your seat back");
  expect(screen(false)).toContain("/signin?next=%2Fgame%2FABC234");
  expect(screen(true)).toContain("Join again");
  expect(screen(true)).not.toContain("Sign in");
  // A game that is over takes no new seat.
  expect(screen(true, true)).not.toContain("Join again");
});
