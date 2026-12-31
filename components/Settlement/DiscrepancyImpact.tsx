import { formatCurrency, formatSignedNet } from "@/lib/format";
import { discrepancyAllocationLabel, getPlayerNetChanges } from "@/lib/settlement";
import type { DiscrepancyAllocation, PlayerNet } from "@/lib/settlement";

export interface DiscrepancyImpactProps {
  amount: number;
  allocation: DiscrepancyAllocation;
  beforeNets: PlayerNet[];
  finalNets: PlayerNet[];
}

/** Compact host-facing audit of the result changes caused by a discrepancy. */
export default function DiscrepancyImpact({
  amount,
  allocation,
  beforeNets,
  finalNets,
}: DiscrepancyImpactProps) {
  const affectedPlayers = getPlayerNetChanges(beforeNets, finalNets)
    .filter((player) => Math.abs(player.adjustment) >= 0.005);

  if (affectedPlayers.length === 0) return null;

  return (
    <div role="group" aria-label="Discrepancy impact" className="mt-5">
      <p className="mb-2 text-sm text-gray-600">
        Discrepancy: <span className="font-semibold text-gray-950">{formatCurrency(amount)}</span>, {discrepancyAllocationLabel(allocation.basis ?? allocation.method)}
      </p>
      <ul>
        {affectedPlayers.map((player) => {
          const before = formatSignedNet(player.before);
          const adjustment = formatSignedNet(player.adjustment);
          const final = formatSignedNet(player.final);
          return (
            <li
              key={player.playerId}
              aria-label={`${player.name}: ${before} before, ${adjustment} adjustment, ${final} final`}
              className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-(--ante-border) py-3"
            >
              <span className="font-medium text-gray-900">{player.name}</span>
              <span aria-hidden className="flex max-w-full flex-wrap items-baseline gap-x-3 tabular-nums text-gray-600">
                <span className="whitespace-nowrap">{before}</span>
                <span className="whitespace-nowrap font-semibold text-gray-950">{adjustment}</span>
                <span>=</span>
                <span className="whitespace-nowrap font-semibold text-gray-950">{final}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
