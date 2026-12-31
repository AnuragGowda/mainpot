import { formatCurrency, formatSignedNet } from "./format";
import { discrepancyAllocationLabel, getPlayerNetChanges } from "./settlement";
import type { DiscrepancyAllocation, PlayerNet, Transfer } from "./settlement";
import type { Game } from "./types";

export interface SummaryInput {
  game: Game;
  transfers: Transfer[];
  earlyCashOutTransfers?: Transfer[];
  earlyPaymentStatuses?: string[];
  finalPaymentStatuses?: string[];
  earlyPaymentDetailsNotice?: string;
  nets: PlayerNet[];
  mode: "min" | "bank";
  bankName?: string;
  totalBoughtIn: number;
  discrepancyAllocation?: DiscrepancyAllocation | null;
  discrepancyAmount?: number;
  beforeDiscrepancyNets?: PlayerNet[];
}

/**
 * Builds the plain-text settlement summary shown in the settlement screen
 * and shared via the Web Share API / clipboard.
 */
export function buildSummaryText({
  game,
  transfers,
  earlyCashOutTransfers = [],
  earlyPaymentStatuses,
  finalPaymentStatuses,
  earlyPaymentDetailsNotice,
  nets,
  mode,
  bankName,
  totalBoughtIn,
  discrepancyAllocation,
  discrepancyAmount = 0,
  beforeDiscrepancyNets,
}: SummaryInput): string {
  const lines: string[] = [
    `Mainpot — ${game.name}`,
    `Room code: ${game.code}`,
    `Buy-in: ${formatCurrency(game.buy_in_amount)}`,
    `Total buy-ins: ${formatCurrency(totalBoughtIn)}`,
    "",
  ];

  const settlementLabel =
    mode === "min" ? "direct payments" : `through ${bankName ?? "one player"}`;
  const paymentLine = (transfer: Transfer, status?: string) =>
    `${transfer.from} pays ${transfer.to} ${formatCurrency(transfer.amount)}${status ? ` · ${status}` : ""}`;

  if (earlyCashOutTransfers.length || earlyPaymentDetailsNotice) {
    lines.push("Early cash-out payments:");
    earlyCashOutTransfers.forEach((transfer, index) =>
      lines.push(paymentLine(transfer, earlyPaymentStatuses?.[index]))
    );
    if (earlyPaymentDetailsNotice) lines.push(earlyPaymentDetailsNotice);
    lines.push("");
  }
  lines.push(`${finalPaymentStatuses ? "Final cash-out payments" : "Suggested payments"} (${settlementLabel}):`);
  if (transfers.length === 0) {
    lines.push(finalPaymentStatuses
      ? "No new transfers from final cash-outs."
      : earlyCashOutTransfers.length ? "No further transfers needed." : "No transfers needed.");
  } else {
    transfers.forEach((transfer, index) => lines.push(paymentLine(transfer, finalPaymentStatuses?.[index])));
  }

  lines.push("");
  if (discrepancyAllocation && discrepancyAmount > 0.004) {
    lines.push(`Discrepancy: ${formatCurrency(discrepancyAmount)}`);
    lines.push(`Allocation: ${discrepancyAllocationLabel(discrepancyAllocation.basis ?? discrepancyAllocation.method)}`);
    if (beforeDiscrepancyNets) {
      const affectedPlayers = getPlayerNetChanges(beforeDiscrepancyNets, nets)
        .filter((player) => Math.abs(player.adjustment) >= 0.005);
      if (affectedPlayers.length > 0) {
        lines.push("Result changes:");
        for (const player of affectedPlayers) {
          lines.push(
            `${player.name}: ${formatSignedNet(player.before)} ${formatSignedNet(player.adjustment)} discrepancy → ${formatSignedNet(player.final)}`
          );
        }
      }
    }
    lines.push("");
  }
  lines.push("Final results:");
  for (const net of nets) {
    lines.push(`${net.name}: ${formatSignedNet(net.net)}`);
  }

  return lines.join("\n");
}
