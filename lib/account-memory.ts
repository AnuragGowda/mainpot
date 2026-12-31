import { getBrowserSupabase } from "./supabase-browser";

/** What signed-in pages last loaded, shown at once on moving between them. Memory only. */
const held = new Map<string, unknown>();
let owner: string | null = null;
let watching = false;

export function forgetAccount() {
  owner = null;
  held.clear();
}

/** Starts keeping for this account, and drops it all when the session stops being theirs. */
export function keepFor(userId: string) {
  if (userId !== owner) forgetAccount();
  owner = userId;
  if (watching) return;
  watching = true;
  getBrowserSupabase()?.auth?.onAuthStateChange((_event, session) => {
    if (session?.user.id !== owner) forgetAccount();
  });
}

export function keep(key: string, value: unknown) {
  if (owner) held.set(key, value);
}

export function recall<T>(key: string) {
  return held.get(key) as T | undefined;
}
