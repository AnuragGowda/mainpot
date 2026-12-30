import Card from "@/components/ui/Card";
import { formatCurrency } from "@/lib/format";
import { Check } from "lucide-react";
import styles from "./Settlement.module.css";

export interface ReconciliationBarProps {
  totalBoughtIn: number;
  totalCashedOut: number;
  difference: number;
  balanced: boolean;
  cashOutCount: number;
  playerCount: number;
  showProgress?: boolean;
}

/**
 * Shows the reconciliation totals (buy-ins vs cash-outs) and a status line
 * indicating whether the books balance.
 */
export default function ReconciliationBar({
  totalBoughtIn,
  totalCashedOut,
  difference,
  balanced,
  cashOutCount,
  playerCount,
  showProgress = true,
}: ReconciliationBarProps) {
  const complete = cashOutCount >= playerCount;

  return (
    <Card padding="none" className="overflow-hidden">
      <dl className={styles.reconciliation}>
        {[
          { label: "Bought in", amount: totalBoughtIn },
          { label: "Cash-outs", amount: totalCashedOut },
        ].map(({ label, amount }) => (
          <div key={label} className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-gray-100 px-[12px] py-3 sm:px-4">
            <dt className="text-sm font-medium text-gray-600">{label}</dt>
            <dd className="ml-auto max-w-full text-right font-semibold tabular-nums text-gray-950 [overflow-wrap:anywhere] max-[359px]:text-sm">
              {formatCurrency(amount)}
            </dd>
          </div>
        ))}
      </dl>

      {complete || showProgress ? <div className={`px-4 py-3.5 [overflow-wrap:anywhere] sm:px-5 ${!complete || balanced ? "bg-gray-50/80" : "bg-(--ante-surface)"}`}>
        {!complete ? (
          <div>
            <p className="text-sm font-medium text-gray-700">
              {cashOutCount} of {playerCount} cash-outs entered
            </p>
          </div>
        ) : balanced ? (
          <div>
            <p className="inline-flex items-center gap-1.5 text-sm font-medium text-[#245843]">
              <Check aria-hidden className="h-4 w-4 shrink-0" />
              Totals match
            </p>
          </div>
        ) : (
          <div>
            <p className="text-sm font-bold text-(--ante-accent)">
              {formatCurrency(Math.abs(difference))} {difference > 0 ? "short" : "over"} in cash-outs
            </p>
            <p className="mt-1.5 text-xs leading-5 text-gray-600">
              Recheck the entries, or agree how to split the difference.
            </p>
          </div>
        )}
      </div> : null}
    </Card>
  );
}
