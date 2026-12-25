"use client";

import Card from "@/components/ui/Card";
import { formatCurrency, formatSignedNet, round2 } from "@/lib/format";
import { getPlayerPaymentTransfers } from "@/lib/settlement";
import type { SettlementPaymentTransfer } from "@/lib/settlement";
import { settlementPaymentKey } from "@/lib/payments";
import type { SettlementPaymentStatusState } from "@/lib/use-settlement-payment-status";
import PaymentStatusNotice from "./PaymentStatusNotice";
import TransferList, { lockedPaymentTrackingInstruction } from "./TransferList";

export interface PlayerSettlementSummaryProps {
  payments: SettlementPaymentTransfer[];
  gameId: string;
  currentPlayerId: string;
  beforeDiscrepancyNet?: number;
  finalNet?: number;
  paymentStatus: SettlementPaymentStatusState;
  hasMissingPaymentDetails?: boolean;
}

function totalAmount(payments: SettlementPaymentTransfer[]): number {
  return payments.reduce((sum, { transfer }) => sum + transfer.amount, 0);
}

function paymentLabel(payment: SettlementPaymentTransfer): string {
  return payment.mode === "early_exit" ? "Early cash-out" : "Final settlement";
}

function PaymentGroups({ payments, gameId, currentPlayerId, paymentStatus }: {
  payments: SettlementPaymentTransfer[];
  gameId: string;
  currentPlayerId: string;
  paymentStatus: SettlementPaymentStatusState;
}) {
  const grouped = [
    ...payments
      .filter((payment) => payment.mode === "early_exit")
      .map((payment, index) => ({
        key: `early-exit-${payment.earlyCashOut?.id ?? index}`,
        mode: "early_exit" as const,
        payments: [payment],
      })),
    ...(["min", "bank"] as const)
      .map((mode) => ({
        key: mode,
        mode,
        payments: payments.filter((payment) => payment.mode === mode),
      }))
      .filter(({ payments: items }) => items.length > 0),
  ];
  const showLabels = grouped.length > 1 || grouped[0]?.mode === "early_exit";

  return grouped.map(({ key, mode, payments: items }) => (
    <div key={key} className="mt-3 first:mt-0">
      {showLabels ? (
        <p className="mb-2 text-sm font-semibold text-gray-700">
          {paymentLabel(items[0])}
        </p>
      ) : null}
      <TransferList
        transfers={items.map(({ transfer }) => transfer)}
        gameId={gameId}
        mode={mode}
        currentPlayerId={currentPlayerId}
        actionsEnabled
        personalSettlement
        earlyCashOut={items[0].earlyCashOut}
        paymentStatus={paymentStatus}
      />
    </div>
  ));
}

/** Player-first instructions across both final settlement and early exits. */
export default function PlayerSettlementSummary({
  payments,
  gameId,
  currentPlayerId,
  beforeDiscrepancyNet,
  finalNet,
  paymentStatus,
  hasMissingPaymentDetails = false,
}: PlayerSettlementSummaryProps) {
  const { outgoing, incoming } = getPlayerPaymentTransfers(payments, currentPlayerId);
  const outstandingOutgoing = outgoing.filter(({ mode, transfer }) => !paymentStatus.settledKeys.has(settlementPaymentKey(mode, transfer)));
  const outstandingIncoming = incoming.filter(({ mode, transfer }) => !paymentStatus.settledKeys.has(settlementPaymentKey(mode, transfer)));
  const outgoingTotal = totalAmount(outstandingOutgoing);
  const incomingTotal = totalAmount(outstandingIncoming);
  const hasPayments = outgoing.length + incoming.length > 0;
  const allMarkedSent = hasPayments && outstandingOutgoing.length + outstandingIncoming.length === 0;
  const resultBeforeDiscrepancy = beforeDiscrepancyNet ?? finalNet ?? 0;
  const discrepancyAdjustment = round2((finalNet ?? resultBeforeDiscrepancy) - resultBeforeDiscrepancy);
  const hasFreshPaymentStatus = paymentStatus.phase === "known";
  const netMatchesOutstanding = (outgoing.length === 0 || incoming.length === 0)
    && finalNet === round2(incomingTotal - outgoingTotal);

  let progress: string | undefined;
  if (hasMissingPaymentDetails) {
    progress = "Some early cash-out payment details are unavailable.";
  } else if (allMarkedSent) {
    progress = outgoing.length ? "All your payments are marked sent." : "All payments to you are marked sent.";
  } else if (!hasPayments) {
    progress = "No payment needed.";
  } else if (outgoingTotal > 0 && incomingTotal > 0) {
    progress = `Send ${formatCurrency(outgoingTotal)} · collect ${formatCurrency(incomingTotal)}.`;
  } else if (!netMatchesOutstanding) {
    progress = outgoingTotal > 0
      ? `You owe ${formatCurrency(outgoingTotal)}.`
      : `${formatCurrency(incomingTotal)} coming to you.`;
  }

  return (
    <section aria-labelledby="your-settlement-heading">
      <Card padding="sm" className="border-gray-300 bg-gray-50/60">
        <h2 id="your-settlement-heading" className="text-lg font-semibold tracking-tight text-gray-950">
          Your payments
        </h2>
        <div className="mt-2 space-y-2">
          {typeof finalNet === "number" ? (
            <p className="text-base text-gray-700">
              Your net result: <span className="font-semibold tabular-nums text-gray-950">{formatSignedNet(finalNet)}</span>
            </p>
          ) : null}
          {Math.abs(discrepancyAdjustment) >= 0.005 ? (
            <p className="text-sm text-gray-600">
              <span className="font-semibold tabular-nums text-gray-950">{formatSignedNet(discrepancyAdjustment)}</span>
              {" discrepancy adjustment · was "}
              <span className="tabular-nums text-gray-700">{formatSignedNet(resultBeforeDiscrepancy)}</span>
            </p>
          ) : null}
          <p role="status" className="text-sm font-medium text-gray-700 empty:!m-0">
            {hasFreshPaymentStatus ? progress : undefined}
          </p>
          {!hasFreshPaymentStatus ? <PaymentStatusNotice status={paymentStatus} /> : null}
        </div>
        {hasPayments ? (
          <div className="mt-3">
            {paymentStatus.canMutate ? (
              <p className="mb-2 text-sm text-gray-700">{lockedPaymentTrackingInstruction}</p>
            ) : null}
            {outgoing.length ? <PaymentGroups payments={outgoing} gameId={gameId} currentPlayerId={currentPlayerId} paymentStatus={paymentStatus} /> : null}
            {incoming.length ? (
              <div className={outgoing.length ? "mt-3" : undefined}>
                <PaymentGroups payments={incoming} gameId={gameId} currentPlayerId={currentPlayerId} paymentStatus={paymentStatus} />
              </div>
            ) : null}
          </div>
        ) : null}
      </Card>
    </section>
  );
}
