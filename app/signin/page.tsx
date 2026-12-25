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
import Card from "@/components/ui/Card";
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
    setIsHydrated(true);
    const params = new URLSearchParams(window.location.search);
    const requestedNext = params.get("next");
    if (requestedNext?.startsWith("/") && !requestedNext.startsWith("//")) {
      setNext(requestedNext);
    }
    const authError = params.get("error");
    if (authError) setAuthError("Sign-in could not be completed. Please try again.");
    const accountRecovery = params.get("account_recovery");
    if (accountRecovery === "failed" || accountRecovery === "expired") {
      const supabase = getBrowserSupabase();
      void supabase?.auth.getUser().then(({ data }) => {
        if (!data.user?.is_anonymous) {
          setAccountReady(true);
          if (accountRecovery === "expired") {
            discardAnonymousAccountTransfer();
            setRecoveryCanRetry(false);
            setAuthError(`${GUEST_RECOVERY_WINDOW_EXPIRED} Your account is still ready.`);
            setAuthStatus("Guest games can only be recovered within one hour after requesting the confirmation email, from the same browser.");
          } else {
            setAuthError("Your account is signed in, but guest-game recovery needs another try.");
            setAuthStatus("Retry recovery from the same browser where you played as a guest.");
          }
        }
      });
    }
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
        if (data.user && data.session) {
          await continueAfterAuthentication(transferToken);
        } else {
          setRecoveryPending(Boolean(transferToken));
          setEmailLinkSent("signup");
        }
      } else {
        const { error } = await withTimeout(supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        }), "Sign-in timed out. Please try again.");
        if (error) throw error;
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
      <main tabIndex={-1} id="main-content" className="mx-auto grid w-full max-w-5xl grid-cols-1 items-center gap-12 px-[16px] py-10 wrap-anywhere sm:px-6 sm:py-14 lg:grid-cols-[1fr_440px] lg:py-20">
        <section className="hidden lg:block">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-gray-700">
            Keep your history
          </p>
          <h2 className="mt-4 max-w-xl text-5xl font-semibold tracking-tight text-gray-950">
            Your games. Your results. One place.
          </h2>
          <p className="mt-5 max-w-lg text-lg leading-8 text-gray-600">
            Create an account or sign in to save results, find regular players, and track your record over time.
          </p>
        </section>

        <Card padding="none" className="min-w-0 border-gray-200/80 p-[20px] shadow-xl shadow-gray-900/5 sm:p-8">
          {!isSupabaseConfigured ? (
            <div className="text-center">
              <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-amber-100 text-xl" aria-hidden="true">
                ♠
              </span>
              <h1 className="mt-5 text-2xl font-semibold tracking-tight text-gray-950">
                Accounts are off in local mode
              </h1>
              <p className="mt-2 text-sm leading-6 text-gray-600">
                You can track a game on this device without signing in. Accounts and live sync need a connected setup.
              </p>
              <Link
                href="/create"
                className="mt-7 inline-flex h-11 w-full items-center justify-center rounded-lg bg-gray-950 px-4 text-sm font-medium text-white transition hover:bg-gray-800"
              >
                Start a game
              </Link>
              <p className="mt-4 text-xs text-gray-600">
                Account history and live sync are unavailable in this setup.
              </p>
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
              <h1 className="text-2xl font-semibold tracking-tight text-gray-950">
                {mode === "signin" ? "Welcome back" : "Create your account"}
              </h1>
              <p className="mt-1.5 text-sm text-gray-500">
                {mode === "signin" ? "View your saved games and results." : "Save games and track results over time."}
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
                <Input label="Email" disabled={!isHydrated} type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" required placeholder="you@example.com" />
                <Input label="Password" disabled={!isHydrated || loading} type="password" value={password} onChange={(event) => { setPassword(event.target.value); setAllowUncheckedPassword(false); }} autoComplete={mode === "signin" ? "current-password" : "new-password"} minLength={6} required placeholder="At least 6 characters" />
                <Button type="submit" disabled={!isHydrated} fullWidth loading={loading}>
                  {mode === "signin" ? "Sign in" : "Create account"}
                </Button>
              </form>

              {mode === "signin" ? (
                <button type="button" onClick={handleMagicLink} disabled={!isHydrated || loading} className="mt-4 w-full text-sm text-gray-600 hover:text-gray-950 disabled:opacity-50">
                  Forgot your password? <span className="font-medium text-gray-900">Get a sign-in link</span>
                </button>
              ) : null}
              <p className="mt-6 text-center text-sm text-gray-500">
                {mode === "signin" ? "New to Mainpot?" : "Already have an account?"}{" "}
                <button type="button" disabled={!isHydrated || loading} onClick={() => { setMode(mode === "signin" ? "signup" : "signin"); setAllowUncheckedPassword(false); setAuthError(null); setAuthStatus(null); }} className="font-medium text-gray-900 hover:text-gray-600 disabled:opacity-50">
                  {mode === "signin" ? "Create an account" : "Sign in"}
                </button>
              </p>
            </>
          )}
        </Card>
      </main>
    </div>
  );
}
