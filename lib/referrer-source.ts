export const REFERRER_SOURCES = [
  "direct",
  "github",
  "documentation",
  "self_hosted",
  "search",
  "reddit",
  "ai",
  "social",
  "other",
] as const;

export type ReferrerSource = (typeof REFERRER_SOURCES)[number];

const EXPLICIT_UTM_SOURCES = new Set<ReferrerSource>([
  "github",
  "documentation",
  "self_hosted",
  "search",
  "reddit",
  "ai",
  "social",
]);

function matchesDomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

const AI_DOMAINS = [
  "chatgpt.com",
  "chat.openai.com",
  "claude.ai",
  "perplexity.ai",
  "gemini.google.com",
  "copilot.microsoft.com",
  "poe.com",
  "you.com",
];

const SEARCH_DOMAINS = [
  "bing.com",
  "duckduckgo.com",
  "search.yahoo.com",
  "search.brave.com",
  "ecosia.org",
  "kagi.com",
  "startpage.com",
  "baidu.com",
];

const SOCIAL_DOMAINS = [
  "x.com",
  "twitter.com",
  "t.co",
  "news.ycombinator.com",
  "bsky.app",
  "threads.net",
  "instagram.com",
  "facebook.com",
  "linkedin.com",
  "lnkd.in",
  "youtube.com",
  "youtu.be",
  "tiktok.com",
  "discord.com",
  "mastodon.social",
];

/** Reduces a visit's UTM source or document referrer into a coarse, privacy-safe bucket. */
export function classifyReferrerSource(search: string, referrer: string): ReferrerSource {
  const explicit = new URLSearchParams(search).get("utm_source")?.trim().toLowerCase();
  if (explicit && EXPLICIT_UTM_SOURCES.has(explicit as ReferrerSource)) {
    return explicit as ReferrerSource;
  }

  let host: string;
  try {
    host = new URL(referrer).hostname.toLowerCase();
  } catch {
    return "direct";
  }

  if (!host) return "direct";
  if (matchesDomain(host, "github.com")) return "github";
  if (host.includes("mainpot")) return "documentation";
  if (matchesDomain(host, "reddit.com") || host === "redd.it") return "reddit";
  if (AI_DOMAINS.some((domain) => matchesDomain(host, domain))) return "ai";
  if (
    /(^|\.)google\.[a-z.]+$/.test(host)
    || /(^|\.)yandex\.[a-z.]+$/.test(host)
    || SEARCH_DOMAINS.some((domain) => matchesDomain(host, domain))
  ) {
    return "search";
  }
  if (SOCIAL_DOMAINS.some((domain) => matchesDomain(host, domain))) return "social";
  return "other";
}
