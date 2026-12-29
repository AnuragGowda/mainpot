import { describe, expect, it } from "vitest";
import { classifyReferrerSource } from "./referrer-source";

describe("classifyReferrerSource", () => {
  it("prioritizes allowlisted explicit utm_source buckets", () => {
    expect(classifyReferrerSource("?utm_source=reddit", "https://www.google.com/")).toBe("reddit");
    expect(classifyReferrerSource("?utm_source=AI", "")).toBe("ai");
    expect(classifyReferrerSource("?utm_source=search", "")).toBe("search");
    expect(classifyReferrerSource("?utm_source=social", "")).toBe("social");
    expect(classifyReferrerSource("?utm_source=self_hosted", "")).toBe("self_hosted");
  });

  it("ignores arbitrary or unsafe utm_source values and falls back to referrer", () => {
    expect(classifyReferrerSource("?utm_source=my_secret_campaign", "https://github.com/AnuragGowda/mainpot")).toBe("github");
    expect(classifyReferrerSource("?utm_source=evil", "")).toBe("direct");
  });

  it.each([
    ["", "direct"],
    ["not-a-url", "direct"],
    ["https://github.com/AnuragGowda/mainpot", "github"],
    ["https://gist.github.com/someone/123", "github"],
    ["https://mainpot.app/poker-night-planner", "documentation"],
    ["https://www.reddit.com/r/poker/comments/abc/", "reddit"],
    ["https://old.reddit.com/r/poker/", "reddit"],
    ["https://redd.it/xyz", "reddit"],
    ["https://chatgpt.com/c/123", "ai"],
    ["https://claude.ai/chat/abc", "ai"],
    ["https://www.perplexity.ai/search/poker", "ai"],
    ["https://gemini.google.com/app", "ai"],
    ["https://www.google.com/search?q=poker+ledger", "search"],
    ["https://www.google.co.uk/", "search"],
    ["https://duckduckgo.com/", "search"],
    ["https://www.bing.com/", "search"],
    ["https://search.brave.com/search?q=poker", "search"],
    ["https://x.com/someone/status/1", "social"],
    ["https://news.ycombinator.com/item?id=1", "social"],
    ["https://bsky.app/profile/someone", "social"],
    ["https://www.linkedin.com/feed/", "social"],
    ["https://example.com/blog/poker-night", "other"],
  ] as const)("maps referrer %s to %s", (referrer, expected) => {
    expect(classifyReferrerSource("", referrer)).toBe(expected);
  });
});
