"use client";

import { useId, useRef, useState } from "react";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Input from "@/components/ui/Input";
import { formatCurrency, formatSignedNet } from "@/lib/format";
import { validateCurrencyAmount } from "@/lib/currency-input";
import { getEarlyCashOutReview, getEarlyCashOutTransfer } from "@/lib/settlement";
import type { EarlyCashOut, GameSnapshot } from "@/lib/types";
import { useSettlementPaymentStatus, type SettlementPaymentStatusState } from "@/lib/use-settlement-payment-status";
import TransferList from "@/components/Settlement/TransferList";
import ConfirmButton from "./ConfirmButton";

interface EarlyCashOutsProps {
  snapshot: GameSnapshot;
  currentPlayerId: string;
  isHost: boolean;
  onApprove?: (request: EarlyCashOut, review: ReturnType<typeof getEarlyCashOutReview>) => Promise<void>;
  onCancel?: (earlyCashOutId: string) => Promise<void>;
  onCorrect?: (request: EarlyCashOut, amount: number) => Promise<boolean>;
  paymentStatus?: SettlementPaymentStatusState;
}

/** Shared request queue and payment record for players leaving before game end. */
export default function EarlyCashOuts({
  snapshot,
  currentPlayerId,
  isHost,
  onApprove,
  onCancel,
  onCorrect,
  paymentStatus,
}: EarlyCashOutsProps) {
  const headingId = useId();
  const [busyId, setBusyId] = useState<string | null>(null);
  const inFlight = useRef(false);
  const [correction, setCorrection] = useState<{ request: EarlyCashOut; amount: string } | null>(null);
  const visible = snapshot.earlyCashOuts.filter(
    (item) => item.status === "locked"
      || (item.status === "requested" && onApprove && onCancel && (isHost || item.player_id === currentPlayerId))
  );
  // All early-exit payment cards share one read and realtime subscription.
  const ownPaymentStatus = useSettlementPaymentStatus(snapshot.game.id, !paymentStatus && visible.some((item) => item.status === "locked"));
  const activePaymentStatus = paymentStatus ?? ownPaymentStatus;
  if (!visible.length) return null;

  async function run(id: string, action: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusyId(id);
    try {
      await action();
    } finally {
      inFlight.current = false;
      setBusyId(null);
    }
  }

  return (
    <section aria-labelledby={headingId}>
      <div className="mb-3">
        <h2 id={headingId} className="text-base font-semibold text-gray-950">Early cash-outs</h2>
        <p className="text-sm text-gray-500">Locked results settle with the host separately from the final settlement.</p>
      </div>
      <div className="space-y-3">
        {visible.map((earlyCashOut) => {
          const player = snapshot.players.find((item) => item.id === earlyCashOut.player_id);
          const bank = snapshot.players.find((item) => item.id === earlyCashOut.bank_player_id);
          if (!player) return null;
          const review = getEarlyCashOutReview(snapshot, earlyCashOut);
          const reviewedHost = snapshot.players.find((item) => item.id === review.hostId);
          const editing = correction?.request.id === earlyCashOut.id ? correction : null;
          const amountError = editing ? validateCurrencyAmount(editing.amount) : null;
          const transfer = getEarlyCashOutTransfer(earlyCashOut, snapshot.players);
          const ownRequest = player.id === currentPlayerId;

          return (
            <Card key={earlyCashOut.id} role="article" aria-labelledby={`${headingId}-${earlyCashOut.id}`} padding="md" className={earlyCashOut.status === "requested" ? "border-amber-200 bg-amber-50/40" : "border-gray-300"}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 id={`${headingId}-${earlyCashOut.id}`} className="font-semibold text-gray-950">{player.name}</h3>
                    {ownRequest ? <Badge variant="green">You</Badge> : null}
                    <Badge variant={earlyCashOut.status === "locked" ? "gray" : "amber"}>
                      {earlyCashOut.status === "locked" ? "cashed out" : "host review"}
                    </Badge>
                  </div>
                  <p className="mt-1 text-sm text-gray-600">
                    Final chips <strong className="font-semibold text-gray-950">{formatCurrency(earlyCashOut.cash_out_amount)}</strong>
                  </p>
                </div>
                <p className="text-right">
                  <span className="block text-[11px] font-medium uppercase tracking-wide text-gray-400">
                    {earlyCashOut.status === "locked" ? "Locked result" : "Preview"}
                  </span>
                  <span className="font-semibold tabular-nums text-gray-950">
                    {formatSignedNet(earlyCashOut.net_amount ?? review.net)}
                  </span>
                </p>
              </div>

              {earlyCashOut.status === "requested" ? (
                <div className="mt-4 border-t border-amber-200 pt-4">
                  {isHost ? (
                    <div className="space-y-1 text-sm leading-6 text-gray-700" aria-label={`Review ${player.name}’s early cash-out`} role="group">
                      <p>Verified buy-ins <strong className="font-semibold">{formatCurrency(review.buyInAmount)}</strong></p>
                      {review.fundingAdjustment !== 0 && <p>Funding adjustment {formatSignedNet(review.fundingAdjustment)}</p>}
                      {review.priorCarry !== 0 && <p>Prior early payments {formatSignedNet(review.priorCarry)}</p>}
                      {reviewedHost ? <p className="font-semibold">{review.net > 0
                        ? `${reviewedHost.name} pays ${player.name} ${formatCurrency(review.net)}.`
                        : review.net < 0
                          ? `${player.name} pays ${reviewedHost.name} ${formatCurrency(-review.net)}.`
                          : "No payment is due."}</p> : null}
                      <p>Locking makes these amounts final and marks {player.name} as cashed out.</p>
                    </div>
                  ) : (
                    <p className="text-sm leading-6 text-gray-700">
                      Waiting for {snapshot.game.host_name} to confirm your chips. You stay active until it is locked.
                    </p>
                  )}
                  {review.pendingCount ? (
                    <p role="alert" className="mt-2 text-sm font-medium text-amber-900">
                      Resolve {review.pendingCount} pending {review.pendingCount === 1 ? "buy-in" : "buy-ins"} involving {player.name} first.
                    </p>
                  ) : null}
                  <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                    {isHost && onApprove ? (
                      <Button
                        loading={busyId === earlyCashOut.id}
                        disabled={busyId !== null || Boolean(editing) || review.pendingCount > 0 || !reviewedHost}
                        onClick={() => void run(earlyCashOut.id, () => onApprove(earlyCashOut, review))}
                        className="sm:flex-1"
                      >
                        Confirm &amp; lock
                      </Button>
                    ) : null}
                    {onCorrect && !editing ? (
                      <Button variant="secondary" disabled={busyId !== null}
                        onClick={() => setCorrection({ request: earlyCashOut, amount: String(earlyCashOut.cash_out_amount) })}>
                        Correct amount
                      </Button>
                    ) : null}
                    {(isHost || ownRequest) && onCancel ? (
                      <ConfirmButton
                        variant="secondary"
                        confirmVariant="danger"
                        loading={busyId === earlyCashOut.id}
                        disabled={busyId !== null || Boolean(editing)}
                        confirmationTitle={isHost ? `Return ${player.name}’s request?` : "Cancel your early cash-out?"}
                        confirmationDescription="The player stays active and can submit a new amount. No payment will be created."
                        confirmLabel={isHost ? "Return request" : "Cancel request"}
                        onConfirm={() => void run(earlyCashOut.id, () => onCancel(earlyCashOut.id))}
                        className="sm:flex-1"
                      >
                        {isHost ? "Return for correction" : "Cancel request"}
                      </ConfirmButton>
                    ) : null}
                  </div>
                  {editing && onCorrect ? (
                    <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(event) => {
                      event.preventDefault();
                      if (amountError) return;
                      void run(earlyCashOut.id, async () => {
                        if (await onCorrect(editing.request, Number(editing.amount))) setCorrection(null);
                      });
                    }}>
                      <Input label="Corrected final chips" type="text" inputMode="decimal" prefix="$" value={editing.amount}
                        error={editing.amount ? amountError ?? undefined : undefined} disabled={busyId !== null}
                        onChange={(event) => setCorrection({ ...editing, amount: event.target.value })} />
                      <Button type="submit" loading={busyId === earlyCashOut.id}
                        disabled={busyId !== null || Boolean(amountError) || editing.request.updated_at !== earlyCashOut.updated_at}>
                        Save request
                      </Button>
                      <Button variant="ghost" disabled={busyId !== null} onClick={() => setCorrection(null)}>Cancel edit</Button>
                      {editing.request.updated_at !== earlyCashOut.updated_at ? (
                        <p role="status" className="w-full text-sm text-gray-600">The request changed. Cancel this edit and review the new amount.</p>
                      ) : null}
                    </form>
                  ) : null}
                </div>
              ) : (
                <div className="mt-4 border-t border-gray-200 pt-4">
                  <p className="mb-3 text-sm leading-6 text-gray-600">
                    Confirmed by {bank?.name ?? "the host"}. This result is excluded from the remaining payment calculation.
                  </p>
                  {transfer ? (
                    <TransferList
                      transfers={[transfer]}
                      gameId={snapshot.game.id}
                      mode="early_exit"
                      currentPlayerId={currentPlayerId}
                      isHost={isHost}
                      actionsEnabled
                      earlyCashOut={earlyCashOut}
                      paymentStatus={activePaymentStatus}
                    />
                  ) : (
                    <p className="rounded-lg bg-gray-50 px-4 py-3 text-sm font-medium text-gray-700">No payment needed — this player is even.</p>
                  )}
                </div>
              )}
            </Card>
          );
        })}
      </div>
    </section>
  );
}
