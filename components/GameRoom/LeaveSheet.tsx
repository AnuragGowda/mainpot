"use client";

import { useRef, useState, type FormEvent } from "react";
import Button from "@/components/ui/Button";
import Sheet from "@/components/ui/Sheet";
import { validateCurrencyAmount } from "@/lib/currency-input";
import { formatMoney, round2 } from "@/lib/format";
import { calculateEarlyCashOutNet, getEarlyCashOutCarry } from "@/lib/settlement";
import type { EarlyCashOut, GameSnapshot } from "@/lib/types";
import RoomAmountInput from "./RoomAmountInput";

/** A player leaving: send chips to the host now, or be counted at the end. Also changes or takes back what was sent. */
export default function LeaveSheet({ snapshot, playerId, request, leaving, onRequest, onStay, onLeave, onClose }: {
  snapshot: GameSnapshot;
  playerId: string;
  /** What is already waiting for the host. */
  request?: EarlyCashOut;
  leaving: boolean;
  onRequest: (chips: number) => Promise<boolean>;
  onStay: (request: EarlyCashOut) => Promise<void>;
  onLeave: () => Promise<void>;
  onClose: () => void;
}) {
  const [amount, setAmount] = useState(request ? String(request.cash_out_amount) : "");
  const [sending, setSending] = useState(false);
  const inFlight = useRef(false);
  const host = snapshot.game.host_name;
  const hasBuyIn = snapshot.buyIns.some((entry) => entry.player_id === playerId);
  const pending = snapshot.buyIns.filter((entry) => !entry.verified
    && (entry.player_id === playerId || entry.fronted_by_player_id === playerId)).length;
  const amountError = validateCurrencyAmount(amount);
  const net = amountError
    ? null
    : round2(calculateEarlyCashOutNet(snapshot.buyIns, playerId, Number(amount)) + getEarlyCashOutCarry(snapshot.earlyCashOuts, playerId));

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current || amountError || pending) return;
    inFlight.current = true;
    setSending(true);
    try {
      if (await onRequest(Number(amount))) onClose();
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }

  return (
    <Sheet title="Leave the game?" onClose={onClose} busy={sending || leaving}>
      {hasBuyIn ? (
        <form noValidate onSubmit={(event) => void submit(event)}>
          <p className="mt-1 mb-4 text-gray-600">{host} checks your chips, then you two settle up.</p>
          <RoomAmountInput label="Your chips" data-autofocus inputMode="decimal" autoComplete="off" value={amount} disabled={sending}
            error={amount ? amountError ?? undefined : undefined} onChange={(event) => setAmount(event.target.value)} />
          {net != null ? (
            <p className="mt-3 font-semibold">
              {net > 0 ? `${host} pays you ${formatMoney(net)}` : net < 0 ? `You pay ${host} ${formatMoney(-net)}` : "Nothing to pay"}
            </p>
          ) : null}
          {pending ? (
            <p role="alert" className="mt-3 text-sm text-amber-800">
              Ask {host} to answer {pending === 1 ? "the request" : `${pending} requests`} involving you first.
            </p>
          ) : null}
          <Button type="submit" fullWidth className="mt-4 h-[54px]!" loading={sending} disabled={Boolean(amountError) || pending > 0}>Send to {host}</Button>
          <Button variant="ghost" fullWidth className="mt-1 text-(--ante-accent)! underline underline-offset-4" loading={leaving} disabled={sending}
            onClick={() => void (request ? onStay(request) : onLeave()).then(onClose)}>
            {request ? "Never mind, I’m staying" : "Leave now, count me at the end"}
          </Button>
        </form>
      ) : (
        <>
          <p className="mt-1 mb-4 text-gray-600">You won’t be able to add buy-ins after leaving.</p>
          <Button variant="secondary" fullWidth className="h-[54px]! text-red-700!" loading={leaving} onClick={() => void onLeave().then(onClose)}>Leave</Button>
        </>
      )}
    </Sheet>
  );
}
