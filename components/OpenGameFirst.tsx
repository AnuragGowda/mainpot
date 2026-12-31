"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import PlainScreen from "./PlainScreen";
import { useToast } from "./ui/Toast";
import styles from "./public-paper.module.css";
import { canCloseEven, closeEven } from "@/lib/close-even";
import { getGameSnapshot } from "@/lib/data";
import { getSettlementPaymentStatuses, settlementPaymentKey } from "@/lib/payments";
import { buildSettlementPlan } from "@/lib/settlement-plan";
import { useMarkPayments } from "@/lib/use-mark-payments";
import type { ResumableGame } from "@/lib/use-resumable-games";

export const closeQuestion = "Everyone gets back what they put in.";

/** The two ways to close an open game without going into it. */
export function useCloseGame(game: ResumableGame, onClosed: () => unknown) {
  const { toast } = useToast();
  const { save } = useMarkPayments(game.id, () => {});
  const [even, setEven] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const finished = game.status === "ended";

  useEffect(() => {
    if (finished) return;
    let active = true;
    void getGameSnapshot(game.id)
      .then((snapshot) => { if (active) setEven(canCloseEven(snapshot)); })
      // Opening the game is still a way out.
      .catch(() => undefined);
    return () => { active = false; };
  }, [game, finished]);

  async function close(work: () => Promise<unknown>) {
    setBusy(true);
    try {
      await work();
      await onClosed();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not close the game.", "error");
    }
    setAsking(false);
    setBusy(false);
  }

  async function markAllPaid() {
    const [snapshot, statuses] = await Promise.all([getGameSnapshot(game.id), getSettlementPaymentStatuses(game.id)]);
    const marked = new Set(statuses.filter((item) => item.settled).map((item) => item.key));
    await save(buildSettlementPlan(snapshot).payments
      .filter(({ mode, transfer }) => !marked.has(settlementPaymentKey(mode, transfer))), true);
  }

  return {
    finished, even, asking, setAsking, busy,
    closeEven: () => close(() => closeEven(game.id)),
    markAllPaidAndClose: () => close(markAllPaid),
  };
}

/** Asks the host to close the game still open before hosting another. */
export default function OpenGameFirst({ game, onClosed }: { game: ResumableGame; onClosed: () => Promise<unknown> }) {
  const { finished, even, asking, setAsking, busy, closeEven, markAllPaidAndClose } = useCloseGame(game, onClosed);
  const primary = `${styles.primary} disabled:opacity-60`;
  const quiet = `${styles.secondary} disabled:opacity-60`;

  if (asking) {
    return (
      <PlainScreen pose="worry" title={`Close ${game.name}?`} actions={(
        <>
          <button type="button" className={primary} disabled={busy} onClick={() => void closeEven()}>Close it</button>
          <button type="button" className={quiet} disabled={busy} onClick={() => setAsking(false)}>Keep it open</button>
        </>
      )}>
        {closeQuestion}
      </PlainScreen>
    );
  }

  const open = <Link href={`/game/${game.code}`} className={finished ? styles.secondary : styles.primary}>Open {game.name}</Link>;
  return (
    <PlainScreen pose="worry" title={`${game.name} is still open`} actions={finished ? (
      <>
        <button type="button" className={primary} disabled={busy} onClick={() => void markAllPaidAndClose()}>Mark all paid and close</button>
        {open}
      </>
    ) : (
      <>
        {open}
        {even ? <button type="button" className={styles.secondary} onClick={() => setAsking(true)}>Close it, nobody won or lost</button> : null}
      </>
    )}>
      Close it before you host another.
      {finished ? ` ${game.left === 1 ? "1 payment isn't" : `${game.left} payments aren't`} marked paid yet.` : null}
    </PlainScreen>
  );
}
