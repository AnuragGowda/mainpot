"use client";

import {
  Copy,
  Share2,
} from "lucide-react";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import { useToast } from "@/components/ui/Toast";
import { copyText } from "@/lib/clipboard";
import { buildSummaryText } from "@/lib/summary";
import type { DiscrepancyAllocation, PlayerNet, Transfer } from "@/lib/settlement";
import type { Game } from "@/lib/types";

export interface SettlementSummaryProps {
  game: Game;
  transfers: Transfer[];
  earlyCashOutTransfers?: Transfer[];
  earlyPaymentDetailsNotice?: string;
  earlyPaymentStatuses?: string[];
  finalPaymentStatuses?: string[];
  nets: PlayerNet[];
  mode: "min" | "bank";
  bankName?: string;
  totalBoughtIn: number;
  discrepancyAllocation?: DiscrepancyAllocation | null;
  discrepancyAmount?: number;
  beforeDiscrepancyNets?: PlayerNet[];
}

/** The proposed settlement in plain text, to copy or share before locking. */
export default function SettlementSummary({
  game,
  transfers,
  earlyCashOutTransfers = [],
  earlyPaymentDetailsNotice,
  earlyPaymentStatuses,
  finalPaymentStatuses,
  nets,
  mode,
  bankName,
  totalBoughtIn,
  discrepancyAllocation,
  discrepancyAmount,
  beforeDiscrepancyNets,
}: SettlementSummaryProps) {
  const { toast } = useToast();

  const summaryText = buildSummaryText({
    game,
    transfers,
    earlyCashOutTransfers,
    earlyPaymentDetailsNotice,
    earlyPaymentStatuses,
    finalPaymentStatuses,
    nets,
    mode,
    bankName,
    totalBoughtIn,
    discrepancyAllocation,
    discrepancyAmount,
    beforeDiscrepancyNets,
  });
  async function copyFallback() {
    try {
      await copyText(summaryText);
      toast("Copied!", "success");
    } catch {
      toast("Couldn't copy the summary.", "error");
    }
  }

  async function handleCopy() {
    await copyFallback();
  }

  async function handleShare() {
    const gameUrl = typeof window !== "undefined"
      ? `${window.location.origin}/game/${game.code}`
      : "";
    const shareText = gameUrl ? `${summaryText}\n\nView this game: ${gameUrl}` : summaryText;

    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({
          title: `${game.name} settlement · Mainpot`,
          text: summaryText,
          ...(gameUrl ? { url: gameUrl } : {}),
        });
      } catch (err) {
        // User cancelled the share sheet — nothing to do.
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        try {
          await copyText(shareText);
          toast("Settlement and game link copied", "success");
        } catch {
          toast("Couldn't share the settlement.", "error");
        }
      }
      return;
    }

    try {
      await copyText(shareText);
      toast("Settlement and game link copied", "success");
    } catch {
      toast("Couldn't share the settlement.", "error");
    }
  }

  return (
    <Card padding="none" className="p-3 sm:p-6">
      <h2 className="app-display-title break-words text-[1.375rem] leading-[1.15] tracking-[-0.025em]">Settlement summary</h2>
      <pre className="mt-3 whitespace-pre-wrap rounded-lg border border-gray-200 bg-gray-50/80 p-3 font-mono text-sm leading-6 text-gray-800 [overflow-wrap:anywhere]">{summaryText}</pre>
      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <Button variant="secondary" size="md" onClick={handleCopy} style={{ height: "auto" }} className="min-h-11 flex-wrap py-2 [overflow-wrap:anywhere] sm:flex-1">
          <Copy aria-hidden size={16} /> Copy results
        </Button>
        <Button size="md" onClick={handleShare} style={{ height: "auto" }} className="min-h-11 flex-wrap py-2 [overflow-wrap:anywhere] sm:flex-1">
          <Share2 aria-hidden size={16} /> Share settlement
        </Button>
      </div>
    </Card>
  );
}
