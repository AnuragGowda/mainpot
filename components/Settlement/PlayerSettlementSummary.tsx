"use client";

import Card from "@/components/ui/Card";
import { formatCurrency, formatSignedNet, round2 } from "@/lib/format";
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
  hasTableOnlyTracking = false,
  quiet = false,
}: PlayerSettlementSummaryProps) {
  const { outgoing, incoming } = getPlayerPaymentTransfers(payments, currentPlayerId);
  const personalPayments = [...outgoing, ...incoming];
  const hasPayments = personalPayments.length > 0;
  const allMarkedSent = hasPayments && personalPayments.every(({ mode, transfer }) =>
    paymentStatus.settledKeys.has(settlementPaymentKey(mode, transfer))
  );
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
      ? `You owe ${formatCurrency(remainingOutgoing)} · You're owed ${formatCurrency(remainingIncoming)}`
      : hasOwe
        ? `You owe ${formatCurrency(remainingOutgoing)}`
        : hasOwed
          ? `You're owed ${formatCurrency(remainingIncoming)}`
          : "You're square";

  const hasFinalNet = typeof finalNet === "number" && Number.isFinite(finalNet);
  const headlineMatchesNet =
    statusKnown &&
    hasFinalNet &&
    !(hasOwe && hasOwed) &&
    Math.abs(round2(remainingIncoming - remainingOutgoing) - round2(finalNet)) < 0.005;
  const showNetResult = hasFinalNet && !headlineMatchesNet;

  let progress: string | undefined;
  if (hasMissingPaymentDetails) {
    progress = "Some early cash-out payment details are unavailable.";
  } else if (allMarkedSent) {
    progress = outgoing.length ? "All your payments are marked sent." : "All payments to you are marked sent.";
  } else if (!hasPayments) {
    progress = hasTableOnlyTracking ? "You have no payments." : "No payment needed.";
  }

  const trackingHelp = outgoing.length && incoming.length
    ? "Record payments after you send or receive them outside Mainpot."
    : outgoing.length
      ? "Mark sent after you pay outside Mainpot."
      : "Record payments after you receive them outside Mainpot.";

  const netResult = showNetResult && typeof finalNet === "number" ? (
    <>Your net result: <span className="font-semibold tabular-nums text-gray-950">{formatSignedNet(finalNet)}</span></>
  ) : null;
  const adjustment = Math.abs(discrepancyAdjustment) >= 0.005 ? (
    <p className="text-sm text-gray-600">
      <span className="font-semibold tabular-nums text-gray-950">{formatSignedNet(discrepancyAdjustment)}</span>
      {" discrepancy adjustment · was "}
      <span className="tabular-nums text-gray-700">{formatSignedNet(resultBeforeDiscrepancy)}</span>
    </p>
  ) : null;

  if (quiet && !hasPayments && hasFreshPaymentStatus && !hasMissingPaymentDetails) {
    return (
      <section aria-labelledby="your-settlement-heading" className="space-y-2">
        <h2 id="your-settlement-heading" className="sr-only">{heading}</h2>
        <p className="text-sm text-gray-700">{progress}{netResult ? <> {netResult}</> : null}</p>
        {adjustment}
      </section>
    );
  }

  return (
    <section aria-labelledby="your-settlement-heading">
      <Card padding="sm">
        <h2 id="your-settlement-heading" className="app-display-title text-[1.5rem] leading-[1.15] tracking-[-0.025em] tabular-nums">
          {heading}
        </h2>
        <div className="mt-2 space-y-2">
          {hasFreshPaymentStatus ? (
            <p role="status" className="text-sm font-medium text-gray-700 empty:!m-0">
              {progress}
            </p>
          ) : (
            <PaymentStatusNotice status={paymentStatus} />
          )}
        </div>
        {hasPayments ? (
          <div className="mt-3">
            {outgoing.length ? <PaymentGroups payments={outgoing} gameId={gameId} currentPlayerId={currentPlayerId} paymentStatus={paymentStatus} showLabels={showLabels} /> : null}
            {incoming.length ? (
              <div className={outgoing.length ? "mt-3" : undefined}>
                <PaymentGroups payments={incoming} gameId={gameId} currentPlayerId={currentPlayerId} paymentStatus={paymentStatus} showLabels={showLabels} />
              </div>
            ) : null}
            {paymentStatus.canMutate ? (
              <p className="mt-2 text-sm text-gray-700">{trackingHelp} Uncheck to undo.</p>
            ) : null}
          </div>
        ) : null}
        {netResult || adjustment ? (
          <div className="mt-3 space-y-2">
            {netResult ? <p className="text-sm text-gray-700">{netResult}</p> : null}
            {adjustment}
          </div>
        ) : null}
      </Card>
    </section>
  );
}
