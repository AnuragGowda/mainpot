"use client";

import Card from "@/components/ui/Card";
import { formatSignedNet, round2 } from "@/lib/format";
import { getPlayerPaymentTransfers } from "@/lib/settlement";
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

  const netResult = typeof finalNet === "number" ? (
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
        <h2 id="your-settlement-heading" className="sr-only">Your payments</h2>
        <p className="text-sm text-gray-700">{progress}{netResult ? <> {netResult}</> : null}</p>
        {adjustment}
      </section>
    );
  }

  return (
    <section aria-labelledby="your-settlement-heading">
      <Card padding="sm" className="border-gray-300 bg-gray-50/60">
        <h2 id="your-settlement-heading" className="text-lg font-semibold tracking-tight text-gray-950">
          Your payments
        </h2>
        <div className="mt-2 space-y-2">
          <p role="status" className="text-sm font-medium text-gray-700 empty:!m-0">
            {hasFreshPaymentStatus ? progress : undefined}
          </p>
          {!hasFreshPaymentStatus ? <PaymentStatusNotice status={paymentStatus} /> : null}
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
        <div className="mt-3 space-y-2">
          {netResult ? <p className="text-sm text-gray-700">{netResult}</p> : null}
          {adjustment}
        </div>
      </Card>
    </section>
  );
}
