"use client";

import { Check } from "lucide-react";
import { formatMoney } from "@/lib/format";
import { settlementPaymentKey } from "@/lib/payments";
import { getEarlyCashOutTransfer, isPlayerInTransfer } from "@/lib/settlement";
import type { EarlyCashOut, Player } from "@/lib/types";
import { useMarkPayments } from "@/lib/use-mark-payments";
import type { SettlementPaymentStatusState } from "@/lib/use-settlement-payment-status";

/** The one payment left behind by a player who left early, as a tick that can be taken back. */
export default function LeftPayment({ earlyCashOut, players, currentPlayerId, isHost, status }: {
  earlyCashOut: EarlyCashOut;
  players: Player[];
  currentPlayerId: string;
  isHost: boolean;
  status: SettlementPaymentStatusState;
}) {
  const { saving, save } = useMarkPayments(earlyCashOut.game_id, () => status.retry());
  const transfer = getEarlyCashOutTransfer(earlyCashOut, players);
  if (!transfer || !(isHost || isPlayerInTransfer(transfer, currentPlayerId))) return null;
  const paid = status.settledKeys.has(settlementPaymentKey("early_exit", transfer));
  return (
    <label data-noswipe className="ms-auto flex min-h-11 max-w-full cursor-pointer items-center gap-2 has-disabled:opacity-60 has-[[aria-disabled=true]]:cursor-wait">
      <input type="checkbox" checked={paid} disabled={!status.canMutate} aria-disabled={saving || undefined} className="peer sr-only"
        onChange={() => void save([{ mode: "early_exit", transfer, earlyCashOut }], !paid)} />
      <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-lg border-[1.5px] border-(--ante-field-border) text-transparent peer-checked:border-(--ante-accent) peer-checked:bg-(--ante-accent) peer-checked:text-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-(--ante-accent)">
        <Check size={18} strokeWidth={3} />
      </span>
      <span className="min-w-0 wrap-anywhere">
        <bdi>{transfer.fromPlayerId === currentPlayerId ? "You" : transfer.from}</bdi> paid {formatMoney(transfer.amount)}
      </span>
    </label>
  );
}
