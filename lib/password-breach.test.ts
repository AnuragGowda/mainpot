import { afterEach, describe, expect, it, vi } from "vitest";
import { checkPasswordBreach } from "./password-breach";
import { POST } from "../app/api/password-range/route";

const fakePassword = "unit-test-only-password";
async function fakeHash() {
  const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(fakePassword));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}
afterEach(() => vi.unstubAllGlobals());

describe("password breach checks", () => {
  it("sends only a prefix and rejects a known match", async () => {
    const hash = await fakeHash();
    const fetchMock = vi.fn().mockResolvedValue(new Response(`${hash.slice(5)}:4\r\n${"A".repeat(35)}:0\r\n`));
    vi.stubGlobal("fetch", fetchMock);
    expect(await checkPasswordBreach(fakePassword)).toBe("leaked");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/password-range");
    expect(init.body).toBe(hash.slice(0, 5));
    expect(init.credentials).toBe("omit");
    expect(JSON.stringify(init)).not.toContain(fakePassword);
    expect(JSON.stringify(init)).not.toContain(hash);
  });
  it("ignores padding and accepts an absent match", async () => {
    const hash = await fakeHash();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(`${hash.slice(5)}:0\r\n${"B".repeat(35)}:1`)));
    expect(await checkPasswordBreach(fakePassword)).toBe("not-found");
  });
  it("reports network, HTTP, malformed and timeout failures as unavailable", async () => {
    for (const result of [new Response(null, { status: 503 }), new Response("invalid")]) {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(result));
      expect(await checkPasswordBreach(fakePassword)).toBe("unavailable");
    }
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new DOMException("timeout", "TimeoutError")));
    expect(await checkPasswordBreach(fakePassword)).toBe("unavailable");
  });
});

describe("range proxy", () => {
  it("validates input and forwards only the prefix to the fixed upstream with padding", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(`${"A".repeat(35)}:1`));
    vi.stubGlobal("fetch", fetchMock);
    const request = new Request("https://mainpot.test/api/password-range", { method: "POST", body: "ABCDE", headers: { cookie: "private=example", authorization: "Bearer example" } });
    const result = await POST(request);
    expect(result.status).toBe(200);
    expect(result.headers.get("cache-control")).toBe("no-store");
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.pwnedpasswords.com/range/ABCDE");
    expect(fetchMock.mock.calls[0][1].headers).toEqual({ "Add-Padding": "true" });
    expect(fetchMock.mock.calls[0][1].redirect).toBe("error");
    expect((await POST(new Request("https://mainpot.test/api/password-range", { method: "POST", body: "ABCDE/anything" }))).status).toBe(400);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("returns unavailable for upstream errors", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    expect((await POST(new Request("https://mainpot.test/api/password-range", { method: "POST", body: "ABCDE" }))).status).toBe(503);
  });
});
