import Card from "@/components/ui/Card";
import { formatCurrency } from "@/lib/format";
import type { Transfer } from "@/lib/settlement";
import type { SettlementPaymentStatusState } from "@/lib/use-settlement-payment-status";
import PaymentStatusNotice from "./PaymentStatusNotice";

export const missingEarlyPaymentDetails = "Some locked early cash-out payment details are unavailable.";

export function paymentRecordStatus(
  status: SettlementPaymentStatusState,
  key: string,
): string {
  if (status.phase === "loading") return "Checking status";
  if (status.phase === "unavailable") return "Status unavailable";
  if (status.phase === "stale") return status.settledKeys.has(key)
    ? "Last recorded as sent"
    : "Last recorded as unpaid";
  return status.settledKeys.has(key) ? "Marked sent" : "Unpaid";
}

export default function SettlementReviewPayments({
  payments,
  status,
  hasMissingDetails,
}: {
  payments: { key: string; transfer: Transfer }[];
  status: SettlementPaymentStatusState;
  hasMissingDetails: boolean;
}) {
  if (!payments.length && !hasMissingDetails) return null;

  return (
    <section aria-labelledby="early-review-heading" className="space-y-2">
      <h3 id="early-review-heading" className="text-sm font-semibold text-gray-950">Locked early cash-outs</h3>
      {payments.length > 0 ? <PaymentStatusNotice status={status} /> : null}
      {hasMissingDetails ? <p className="text-sm text-amber-950">{missingEarlyPaymentDetails}</p> : null}
      {payments.length > 0 ? (
        <Card padding="none">
          <ul className="divide-y divide-gray-100">
            {payments.map(({ key, transfer }) => (
              <li key={key} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 px-4 py-3">
                <p className="min-w-0 flex-[1_1_10rem] font-medium text-gray-900">
                  {transfer.from} pays {transfer.to}
                </p>
                <div className="max-w-full">
                  <p className="font-semibold tabular-nums text-gray-900">{formatCurrency(transfer.amount)}</p>
                  <p className="text-sm text-gray-600">{paymentRecordStatus(status, key)}</p>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </section>
  );
}
