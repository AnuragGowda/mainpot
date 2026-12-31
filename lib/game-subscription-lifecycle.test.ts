import { afterEach, expect, it, vi } from "vitest";
import { subscribeToGame } from "./data";

const mocks = vi.hoisted(() => ({
  client: {} as Record<string, unknown>,
  authenticate: vi.fn(() => new Promise<never>(() => {})),
  callbacks: [] as (() => void)[],
  subscribed: undefined as ((status: string) => void) | undefined,
}));
vi.mock("./supabase", () => ({ isSupabaseConfigured: true }));
vi.mock("./supabase-browser", () => ({ getBrowserSupabase: () => mocks.client }));
vi.mock("./auth-client", () => ({ requireSessionUser: mocks.authenticate, SessionEndedError: class extends Error {} }));
vi.mock("./realtime-subscription", () => ({
  subscribeWithPollingFallback: (_client: unknown, _topic: string, configure: (channel: unknown) => void) => {
    const channel = {
      on: (_event: string, _filter: unknown, callback: () => void) => {
        mocks.callbacks.push(callback);
        return channel;
      },
      subscribe: (callback: (status: string) => void) => { mocks.subscribed = callback; },
    };
    configure(channel);
    return vi.fn();
  },
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.clearAllMocks();
  mocks.callbacks.length = 0;
});

it("does not start auth or snapshot reads from late callbacks after unsubscribe", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("window", {
    setInterval, clearInterval, setTimeout, clearTimeout,
    addEventListener: vi.fn(), removeEventListener: vi.fn(),
  });
  vi.stubGlobal("document", new EventTarget());
  const onSnapshot = vi.fn();
  const unsubscribe = subscribeToGame("game-id", onSnapshot);
  expect(mocks.callbacks.length).toBeGreaterThan(0);
  unsubscribe();
  for (const callback of mocks.callbacks) callback();
  mocks.subscribed?.("SUBSCRIBED");
  await vi.advanceTimersByTimeAsync(2_000);
  expect(mocks.authenticate).not.toHaveBeenCalled();
  expect(onSnapshot).not.toHaveBeenCalled();
  // An active subscription still starts its authoritative reconciliation.
  const active = subscribeToGame("active-game", onSnapshot);
  mocks.subscribed?.("SUBSCRIBED");
  expect(mocks.authenticate).toHaveBeenCalledOnce();
  active();
});

/** Each round of reads takes the next name; "hold" keeps its answer back. */
function room(rounds: { name: string; hold?: Promise<void> }[]) {
  let round = rounds[0];
  mocks.client.from = (table: string) => {
    if (table === "games") round = rounds.length > 1 ? rounds.shift()! : rounds[0];
    const { name, hold } = round;
    const data = table === "games" ? { id: "g", name } : [];
    const query: Record<string, unknown> = new Proxy({}, {
      get: (_, key) => key === "then"
        ? (done: (answer: unknown) => unknown) => Promise.resolve(hold).then(() => done({ data, error: null }))
        : () => query,
    });
    return query;
  };
}

function browser() {
  vi.useFakeTimers();
  const page = Object.assign(new EventTarget(), { visibilityState: "visible" });
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("window", { setInterval, clearInterval, setTimeout, clearTimeout, addEventListener: vi.fn(), removeEventListener: vi.fn() });
  vi.stubGlobal("document", page);
  mocks.authenticate.mockImplementation(async () => ({ id: "host" }) as never);
  return page;
}

const names = (onSnapshot: ReturnType<typeof vi.fn>) => onSnapshot.mock.calls.map(([next]) => next.game.name);

it("gives up on a refresh that never answers and ignores it if it answers late", async () => {
  browser();
  vi.spyOn(console, "error").mockImplementation(() => {});
  let release = () => {};
  room([{ name: "late", hold: new Promise<void>((done) => { release = done; }) }, { name: "newer" }]);
  const onSnapshot = vi.fn();
  const onStatusChange = vi.fn();
  const unsubscribe = subscribeToGame("g", onSnapshot, { onStatusChange });
  await vi.advanceTimersByTimeAsync(13_000);
  expect(onStatusChange).toHaveBeenCalledWith("stale");
  expect(names(onSnapshot)[0]).toBe("newer");
  release();
  await vi.advanceTimersByTimeAsync(0);
  expect(names(onSnapshot)).not.toContain("late");
  unsubscribe();
});

it("refreshes as soon as the page becomes visible again", async () => {
  const page = browser();
  room([{ name: "table" }]);
  const onSnapshot = vi.fn();
  const unsubscribe = subscribeToGame("g", onSnapshot);
  page.dispatchEvent(new Event("visibilitychange"));
  await vi.advanceTimersByTimeAsync(0);
  expect(names(onSnapshot)).toEqual(["table"]);
  unsubscribe();
});
