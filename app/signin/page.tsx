"use client";

import Link from "next/link";
import { withTimeout } from "@/lib/request-timeout";
import { checkPasswordBreach } from "@/lib/password-breach";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import SiteNav from "@/components/SiteNav";
import GoogleMark from "@/components/GoogleMark";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import {
  claimAnonymousAccountTransfer,
  discardAnonymousAccountTransfer,
  GUEST_RECOVERY_WINDOW_EXPIRED,
  prepareAnonymousAccountTransfer,
} from "@/lib/accounts";
import { isSupabaseConfigured } from "@/lib/supabase";
import { getBrowserSupabase } from "@/lib/supabase-browser";
import { PLAYER_NAME_MAX_LENGTH, validateDisplayName } from "@/lib/name-validation";

type AuthMode = "signin" | "signup";

export default function SignInPage() {
  const router = useRouter();
  const [mode, setMode] = useState<AuthMode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [allowUncheckedPassword, setAllowUncheckedPassword] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [loading, setLoading] = useState(false);
  const [emailLinkSent, setEmailLinkSent] = useState<"signin" | "signup" | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<string | null>(null);
  const [accountReady, setAccountReady] = useState(false);
  const [recoveryCanRetry, setRecoveryCanRetry] = useState(true);
  const [recoveryPending, setRecoveryPending] = useState(false);
  const [next, setNext] = useState("/dashboard");
  const [isHydrated, setIsHydrated] = useState(false);
  const googleAuthEnabled = process.env.NEXT_PUBLIC_GOOGLE_AUTH_ENABLED === "true";

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const requestedNext = params.get("next");
    if (requestedNext?.startsWith("/") && !requestedNext.startsWith("//")) {
      setNext(requestedNext);
    }
    const authError = params.get("error");
    if (authError) setAuthError("Sign-in could not be completed. Please try again.");
    const accountRecovery = params.get("account_recovery");
    if (accountRecovery !== "failed" && accountRecovery !== "expired") {
      setIsHydrated(true);
      return;
    }

    let active = true;
    const expired = accountRecovery === "expired";
    setAuthStatus("Checking your sign-in…");
    async function checkRecoverySession() {
      try {
        const supabase = getBrowserSupabase();
        const result = supabase && await withTimeout(supabase.auth.getUser(), "Could not verify sign-in.");
        if (!active) return;
        if (result && !result.error && result.data.user?.is_anonymous === false) {
          setAccountReady(true);
          setRecoveryCanRetry(!expired);
          if (expired) discardAnonymousAccountTransfer();
          setAuthError(expired
            ? `${GUEST_RECOVERY_WINDOW_EXPIRED} Your account is still ready.`
            : "Your account is signed in, but guest-game recovery needs another try.");
          setAuthStatus(expired
            ? "Guest games can only be recovered within one hour after requesting the confirmation email, from the same browser."
            : "Retry recovery from the same browser where you played as a guest.");
          return;
        }
      } catch {
        // Leave the normal sign-in form available if verification fails.
      } finally {
        if (active) setIsHydrated(true);
      }
      if (!active) return;
      setAuthStatus(expired
        ? "The guest-game recovery window expired. Sign in to open your saved account games."
        : "Guest-game recovery did not finish. Sign in from the browser where you played as a guest to try again.");
    }
    void checkRecoverySession();
    return () => { active = false; };
  }, []);

  const callbackUrl = () =>
    `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`;

  async function continueAfterAuthentication(transferToken: string | null) {
    try {
      await claimAnonymousAccountTransfer(transferToken);
      router.push(next);
      router.refresh();
    } catch (error) {
      setAccountReady(true);
      const message = error instanceof Error ? error.message : "Your account is ready, but guest games could not be recovered.";
      const expired = message === GUEST_RECOVERY_WINDOW_EXPIRED;
      setRecoveryCanRetry(!expired);
      setAuthError(message);
      setAuthStatus(expired
        ? "Guest games can only be recovered within one hour after requesting the confirmation email, from the same browser."
        : "Your account is signed in. Retry recovery from this browser, or continue without the guest games.");
    }
  }

  async function retryRecovery() {
    setLoading(true);
    setAuthError(null);
    try {
      await claimAnonymousAccountTransfer();
      router.push(next);
      router.refresh();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not recover guest games.";
      if (message === GUEST_RECOVERY_WINDOW_EXPIRED) {
        setRecoveryCanRetry(false);
        setAuthStatus("Guest games can only be recovered within one hour after requesting the confirmation email, from the same browser.");
      }
      setAuthError(message);
    } finally {
      setLoading(false);
    }
  }

  async function handlePasswordAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const supabase = getBrowserSupabase();
    if (!supabase) {
      return;
    }

    if (mode === "signup") {
      const displayNameError = validateDisplayName(displayName);
      if (displayNameError) {
        setAuthError(displayNameError);
        return;
      }
    }

    setLoading(true);
    setAuthError(null);
    setAuthStatus(null);
    try {
      if (mode === "signup" && !allowUncheckedPassword) {
        const result = await checkPasswordBreach(password);
        if (result === "leaked") {
          setAuthError("This password has appeared in a data breach. Choose a different password.");
          return;
        }
        if (result === "unavailable") {
          setAllowUncheckedPassword(true);
          setAuthError("We could not check this password against known breaches. Submit again to create your account without that check, or choose another password.");
          return;
        }
      }
      const transferToken = await prepareAnonymousAccountTransfer(email);
      if (mode === "signup") {
        const { data, error } = await withTimeout(supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: { display_name: displayName.trim() || email.split("@")[0] },
            emailRedirectTo: callbackUrl(),
          },
        }), "We could not confirm account creation. Check your email or try signing in.");
        if (error) throw error;
        if (data.user?.is_anonymous === false && data.session) {
          await continueAfterAuthentication(transferToken);
        } else {
          setRecoveryPending(Boolean(transferToken));
          setEmailLinkSent("signup");
        }
      } else {
        const { data, error } = await withTimeout(supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        }), "Sign-in timed out. Please try again.");
        if (error) throw error;
        if (data.user?.is_anonymous !== false || !data.session) {
          throw new Error("Sign-in could not be confirmed. Please try again.");
        }
        await continueAfterAuthentication(transferToken);
      }
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : "Unable to sign in.");
    } finally {
      setLoading(false);
    }
  }

  async function handleMagicLink() {
    const supabase = getBrowserSupabase();
    if (!supabase || !email.trim()) {
      setAuthError("Enter your email first.");
      return;
    }
    setLoading(true);
    setAuthError(null);
    setAuthStatus(null);
    try {
      const transferToken = await prepareAnonymousAccountTransfer(email);
      const { error } = await withTimeout(supabase.auth.signInWithOtp({
        email: email.trim(),
        options: { emailRedirectTo: callbackUrl() },
      }), "We could not confirm the email was sent. Check your inbox before retrying.");
      if (error) throw error;
      setRecoveryPending(Boolean(transferToken));
      setEmailLinkSent("signin");
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : "Unable to send the link.");
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogle() {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    setLoading(true);
    setAuthError(null);
    setAuthStatus("Opening Google…");
    try {
      await prepareAnonymousAccountTransfer();
      const { error } = await withTimeout(supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: callbackUrl() },
      }), "Opening Google timed out. Please try again.");
      if (error) throw error;
    } catch (error) {
      setLoading(false);
      setAuthStatus(null);
      setAuthError(error instanceof Error ? error.message : "Unable to continue with Google.");
    }
  }

  return (
    <div className="min-h-screen bg-(--ante-canvas)">
      <SiteNav />
      <main tabIndex={-1} id="main-content" className="mx-auto w-full max-w-md px-[16px] py-8 wrap-anywhere sm:px-6 sm:py-14">
        <div className="min-w-0 border-y border-(--ante-border) py-6">
          {!isSupabaseConfigured ? (
            <div className="text-center">
              <h1 className="app-display-title text-2xl">
                Accounts are off in local mode
              </h1>
              <p className="mt-2 text-sm leading-6 text-gray-600">
                You can track a game on this device without signing in. Accounts and live sync need a connected setup.
              </p>
              <Link
                href="/create"
                className="app-primary-action mt-7 inline-flex min-h-11 w-full items-center justify-center rounded-lg px-4 text-sm font-medium transition"
              >
                Start a game
              </Link>
            </div>
          ) : accountReady ? (
            <div className="py-8 text-center">
              <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-emerald-100 text-emerald-800" aria-hidden="true">✓</span>
              <h1 className="mt-5 text-2xl font-semibold text-gray-950">You&apos;re signed in</h1>
              <p aria-live="polite" className="mt-2 text-sm leading-6 text-gray-600">{authStatus ?? "Your account is ready. You can continue to your saved games."}</p>
              {authError ? <p role="alert" className="mt-4 text-sm font-medium text-red-700">{authError}</p> : null}
              <div className="mt-6 grid gap-3">
                {recoveryCanRetry ? <Button fullWidth disabled={!isHydrated} loading={loading} onClick={retryRecovery}>Retry guest recovery</Button> : null}
                <Button fullWidth disabled={!isHydrated} variant="secondary" onClick={() => router.push(next)}>Continue to your account</Button>
              </div>
            </div>
          ) : emailLinkSent ? (
            <div className="py-8 text-center">
              <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-emerald-100 text-emerald-800" aria-hidden="true">
                ✓
              </span>
              <h1 className="mt-5 text-2xl font-semibold text-gray-950">Check your inbox</h1>
              <p className="mt-2 text-sm leading-6 text-gray-600">
                {emailLinkSent === "signup" ? "We sent a confirmation link to " : "We sent a secure sign-in link to "}<strong>{email}</strong>.
              </p>
              {recoveryPending ? <p className="mt-3 text-sm leading-6 text-gray-600">Your guest-game recovery is reserved for this email for up to one hour. Open this link in the same browser where you played as a guest.</p> : null}
              <Button className="mt-6" disabled={!isHydrated} variant="secondary" onClick={() => setEmailLinkSent(null)}>
                Use another email
              </Button>
            </div>
          ) : (
            <>
              <h1 className="app-display-title text-2xl">
                {mode === "signin" ? "Sign in" : "Create your account"}
              </h1>
              <p className="mt-1.5 text-sm text-gray-500">
                {mode === "signin" ? "Open your saved tables and results." : "Save your poker results and find the players you play with."}
              </p>
              {authError ? <p role="alert" className="mt-4 text-sm font-medium text-red-700">{authError}</p> : null}
              {authStatus ? <p aria-live="polite" className="mt-4 text-sm text-gray-600">{authStatus}</p> : null}

              {googleAuthEnabled ? (
                <>
                  <Button fullWidth disabled={!isHydrated} variant="secondary" className="mt-6" loading={loading} onClick={handleGoogle} leftIcon={<GoogleMark className="h-4 w-4" />}>
                    Continue with Google
                  </Button>
                  <div className="my-5 flex items-center gap-3 text-xs uppercase tracking-wider text-gray-600">
                    <span className="h-px flex-1 bg-gray-200" />or<span className="h-px flex-1 bg-gray-200" />
                  </div>
                </>
              ) : (
                <div className="h-5" />
              )}

              <form onSubmit={handlePasswordAuth} className="space-y-4">
                {mode === "signup" ? (
                  <Input label="Display name" disabled={!isHydrated} value={displayName} onChange={(event) => setDisplayName(event.target.value)} autoComplete="name" placeholder="Alex" maxLength={PLAYER_NAME_MAX_LENGTH} />
                ) : null}
                <Input label="Email" disabled={!isHydrated} type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" required />
                <Input label="Password" disabled={!isHydrated || loading} type="password" value={password} onChange={(event) => { setPassword(event.target.value); setAllowUncheckedPassword(false); }} autoComplete={mode === "signin" ? "current-password" : "new-password"} minLength={6} required hint={mode === "signup" ? "At least 6 characters" : undefined} />
                <Button type="submit" disabled={!isHydrated} fullWidth loading={loading}>
                  {mode === "signin" ? "Sign in" : "Create account"}
                </Button>
              </form>

              {mode === "signin" ? (
                <button type="button" onClick={handleMagicLink} disabled={!isHydrated || loading} className="mt-3 min-h-11 w-full py-2 text-left text-sm text-gray-700 underline underline-offset-4 hover:text-gray-950 disabled:opacity-50">
                  Get a sign-in link instead
                </button>
              ) : null}
              <p className="mt-3 flex flex-wrap items-center gap-x-2 border-t border-(--ante-border) pt-3 text-sm text-gray-600">
                {mode === "signin" ? "New to Mainpot?" : "Already have an account?"}{" "}
                <button type="button" disabled={!isHydrated || loading} onClick={() => { setMode(mode === "signin" ? "signup" : "signin"); setAllowUncheckedPassword(false); setAuthError(null); setAuthStatus(null); }} className="min-h-11 py-2 text-left font-medium text-gray-900 underline underline-offset-4 hover:text-gray-600 disabled:opacity-50">
                  {mode === "signin" ? "Create an account" : "Sign in"}
                </button>
              </p>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
