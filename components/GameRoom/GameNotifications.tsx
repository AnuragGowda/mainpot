"use client";

import { useEffect, useRef, useState } from "react";
import { Bell, BellRing } from "lucide-react";
import Button from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { isSupabaseConfigured } from "@/lib/supabase";
import {
  getCurrentPushSubscription,
  getPushConfig,
  isIosDevice,
  isStandaloneDisplay,
  subscribeToPush,
  unsubscribeFromPush,
  type PushConfig,
} from "@/lib/push-client";

export interface GameNotificationsProps {
  isHost: boolean;
}

export default function GameNotifications({
  isHost,
}: GameNotificationsProps) {
  const { toast } = useToast();
  const cardRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const restoreTriggerFocus = useRef(false);
  const [config, setConfig] = useState<PushConfig | null>(null);
  const [subscription, setSubscription] = useState<PushSubscription | null>(null);
  const [pushSupported, setPushSupported] = useState(false);
  const [ios, setIos] = useState(false);
  const [standalone, setStandalone] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const supportsPush = "serviceWorker" in navigator
      && "PushManager" in window
      && "Notification" in window;
    const nextIos = isIosDevice(
      navigator.userAgent,
      navigator.platform,
      navigator.maxTouchPoints
    );

    setPushSupported(supportsPush);
    setIos(nextIos);
    setStandalone(isStandaloneDisplay());
    // Device-only games have no server ledger to send push notifications for.
    // Avoid starting an unsupported request that can outlive full navigation.
    if (!isSupabaseConfigured) {
      setConfig({ enabled: false, publicKey: null });
      return;
    }
    const abortConfig = (event: PageTransitionEvent) => {
      // A cached history entry resumes this effect instead of mounting again.
      if (!event.persisted) controller.abort();
    };
    window.addEventListener("pagehide", abortConfig);
    void getPushConfig(controller.signal)
      .then(async (nextConfig) => {
        if (!active) return;
        setConfig(nextConfig);
        if (nextConfig.enabled && supportsPush) {
          const current = await getCurrentPushSubscription();
          if (active) setSubscription(current);
        }
      })
      .catch(() => {
        if (active) setConfig({ enabled: false, publicKey: null });
      });

    return () => {
      active = false;
      window.removeEventListener("pagehide", abortConfig);
      controller.abort();
    };
  }, []);

  const available = config?.enabled === true
    && pushSupported
    && (!ios || standalone);

  useEffect(() => {
    if (!expanded) return;
    const timeout = window.setTimeout(() => {
      cardRef.current?.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
        block: "center",
      });
    }, 100);
    return () => window.clearTimeout(timeout);
  }, [expanded]);

  useEffect(() => {
    if (expanded || !restoreTriggerFocus.current) return;
    restoreTriggerFocus.current = false;
    triggerRef.current?.focus();
  }, [expanded]);

  if (!available) return null;

  function closeAlerts() {
    restoreTriggerFocus.current = true;
    setExpanded(false);
    setError(null);
  }

  async function handlePrimaryAction() {
    setError(null);

    if (!config?.publicKey) return;
    setBusy(true);
    try {
      const nextSubscription = await subscribeToPush(config.publicKey);
      setSubscription(nextSubscription);
      closeAlerts();
      toast("Game alerts are on", "quiet");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not turn on game alerts.");
    } finally {
      setBusy(false);
    }
  }

  async function handleUnsubscribe() {
    if (!subscription) return;
    setBusy(true);
    setError(null);
    try {
      await unsubscribeFromPush(subscription);
      setSubscription(null);
      closeAlerts();
      toast("Game alerts are off", "quiet");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not turn off game alerts.");
    } finally {
      setBusy(false);
    }
  }

  if (!expanded) {
    return (
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setExpanded(true)}
        className="mt-4 inline-flex min-h-11 items-center gap-2 self-start rounded-lg text-sm font-semibold text-(--ante-accent) underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-(--ante-accent)"
      >
        {subscription ? <BellRing aria-hidden size={17} /> : <Bell aria-hidden size={17} />}
        {subscription ? "Game alerts on" : "Set up game alerts"}
      </button>
    );
  }

  const setupActionClass = "h-auto! min-h-11 max-w-full wrap-anywhere whitespace-normal py-1.5";

  return (
    <section
      ref={cardRef}
      aria-labelledby="game-alerts-heading"
      className="@container mt-4 border-t border-(--ante-border) pt-4 wrap-anywhere"
    >
      <h2 id="game-alerts-heading" className="font-semibold">
        {subscription
          ? "You’ll hear about the moments that matter."
          : "Put your phone down. We’ll tell you when it matters."}
      </h2>
      <p className="mt-1 text-sm text-gray-600">
        {subscription
          ? "Mainpot will alert this device when a player joins, cash-outs begin, or the final settlement is ready."
          : isHost
            ? "Get a quiet alert when someone joins, cash-outs begin, or the final settlement is ready."
            : "Get a quiet alert when cash-outs begin or the final settlement is ready."}
      </p>

      {error ? (
        <p role="alert" className="mt-3 text-sm font-medium text-red-700">{error}</p>
      ) : null}

      <div className="mt-3 flex flex-wrap gap-2">
        {subscription ? (
          <Button size="sm" variant="secondary" className={setupActionClass} loading={busy} onClick={handleUnsubscribe}>
            Turn off alerts
          </Button>
        ) : (
          <Button size="sm" className={setupActionClass} loading={busy} leftIcon={<Bell aria-hidden size={16} className="shrink-0" />} onClick={handlePrimaryAction}>
            Turn on game alerts
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          className={setupActionClass}
          disabled={busy}
          onClick={closeAlerts}
        >
          {subscription ? "Done" : "Not now"}
        </Button>
      </div>
    </section>
  );
}
