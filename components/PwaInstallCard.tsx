"use client";

import { useEffect, useRef, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import {
  consumePostGameEntry,
  isIosDevice,
  isStandaloneDisplay,
  PWA_INSTALL_SNOOZE_KEY,
  type BeforeInstallPromptEvent,
} from "@/lib/push-client";

const INSTALL_SNOOZE_MS = 14 * 24 * 60 * 60 * 1000;

function installNudgeIsSnoozed(): boolean {
  try {
    return Number(window.localStorage.getItem(PWA_INSTALL_SNOOZE_KEY)) > Date.now();
  } catch {
    return false;
  }
}

function snoozeInstallNudge(): void {
  try {
    window.localStorage.setItem(
      PWA_INSTALL_SNOOZE_KEY,
      String(Date.now() + INSTALL_SNOOZE_MS),
    );
  } catch {
    // Dismissing the card still works when storage is unavailable.
  }
}

const action = "min-h-11 font-semibold focus-visible:outline-2 focus-visible:outline-(--ante-accent) disabled:opacity-50";

/** `blocked` hides the row while a request or an approval is waiting. */
export default function PwaInstallCard({ gameCode, blocked }: { gameCode: string; blocked: boolean }) {
  const { toast } = useToast();
  const entryEligibilityRef = useRef<{ gameCode: string; eligible: boolean } | null>(null);
  const [ios, setIos] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [visible, setVisible] = useState(false);
  const [showSteps, setShowSteps] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (entryEligibilityRef.current?.gameCode !== gameCode) {
      entryEligibilityRef.current = {
        gameCode,
        eligible: consumePostGameEntry(gameCode),
      };
    }
    if (!entryEligibilityRef.current.eligible || installNudgeIsSnoozed()) return;

    const syncInstallState = () => {
      const nextIos = isIosDevice(
        navigator.userAgent,
        navigator.platform,
        navigator.maxTouchPoints,
      );
      const nextPrompt = window.__mainpotInstallPrompt ?? null;

      setIos(nextIos);
      setInstallPrompt(nextPrompt);
      setVisible(!isStandaloneDisplay() && (nextIos || nextPrompt !== null));
    };
    const handleInstalled = () => {
      setVisible(false);
      setInstallPrompt(null);
    };

    syncInstallState();
    window.addEventListener("mainpot:install-available", syncInstallState);
    window.addEventListener("mainpot:installed", handleInstalled);
    return () => {
      window.removeEventListener("mainpot:install-available", syncInstallState);
      window.removeEventListener("mainpot:installed", handleInstalled);
    };
  }, [gameCode]);

  if (!visible || blocked) return null;

  function dismiss() {
    snoozeInstallNudge();
    setVisible(false);
    setShowSteps(false);
  }

  async function handleInstall() {
    if (ios) {
      setShowSteps(true);
      return;
    }
    if (!installPrompt) return;

    setBusy(true);
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      delete window.__mainpotInstallPrompt;
      setInstallPrompt(null);
      if (choice.outcome === "accepted") {
        setVisible(false);
        toast("Mainpot installed — it’s ready for poker night.", "success");
      } else {
        dismiss();
      }
    } catch {
      toast("Mainpot couldn’t open the install prompt. Try again from your browser menu.", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Add to home screen" className="mt-3 border-t border-(--ante-border) py-2 text-sm">
      <p className="font-medium text-gray-950">Add Mainpot to your home screen</p>
      {showSteps ? (
        <p className="mt-1 text-gray-600">
          Tap the browser’s <strong>Share</strong> button, choose <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.
        </p>
      ) : null}
      <div className="flex flex-wrap gap-x-5">
        {showSteps ? (
          <button type="button" className={action} onClick={dismiss}>Got it</button>
        ) : (
          <>
            <button type="button" className={`${action} text-(--ante-accent)`} disabled={busy} onClick={() => void handleInstall()}>Show me how</button>
            <button type="button" className={`${action} text-gray-600`} disabled={busy} onClick={dismiss}>Not now</button>
          </>
        )}
      </div>
    </section>
  );
}
