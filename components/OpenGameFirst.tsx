"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import PlainScreen from "./PlainScreen";
import UndoBar from "./UndoBar";
import type { Undoable } from "./GameRoom/use-undo";
import { useToast } from "./ui/Toast";
import styles from "./public-paper.module.css";
import { canCloseEven, closeEven } from "@/lib/close-even";
import { getGameSnapshot } from "@/lib/data";
import { getSettlementPaymentStatuses, settlementPaymentKey } from "@/lib/payments";
import { buildSettlementPlan } from "@/lib/settlement-plan";
import { useMarkPayments } from "@/lib/use-mark-payments";
import { getActiveGames, keepFinishedGame } from "@/lib/session";
import type { ResumableGame } from "@/lib/use-resumable-games";

export const closeQuestion = "Everyone gets back what they put in.";

/** The way back from "Mark all paid and close", kept by the screen that follows until it is left. */
export function useClosedBar(onUndone: () => unknown) {
  const [closed, setClosed] = useState<Undoable | null>(null);
  async function undo() {
    try {
      await closed?.undo();
      setClosed(null);
    } catch {
      // The mark that failed has said why. The bar stays for another try.
    }
    await onUndone();
  }
  return {
    closed,
    offer: (item: Undoable | undefined) => { if (item) setClosed(item); },
    bar: <UndoBar undoable={closed} undo={undo} />,
  };
}

/** The two ways to close an open game without going into it. */
export function useCloseGame(game: ResumableGame, onClosed: (undoable?: Undoable) => unknown) {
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

  async function close(work: () => Promise<Undoable | void>) {
    setBusy(true);
    try {
      const undoable = await work();
      await onClosed(undoable || undefined);
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not close the game.", "error");
    }
    setAsking(false);
    setBusy(false);
  }

  async function markAllPaid(): Promise<Undoable | void> {
    const [snapshot, statuses] = await Promise.all([getGameSnapshot(game.id), getSettlementPaymentStatuses(game.id)]);
    const marked = new Set(statuses.filter((item) => item.settled).map((item) => item.key));
    const unmarked = buildSettlementPlan(snapshot).payments
      .filter(({ mode, transfer }) => !marked.has(settlementPaymentKey(mode, transfer)));
    const kept = getActiveGames().includes(game.code);
    const done = await save(unmarked, true);
    if (!done.length) return;
    return {
      message: done.length < unmarked.length
        ? `${done.length} of ${unmarked.length} payments marked paid`
        : `${game.name} closed, ${done.length} ${done.length === 1 ? "payment" : "payments"} marked paid`,
      undo: async () => {
        const undone = await save(done, false);
        if (kept) keepFinishedGame(game.code);
        if (undone.length < done.length) throw new Error("Some payments are still marked.");
      },
    };
  }

  return {
    finished, even, asking, setAsking, busy,
    closeEven: () => close(() => closeEven(game.id)),
    markAllPaidAndClose: () => close(markAllPaid),
  };
}

/** Asks the host to close the game still open before hosting another. */
export default function OpenGameFirst({ game, onClosed }: { game: ResumableGame; onClosed: (undoable?: Undoable) => unknown }) {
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
