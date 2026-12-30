import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchWithFutureJwtRetry } from "./supabase-fetch";
import { isSupabaseConfigured } from "./supabase";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

/**
 * Creates a browser-side Supabase client backed by @supabase/ssr cookies,
 * or returns null when Supabase is not configured.
 *
 * Note: `createBrowserClient` caches its client per module (singleton in the
 * browser), so repeated calls are cheap.
 */
export function createBrowserSupabase(): SupabaseClient | null {
  if (!isSupabaseConfigured || !supabaseUrl || !supabaseAnonKey) {
    return null;
  }
  const client = createBrowserClient(supabaseUrl, supabaseAnonKey, { global: { fetch: fetchWithFutureJwtRetry } });
  keepSession(client);
  return client;
}

/**
 * Asks the server to resend the session cookie after this page wrote a new one
 * (see proxy.ts). Without it a renewal during a game, with no page load after
 * it, would still expire in seven days.
 */
function keepSession(client: SupabaseClient) {
  if (typeof window === "undefined") return;
  let seen: string | undefined;
  let ping: AbortController | undefined;
  client.auth.onAuthStateChange((event, session) => {
    // A reply still on its way would put the cookie back.
    if (event === "SIGNED_OUT") ping?.abort();
    // Signing in and restoring a session both end in a page load, which resends it.
    if (event !== "TOKEN_REFRESHED" || !session || session.access_token === seen) return;
    seen = session.access_token;
    ping = new AbortController();
    void fetch("/", { method: "HEAD", headers: { accept: "text/html" }, cache: "no-store", signal: ping.signal })
      .catch(() => undefined);
  });
}

let cachedBrowserSupabase: SupabaseClient | null | undefined;

/**
 * Lazily-created singleton browser client, or null when Supabase is not
 * configured. Import this from client components to avoid recreating a
 * client on every render.
 */
export function getBrowserSupabase(): SupabaseClient | null {
  if (cachedBrowserSupabase === undefined) {
    cachedBrowserSupabase = createBrowserSupabase();
  }
  return cachedBrowserSupabase;
}
