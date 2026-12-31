import { beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const auth = vi.hoisted(() => ({ user: { id: "user" } as { id: string; is_anonymous?: boolean } | null, signOut: false }));
vi.mock("@supabase/ssr", () => ({
  DEFAULT_COOKIE_OPTIONS: { path: "/", sameSite: "lax", maxAge: 400 * 24 * 60 * 60 },
  createServerClient: (_url: string, _key: string, options: { cookies: { setAll: (cookies: unknown[]) => void } }) => ({
    auth: {
      getUser: async () => {
        // What the real client does with a revoked session: clear the cookie.
        if (auth.signOut) options.cookies.setAll([{ name: "sb-test-auth-token", value: "", options: { path: "/" } }]);
        return { data: { user: auth.signOut ? null : auth.user } };
      },
    },
  }),
}));

let proxy: (request: NextRequest) => Promise<Response & { cookies: { get: (name: string) => { value: string; maxAge?: number } | undefined } }>;

beforeAll(async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://test.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test-key");
  ({ proxy } = await import("../proxy"));
});

function visit(path: string, headers: Record<string, string> = {}, cookie = "sb-test-auth-token=abc") {
  return proxy(new NextRequest(`https://mainpot.app${path}`, { headers: { accept: "text/html", cookie, ...headers } }));
}

describe("session cookie lifetime", () => {
  it("resends the session with its long life on a page visit", async () => {
    auth.user = { id: "user" };
    auth.signOut = false;
    const sent = (await visit("/", {}, "sb-test-auth-token.0=abc; sb-test-auth-token.1=def; theme=dark")).cookies;
    expect(sent.get("sb-test-auth-token.0")).toMatchObject({ value: "abc", maxAge: 400 * 24 * 60 * 60 });
    expect(sent.get("sb-test-auth-token.1")?.value).toBe("def");
    expect(sent.get("theme")).toBeUndefined();
  });

  it("leaves prefetches, API calls and client fetches alone", async () => {
    auth.signOut = false;
    for (const response of [
      await visit("/", { "sec-purpose": "prefetch" }),
      await visit("/api/health"),
      await visit("/", { accept: "*/*" }),
    ]) expect(response.cookies.get("sb-test-auth-token")).toBeUndefined();
  });

  it("keeps every response that sets the session out of shared caches", async () => {
    auth.user = { id: "user" };
    auth.signOut = false;
    expect((await visit("/")).headers.get("cache-control")).toBe("private, no-store");
    auth.signOut = true;
    expect((await visit("/")).headers.get("cache-control")).toBe("private, no-store");
    auth.signOut = false;
    auth.user = null;
    expect((await visit("/", {}, "theme=dark")).headers.get("cache-control")).toBeNull();
  });

  it("serves a signed-in person their home at the same address, never cached, cookies intact", async () => {
    auth.user = { id: "user" };
    auth.signOut = false;
    for (const headers of [{}, { accept: "*/*" }, { "sec-purpose": "prefetch" }] as Record<string, string>[]) {
      const response = await visit("/?source=play", headers);
      expect(response.headers.get("x-middleware-rewrite")).toBe("https://mainpot.app/home?source=play");
      expect(response.headers.get("cache-control")).toBe("private, no-store");
    }
    expect((await visit("/")).cookies.get("sb-test-auth-token")).toMatchObject({ value: "abc", maxAge: 400 * 24 * 60 * 60 });
    expect((await visit("/home")).headers.get("location")).toBeNull();
    expect((await visit("/create")).headers.get("x-middleware-rewrite")).toBeNull();
  });

  it("leaves everyone else on the landing page and sends them there from the signed-in route", async () => {
    for (const user of [null, { id: "guest", is_anonymous: true }]) {
      auth.user = user;
      expect((await visit("/")).headers.get("x-middleware-rewrite")).toBeNull();
      expect((await visit("/home")).headers.get("location")).toBe("https://mainpot.app/");
    }
  });

  it("never brings back a signed-out session", async () => {
    auth.signOut = true;
    expect((await visit("/")).cookies.get("sb-test-auth-token")).toMatchObject({ value: "", maxAge: 0 });
    auth.signOut = false;
    auth.user = null;
    expect((await visit("/")).cookies.get("sb-test-auth-token")).toBeUndefined();
    expect((await visit("/", {}, "theme=dark")).cookies.get("sb-test-auth-token")).toBeUndefined();
  });
});
