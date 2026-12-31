"use client";

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import Button from "@/components/ui/Button";
import { validateCurrencyAmount } from "@/lib/currency-input";
import { formatMoney } from "@/lib/format";
import { randomUUID } from "@/lib/session";
import type { BuyIn, GameSnapshot } from "@/lib/types";
import RoomAmountInput, { moveAmountCaret, revealInvalidAmount } from "./RoomAmountInput";

const SWIPE = 90;
/** A card that just took the top ignores taps meant for the one before it. */
const SETTLE_MS = 400;

interface RequestDeckProps {
  snapshot: GameSnapshot;
  /** Pending requests, oldest first. The first is on top. */
  requests: BuyIn[];
  onApprove: (buyIn: BuyIn) => void;
  onDecline: (buyIn: BuyIn) => void;
  onEdit: (buyInId: string, amount: number, operationKey: string) => Promise<void>;
}

/** Docked, one-at-a-time approval cards. Swiping is a shortcut for the two buttons. */
export default function RequestDeck({ snapshot, requests, onApprove, onDecline, onEdit }: RequestDeckProps) {
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(0);
  const [editing, setEditing] = useState<{ id: string; amount: string; key: string } | null>(null);
  const [error, setError] = useState("");
  const [amountError, setAmountError] = useState("");
  const amountInput = useRef<HTMLInputElement>(null);
  const dragFrom = useRef<number | null>(null);
  const inFlight = useRef(false);
  const section = useRef<HTMLElement>(null);
  // Answering the last request removes the deck; keep keyboard users on the page.
  useLayoutEffect(() => {
    const element = section.current;
    return () => {
      if (element?.contains(document.activeElement)) {
        requestAnimationFrame(() => document.getElementById("active-table-heading")?.focus());
      }
    };
  }, []);
  const top = requests[0];
  const [ready, setReady] = useState(top?.id);
  const settling = ready !== top?.id;
  useEffect(() => {
    if (!settling) return;
    const timer = window.setTimeout(() => setReady(top?.id), SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [settling, top?.id]);
  if (!top) return null;

  const name = snapshot.players.find((player) => player.id === top.player_id)?.name ?? "A player";
  const lender = snapshot.players.find((player) => player.id === top.fronted_by_player_id);
  const kind = top.type === "rebuy" ? "rebuy" : "buy-in";
  const amount = formatMoney(top.amount);
  const form = editing?.id === top.id ? editing : null;

  async function act(action: () => Promise<void> | void) {
    if (inFlight.current || settling) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save this. Retry to safely continue.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function release(event: PointerEvent) {
    if (dragFrom.current === null) return;
    const distance = event.clientX - dragFrom.current;
    dragFrom.current = null;
    setDrag(0);
    if (event.type === "pointercancel" || Math.abs(distance) < SWIPE) return;
    void act(() => (distance > 0 ? onApprove(top) : onDecline(top)));
  }

  return (
    <section ref={section} aria-label="Requests" className="relative pt-4">
      {requests.slice(1, 3).map((request, index) => (
        <div key={request.id} aria-hidden="true" className="absolute inset-x-0 bottom-0 h-16 rounded-2xl bg-white shadow-[0_0_0_1px_var(--ante-border)]"
          style={{ top: 8 - index * 8, marginInline: (index + 1) * 10, zIndex: -1 - index }} />
      ))}
      <div
        data-testid="request-card"
        // Holds still while the amount is being typed.
        className={`${form ? "" : "app-nudge "}touch-pan-y select-none rounded-2xl bg-white p-[14px] wrap-anywhere shadow-[0_0_0_1px_var(--ante-border),0_4px_16px_rgb(40_20_50/0.14)] motion-safe:transition-transform`}
        style={drag ? { transform: `translateX(${drag}px) rotate(${drag / 40}deg)`, transition: "none" } : undefined}
        onPointerDown={(event) => {
          if (busy || form || (event.target as HTMLElement).closest("button, input")) return;
          dragFrom.current = event.clientX;
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => { if (dragFrom.current !== null) setDrag(event.clientX - dragFrom.current); }}
        onPointerUp={release}
        onPointerCancel={release}
      >
        {/* Long names at large text scroll here, so the two buttons stay on screen. */}
        <div className="max-h-[20dvh] overflow-y-auto">
          <div className="mb-3 flex justify-between gap-2">
            <p aria-live="polite" className="min-w-0 text-lg font-semibold wrap-anywhere">
              {name} wants to {top.type === "rebuy" ? "rebuy" : "buy in for"}{" "}
              <button type="button" disabled={busy} aria-label={`Change ${name}’s ${amount} ${kind}`} aria-expanded={Boolean(form)}
                onClick={() => { setError(""); setAmountError(""); setEditing(form ? null : { id: top.id, amount: String(top.amount), key: randomUUID() }); }}
                className="-my-2 min-h-11 min-w-11 rounded text-left whitespace-nowrap underline decoration-gray-400 decoration-dotted underline-offset-4 focus-visible:outline-2">
                {amount}
              </button>
            </p>
            {requests.length > 1 ? <p className="shrink-0 text-sm whitespace-nowrap text-gray-600">1 of {requests.length}</p> : null}
          </div>
          {lender ? <p className="-mt-2 mb-3 text-sm text-gray-600">{lender.name} paid and is still owed</p> : null}
        </div>
        {form ? (
          <form noValidate className="flex flex-wrap items-center gap-2" onSubmit={(event) => {
            event.preventDefault();
            const invalid = validateCurrencyAmount(form.amount, { allowZero: false });
            if (invalid) {
              setAmountError(invalid);
              return revealInvalidAmount(amountInput.current);
            }
            void act(async () => {
              await onEdit(top.id, Number(form.amount), form.key);
              setEditing(null);
            });
          }}>
            <div className="w-44 max-w-full">
              <RoomAmountInput ref={amountInput} error={amountError} aria-label="Correct amount" inputMode="decimal" autoFocus onFocus={(event) => event.target.select()}
                onKeyDown={moveAmountCaret} value={form.amount} disabled={busy}
                onChange={(event) => { setEditing({ id: top.id, amount: event.target.value, key: randomUUID() }); setError(""); setAmountError(""); }} />
            </div>
            <Button type="submit" className="flex-[1_0_auto]" loading={busy}>Save and approve</Button>
            <Button variant="ghost" disabled={busy} onClick={() => { setEditing(null); setError(""); setAmountError(""); }}>Cancel</Button>
          </form>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" className="h-auto! min-h-[48px] flex-[1_0_auto] px-[12px]! py-2 text-red-700!" aria-disabled={busy || settling} aria-label={`No to ${name}’s ${amount} ${kind}`}
              onClick={() => void act(() => onDecline(top))}>No</Button>
            <Button className="h-auto! min-h-[48px] flex-[1_0_auto] px-[12px]! py-2" aria-disabled={busy || settling} aria-busy={busy} aria-label={`Approve ${name}’s ${amount} ${kind}`}
              onClick={() => void act(() => onApprove(top))}>Approve</Button>
          </div>
        )}
        {error ? <p role="alert" className="mt-2 text-sm text-red-700">{error}</p> : null}
      </div>
    </section>
  );
}
