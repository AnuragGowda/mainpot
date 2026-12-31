"use client";

import { useEffect, useRef, useState } from "react";
import Ace from "@/components/Ace";
import Button from "@/components/ui/Button";
import { formatMoney } from "@/lib/format";

interface WaitingForHostProps {
  hostName: string;
  /** What "Ask again" asks for. */
  amount: number;
  /** False once the request is gone without being approved. */
  pending: boolean;
  onCancel: () => Promise<void>;
  onAskAgain: () => Promise<void>;
  onNotNow: () => void;
}

/** What someone sees after asking to join, until the host answers. */
export default function WaitingForHost({ hostName, amount, pending, onCancel, onAskAgain, onNotNow }: WaitingForHostProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [busy, setBusy] = useState(false);
  // Its own write removes the request before the reply arrives, which is not a no.
  const [cancelling, setCancelling] = useState(false);
  const waiting = pending || cancelling;

  useEffect(() => {
    if (document.activeElement === document.body) heading.current?.focus();
  }, [waiting]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    await action();
    setBusy(false);
    setCancelling(false);
  }

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto flex min-h-[calc(100dvh-var(--safe-area-top))] w-full max-w-md flex-col items-center justify-center px-5 pb-10 text-center wrap-anywhere focus:outline-none">
      {waiting ? (
        <div className="mb-5 flex w-full justify-center border-b border-(--ante-border)">
          <Ace pose="wait" className="h-[150px] w-[131px] shrink-0" />
        </div>
      ) : null}
      <div role="status">
        <h1 id="active-table-heading" ref={heading} tabIndex={-1} className="app-display-title text-[1.6875rem] focus:outline-none">
          {waiting ? <>Waiting for <bdi>{hostName}</bdi></> : <><bdi>{hostName}</bdi> said no</>}
        </h1>
        <p className="mt-1 text-gray-600">{waiting ? "They got your request on their phone." : "Nothing was added for you."}</p>
      </div>
      {waiting ? (
        <Button variant="secondary" className="mt-6 min-w-40" loading={busy} onClick={() => { setCancelling(true); void run(onCancel); }}>Cancel</Button>
      ) : (
        <>
          <Button className="mt-6 min-h-[54px] w-full tabular-nums" loading={busy} onClick={() => void run(onAskAgain)}>Ask again for {formatMoney(amount)}</Button>
          <button type="button" disabled={busy} onClick={onNotNow} className="mt-1 min-h-11 w-full text-gray-600 underline underline-offset-4">Not now</button>
        </>
      )}
    </main>
  );
}
