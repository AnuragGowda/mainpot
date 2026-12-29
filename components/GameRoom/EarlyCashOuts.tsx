"use client";

import { useId, useRef, useState } from "react";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import { formatCurrency, formatSignedNet } from "@/lib/format";
import { validateCurrencyAmount } from "@/lib/currency-input";
import { getEarlyCashOutReview, getEarlyCashOutTransfer } from "@/lib/settlement";
import type { EarlyCashOut, GameSnapshot } from "@/lib/types";
import { useSettlementPaymentStatus, type SettlementPaymentStatusState } from "@/lib/use-settlement-payment-status";
import TransferList, { markSentInstruction } from "@/components/Settlement/TransferList";
import ConfirmButton from "./ConfirmButton";
import RoomAmountInput from "./RoomAmountInput";

interface EarlyCashOutsProps {
  snapshot: GameSnapshot;
  currentPlayerId: string;
  isHost: boolean;
  onApprove?: (request: EarlyCashOut, review: ReturnType<typeof getEarlyCashOutReview>) => Promise<void>;
  onCancel?: (earlyCashOutId: string) => Promise<void>;
  onCorrect?: (request: EarlyCashOut, amount: number) => Promise<boolean>;
  paymentStatus?: SettlementPaymentStatusState;
  sectionHeadingId?: string;
  paymentReviewSecondary?: boolean;
  inLedger?: boolean;
}

type Review = ReturnType<typeof getEarlyCashOutReview>;

function PaymentDirection({ host, player, net }: { host: string; player: string; net: number }) {
  if (net === 0) return "No payment is due.";
  return (
    <>
      <bdi>{net > 0 ? host : player}</bdi> pays <bdi>{net > 0 ? player : host}</bdi>{" "}
      <span className="whitespace-nowrap tabular-nums">{formatCurrency(Math.abs(net))}.</span>
    </>
  );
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
  sectionHeadingId,
  paymentReviewSecondary,
  inLedger = false,
}: EarlyCashOutsProps) {
  const generatedHeadingId = useId();
  const headingId = sectionHeadingId ?? generatedHeadingId;
  const [busyId, setBusyId] = useState<string | null>(null);
  const inFlight = useRef(false);
  const [reviewedPayment, setReviewedPayment] = useState<{
    request: EarlyCashOut;
    review: Review;
    host: string;
    player: string;
  } | null>(null);
  const [correction, setCorrection] = useState<{ request: EarlyCashOut; amount: string } | null>(null);
  const visible = snapshot.earlyCashOuts.filter(
    (item) => item.status === "locked"
      || (item.status === "requested" && onApprove && onCancel && (isHost || item.player_id === currentPlayerId))
  ).sort((a, b) => Number(a.status === "locked") - Number(b.status === "locked"));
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
        <h2 id={headingId} tabIndex={-1} className={`rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 ${sectionHeadingId ? "app-display-title text-[1.375rem] leading-[1.15] tracking-[-0.025em]" : "text-sm font-semibold text-gray-950"}`}>Early cash-outs</h2>
        {visible.some((item) => item.status === "locked") ? (
          <p className="text-sm text-gray-500">Locked results settle with the host separately from the final settlement.</p>
        ) : null}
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
          const confirmedPayment = reviewedPayment?.request.id === earlyCashOut.id ? reviewedPayment : null;

          const buyInsDisplay = earlyCashOut.status === "requested"
            ? review.buyInAmount
            : earlyCashOut.verified_buy_in_amount;

          return (
            <Card key={earlyCashOut.id} role="article" aria-labelledby={`${headingId}-${earlyCashOut.id}`} padding="none" className={`wrap-anywhere p-[clamp(16px,4vw,24px)] ${earlyCashOut.status === "requested" ? "border-amber-200 bg-amber-50/40 shadow-none" : ""}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 id={`${headingId}-${earlyCashOut.id}`} className="min-w-0 text-base font-semibold text-gray-950"><bdi>{player.name}</bdi></h3>
                    {ownRequest ? <Badge variant="green">You</Badge> : null}
                    {earlyCashOut.status === "locked" ? <Badge variant="gray">Cashed out</Badge> : null}
                  </div>
                  <p className="mt-1 text-sm text-gray-600">
                    {buyInsDisplay != null ? (
                      <>
                        Buy-ins <strong className="whitespace-nowrap font-semibold tabular-nums text-gray-950">{formatCurrency(buyInsDisplay)}</strong>
                        <span aria-hidden="true"> · </span>
                      </>
                    ) : null}
                    Final chips <strong className="whitespace-nowrap font-semibold tabular-nums text-gray-950">{formatCurrency(earlyCashOut.cash_out_amount)}</strong>
                  </p>
                </div>
                {earlyCashOut.status === "locked" ? (
                  <p className="text-sm text-gray-600">
                    Locked result <strong className="whitespace-nowrap font-semibold tabular-nums text-gray-950">
                      {earlyCashOut.net_amount == null ? "Unavailable" : formatSignedNet(earlyCashOut.net_amount)}
                    </strong>
                  </p>
                ) : null}
              </div>

              {earlyCashOut.status === "requested" ? (
                <div className="mt-4 border-t border-amber-200 pt-4">
                  {isHost && reviewedHost && !review.pendingCount ? (
                    <p className="font-semibold text-gray-950">
                      <PaymentDirection host={reviewedHost.name} player={player.name} net={review.net} />
                    </p>
                  ) : null}
                  {!isHost ? (
                    <p id="early-cash-out-waiting" role="status" tabIndex={-1} className="rounded-sm text-sm leading-6 text-gray-800 focus-visible:outline-2 focus-visible:outline-offset-2">
                      Waiting for <bdi>{snapshot.game.host_name}</bdi> to confirm your early cash-out. Your seat stays active until then.
                    </p>
                  ) : null}
                  {isHost && (review.fundingAdjustment !== 0 || review.priorCarry !== 0) ? (
                    <div className="mt-1.5 space-y-0.5 text-xs text-gray-600">
                      {review.fundingAdjustment !== 0 && <p>Funding adjustment <span className="whitespace-nowrap tabular-nums">{formatSignedNet(review.fundingAdjustment)}</span></p>}
                      {review.priorCarry !== 0 && <p>Prior early payments <span className="whitespace-nowrap tabular-nums">{formatSignedNet(review.priorCarry)}</span></p>}
                    </div>
                  ) : null}
                  {review.pendingCount ? (
                    <p role="alert" className="mt-2 text-sm font-medium text-amber-900">
                      Resolve {review.pendingCount} pending {review.pendingCount === 1 ? "buy-in" : "buy-ins"} involving {player.name} first.
                    </p>
                  ) : null}
                  {isHost && onApprove && reviewedHost && !review.pendingCount ? (
                    <div className="mt-2">
                      <ConfirmButton
                        variant={paymentReviewSecondary ? "secondary" : "primary"}
                        confirmVariant="primary"
                        confirmationTitle="Lock this early cash-out?"
                        confirmationDescription={confirmedPayment ? (
                          <div className="space-y-2">
                            <p className="text-gray-700">This finalizes the result and marks <bdi>{confirmedPayment.player}</bdi> as cashed out.</p>
                            <p className="text-sm text-gray-600">
                              Buy-ins <strong className="whitespace-nowrap font-semibold tabular-nums text-gray-950">{formatCurrency(confirmedPayment.review.buyInAmount)}</strong>
                              <span aria-hidden="true"> · </span>
                              Final chips <strong className="whitespace-nowrap font-semibold tabular-nums text-gray-950">{formatCurrency(confirmedPayment.request.cash_out_amount)}</strong>
                            </p>
                            {confirmedPayment.review.fundingAdjustment !== 0 ? (
                              <p className="text-xs text-gray-600">
                                Funding adjustment <span className="whitespace-nowrap tabular-nums">{formatSignedNet(confirmedPayment.review.fundingAdjustment)}</span>
                              </p>
                            ) : null}
                            {confirmedPayment.review.priorCarry !== 0 ? (
                              <p className="text-xs text-gray-600">
                                Prior early payments <span className="whitespace-nowrap tabular-nums">{formatSignedNet(confirmedPayment.review.priorCarry)}</span>
                              </p>
                            ) : null}
                            <p className="text-base font-semibold text-gray-950">
                              <PaymentDirection host={confirmedPayment.host} player={confirmedPayment.player} net={confirmedPayment.review.net} />
                            </p>
                          </div>
                        ) : null}
                        confirmLabel="Confirm & lock"
                        cancelLabel="Keep reviewing"
                        loading={busyId === earlyCashOut.id}
                        disabled={busyId !== null || Boolean(editing)}
                        onOpen={() => setReviewedPayment({ request: earlyCashOut, review, host: reviewedHost.name, player: player.name })}
                        onConfirm={() => {
                          if (confirmedPayment) void run(earlyCashOut.id, () => onApprove(confirmedPayment.request, confirmedPayment.review));
                        }}
                        className="h-auto min-h-11 max-w-full py-2"
                      >
                        Review payment
                      </ConfirmButton>
                    </div>
                  ) : null}
                  <details className="mt-2">
                    <summary className="app-touch-row w-fit cursor-pointer rounded-sm text-sm font-medium text-gray-700 focus-visible:outline-2 focus-visible:outline-offset-2">
                      {isHost ? "Correction options" : "Change or cancel request"}
                    </summary>
                    <div className="flex flex-wrap items-start gap-2">
                      {onCorrect && !editing ? (
                        <Button variant="secondary" size="sm" disabled={busyId !== null}
                          className="h-auto min-h-11 max-w-full py-2"
                          onClick={() => setCorrection({ request: earlyCashOut, amount: String(earlyCashOut.cash_out_amount) })}>
                          Correct amount
                        </Button>
                      ) : null}
                      {(isHost || ownRequest) && onCancel ? (
                        <ConfirmButton
                          variant="ghost"
                          size="sm"
                          confirmVariant="danger"
                          loading={busyId === earlyCashOut.id}
                          disabled={busyId !== null || Boolean(editing)}
                          confirmationTitle={isHost ? `Return ${player.name}’s request?` : "Cancel your early cash-out?"}
                          confirmationDescription="The player stays active and can submit a new amount. No payment will be created."
                          confirmLabel={isHost ? "Return request" : "Cancel request"}
                          cancelLabel="Keep request"
                          onConfirm={() => void run(earlyCashOut.id, () => onCancel(earlyCashOut.id))}
                          className="h-auto min-h-11 max-w-full py-2"
                        >
                          {isHost ? "Return for correction" : "Cancel request"}
                        </ConfirmButton>
                      ) : null}
                    </div>
                    {editing && onCorrect ? (
                      <form className="mt-3 space-y-2" onSubmit={(event) => {
                        event.preventDefault();
                        if (amountError) return;
                        void run(earlyCashOut.id, async () => {
                          if (await onCorrect(editing.request, Number(editing.amount))) setCorrection(null);
                        });
                      }}>
                        <RoomAmountInput label="Corrected final chips" type="text" inputMode="decimal" value={editing.amount}
                          error={editing.amount ? amountError ?? undefined : undefined} disabled={busyId !== null}
                          onChange={(event) => setCorrection({ ...editing, amount: event.target.value })} />
                        <div className="flex flex-wrap gap-2">
                          <Button type="submit" variant="secondary" loading={busyId === earlyCashOut.id}
                            disabled={busyId !== null || Boolean(amountError) || editing.request.updated_at !== earlyCashOut.updated_at}>
                            Save request
                          </Button>
                          <Button variant="ghost" disabled={busyId !== null} onClick={() => setCorrection(null)}>Cancel edit</Button>
                        </div>
                        {editing.request.updated_at !== earlyCashOut.updated_at ? (
                          <p role="status" className="w-full text-sm text-gray-600">The request changed. Cancel this edit and review the new amount.</p>
                        ) : null}
                      </form>
                    ) : null}
                  </details>
                </div>
              ) : (
                <div className="mt-4 border-t border-(--ante-border) pt-4">
                  <p className="mb-3 text-sm leading-6 text-gray-600">
                    Confirmed by {bank?.name ?? "the host"}. This result is excluded from the remaining payment calculation.
                  </p>
                  {transfer ? (
                    <>
                    {!inLedger && activePaymentStatus.canMutate && (isHost || transfer.fromPlayerId === currentPlayerId || transfer.toPlayerId === currentPlayerId) ? (
                      <p className="mb-2 text-sm text-gray-600">{markSentInstruction}</p>
                    ) : null}
                    <TransferList
                      transfers={[transfer]}
                      gameId={snapshot.game.id}
                      mode="early_exit"
                      currentPlayerId={currentPlayerId}
                      isHost={isHost}
                      actionsEnabled
                      inLedger={inLedger}
                      earlyCashOut={earlyCashOut}
                      paymentStatus={activePaymentStatus}
                    />
                    </>
                  ) : (
                    <p className="rounded-lg bg-gray-50 px-4 py-3 text-sm font-medium text-gray-700">
                      {earlyCashOut.net_amount === 0
                        ? "No payment needed — this player is even."
                        : "Locked early cash-out payment details are unavailable."}
                    </p>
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
