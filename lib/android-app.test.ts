import { afterEach, describe, expect, it, vi } from "vitest";
import { inAndroidApp } from "./android-app";

function visit(search: string, referrer = "", session = new Map<string, string>()) {
  vi.stubGlobal("document", { referrer });
  vi.stubGlobal("window", {
    location: { search },
    sessionStorage: {
      getItem: (key: string) => session.get(key) ?? null,
      setItem: (key: string, value: string) => void session.set(key, value),
    },
  });
  return session;
}

describe("Android app detection", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("knows the app by its start address or its referrer, and remembers it", () => {
    const session = visit("?source=play");
    expect(inAndroidApp()).toBe(true);
    visit("", "", session);
    expect(inAndroidApp()).toBe(true);
    visit("", "android-app://app.mainpot/");
    expect(inAndroidApp()).toBe(true);
  });

  it("leaves a browser visit alone", () => {
    visit("?source=friend", "https://example.test/");
    expect(inAndroidApp()).toBe(false);
  });
});
