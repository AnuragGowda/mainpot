"use client";

import { useEffect, useState } from "react";
import Ace from "@/components/Ace";

export const workedOutKey = (gameId: string) => `mainpot_worked_out_${gameId}`;

/**
 * The short wait before payments. It ends on a tap, or after about 1.5 seconds
 * once the result is `ready`.
 */
export default function WorkingOut({ ready, onDone }: { ready: boolean; onDone: () => void }) {
  const [step, setStep] = useState(0);
  const [skipped, setSkipped] = useState(false);
  const finished = skipped || (ready && step === 2);

  useEffect(() => {
    const timers = [window.setTimeout(() => setStep(1), 950), window.setTimeout(() => setStep(2), 1380)];
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, []);
  useEffect(() => { if (finished) onDone(); }, [finished, onDone]);

  return (
    <main id="main-content" className="mx-auto flex h-[calc(100dvh-var(--safe-area-top))] w-full max-w-md lg:max-w-[32rem]">
      <button type="button" autoFocus onClick={() => setSkipped(true)} aria-label="Skip the wait" data-untinted
        className="flex w-full flex-col items-center justify-center gap-[18px] px-5 pb-[60px]">
        <span className="flex w-full justify-center border-b border-(--ante-border)">
          <Ace pose={ready && step ? "glad" : "think"} className="h-[150px] w-[131px]" />
        </span>
        <span role="status" className="text-[1.1875rem] font-semibold">Working out who pays who</span>
      </button>
    </main>
  );
}
