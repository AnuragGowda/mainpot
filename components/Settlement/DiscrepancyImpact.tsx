import { formatSignedMoney, formatSignedNet } from "@/lib/format";
import { getPlayerNetChanges } from "@/lib/settlement";
import type { PlayerNet } from "@/lib/settlement";

export interface DiscrepancyImpactProps {
  beforeNets: PlayerNet[];
  finalNets: PlayerNet[];
}

/** Compact host-facing audit of the result changes caused by a discrepancy. */
export default function DiscrepancyImpact({
  beforeNets,
  finalNets,
}: DiscrepancyImpactProps) {
  const affectedPlayers = getPlayerNetChanges(beforeNets, finalNets)
    .filter((player) => Math.abs(player.adjustment) >= 0.005);

  if (affectedPlayers.length === 0) return null;

  return (
    <div role="group" aria-label="What changes" className="mt-5">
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
              <span aria-hidden className="whitespace-nowrap font-semibold tabular-nums text-gray-950">{formatSignedMoney(player.adjustment)}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
