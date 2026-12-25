"use client";

import Image from "next/image";
import styles from "./public-paper.module.css";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { LayoutDashboard, LogIn, LogOut, UsersRound } from "lucide-react";
import { getCurrentUser, signOutUser } from "@/lib/auth-client";
import { getBrowserSupabase } from "@/lib/supabase-browser";
import { isSupabaseConfigured } from "@/lib/supabase";
import BrandMark from "@/components/BrandMark";

const navLink =
  "min-h-11 items-center rounded-lg px-3 py-2 text-sm font-medium text-gray-600 transition hover:bg-gray-100 hover:text-gray-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-950 focus-visible:ring-offset-2";

export default function SiteNav({ paper = false }: { paper?: boolean }) {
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
    <header data-focus-obstacle="top" className={`app-site-nav sticky z-30 border-b border-gray-200/80 bg-white/85 backdrop-blur-xl ${entry || hasAccount ? "" : "app-public-nav"} ${paper ? styles.nav : ""}`}>
      <div className="@container mx-auto flex min-h-[64px] w-full max-w-6xl flex-wrap items-center justify-between gap-[8px] px-[16px] py-[8px] sm:px-[24px]">
        <Link href="/" aria-label="Mainpot home" className="group inline-flex min-h-[44px] min-w-0 items-center gap-2 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-950 focus-visible:ring-offset-2">
          {paper ? (
            <Image src="/illustrations/mainpot-wordmark.svg" alt="" width={112} height={32} unoptimized />
          ) : (
            <>
              <BrandMark className="size-[28px] shadow-sm transition group-hover:bg-gray-800" />
              <span className="hidden text-lg font-semibold tracking-tight text-gray-950 @min-[20.5rem]:inline">
                Mainpot
              </span>
            </>
          )}
        </Link>

        <nav aria-label="Main navigation" className="flex min-w-0 shrink flex-wrap items-center justify-end gap-0.5 sm:gap-1">
          {hasAccount ? (
            <>
              <Link
                href="/dashboard"
                title="Dashboard"
                aria-current={pathname === "/dashboard" ? "page" : undefined}
                className={`${navLink} inline-flex justify-center px-2 text-xs @max-[16rem]:min-h-[44px] @max-[16rem]:w-[44px] @max-[16rem]:p-0 sm:px-3 sm:text-sm ${
                  pathname === "/dashboard" ? "bg-gray-100 text-gray-950" : ""
                }`}
              >
                <LayoutDashboard aria-hidden size={20} className="@min-[16rem]:hidden" />
                <span className="@max-[16rem]:sr-only">Dashboard</span>
              </Link>
              <Link
                href="/friends"
                title="Friends"
                aria-current={pathname === "/friends" ? "page" : undefined}
                className={`${navLink} inline-flex justify-center px-2 text-xs @max-[16rem]:min-h-[44px] @max-[16rem]:w-[44px] @max-[16rem]:p-0 sm:px-3 sm:text-sm ${
                  pathname === "/friends" ? "bg-gray-100 text-gray-950" : ""
                }`}
              >
                <UsersRound aria-hidden size={20} className="@min-[16rem]:hidden" />
                <span className="@max-[16rem]:sr-only">Friends</span>
              </Link>
              {!home && <Link href="/create" className={`${navLink} hidden @min-[36rem]:inline-flex`}>New game</Link>}
              <button type="button" onClick={handleSignOut} disabled={signingOut} aria-busy={signingOut} className={`${navLink} hidden disabled:cursor-wait disabled:opacity-60 @min-[36rem]:inline-flex`}>
                {signingOut ? "Signing out…" : "Sign out"}
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                disabled={signingOut}
                aria-busy={signingOut}
                aria-label={signingOut ? "Signing out" : "Sign out"}
                title="Sign out"
                className={`${navLink} grid min-h-[44px] w-[44px] place-items-center p-0 @min-[36rem]:hidden`}
              >
                <LogOut aria-hidden size={18} />
              </button>
            </>
          ) : ready ? (
            <>
              {!isSupabaseConfigured && entry ? (
                <span className="hidden rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 @min-[36rem]:inline">
                  Local mode
                </span>
              ) : null}
              <Link href="/signin" className={`${navLink} ${paper ? "inline-flex" : "hidden @min-[36rem]:inline-flex"}`}>
                Sign in
              </Link>
              {!paper && <Link
                href="/signin"
                aria-label="Sign in"
                title="Sign in"
                className={`${navLink} grid min-h-[44px] w-[44px] place-items-center p-0 @min-[36rem]:hidden`}
              >
                <LogIn aria-hidden size={18} />
              </Link>}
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
