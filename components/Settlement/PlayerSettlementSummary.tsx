"use client";

import { formatMoney, formatSignedNet, round2 } from "@/lib/format";
import { getPlayerPaymentTransfers, sumUnsettledPayments } from "@/lib/settlement";
import type { SettlementPaymentTransfer } from "@/lib/settlement";
import { settlementPaymentKey } from "@/lib/payments";
import type { SettlementPaymentStatusState } from "@/lib/use-settlement-payment-status";
import PaymentStatusNotice from "./PaymentStatusNotice";
import TransferList from "./TransferList";

export interface PlayerSettlementSummaryProps {
  payments: SettlementPaymentTransfer[];
  gameId: string;
  currentPlayerId: string;
  boughtIn: number;
  /** Final chips, once entered. */
  finishedWith?: number;
  beforeDiscrepancyNet?: number;
  finalNet?: number;
  paymentStatus: SettlementPaymentStatusState;
  hasMissingPaymentDetails?: boolean;
  hasTableOnlyTracking?: boolean;
  quiet?: boolean;
}

function paymentLabel(payment: SettlementPaymentTransfer): string {
  return payment.mode === "early_exit" ? "Early cash-out" : "Final settlement";
}

function PaymentGroups({ payments, gameId, currentPlayerId, paymentStatus, showLabels }: {
  payments: SettlementPaymentTransfer[];
  gameId: string;
  currentPlayerId: string;
  paymentStatus: SettlementPaymentStatusState;
  showLabels: boolean;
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
  return grouped.map(({ key, mode, payments: items }) => (
    <div key={key}>
      {showLabels ? (
        <p className="mb-1 text-sm font-semibold text-gray-600">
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
  boughtIn,
  finishedWith,
  beforeDiscrepancyNet,
  finalNet,
  paymentStatus,
  hasMissingPaymentDetails = false,
  hasTableOnlyTracking = false,
  quiet = false,
}: PlayerSettlementSummaryProps) {
  const { outgoing, incoming } = getPlayerPaymentTransfers(payments, currentPlayerId);
  const personalPayments = [...outgoing, ...incoming];
  const hasPayments = personalPayments.length > 0;
  const showLabels = personalPayments.some(({ mode }) => mode === "early_exit");
  const resultBeforeDiscrepancy = beforeDiscrepancyNet ?? finalNet ?? 0;
  const discrepancyAdjustment = round2((finalNet ?? resultBeforeDiscrepancy) - resultBeforeDiscrepancy);
  const hasFreshPaymentStatus = paymentStatus.phase === "known";
  const statusKnown = hasFreshPaymentStatus && !hasMissingPaymentDetails;
  const isSettled = ({ mode, transfer }: SettlementPaymentTransfer) =>
    paymentStatus.settledKeys.has(settlementPaymentKey(mode, transfer));
  const remainingOutgoing = statusKnown ? sumUnsettledPayments(outgoing, isSettled) : 0;
  const remainingIncoming = statusKnown ? sumUnsettledPayments(incoming, isSettled) : 0;
  const hasOwe = remainingOutgoing >= 0.005;
  const hasOwed = remainingIncoming >= 0.005;

  const heading = !statusKnown
    ? "Your payments"
    : hasOwe && hasOwed
      ? `You owe ${formatMoney(remainingOutgoing)} · You’re owed ${formatMoney(remainingIncoming)}`
      : hasOwe
        ? `You owe ${formatMoney(remainingOutgoing)}`
        : hasOwed
          ? `You’re owed ${formatMoney(remainingIncoming)}`
          : "You’re all settled";

  // Only say the result when the amounts above do not already give it.
  const shown = finishedWith !== undefined ? round2(finishedWith - boughtIn)
    : statusKnown ? round2(remainingIncoming - remainingOutgoing) : null;
  const showNetResult = typeof finalNet === "number" && Number.isFinite(finalNet)
    && ((hasOwe && hasOwed) || shown === null || Math.abs(shown - (finishedWith === undefined ? round2(finalNet) : resultBeforeDiscrepancy)) >= 0.005);
  const progress = hasMissingPaymentDetails
    ? "Some early cash-out payment details are unavailable."
    : !hasPayments && hasTableOnlyTracking ? "You have no payments." : null;

  const netResult = showNetResult && typeof finalNet === "number" ? (
    <p className="text-gray-600">Your net result: <span className="font-semibold tabular-nums text-gray-950">{formatSignedNet(finalNet)}</span></p>
  ) : null;
  const adjustment = Math.abs(discrepancyAdjustment) >= 0.005 ? (
    <p className="text-gray-600">
      <span className="font-semibold tabular-nums text-gray-950">{formatSignedNet(discrepancyAdjustment)}</span>
      {" discrepancy adjustment · was "}
      <span className="tabular-nums text-gray-700">{formatSignedNet(resultBeforeDiscrepancy)}</span>
    </p>
  ) : null;

  return (
    <section aria-labelledby="your-settlement-heading">
      <h2 id="your-settlement-heading" className={quiet && !hasPayments ? "sr-only" : "app-display-title text-[1.625rem] tabular-nums"}>
        {heading}
      </h2>
      <p className="mt-0.5 text-gray-600">
        You bought in for {formatMoney(boughtIn)}{finishedWith === undefined ? "." : ` and finished with ${formatMoney(finishedWith)}.`}
      </p>
      {netResult}
      {adjustment}
      {hasFreshPaymentStatus ? (
        <p role="status" className="mt-2 text-gray-600 empty:!m-0">{progress}</p>
      ) : (
        <div className="mt-3"><PaymentStatusNotice status={paymentStatus} /></div>
      )}
      {hasPayments ? (
        <div className="mt-4">
          {outgoing.length ? <PaymentGroups payments={outgoing} gameId={gameId} currentPlayerId={currentPlayerId} paymentStatus={paymentStatus} showLabels={showLabels} /> : null}
          {incoming.length ? <PaymentGroups payments={incoming} gameId={gameId} currentPlayerId={currentPlayerId} paymentStatus={paymentStatus} showLabels={showLabels} /> : null}
        </div>
      ) : null}
    </section>
  );
}
