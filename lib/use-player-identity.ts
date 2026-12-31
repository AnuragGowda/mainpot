"use client";

import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { getBrowserSupabase } from "./supabase-browser";
import { getSessionId } from "./session";

export function usePlayerIdentity() {
  const [identity, setIdentity] = useState<{ sessionId: string | null; userId: string | null; resolved: boolean; guest?: boolean }>({
    sessionId: null, userId: null, resolved: false,
  });
  useEffect(() => {
    const sessionId = getSessionId();
    const client = getBrowserSupabase();
    if (!client) {
      setIdentity({ sessionId, userId: null, resolved: true });
      return;
    }
    // The browser session id is available synchronously. Do not leave the
    // room on its loading screen while Supabase emits INITIAL_SESSION.
    setIdentity({ sessionId, userId: null, resolved: false });
    let active = true;
    // INITIAL_SESSION normally initializes the identity, while getSession
    // gives a bounded fallback path when that event is delayed by startup.
    // `guest` outlives the session, so a screen can say what was lost.
    const apply = (user: User | undefined) => setIdentity((current) => ({
      sessionId, userId: user?.id ?? null, resolved: true,
      guest: user ? Boolean(user.is_anonymous) : current.guest,
    }));
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
      if (active) apply(session?.user);
    });
    void client.auth.getSession().then(({ data }) => {
      if (active) apply(data.session?.user);
    }).catch(() => {
      // Room loading can still resolve via the durable browser session id.
      if (active) setIdentity((current) => current.resolved ? current : { sessionId, userId: null, resolved: true });
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);
  return identity;
}
