"use client";

import { useEffect, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import Sheet from "@/components/ui/Sheet";
import { validateCurrencyAmount } from "@/lib/currency-input";
import { formatMoney, round2 } from "@/lib/format";
import { randomUUID } from "@/lib/session";
import type { Player } from "@/lib/types";
import RoomAmountInput, { moveAmountCaret, revealInvalidAmount } from "./RoomAmountInput";

const STEP = 5;

interface RebuySheetProps {
  kind: "buy-in" | "rebuy";
  tableAmount: number;
  hostName: string;
  /** Players who could have paid on this player's behalf. */
  lenders: Player[];
  onSubmit: (amount: number, frontedByPlayerId: string | null, operationKey: string) => Promise<boolean>;
  onClose: () => void;
}

/** A player's request for chips. The opening buy-in is fixed at the table amount. */
export default function RebuySheet({ kind, tableAmount, hostName, lenders, onSubmit, onClose }: RebuySheetProps) {
  const [amount, setAmount] = useState(String(tableAmount));
  const [someoneElse, setSomeoneElse] = useState(false);
  const [lender, setLender] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const request = useRef<{ signature: string; key: string } | null>(null);
  const submitButton = useRef<HTMLButtonElement>(null);
  const [failures, setFailures] = useState(0);
  const [attempted, setAttempted] = useState(false);
  const amountInput = useRef<HTMLInputElement>(null);
  const invalid = validateCurrencyAmount(amount, { allowZero: false });
  const step = (by: number) => setAmount(String(Math.max(STEP, round2((Number(amount) || 0) + by))));

  // A disabled Submit drops focus. Give it back unless the player has moved on.
  useEffect(() => {
    const dialog = submitButton.current?.closest("dialog");
    if (failures && (document.activeElement === document.body || document.activeElement === dialog)) submitButton.current?.focus();
  }, [failures]);

  async function submit() {
    if (inFlight.current) return;
    if (invalid) {
      setAttempted(true);
      return revealInvalidAmount(amountInput.current);
    }
    if (someoneElse && !lender) return;
    const frontedBy = someoneElse ? lender : null;
    const signature = JSON.stringify([Number(amount), frontedBy]);
    if (request.current?.signature !== signature) request.current = { signature, key: randomUUID() };
    inFlight.current = true;
    setBusy(true);
    try {
      if (await onSubmit(Number(amount), frontedBy, request.current.key)) onClose();
      else setFailures((count) => count + 1);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <Sheet title={kind === "rebuy" ? "Rebuy" : "Buy in"} onClose={onClose} busy={busy}>
      <form noValidate onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        {kind === "rebuy" ? (
          <div className="@container mt-2">
            {/* Large text moves the amount onto its own row. */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-(--ante-soft) p-[6px]">
            <Button variant="secondary" className="size-12 bg-white! text-2xl!" aria-label={`${formatMoney(STEP)} less`} disabled={busy} onClick={() => step(-STEP)}>−</Button>
            <div className="order-first min-w-0 basis-full @[17rem]:order-none @[17rem]:flex-1 @[17rem]:basis-0">
              <RoomAmountInput ref={amountInput} type="number" min={0.01} step={0.01} onStep={setAmount} aria-label="Rebuy amount" inputMode="decimal" onKeyDown={moveAmountCaret} className="h-12! text-center! text-2xl! font-semibold"
                value={amount} disabled={busy} error={amount || attempted ? invalid ?? undefined : undefined} onChange={(event) => setAmount(event.target.value)} />
            </div>
            <Button variant="secondary" className="size-12 bg-white! text-2xl!" aria-label={`${formatMoney(STEP)} more`} disabled={busy} onClick={() => step(STEP)}>+</Button>
            </div>
          </div>
        ) : (
          <p className="mt-2 rounded-xl bg-(--ante-soft) py-3 text-center text-[min(1.875rem,8vw)] leading-snug font-semibold tabular-nums">{formatMoney(tableAmount)}</p>
        )}
        {lenders.length ? (
          <>
            <button type="button" aria-pressed={someoneElse} disabled={busy}
              onClick={() => { setSomeoneElse(!someoneElse); setLender(""); }}
              className="mt-2 min-h-11 rounded-lg px-1 font-semibold text-gray-600 underline underline-offset-4 aria-pressed:text-gray-950 focus-visible:outline-2">
              Someone else paid
            </button>
            {someoneElse ? (
              <fieldset disabled={busy}>
                <legend className="mb-2 font-semibold">Who do you still owe?</legend>
                <div className="flex flex-wrap gap-2">
                  {lenders.map((player) => (
                    <button key={player.id} type="button" aria-pressed={lender === player.id} onClick={() => setLender(player.id)}
                      className="min-h-11 flex-[1_0_auto] rounded-lg bg-(--ante-soft) px-4 font-semibold aria-pressed:bg-white aria-pressed:ring-2 aria-pressed:ring-gray-950 aria-pressed:ring-inset focus-visible:outline-2">
                      {player.name}
                    </button>
                  ))}
                </div>
              </fieldset>
            ) : null}
          </>
        ) : null}
        <Button ref={submitButton} type="submit" fullWidth className="mt-4 h-auto! min-h-[54px] py-2" loading={busy} disabled={someoneElse && !lender}>
          Ask {hostName} to approve
        </Button>
      </form>
    </Sheet>
  );
}
