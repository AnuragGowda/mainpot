"use client";

import { useEffect, useState } from "react";
import Ace from "@/components/Ace";

/**
 * The short wait before payments. It lasts about 1.5 seconds or until tapped,
 * and never ends before the result is `ready`.
 */
export default function WorkingOut({ ready, onDone }: { ready: boolean; onDone: () => void }) {
  const [step, setStep] = useState(0);
  const [skipped, setSkipped] = useState(false);
  const finished = ready && (skipped || step === 2);

  useEffect(() => {
    const timers = [window.setTimeout(() => setStep(1), 950), window.setTimeout(() => setStep(2), 1380)];
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, []);
  useEffect(() => { if (finished) onDone(); }, [finished, onDone]);

  return (
    <main id="main-content" className="mx-auto flex h-[calc(100dvh-var(--safe-area-top))] w-full max-w-md">
      <button type="button" autoFocus onClick={() => setSkipped(true)} aria-label="Skip the wait"
        className="flex w-full flex-col items-center justify-center gap-[18px] pb-[60px]">
        <Ace pose={ready && step ? "glad" : "think"} className="h-[150px] w-[131px]" />
        <span role="status" className="text-[1.1875rem] font-semibold">Working out who pays who</span>
      </button>
    </main>
  );
}
