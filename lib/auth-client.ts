"use client";

import { readable } from "@/lib/readable-error";
import type { User } from "@supabase/supabase-js";
import { stopPushAlerts } from "./push-client";
import { withTimeout } from "./request-timeout";
import { getBrowserSupabase } from "./supabase-browser";

/**
 * Returns the currently authenticated user, or null when Supabase is
 * unconfigured or the user is signed out.
 */
export async function getCurrentUser(): Promise<User | null> {
  const supabase = getBrowserSupabase();
  if (!supabase) {
    return null;
  }
  const {
    data: { user }, error,
  } = await supabase.auth.getUser();
  if (error && error.name !== "AuthSessionMissingError") {
    throw new Error("Could not check your secure session. Check your connection and retry.");
  }
  return user ?? null;
}

/** Returns the current user's id, or null when signed out / unconfigured. */
export async function getCurrentUserId(): Promise<string | null> {
  const user = await getCurrentUser();
  return user?.id ?? null;
}

let anonymousSignIn: Promise<User | null> | null = null;

export class SessionEndedError extends Error {
  constructor() {
    super("Sign in again to get your seat back.");
  }
}

/** The user of this browser's stored session, without asking the auth server. */
async function getSessionUser(): Promise<User | null> {
  const supabase = getBrowserSupabase();
  if (!supabase) {
    return null;
  }
  const { data: { session }, error } = await supabase.auth.getSession();
  if (error && error.name !== "AuthSessionMissingError") {
    throw new Error("Could not check your secure session. Check your connection and retry.");
  }
  return session?.user ?? null;
}

/** For room reads and writes, which never start a new identity. */
export async function requireSessionUser(): Promise<User> {
  const user = await getSessionUser();
  if (!user) throw new SessionEndedError();
  return user;
}

/**
 * Returns the current user, creating a passwordless anonymous Supabase user
 * when needed. Only for opening, creating or joining a game.
 */
export async function ensureCurrentUser(): Promise<User | null> {
  const current = await getSessionUser();
  if (current) {
    return current;
  }
  const supabase = getBrowserSupabase();
  if (!supabase) {
    return null;
  }
  if (!anonymousSignIn) {
    anonymousSignIn = supabase.auth.signInAnonymously().then(({ data, error }) => {
      if (error) {
        throw readable(error);
      }
      return data.user ?? null;
    });
  }
  try {
    return await anonymousSignIn;
  } finally {
    anonymousSignIn = null;
  }
}

/** Ends the session on this device only. */
export async function signOutUser(): Promise<void> {
  const supabase = getBrowserSupabase();
  if (!supabase) {
    return;
  }
  // Alerts are a courtesy: failing to stop them must not keep someone signed in.
  await withTimeout(stopPushAlerts(), "Alerts did not stop.", 3_000).catch(() => undefined);
  // The SDK drops the stored session before telling the server, so without
  // signal the request can fail or stall after this device is signed out.
  const { error } = await withTimeout(supabase.auth.signOut({ scope: "local" }), "Sign-out timed out.", 5_000)
    .catch((error: Error) => ({ error }));
  if (error) {
    const { data: { session } } = await supabase.auth.getSession();
    if (session) throw new Error("Could not sign out. Check your connection and try again.");
  }
}
