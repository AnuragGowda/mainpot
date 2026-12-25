"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { LayoutDashboard, LogIn, LogOut, UsersRound } from "lucide-react";
import { getCurrentUser, signOutUser } from "@/lib/auth-client";
import { getBrowserSupabase } from "@/lib/supabase-browser";
import { isSupabaseConfigured } from "@/lib/supabase";
import BrandHomeLink from "@/components/BrandHomeLink";

const navLink =
  "min-h-[44px] items-center justify-center rounded-md px-3 py-2 text-sm font-medium text-gray-600 transition hover:bg-(--ante-brand-tint) hover:text-gray-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ante-accent)";

const compactLink = `${navLink} inline-flex @max-[27rem]:w-[44px] @max-[27rem]:p-0`;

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
      window.location.replace(outcome === "local-only" ? "/?signout=unconfirmed" : "/");
    } catch {
      setSignOutError("Could not sign out. Check your connection and try again.");
      setSigningOut(false);
    }
  }

  const hasAccount = Boolean(user && !user.is_anonymous);
  const home = pathname === "/";
  const entry = pathname === "/create" || pathname === "/join" || pathname === "/signin";
  const publicAction = pathname === "/create"
    ? { href: "/join", desktop: "Join a game", mobile: "Join" }
    : { href: "/create", desktop: "Start a game", mobile: "Start game" };

  return (
    <header data-focus-obstacle="top" className="app-site-nav sticky z-30 border-b">
      <div className="@container mx-auto flex min-h-[64px] w-full max-w-6xl flex-wrap items-center justify-between gap-[8px] px-[16px] py-[8px] sm:px-[24px]">
        <BrandHomeLink />

        <nav aria-label="Main navigation" className="flex min-w-0 shrink flex-wrap items-center justify-end gap-0.5 sm:gap-1">
          {hasAccount ? (
            <>
              <Link
                href="/dashboard"
                title="Dashboard"
                aria-current={pathname === "/dashboard" ? "page" : undefined}
                className={`${compactLink} ${
                  pathname === "/dashboard" ? "bg-(--ante-brand-tint) text-gray-950" : ""
                }`}
              >
                <LayoutDashboard aria-hidden size={20} className="@min-[27rem]:hidden" />
                <span className="@max-[27rem]:sr-only">Dashboard</span>
              </Link>
              <Link
                href="/friends"
                title="Friends"
                aria-current={pathname === "/friends" ? "page" : undefined}
                className={`${compactLink} ${
                  pathname === "/friends" ? "bg-(--ante-brand-tint) text-gray-950" : ""
                }`}
              >
                <UsersRound aria-hidden size={20} className="@min-[27rem]:hidden" />
                <span className="@max-[27rem]:sr-only">Friends</span>
              </Link>
              {!home && <Link href="/create" className={`${navLink} hidden @min-[36rem]:inline-flex`}>New game</Link>}
              <button
                type="button"
                onClick={handleSignOut}
                disabled={signingOut}
                aria-busy={signingOut}
                title="Sign out"
                className={`${compactLink} disabled:cursor-wait disabled:opacity-60`}
              >
                <LogOut aria-hidden size={18} className="@min-[27rem]:hidden" />
                <span className="@max-[27rem]:sr-only">{signingOut ? "Signing out…" : "Sign out"}</span>
              </button>
            </>
          ) : ready ? (
            <>
              {!isSupabaseConfigured && entry ? (
                <span className="hidden rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 @min-[36rem]:inline">
                  Local mode
                </span>
              ) : null}
              <Link href="/signin" title="Sign in" className={compactLink}>
                <LogIn aria-hidden size={18} className="@min-[27rem]:hidden" />
                <span className="@max-[27rem]:sr-only">Sign in</span>
              </Link>
              {!home && (
                <Link
                  href={publicAction.href}
                  className={`${navLink} @max-[17rem]:min-h-[44px] @max-[17rem]:px-1 @max-[17rem]:py-0 ${entry ? "ml-1 inline-flex" : "hidden @min-[17rem]:inline-flex"}`}
                >
                  <span className="hidden @min-[36rem]:inline">{publicAction.desktop}</span>
                  <span className="@min-[36rem]:hidden">{publicAction.mobile}</span>
                </Link>
              )}
            </>
          ) : (
            <span className="h-11 w-28 animate-pulse rounded-md bg-gray-100" />
          )}
        </nav>
      </div>
      {signOutError ? (
        <p role="alert" className="mx-auto max-w-6xl px-4 pb-3 text-sm text-red-700 sm:px-6">{signOutError}</p>
      ) : null}
    </header>
  );
}
