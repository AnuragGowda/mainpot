import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHeroDemoPlayback } from "./hero-demo-playback";
import { evaluateHeroDemo } from "./settlement-example";

const finished = { alex: "20", morgan: "60", sam: "30", jordan: "50" };
const blank = { alex: "", morgan: "", sam: "", jordan: "" };

function startPlaying() {
  const playback = createHeroDemoPlayback();
  playback.setEnvironment({ reducedMotion: false, inView: true });
  return playback;
}

describe("homepage example playback", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("types the chips, shows the shortfall, corrects it, reveals payments and repeats", () => {
    const playback = startPlaying();
    expect(playback.getView().chips).toEqual(blank);

    const seen: string[] = [];
    let elapsed = 0;
    let last = "";
    while (elapsed < 13_000) {
      const { chips, frame } = playback.getView();
      const state = frame?.counting ? "counting" : `${evaluateHeroDemo(chips).badgeText} ${frame?.payments}`;
      if (state !== last) seen.push((last = state));
      vi.advanceTimersByTime(100);
      elapsed += 100;
    }
    expect(seen).toEqual(["counting", "$5 short 0", "Even 0", "Even 1", "Even 2", "counting"]);
  });

  it("keeps the finished result and no timers under reduced motion", () => {
    const playback = createHeroDemoPlayback();
    playback.setEnvironment({ reducedMotion: true, inView: true });
    expect(playback.getView()).toMatchObject({ chips: finished, frame: null, canPause: false });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("fills the finished values and stops for good when the visitor takes over", () => {
    const playback = startPlaying();
    vi.advanceTimersByTime(1500);
    expect(playback.getView().chips).not.toEqual(finished);

    playback.takeOver();
    playback.setEnvironment({ inView: false });
    playback.setEnvironment({ inView: true });
    vi.advanceTimersByTime(20_000);
    expect(playback.getView()).toMatchObject({ chips: finished, frame: null, canPause: false });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stops on Pause and continues on Play", () => {
    const playback = startPlaying();
    vi.advanceTimersByTime(1500);
    playback.togglePause();
    const held = playback.getView().chips;
    vi.advanceTimersByTime(20_000);
    expect(playback.getView().chips).toBe(held);
    expect(vi.getTimerCount()).toBe(0);

    playback.togglePause();
    vi.advanceTimersByTime(1000);
    expect(playback.getView().chips).not.toBe(held);
  });

  it("holds its step while out of view or hidden", () => {
    const playback = startPlaying();
    for (const [away, back] of [[{ inView: false }, { inView: true }], [{ hidden: true }, { hidden: false }]]) {
      playback.setEnvironment(away);
      expect(vi.getTimerCount()).toBe(0);
      playback.setEnvironment(back);
      expect(vi.getTimerCount()).toBe(1);
    }
  });

  it("updates the difference and payments from an edit after taking over", () => {
    const playback = startPlaying();
    vi.advanceTimersByTime(1500);

    playback.edit("sam", "25");
    const short = evaluateHeroDemo(playback.getView().chips);
    expect(short.badgeText).toBe("$5 short");
    expect(short.transfers).toEqual([]);

    playback.edit("jordan", "55");
    expect(evaluateHeroDemo(playback.getView().chips).transfers).toMatchObject([
      { from: "Alex", to: "Morgan", amount: 20 },
      { from: "Sam", to: "Jordan", amount: 15 },
    ]);
    expect(vi.getTimerCount()).toBe(0);
  });
});
