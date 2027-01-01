"use client";

import { useEffect, useState } from "react";
import { Share, X } from "lucide-react";
import Sheet from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { isIosDevice, isStandaloneDisplay, PWA_INSTALL_SNOOZE_KEY } from "@/lib/push-client";

/** Closed or added, it does not come back on this device. */
function putAway() {
  try {
    window.localStorage.setItem(PWA_INSTALL_SNOOZE_KEY, "1");
  } catch {
    // It still closes when storage is unavailable.
  }
}

function wasPutAway() {
  try {
    return window.localStorage.getItem(PWA_INSTALL_SNOOZE_KEY) !== null;
  } catch {
    return false;
  }
}

const focus = "focus-visible:outline-2 focus-visible:outline-(--ante-accent)";

/**
 * One line at the foot of Home, on a phone tall enough for it, where Mainpot can be added to the home screen.
 * Its room is held while it waits and beside an open game, so nothing moves when either appears.
 */
export default function PwaInstallCard({ ready }: { ready: boolean }) {
  const { toast } = useToast();
  const [way, setWay] = useState<"ios" | "prompt" | null>(null);
  const [gone, setGone] = useState(false);
  const [steps, setSteps] = useState(false);

  useEffect(() => {
    const sync = () => {
      if (wasPutAway() || isStandaloneDisplay()) return setGone(true);
      setWay(isIosDevice(navigator.userAgent, navigator.platform, navigator.maxTouchPoints) ? "ios"
        : window.__mainpotInstallPrompt ? "prompt" : null);
    };
    const installed = () => {
      putAway();
      setGone(true);
    };
    sync();
    window.addEventListener("mainpot:install-available", sync);
    window.addEventListener("mainpot:installed", installed);
    return () => {
      window.removeEventListener("mainpot:install-available", sync);
      window.removeEventListener("mainpot:installed", installed);
    };
  }, []);

  if (gone) return null;

  function close() {
    putAway();
    setGone(true);
  }

  async function add() {
    if (way === "ios") return setSteps(true);
    const prompt = window.__mainpotInstallPrompt;
    if (!prompt) return;
    // A browser's prompt can be opened once.
    delete window.__mainpotInstallPrompt;
    try {
      await prompt.prompt();
      await prompt.userChoice;
      close();
    } catch {
      setWay(null);
      toast("Could not open it, so add Mainpot from your browser menu.", "error");
    }
  }

  return (
    <div className="h-11 shrink-0 lg:hidden [@media(max-height:619px)]:hidden">
      {ready && way ? (
        <div className="flex items-center justify-between text-gray-600">
          <button type="button" onClick={() => void add()} className={`min-h-11 min-w-0 flex-1 rounded-lg text-left ${focus}`}>Add Mainpot to your home screen</button>
          <button type="button" aria-label="Not now" onClick={close} className={`-mr-3 grid size-11 shrink-0 place-items-center rounded-lg ${focus}`}>
            <X aria-hidden className="size-5" />
          </button>
        </div>
      ) : null}
      {steps ? (
        <Sheet title="Add to your home screen" onClose={() => setSteps(false)}>
          <ol className="mt-2 list-decimal space-y-3 pl-5 text-lg">
            <li>Tap Share <Share aria-hidden className="inline size-5 align-text-bottom" /></li>
            <li>Choose Add to Home Screen</li>
            <li>Tap Add</li>
          </ol>
        </Sheet>
      ) : null}
    </div>
  );
}
