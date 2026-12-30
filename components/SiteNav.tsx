"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { getCurrentUser, signOutUser } from "@/lib/auth-client";
import { getBrowserSupabase } from "@/lib/supabase-browser";
import { isSupabaseConfigured } from "@/lib/supabase";
import BrandHomeLink from "@/components/BrandHomeLink";

const navLink =
  "min-h-[44px] items-center justify-center rounded-md px-[8px] py-[8px] text-sm leading-tight font-medium text-gray-600 transition hover:bg-(--ante-brand-tint) hover:text-gray-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ante-accent)";

const activeLink = "bg-(--ante-brand-tint) text-gray-950";

export default function SiteNav() {
  const pathname = usePathname();
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(!isSupabaseConfigured);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (new URLSearchParams(window.location.search).get("signout") === "unconfirmed") {
      setSignOutError("Sign-out on other devices could not be confirmed. Sign out on those devices too.");
    }
    const readyFallback = isSupabaseConfigured
      ? window.setTimeout(() => {
          if (active) setReady(true);
        }, 2500)
      : undefined;

    void getCurrentUser()
      .then((currentUser) => {
        if (active) {
          setUser(currentUser);
          setReady(true);
        }
      })
      .catch(() => {
        if (active) {
          setUser(null);
          setReady(true);
        }
      });

    const supabase = getBrowserSupabase();
    const subscription = supabase?.auth.onAuthStateChange((_event, session) => {
      if (active) {
        setUser(session?.user ?? null);
        setReady(true);
      }
    }).data.subscription;

    return () => {
      active = false;
      if (readyFallback !== undefined) window.clearTimeout(readyFallback);
      subscription?.unsubscribe();
    };
  }, []);

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    setSignOutError(null);
    try {
      const outcome = await signOutUser();
      // Replace the document so a protected page's pending auth check cannot
      // overwrite the intended destination with a competing client redirect.
      window.location.replace(outcome === "local-only" ? "/signin?signout=unconfirmed" : "/");
    } catch {
      setSignOutError("Could not sign out. Check your connection and try again.");
      setSigningOut(false);
    }
  }

  const hasAccount = Boolean(user && !user.is_anonymous);
  const home = pathname === "/";
  const entry = pathname === "/create" || pathname === "/join";
  const publicAction = pathname === "/create"
    ? { href: "/join", desktop: "Join a game", mobile: "Join" }
    : { href: "/create", desktop: "Start a game", mobile: "Start game" };

  return (
    <header className="app-site-nav relative top-0! z-30 border-b">
      <div className="@container mx-auto w-full max-w-6xl px-[16px] sm:px-[24px]">
        <div className="flex min-h-[64px] flex-wrap items-center justify-between gap-x-4 gap-y-1 py-[4px]">
          <BrandHomeLink animate={home} />

          {hasAccount ? (
            <>
              <nav aria-label="Main navigation" className="flex max-w-full flex-wrap items-center gap-[4px] -mr-[8px] @max-[25rem]:order-last @max-[25rem]:basis-full @min-[25rem]:ml-auto">
                <Link href="/dashboard" aria-current={pathname === "/dashboard" ? "page" : undefined} className={`${navLink} inline-flex ${pathname === "/dashboard" ? activeLink : ""}`}>
                  Dashboard
                </Link>
                <Link href="/friends" aria-current={pathname === "/friends" ? "page" : undefined} className={`${navLink} inline-flex ${pathname === "/friends" ? activeLink : ""}`}>
                  Friends
                </Link>
                {!home && pathname !== "/dashboard" && pathname !== "/friends" && pathname !== "/create" && (
                  <Link href="/create" className={`${navLink} hidden @min-[36rem]:inline-flex`}>New game</Link>
                )}
              </nav>
              <div className="ml-auto @min-[25rem]:ml-0 @min-[25rem]:border-l @min-[25rem]:border-(--ante-border) @min-[25rem]:pl-2">
                <button
                  type="button"
                  onClick={handleSignOut}
                  disabled={signingOut}
                  aria-busy={signingOut}
                  className={`${navLink} -mr-[8px] inline-flex underline decoration-gray-400 underline-offset-4 disabled:cursor-wait disabled:opacity-60`}
                >
                  {signingOut ? "Signing out…" : "Sign out"}
                </button>
              </div>
            </>
          ) : pathname === "/signin" ? null : ready ? (
            <nav aria-label="Main navigation" className="-mr-2 flex max-w-full flex-wrap items-center gap-1">
              {!home && (
                <Link
                  href={publicAction.href}
                  className={`${navLink} ${entry ? "inline-flex" : "hidden @min-[17rem]:inline-flex"}`}
                >
                  <span className="hidden @min-[36rem]:inline">{publicAction.desktop}</span>
                  <span className="@min-[36rem]:hidden">{publicAction.mobile}</span>
                </Link>
              )}
              <Link href="/signin" className={`${navLink} inline-flex`}>
                Sign in
              </Link>
            </nav>
          ) : (
            <span className="h-11 w-28 rounded-md bg-(--ante-brand-tint)" />
          )}
        </div>
      </div>
      {signOutError ? (
        <p role="alert" className="mx-auto max-w-6xl px-4 pb-3 text-sm text-red-700 sm:px-6">{signOutError}</p>
      ) : null}
    </header>
  );
}
