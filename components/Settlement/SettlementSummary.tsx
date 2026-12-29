"use client";

import { useRef, useState } from "react";
import {
  ChevronRight,
  Copy,
  Share2,
} from "lucide-react";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import { useToast } from "@/components/ui/Toast";
import { copyText } from "@/lib/clipboard";
import { deriveRecapData } from "@/lib/recap";
import { privateRecapShare } from "@/lib/recap-session";
import RoomSectionBoundary from "@/components/GameRoom/RoomSectionBoundary";
import { buildSummaryText } from "@/lib/summary";
import type { DiscrepancyAllocation, PlayerNet, Transfer } from "@/lib/settlement";
import type { Game, GameSnapshot } from "@/lib/types";
import GameRecapDialog from "./GameRecapDialog";
import RecapStoryCard from "./RecapStoryCard";

export interface SettlementSummaryProps {
  snapshot: GameSnapshot;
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
  finalized?: boolean;
  presentation?: "card" | "record";
  discrepancyAllocation?: DiscrepancyAllocation | null;
  discrepancyAmount?: number;
  beforeDiscrepancyNets?: PlayerNet[];
  /** The signed-in player's personal recap. Fallback is the top result. */
  featuredPlayerId?: string;
}

/** Finished-game recap card and the quieter, auditable settlement record. */
function SettlementSummaryContents({
  snapshot,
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
  finalized = false,
  presentation = "card",
  discrepancyAllocation,
  discrepancyAmount,
  beforeDiscrepancyNets,
  featuredPlayerId,
}: SettlementSummaryProps) {
  const { toast } = useToast();
  const [showGameRecap, setShowGameRecap] = useState(false);
  const recapTriggerRef = useRef<HTMLButtonElement>(null);

  const summaryText = buildSummaryText({
    game,
    transfers,
    earlyCashOutTransfers,
    earlyPaymentStatuses,
    finalPaymentStatuses,
    earlyPaymentDetailsNotice,
    nets,
    mode,
    bankName,
    totalBoughtIn,
    discrepancyAllocation,
    discrepancyAmount,
    beforeDiscrepancyNets,
  });
  const recapTransfers = [...earlyCashOutTransfers, ...transfers];
  const recapData = deriveRecapData(snapshot, nets, recapTransfers);
  const featuredPlayer = recapData.players.find((player) => player.id === featuredPlayerId)
    ?? recapData.players[0]
    ?? null;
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

  if (finalized && presentation === "card") {
    return (
      <>
        <section aria-label="Game recap">
          <button
            ref={recapTriggerRef}
            type="button"
            onClick={() => setShowGameRecap(true)}
            aria-label="Customize and share your game card"
            className="group flex w-full flex-col items-center gap-4 rounded-xl border border-(--ante-border) bg-(--ante-surface) p-4 text-center transition hover:border-gray-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-950 focus-visible:ring-offset-2 sm:flex-row sm:items-center sm:gap-6 sm:p-5 sm:text-left"
          >
            <span
              aria-hidden
              className="block w-[min(100%,176px)] shrink-0 overflow-hidden rounded-[12px] border border-(--ante-border) shadow-sm sm:w-[164px]"
            >
              <RecapStoryCard
                data={recapData}
                privacy={privateRecapShare}
                mode="summary"
                featuredPlayerId={featuredPlayer?.id}
                sharePreview
                decorative
              />
            </span>
            <span className="flex min-w-0 flex-1 flex-col items-center gap-1.5 sm:items-start">
              <span className="app-display-title text-[1.25rem] leading-tight tracking-[-0.025em]">
                Game card
              </span>
              <span className="max-w-sm text-sm leading-5 text-gray-600">
                A privacy-safe summary of tonight&apos;s table. Names are never included; amounts stay off until you turn them on.
              </span>
              <span className="mt-1 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-gray-950 underline decoration-(--ante-border) underline-offset-4 group-hover:decoration-gray-950">
                Customize &amp; share
                <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-gray-600 transition-transform group-hover:translate-x-0.5" />
              </span>
            </span>
          </button>
        </section>
        {showGameRecap ? <GameRecapDialog snapshot={snapshot} nets={nets} transfers={recapTransfers} featuredPlayerId={featuredPlayer?.id} triggerRef={recapTriggerRef} onClose={() => setShowGameRecap(false)} /> : null}
      </>
    );
  }

  if (finalized) {
    return (
      <section aria-labelledby="payment-record-heading">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-x-[8px]">
          <h2 id="payment-record-heading" className="text-sm font-semibold text-gray-950">Payment record</h2>
          <div className="flex flex-wrap gap-[4px]">
            <Button variant="ghost" size="md" onClick={handleCopy} aria-label="Copy payment record" className="h-[44px] w-[44px] px-0!">
              <Copy aria-hidden size={18} />
            </Button>
            <Button variant="ghost" size="md" onClick={handleShare} aria-label="Share payment record" className="h-[44px] w-[44px] px-0!">
              <Share2 aria-hidden size={18} />
            </Button>
          </div>
        </div>
        <details className="group rounded-lg border border-gray-200 bg-gray-50/70">
          <summary className="app-touch-row flex min-h-11 cursor-pointer list-none items-center gap-[8px] rounded-lg px-[12px] py-2 text-sm font-medium text-gray-900 wrap-break-word focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gray-950">
            <ChevronRight aria-hidden className="h-4 w-4 shrink-0 transition-transform group-open:rotate-90" />
            View payment record
          </summary>
          <pre className="mx-3 mb-3 whitespace-pre-wrap border-t border-gray-200 pt-3 font-mono text-sm leading-6 text-gray-700 [overflow-wrap:anywhere]">{summaryText}</pre>
        </details>
      </section>
    );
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

/** The optional recap cannot take the authoritative payment screen down. */
export default function SettlementSummary(props: SettlementSummaryProps) {
  if (props.finalized && (props.presentation ?? "card") === "card") {
    return <RoomSectionBoundary key={props.game.id} gameId={props.game.id} name="Game card"><SettlementSummaryContents {...props} /></RoomSectionBoundary>;
  }
  return <SettlementSummaryContents {...props} />;
}
