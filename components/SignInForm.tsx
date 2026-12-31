"use client";

import AcePeek from "@/components/AcePeek";
import { useEffect, useState, type FormEvent } from "react";
import GoogleMark from "@/components/GoogleMark";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import {
  claimAnonymousAccountTransfer,
  discardAnonymousAccountTransfer,
  GUEST_RECOVERY_WINDOW_EXPIRED,
  prepareAnonymousAccountTransfer,
} from "@/lib/accounts";
import { withTimeout } from "@/lib/request-timeout";
import { getPlayerName } from "@/lib/session";
import { onPageRestored } from "@/lib/restore";
import { getBrowserSupabase } from "@/lib/supabase-browser";

const CODE_LENGTH = 6;
const RESEND_WAIT_SECONDS = 60;
/** Survives the reload a phone may do while the player reads the code in their mail app. */
const SENT_KEY = "mainpot_signin_code";
const EXPIRED_HELP = "Guest games can only be recovered within one hour after asking for a code, from the same browser.";

/** Supabase reports a request that never arrived in the browser's own words, such as "Failed to fetch". */
function reason(error: unknown, fallback: string) {
  if (!(error instanceof Error)) return fallback;
  // A server that did answer keeps its own message.
  return "status" in error && error.status === 0 ? "Couldn't reach Mainpot. Check your connection and try again." : error.message;
}

interface SentCode {
  email: string;
  sentAt: number;
}

function readSentCode(): SentCode | null {
  try {
    const stored = JSON.parse(window.sessionStorage.getItem(SENT_KEY) ?? "null") as SentCode | null;
    // A code lasts an hour.
    return stored && Date.now() - stored.sentAt < 60 * 60 * 1000 ? stored : null;
  } catch {
    return null;
  }
}

/** Sign-in by Google or an emailed code, for new and existing players. Guest games move to the account. */
export default function SignInForm({ next: nextPath, heading = true }: { next?: string; heading?: boolean }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState<SentCode | null>(null);
  const [wait, setWait] = useState(0);
  const [loading, setLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<string | null>(null);
  const [accountReady, setAccountReady] = useState(false);
  const [recoveryCanRetry, setRecoveryCanRetry] = useState(true);
  const [next, setNext] = useState(nextPath ?? "/dashboard");
  const [isHydrated, setIsHydrated] = useState(false);
  const googleAuthEnabled = process.env.NEXT_PUBLIC_GOOGLE_AUTH_ENABLED === "true";

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const requestedNext = params.get("next");
    // Resolved as the browser would, since a backslash or tab can leave the site.
    if (!nextPath && requestedNext?.startsWith("/")
      && new URL(requestedNext, window.location.origin).origin === window.location.origin) {
      setNext(requestedNext);
    }
    if (params.get("error")) setAuthError("Sign-in could not be completed. Please try again.");
    const pending = readSentCode();
    if (pending) {
      setSent(pending);
      setEmail(pending.email);
      setWait(Math.max(0, RESEND_WAIT_SECONDS - Math.floor((Date.now() - pending.sentAt) / 1000)));
    }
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
          setAuthStatus(expired ? EXPIRED_HELP : "Retry recovery from the same browser where you played as a guest.");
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
  }, [nextPath]);

  // Back from Google brings the page back still busy.
  useEffect(() => onPageRestored(() => {
    setLoading(false);
    setAuthStatus(null);
  }), []);

  const waiting = wait > 0;
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => setWait((seconds) => Math.max(0, seconds - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [waiting]);

  const callbackUrl = () => `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`;

  function leave() {
    // A full load, so the page rereads the account and the server resends the session cookie.
    window.location.assign(nextPath ?? next);
  }

  async function finishSignIn() {
    try {
      // The stored token: a failed resend leaves it newer than the code on screen.
      await claimAnonymousAccountTransfer();
      leave();
    } catch (error) {
      setAccountReady(true);
      const message = error instanceof Error ? error.message : "Your account is ready, but guest games could not be recovered.";
      const expired = message === GUEST_RECOVERY_WINDOW_EXPIRED;
      setRecoveryCanRetry(!expired);
      setAuthError(message);
      setAuthStatus(expired ? EXPIRED_HELP : "Your account is signed in. Retry recovery from this browser, or continue without the guest games.");
    }
  }

  async function retryRecovery() {
    setLoading(true);
    setAuthError(null);
    try {
      await claimAnonymousAccountTransfer();
      leave();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not recover guest games.";
      if (message === GUEST_RECOVERY_WINDOW_EXPIRED) {
        setRecoveryCanRetry(false);
        setAuthStatus(EXPIRED_HELP);
      }
      setAuthError(message);
    } finally {
      setLoading(false);
    }
  }

  async function sendCode(event?: FormEvent) {
    event?.preventDefault();
    const supabase = getBrowserSupabase();
    const address = email.trim();
    if (!supabase) return;
    if (!address) return setAuthError("Enter your email first.");
    setLoading(true);
    setAuthError(null);
    setAuthStatus(null);
    try {
      await prepareAnonymousAccountTransfer(address);
      // Otherwise a new account is named after the address, which others can search.
      const name = getPlayerName();
      const { error } = await withTimeout(supabase.auth.signInWithOtp({
        email: address,
        options: { emailRedirectTo: callbackUrl(), data: name ? { display_name: name } : undefined },
      }), "We could not confirm the email was sent. Check your inbox before retrying.");
      if (error) throw error;
      const record = { email: address, sentAt: Date.now() };
      window.sessionStorage.setItem(SENT_KEY, JSON.stringify(record));
      setSent(record);
      setCode("");
      setWait(RESEND_WAIT_SECONDS);
    } catch (error) {
      setAuthError(reason(error, "Unable to send the code."));
    } finally {
      setLoading(false);
    }
  }

  async function verify(token: string) {
    const supabase = getBrowserSupabase();
    if (!supabase || !sent || loading) return;
    setLoading(true);
    setAuthError(null);
    try {
      const { data, error } = await withTimeout(
        supabase.auth.verifyOtp({ email: sent.email, token, type: "email" }),
        "Sign-in timed out. Please try again.",
      );
      if (error) throw error;
      if (data.user?.is_anonymous !== false || !data.session) {
        throw new Error("Sign-in could not be confirmed. Please try again.");
      }
      window.sessionStorage.removeItem(SENT_KEY);
      await finishSignIn();
    } catch (error) {
      setAuthError(reason(error, "Unable to sign in."));
    } finally {
      setLoading(false);
    }
  }

  function typeCode(value: string) {
    const digits = value.replace(/\D/g, "").slice(0, CODE_LENGTH);
    setCode(digits);
    if (digits.length === CODE_LENGTH && digits !== code) void verify(digits);
  }

  function useAnotherEmail() {
    window.sessionStorage.removeItem(SENT_KEY);
    setSent(null);
    setAuthError(null);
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
      setAuthError(reason(error, "Unable to continue with Google."));
    }
  }

  const problem = authError ? <p role="alert" className="mt-4 text-sm font-medium text-red-700">{authError}</p> : null;
  const quiet = "min-h-11 w-full py-2 text-center text-gray-600 underline underline-offset-4 disabled:no-underline disabled:opacity-60";

  if (accountReady) {
    return (
      <div className="py-4 text-center">
        <h1 className="app-display-title text-2xl">You&apos;re signed in</h1>
        <p aria-live="polite" className="mt-2 text-gray-600">{authStatus ?? "Your account is ready. You can continue to your saved games."}</p>
        {problem}
        <div className="mt-6 grid gap-3">
          {recoveryCanRetry ? <Button fullWidth disabled={!isHydrated} loading={loading} onClick={retryRecovery}>Retry guest recovery</Button> : null}
          <Button fullWidth disabled={!isHydrated} variant="secondary" onClick={leave}>Continue to your account</Button>
        </div>
      </div>
    );
  }

  if (sent) {
    return (
      <form onSubmit={(event) => { event.preventDefault(); if (code.length === CODE_LENGTH) void verify(code); }}>
        <h1 className="app-display-title text-2xl">Check your email</h1>
        <p className="mt-1.5 mb-4 text-gray-600">We sent six digits to <strong>{sent.email}</strong>.</p>
        <Input label="Code" value={code} onChange={(event) => typeCode(event.target.value)} inputMode="numeric" pattern="[0-9]*" autoComplete="one-time-code" autoFocus data-autofocus
          className="h-[54px]! text-center text-2xl font-semibold tracking-[0.4em] tabular-nums" />
        {problem}
        <Button type="submit" fullWidth className="mt-4 h-[54px]!" loading={loading} disabled={code.length !== CODE_LENGTH}>Sign in</Button>
        <button type="button" className={`mt-2 ${quiet}`} disabled={loading || waiting} onClick={() => void sendCode()}>
          {waiting ? `Send a new code in ${wait} s` : "Send a new code"}
        </button>
        <button type="button" className={quiet} disabled={loading} onClick={useAnotherEmail}>Use another email</button>
      </form>
    );
  }

  return (
    <>
      {heading ? (
        <>
          {/* He peeks up from behind the line under the heading. */}
          <div className="flex items-end justify-between gap-3 border-b border-(--ante-border)">
            <div className="min-w-0 pb-3">
              <h1 className="app-display-title text-3xl">Sign in</h1>
              <p className="mt-1.5 text-gray-600">Only to keep your past games.</p>
            </div>
            <AcePeek spot="bottom" className="ace-lean" />
          </div>
        </>
      ) : null}
      {problem}
      {authStatus ? <p aria-live="polite" className="mt-4 text-sm text-gray-600">{authStatus}</p> : null}
      <div className="mt-5">
      {googleAuthEnabled ? (
        <>
          <button type="button" disabled={!isHydrated || loading} onClick={handleGoogle}
            className="flex min-h-[54px] w-full items-center justify-center gap-3 rounded-[10px] border-[1.5px] border-(--ante-field-border) bg-white font-semibold disabled:opacity-60">
            <GoogleMark className="h-[21px] w-[21px]" />Continue with Google
          </button>
          <p className="mt-4 flex items-center gap-3 text-[0.9375rem] text-gray-600 before:h-px before:flex-1 before:bg-(--ante-border) after:h-px after:flex-1 after:bg-(--ante-border)">or use your email</p>
        </>
      ) : null}
      <form onSubmit={sendCode} className={googleAuthEnabled ? "mt-4 space-y-4" : "space-y-4"}>
        <Input label="Email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" placeholder="you@email.com" required disabled={!isHydrated} className="h-[54px]!" />
        <Button type="submit" fullWidth className="h-[54px]!" loading={loading} disabled={!isHydrated}>Send code</Button>
      </form>
      </div>
    </>
  );
}
