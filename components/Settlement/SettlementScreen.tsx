"use client";

import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ChevronRight, X } from "lucide-react";
import Badge from "@/components/ui/Badge";
import type { BadgeVariant } from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Input from "@/components/ui/Input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/Select";
import { useToast } from "@/components/ui/Toast";
import ConfirmButton from "@/components/GameRoom/ConfirmButton";
import EarlyCashOuts from "@/components/GameRoom/EarlyCashOuts";
import { addCashOut, markEnded, saveDiscrepancyAllocation, submitGameFeedback, usingLocalStorage } from "@/lib/data";
import { formatCurrency, round2 } from "@/lib/format";
import { validateCurrencyAmount } from "@/lib/currency-input";
import { getPlayerCashOut, playerInvested, totalPot } from "@/lib/game";
import { usePlayerIdentity } from "@/lib/use-player-identity";
import { resolveCurrentPlayer } from "@/lib/player-identity";
import { navigateToFreshAppPage } from "@/lib/navigation";
import RoomSectionBoundary from "@/components/GameRoom/RoomSectionBoundary";
import { settlementPaymentKey } from "@/lib/payments";
import { canReadPaymentStatuses, useSettlementPaymentStatus } from "@/lib/use-settlement-payment-status";
import {
  applyFundingAdjustments,
  applyDiscrepancyAllocation,
  calculateBankSettlement,
  calculateMinTransfers,
  getEarlyCashOutTransfer,
  getFullNightNets,
  isPlayerInTransfer,
  rollForwardEarlyCashOuts,
} from "@/lib/settlement";
import type { DiscrepancyAllocationMethod } from "@/lib/settlement";
import type { SettlementPaymentTransfer } from "@/lib/settlement";
import type { GameSnapshot, GameStatus } from "@/lib/types";
import CashOutEntry from "./CashOutEntry";
import DiscrepancyImpact from "./DiscrepancyImpact";
import FundingNotes from "./FundingNotes";
import NetList from "./NetList";
import PaymentStatusNotice from "./PaymentStatusNotice";
import PlayerSettlementSummary from "./PlayerSettlementSummary";
import ReconciliationBar from "./ReconciliationBar";
import SettlementSummary from "./SettlementSummary";
import SettlementReviewPayments, { paymentRecordStatus, missingEarlyPaymentDetails } from "./SettlementReviewPayments";
import TransferList from "./TransferList";
import LockedEarlyCashOuts from "./LockedEarlyCashOuts";
import styles from "./Settlement.module.css";
import { trackProductOpsEvent } from "@/lib/product-ops";
import { clearActiveGame, getTabHint, setTabHint } from "@/lib/session";

type SettlementMode = "entry" | "allocation" | "results";
type ResultsTab = "min" | "bank";

function feedbackDismissalKey(gameId: string): string {
  return `ante_game_feedback_dismissed_${gameId}`;
}

export interface SettlementScreenProps {
  snapshot: GameSnapshot;
  onRefresh?: () => Promise<void>;
}

const statusMeta: Record<
  GameStatus,
  { label: string; variant: BadgeVariant }
> = {
  active: { label: "Active", variant: "green" },
  settling: { label: "Settling", variant: "gray" },
  ended: { label: "Ended", variant: "gray" },
};

function defaultBankId(players: GameSnapshot["players"]): string {
  const eligiblePlayers = players.filter((player) => !player.left_at);
  const host = eligiblePlayers.find((player) => player.is_host);
  return (host ?? eligiblePlayers[0])?.id ?? "";
}

function ExactAllocationAmount({ value }: { value: string }) {
  const groups = value.split(",");
  return (
    <span className={styles.exactAllocationAmount}>
      {groups.map((group, index) => (
        <Fragment key={index}>
          {group}{index < groups.length - 1 ? <>,<wbr /></> : null}
        </Fragment>
      ))}
    </span>
  );
}

function ExactAllocationField({ name, limit, value, onChange }: {
  name: string;
  limit: number;
  value: string;
  onChange: (value: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const mirrorRef = useRef<HTMLSpanElement>(null);
  const [overflows, setOverflows] = useState(false);

  useEffect(() => {
    const input = inputRef.current;
    const mirror = mirrorRef.current;
    if (!input || !mirror) return;
    const observer = new ResizeObserver(() => {
      const style = getComputedStyle(input);
      // Number inputs expose different client widths across engines.
      const contentWidth = input.getBoundingClientRect().width
        - parseFloat(style.paddingInlineStart) - parseFloat(style.paddingInlineEnd)
        - parseFloat(style.borderInlineStartWidth) - parseFloat(style.borderInlineEndWidth);
      setOverflows(mirror.getBoundingClientRect().width > contentWidth);
    });
    observer.observe(input);
    observer.observe(mirror);
    return () => observer.disconnect();
  }, []);

  return (
    <div className={`${styles.cashOutField} ${styles.exactAllocationField} min-w-0`}>
      <Input
        ref={inputRef}
        aria-label={`Exact discrepancy adjustment for ${name}`}
        className={styles.moneyInput}
        prefix="$"
        type="number"
        inputMode="decimal"
        min="0"
        max={limit}
        step="0.01"
        placeholder="0.00"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      <span aria-hidden="true" className="pointer-events-none invisible absolute inset-x-0 top-0 overflow-hidden">
        <span ref={mirrorRef} className="inline-block whitespace-pre tabular-nums">{value}</span>
      </span>
      {overflows && value ? (
        <p className="mt-1 text-xs text-gray-600">
          Entered <ExactAllocationAmount value={validateCurrencyAmount(value) ? `$${value}` : formatCurrency(Number(value))} />
        </p>
      ) : null}
    </div>
  );
}

/**
 * Settlement flow for non-active games: cash-out reconciliation (entry mode)
 * and transfer planning and payment tracking (results mode).
 * Self-contained — the current player is derived from the account and browser session.
 */
export default function SettlementScreen({ snapshot, onRefresh }: SettlementScreenProps) {
  const { toast, clearSuccess } = useToast();

  const { sessionId, userId, resolved: identityResolved } = usePlayerIdentity();
  const [mode, setMode] = useState<SettlementMode>(() =>
    snapshot.game.status === "ended" ? "results" : "entry"
  );
  const [tab, setTab] = useState<ResultsTab>("min");
  const [bankPlayerId, setBankPlayerId] = useState<string>(() =>
    defaultBankId(snapshot.players)
  );
  const [finalizing, setFinalizing] = useState(false);
  const [allocationMethod, setAllocationMethod] = useState<DiscrepancyAllocationMethod>(
    snapshot.game.discrepancy_allocation?.method ?? "proportional"
  );
  const [selectedPlayerIds, setSelectedPlayerIds] = useState<string[]>(
    snapshot.game.discrepancy_allocation?.player_ids ?? []
  );
  const [customAmounts, setCustomAmounts] = useState<Record<string, string>>(
    () => Object.fromEntries(
      (snapshot.game.discrepancy_allocation?.player_allocations ?? []).map(
        (item) => [item.player_id, String(item.amount)]
      )
    )
  );
  const [allocationSaving, setAllocationSaving] = useState(false);
  const [feedbackScore, setFeedbackScore] = useState<number | null>(null);
  const [confusing, setConfusing] = useState("");
  const [feedbackSent, setFeedbackSent] = useState(false);
  const [feedbackDismissed, setFeedbackDismissed] = useState(false);
  const [feedbackSaving, setFeedbackSaving] = useState(false);
  const [trackingFirstGame, setTrackingFirstGame] = useState<string | null>(null);
  const trackingLayoutChosenFor = useRef<string | null>(null);
  const paymentLedgerRef = useRef<HTMLDetailsElement>(null);
  const trackingRetryFocus = useRef<{ gameId: string; button: HTMLButtonElement; controller: AbortController } | null>(null);
  const stageHeadingRef = useRef<HTMLElement | null>(null);
  const setStageHeadingRef = (element: HTMLElement | null) => {
    stageHeadingRef.current = element;
  };
  const entryFooterRef = useRef<HTMLDivElement>(null);
  const previousStageRef = useRef<{ mode: SettlementMode; status: GameStatus } | null>(null);

  useEffect(() => {
    setFeedbackDismissed(getTabHint(feedbackDismissalKey(snapshot.game.id)) === "true");
  }, [snapshot.game.id]);

  useEffect(() => {
    if (snapshot.game.status === "ended") {
      setMode("results");
    }
  }, [snapshot.game.status]);

  useLayoutEffect(() => {
    const currentStage = { mode, status: snapshot.game.status };
    const previousStage = previousStageRef.current;
    previousStageRef.current = currentStage;
    if (previousStage?.mode === mode && previousStage.status === snapshot.game.status) {
      return;
    }
    clearSuccess();
    if (!previousStage) return;

    const heading = stageHeadingRef.current;
    if (!heading) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
  }, [mode, snapshot.game.status, clearSuccess]);

  useEffect(() => {
    const saved = snapshot.game.discrepancy_allocation;
    if (!saved) return;
    setAllocationMethod(saved.method);
    setSelectedPlayerIds(saved.player_ids);
    setCustomAmounts(Object.fromEntries(
      (saved.player_allocations ?? []).map((item) => [item.player_id, String(item.amount)])
    ));
  }, [snapshot.game.discrepancy_allocation]);

  // Keep the selected bank valid when the player list changes.
  useEffect(() => {
    setBankPlayerId((current) => {
      if (current && snapshot.players.some((player) => player.id === current && !player.left_at)) {
        return current;
      }
      return defaultBankId(snapshot.players);
    });
  }, [snapshot.players]);

  const players = snapshot.players;
  const totalBoughtIn = totalPot(snapshot);
  const totalCashedOut = snapshot.cashOuts.reduce(
    (sum, cashOut) => sum + cashOut.amount,
    0
  );
  const difference = round2(totalBoughtIn - totalCashedOut);
  const balanced = Math.abs(difference) < 0.005;
  const cashOutCount = new Set(snapshot.cashOuts.map((cashOut) => cashOut.player_id)).size;
  const allCashOutsEntered = cashOutCount >= players.length;

  const currentPlayer = resolveCurrentPlayer(players, sessionId, userId);
  const currentPlayerId = currentPlayer?.id ?? null;
  const isHost = currentPlayer?.is_host === true;
  const showEntryFooter = isHost && mode === "entry" && players.length > 0;

  useEffect(() => {
    const footer = entryFooterRef.current;
    const entry = footer?.parentElement;
    if (!showEntryFooter || !footer || !entry) return;
    const reserveScrollSpace = () => {
      entry.style.setProperty("--settlement-scroll-margin", `${footer.offsetHeight + 8}px`);
    };
    reserveScrollSpace();
    const observer = new ResizeObserver(reserveScrollSpace);
    observer.observe(footer);
    return () => observer.disconnect();
  }, [showEntryFooter]);

  const rawNets = applyFundingAdjustments(
    players.map((player) => ({
      playerId: player.id,
      name: player.name,
      net: round2(
        (getPlayerCashOut(snapshot, player.id)?.amount ?? 0) -
          playerInvested(snapshot, player.id)
      ),
    })),
    snapshot.buyIns
  );
  const nets = rollForwardEarlyCashOuts(rawNets, snapshot.earlyCashOuts);

  const allocationEligible = nets.filter((player) =>
    difference > 0 ? player.net < -0.005 : player.net > 0.005
  );
  const customPlayerAllocations = allocationEligible
    .map((player) => ({
      playerId: player.playerId,
      amount: validateCurrencyAmount(customAmounts[player.playerId] ?? "") ? 0 : Number(customAmounts[player.playerId]),
    }))
    .filter((item) => Number.isFinite(item.amount) && item.amount >= 0.005);
  const customAllocatedTotal = round2(
    customPlayerAllocations.reduce((sum, item) => sum + item.amount, 0)
  );
  const customHasInvalidAmount = allocationEligible.some((player) => {
    const raw = customAmounts[player.playerId] ?? "";
    if (raw.trim() === "") return false;
    return Boolean(validateCurrencyAmount(raw)) || Number(raw) > Math.abs(player.net) + 0.005;
  });
  const customAllocationValid = customPlayerAllocations.length > 0
    && !customHasInvalidAmount
    && Math.abs(customAllocatedTotal - Math.abs(difference)) < 0.005;
  const savedAllocation = snapshot.game.discrepancy_allocation;
  // Results always reconstruct the saved decision, including changes from
  // another host tab. Only the editing preview chooses the new algorithm.
  const allocation = !balanced
    ? mode !== "allocation" && savedAllocation ? {
        method: savedAllocation.method,
        roundingVersion: savedAllocation.rounding_version ?? 1,
        playerIds: savedAllocation.player_ids,
        playerAllocations: savedAllocation.player_allocations?.map((item) => ({
          playerId: item.player_id, amount: item.amount,
        })),
      } : {
        method: allocationMethod,
        roundingVersion: 2 as const,
        playerIds: allocationMethod === "proportional"
          ? allocationEligible.map((player) => player.playerId)
          : allocationMethod === "custom"
            ? customPlayerAllocations.map((item) => item.playerId)
            : selectedPlayerIds,
        playerAllocations: allocationMethod === "custom"
          ? customPlayerAllocations
          : undefined,
      }
    : null;
  const allocatedNets = allocation
    ? applyDiscrepancyAllocation(nets, difference, allocation)
    : nets;
  const fullNightNets = getFullNightNets(rawNets, nets, allocatedNets);
  const currentPlayerNetBeforeDiscrepancy = rawNets.find(
    (player) => player.playerId === currentPlayerId
  )?.net;
  const currentPlayerFinalNet = fullNightNets.find(
    (player) => player.playerId === currentPlayerId
  )?.net;
  const selectedCapacity = allocationEligible
    .filter((player) => selectedPlayerIds.includes(player.playerId))
    .reduce((sum, player) => sum + Math.abs(player.net), 0);
  const allocationValid = allocationMethod === "proportional"
    || (allocationMethod === "selected"
      ? selectedPlayerIds.length > 0 && selectedCapacity + 0.005 >= Math.abs(difference)
      : customAllocationValid);
  const minTransfers = calculateMinTransfers(allocatedNets);
  const eligibleBankPlayers = players.filter((player) => !player.left_at);
  // A pre-plan game predates this feature and therefore has the legacy
  // fewest-payments plan. Do not let a local tab choice rewrite an ended game.
  const finalizedMode: ResultsTab = snapshot.game.settlement_mode === "bank"
    && Boolean(snapshot.game.settlement_bank_player_id)
    ? "bank"
    : "min";
  const displayedTab: ResultsTab = snapshot.game.status === "ended" ? finalizedMode : tab;
  const selectedBankPlayerId = snapshot.game.status === "ended"
    ? snapshot.game.settlement_bank_player_id ?? ""
    : bankPlayerId;
  const bankPlayer =
    players.find((player) => player.id === selectedBankPlayerId) ?? null;
  const bankTransfers = selectedBankPlayerId
    ? calculateBankSettlement(allocatedNets, selectedBankPlayerId).map((transfer) => ({
        ...transfer,
        from: transfer.fromPlayerId === selectedBankPlayerId ? bankPlayer?.name ?? "Bank" : transfer.from,
        to: transfer.toPlayerId === selectedBankPlayerId ? bankPlayer?.name ?? "Bank" : transfer.to,
      }))
    : [];
  const activeTabTransfers = displayedTab === "min" ? minTransfers : bankTransfers;
  const lockedEarlyCashOuts = snapshot.earlyCashOuts.filter(
    (earlyCashOut) => earlyCashOut.status === "locked"
  );
  const earlyCashOutPayments = lockedEarlyCashOuts.flatMap((earlyCashOut) => {
    const transfer = getEarlyCashOutTransfer(earlyCashOut, snapshot.players);
    return transfer ? [{ earlyCashOut, transfer }] : [];
  });
  const earlyCashOutTransfers = earlyCashOutPayments.map(({ transfer }) => transfer);
  const identifiedEarlyCashOutIds = new Set(earlyCashOutPayments.map(({ earlyCashOut }) => earlyCashOut.id));
  const earlyCashOutsMissingDetails = lockedEarlyCashOuts.filter((earlyCashOut) =>
    !identifiedEarlyCashOutIds.has(earlyCashOut.id) && earlyCashOut.net_amount !== 0
  );
  const hasMissingEarlyDetails = earlyCashOutsMissingDetails.length > 0;
  const isEnded = snapshot.game.status === "ended";
  const reviewing = isHost && snapshot.game.status === "settling";
  const reviewingEarlyPayments = reviewing && mode === "results" && earlyCashOutPayments.length > 0;
  const personalPayments: SettlementPaymentTransfer[] = [
    ...earlyCashOutPayments.map(({ earlyCashOut, transfer }) => ({
      mode: "early_exit" as const,
      transfer,
      earlyCashOut,
    })),
    ...activeTabTransfers.map((transfer) => ({ mode: displayedTab, transfer })),
  ];
  const paymentStatus = useSettlementPaymentStatus(
    snapshot.game.id,
    isEnded || reviewingEarlyPayments,
  );
  const isTableOnlyHost = isHost && personalPayments.length > 0
    && !personalPayments.some(({ transfer }) => isPlayerInTransfer(transfer, currentPlayerId));
  const hasTableOnlyTracking = isTableOnlyHost && paymentStatus.canMutate;
  const canRestoreTrackingRetryFocus = isEnded && isTableOnlyHost && !hasMissingEarlyDetails;
  const settledPlanPaymentCount = activeTabTransfers.filter((transfer) =>
    paymentStatus.settledKeys.has(settlementPaymentKey(displayedTab, transfer))
  ).length;
  const settledEarlyCashOutPaymentCount = earlyCashOutPayments.filter(({ transfer }) =>
    paymentStatus.settledKeys.has(settlementPaymentKey("early_exit", transfer))
  ).length;
  const paymentCount = activeTabTransfers.length + earlyCashOutPayments.length;
  const settledPaymentCount = settledPlanPaymentCount + settledEarlyCashOutPaymentCount;
  const remainingPaymentCount = paymentCount - settledPaymentCount;
  const trackingLabel = remainingPaymentCount > 0
    ? `Track ${remainingPaymentCount} unmarked ${remainingPaymentCount === 1 ? "payment" : "payments"}`
    : "Tracking complete";
  const trackingFirst = trackingFirstGame === snapshot.game.id;
  const showTrackingPriority = trackingFirst && hasTableOnlyTracking && !hasMissingEarlyDetails;

  useLayoutEffect(() => {
    const ledger = paymentLedgerRef.current;
    if (!ledger || !isHost || paymentStatus.phase !== "known"
      || trackingLayoutChosenFor.current === snapshot.game.id) return;
    // Only a reliable read can choose the order. Ledger interaction during
    // loading or recovery takes precedence over prioritizing it.
    trackingLayoutChosenFor.current = snapshot.game.id;
    if (hasTableOnlyTracking && !hasMissingEarlyDetails && remainingPaymentCount > 0
      && window.location.hash !== "#payment-ledger" && !ledger.open) {
      setTrackingFirstGame(snapshot.game.id);
    }
  }, [hasMissingEarlyDetails, hasTableOnlyTracking, isHost, mode, paymentStatus.phase, remainingPaymentCount, snapshot.game.id]);

  function retryTrackingStatus() {
    trackingRetryFocus.current?.controller.abort();
    const focused = document.activeElement;
    if (paymentStatus.phase === "unavailable" && canReadPaymentStatuses()
      && focused instanceof HTMLButtonElement
      && focused.closest('[aria-labelledby="your-settlement-heading"]')) {
      const controller = new AbortController();
      const attempt = { gameId: snapshot.game.id, button: focused, controller };
      trackingRetryFocus.current = attempt;
      controller.signal.addEventListener("abort", () => {
        if (trackingRetryFocus.current === attempt) trackingRetryFocus.current = null;
      }, { once: true });
      const stopFollowingRetry = () => controller.abort();
      // The triggering click has already passed capture. Any subsequent
      // navigation or intentional scroll supersedes that Retry interaction.
      for (const event of ["pointerdown", "click", "keydown", "focusin", "wheel", "touchmove"]) {
        window.addEventListener(event, stopFollowingRetry, {
          capture: true,
          passive: true,
          signal: controller.signal,
        });
      }
    }
    paymentStatus.retry();
  }

  useEffect(() => () => {
    const retry = trackingRetryFocus.current;
    if (retry?.gameId === snapshot.game.id) retry.controller.abort();
  }, [snapshot.game.id]);

  useEffect(() => {
    const retry = trackingRetryFocus.current;
    if (!retry || retry.gameId !== snapshot.game.id) return;
    if (!canRestoreTrackingRetryFocus) {
      retry.controller.abort();
      return;
    }
    if (paymentStatus.phase === "loading") return;

    const frame = window.requestAnimationFrame(() => {
      if (retry.controller.signal.aborted) return;
      retry.controller.abort();
      // If Retry was removed, replace only the focus lost from that control.
      if (retry.button.isConnected || document.activeElement !== document.body || !document.hasFocus()) return;
      const target = paymentStatus.phase === "known"
        ? paymentLedgerRef.current?.querySelector<HTMLElement>(":scope > summary")
        : document.querySelector<HTMLElement>('[aria-labelledby="your-settlement-heading"] [role="alert"] button');
      target?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [canRestoreTrackingRetryFocus, paymentStatus.phase, snapshot.game.id]);

  const status = statusMeta[snapshot.game.status];
  const guestExpiry = !usingLocalStorage() && snapshot.game.host_is_anonymous && snapshot.game.expires_at
    ? new Date(snapshot.game.expires_at)
    : null;

  useEffect(() => {
    if (snapshot.game.status !== "ended" || window.location.hash !== "#payment-ledger") return;
    const ledger = document.getElementById("payment-ledger") as HTMLDetailsElement | null;
    if (ledger) ledger.open = true;
  }, [snapshot.game.status]);

  async function handleSaveCashOut(
    playerId: string,
    amount: number,
    operationKey: string,
  ) {
    try {
      return await addCashOut(snapshot.game.id, playerId, amount, operationKey);
    } catch (err) {
      toast(
        err instanceof Error ? err.message : "Failed to save cash-out.",
        "error"
      );
      return null;
    }
  }

  async function handleFinalize() {
    if (tab === "bank" && !eligibleBankPlayers.some((player) => player.id === bankPlayerId)) {
      toast("Choose an active player to act as the bank.", "error");
      return;
    }
    setFinalizing(true);
    try {
      await markEnded(snapshot.game.id, {
        mode: tab,
        bankPlayerId: tab === "bank" ? bankPlayerId : null,
      });
      toast("Game finalized", "success");
    } catch (err) {
      toast(
        err instanceof Error ? err.message : "Failed to finalize the game.",
        "error"
      );
    } finally {
      setFinalizing(false);
    }
  }

  async function handleAllocationContinue() {
    if (!allocationValid) return;
    setAllocationSaving(true);
    try {
      await saveDiscrepancyAllocation(snapshot.game.id, {
        method: allocationMethod,
        rounding_version: 2,
        player_ids: allocation?.playerIds ?? [],
        amount: Math.abs(difference),
        player_allocations: allocationMethod === "custom"
          ? customPlayerAllocations.map((item) => ({
              player_id: item.playerId,
              amount: item.amount,
            }))
          : undefined,
      });
      // Show authoritative amounts before moving from the editor to review.
      await onRefresh?.();
      setMode("results");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to save the discrepancy decision.", "error");
    } finally {
      setAllocationSaving(false);
    }
  }

  async function handleFeedbackSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (feedbackScore == null) return;
    setFeedbackSaving(true);
    try {
      await submitGameFeedback(snapshot.game.id, feedbackScore, confusing);
      setFeedbackSent(true);
      toast("Thanks — that helps us improve.", "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Couldn't save feedback.", "error");
    } finally {
      setFeedbackSaving(false);
    }
  }

  function dismissFeedback() {
    setTabHint(feedbackDismissalKey(snapshot.game.id), "true");
    setFeedbackDismissed(true);
  }

  function startAnotherTable() {
    if (isEnded) {
      if (isHost) trackProductOpsEvent("host.returned_to_create", {}, snapshot.game.id);
      clearActiveGame(snapshot.game.code);
    }
    navigateToFreshAppPage(`/create?name=${encodeURIComponent(snapshot.game.name)}&buyin=${snapshot.game.buy_in_amount}`);
  }

  const guestExpiryNotice = guestExpiry && Number.isFinite(guestExpiry.getTime()) ? (
    <p className="px-1 text-sm text-gray-600">
      Guest room access ends <time dateTime={guestExpiry.toISOString()}>{guestExpiry.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</time>.
      {isEnded ? isHost
        ? " Copy the payment record from the ledger before then."
        : " Save your game card before then." : null}
    </p>
  ) : null;

  const startAnotherTableAction = (
    <Button variant="ghost" className="h-auto min-h-11 py-2 underline-offset-4 hover:underline" onClick={startAnotherTable}>
      Start another table
    </Button>
  );

  const earlyCashOutLedger = lockedEarlyCashOuts.length > 0 ? (
    <RoomSectionBoundary key={`early-${snapshot.game.id}`} gameId={snapshot.game.id} name="Early cash-outs" onRetry={onRefresh}>
      <EarlyCashOuts
        snapshot={snapshot}
        currentPlayerId={currentPlayerId ?? ""}
        isHost={isHost}
        paymentStatus={reviewingEarlyPayments ? paymentStatus : undefined}
      />
    </RoomSectionBoundary>
  ) : null;

  const hostRecord = isHost ? (
    <>
      <FundingNotes snapshot={snapshot} />
      <section aria-labelledby="settlement-net-results">
        <h2 id="settlement-net-results" className="mb-2 text-sm font-semibold text-gray-950">Net results</h2>
        <NetList nets={fullNightNets} compact={isEnded} />
      </section>
      <SettlementSummary
        snapshot={snapshot}
        game={snapshot.game}
        transfers={activeTabTransfers}
        earlyCashOutTransfers={earlyCashOutTransfers}
        nets={fullNightNets}
        mode={displayedTab}
        bankName={bankPlayer?.name}
        totalBoughtIn={totalBoughtIn}
        finalized={isEnded}
        presentation="record"
        earlyPaymentStatuses={earlyCashOutTransfers.map((transfer) =>
          paymentRecordStatus(paymentStatus, settlementPaymentKey("early_exit", transfer))
        )}
        finalPaymentStatuses={activeTabTransfers.map((transfer) => isEnded
          ? paymentRecordStatus(paymentStatus, settlementPaymentKey(displayedTab, transfer))
          : "Proposed")}
        earlyPaymentDetailsNotice={hasMissingEarlyDetails ? missingEarlyPaymentDetails : undefined}
        discrepancyAllocation={allocation}
        discrepancyAmount={balanced ? 0 : Math.abs(difference)}
        beforeDiscrepancyNets={rawNets}
      />
    </>
  ) : null;

  const personalSummary = currentPlayerId && (!isHost || isEnded) ? (
    <PlayerSettlementSummary
      payments={personalPayments}
      gameId={snapshot.game.id}
      currentPlayerId={currentPlayerId}
      beforeDiscrepancyNet={currentPlayerNetBeforeDiscrepancy}
      finalNet={currentPlayerFinalNet}
      paymentStatus={canRestoreTrackingRetryFocus ? { ...paymentStatus, retry: retryTrackingStatus } : paymentStatus}
      hasTableOnlyTracking={hasTableOnlyTracking}
      quiet={trackingFirst && hasTableOnlyTracking && !hasMissingEarlyDetails}
      hasMissingPaymentDetails={earlyCashOutsMissingDetails.some((cashOut) =>
        cashOut.player_id === currentPlayerId || cashOut.bank_player_id === currentPlayerId
        || (isHost && cashOut.bank_player_id == null)
      )}
    />
  ) : null;

  return (
    <main id="main-content" tabIndex={-1} className={`mx-auto w-full max-w-3xl px-[16px] pt-5 [overflow-wrap:anywhere] focus:outline-none sm:px-6 md:pt-8 ${showEntryFooter ? "pb-8" : "pb-16"}`}>
      <header>
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className={`app-display-title min-w-0 break-words text-2xl min-[360px]:text-[clamp(1.875rem,4.5vw,2.5rem)] ${isEnded ? "max-[359px]:-mx-[8px]" : ""}`}>
                {snapshot.game.name}
              </h1>
              <Badge variant={status.variant}>{status.label}</Badge>
            </div>
            <p className="mt-1 text-sm text-gray-500">
              Hosted by {snapshot.game.host_name}
            </p>
          </div>
        </div>
      </header>

      {players.length === 0 ? (
        <Card padding="md" className="mt-6">
          <p className="text-sm text-gray-500">No players.</p>
        </Card>
      ) : mode === "entry" ? (
        <div className={`mt-6 space-y-6 ${showEntryFooter ? "pb-[var(--settlement-scroll-margin,6rem)]" : ""}`}>
          <h2 ref={setStageHeadingRef} tabIndex={-1} className="scroll-mt-6 sr-only">
            Enter cash-outs
          </h2>
          <ReconciliationBar
            totalBoughtIn={totalBoughtIn}
            totalCashedOut={totalCashedOut}
            difference={difference}
            balanced={balanced}
            cashOutCount={cashOutCount}
            playerCount={players.length}
            showProgress={!isHost}
          />

          <FundingNotes snapshot={snapshot} />

          <CashOutEntry
            snapshot={snapshot}
            currentPlayerId={currentPlayerId}
            isHost={isHost}
            onSaveCashOut={handleSaveCashOut}
          />

          {guestExpiryNotice}
          {startAnotherTableAction}
          {isHost ? (
            <div ref={entryFooterRef} data-focus-obstacle="bottom" className={`${styles.entryFooter} fixed inset-x-0 bottom-0 z-20 border-t border-(--ante-border) bg-(--ante-surface) pt-2 backdrop-blur`}>
              <div className="@container mx-auto flex w-full max-w-3xl flex-col gap-y-1.5 px-[16px] sm:flex-row sm:items-center sm:justify-between sm:gap-x-6 sm:px-6">
                <p role="status" className="min-w-0 text-sm text-gray-600">
                  {cashOutCount} of {players.length} <span className="sr-only @min-[14rem]:not-sr-only">cash-outs </span>entered
                </p>
                <Button
                  size="md"
                  className="h-auto min-h-[44px] w-full max-w-full px-[12px] py-1.5 sm:w-auto sm:flex-none sm:px-4 sm:whitespace-nowrap"
                  disabled={!allCashOutsEntered}
                  onClick={() => setMode(balanced ? "results" : "allocation")}
                >
                  {allCashOutsEntered && !balanced ? `Resolve ${formatCurrency(Math.abs(difference))} difference` : "Review settlement"}
                </Button>
              </div>
            </div>
          ) : allCashOutsEntered ? (
            balanced ? (
              <Card padding="md" className="border-gray-300 bg-gray-50/60 text-center">
                <p className="text-sm font-semibold text-gray-950">Cash-outs are in.</p>
                <p role="status" className="mt-1 text-sm leading-6 text-gray-600">
                  Waiting for {snapshot.game.host_name} to finalize the settlement. Payment instructions will appear once it&apos;s locked.
                </p>
              </Card>
            ) : (
              <p className="pt-1 text-center text-sm text-gray-500">
                {snapshot.game.host_name} needs to resolve the {formatCurrency(Math.abs(difference))} difference before locking the payments.
              </p>
            )
          ) : null}
        </div>
      ) : mode === "allocation" ? (
        <div className="mt-6 space-y-6">
          <Card padding="md" className="max-[359px]:p-[12px]">
            <h2 ref={setStageHeadingRef} tabIndex={-1} className="app-display-title scroll-mt-6 text-[1.375rem] leading-[1.15] tracking-[-0.025em] focus:outline-none">Resolve the {formatCurrency(Math.abs(difference))} difference</h2>
            <p className="mt-2 text-sm leading-6 text-gray-700">
              {difference < 0 ? "Cash-outs exceed buy-ins." : "Cash-outs are short of buy-ins."} Recheck the entries or agree with the table on an adjustment.
            </p>
            <Button variant="secondary" size="sm" className="mt-3 h-auto min-h-11 max-w-full py-2" onClick={() => setMode("entry")}>
              Back to cash-outs
            </Button>

            <fieldset className="mt-5 min-w-0 space-y-3">
              <legend className="text-sm font-semibold text-gray-900">How should the difference be split?</legend>
              <label className="flex cursor-pointer gap-3 rounded-lg border border-(--ante-border) bg-(--ante-surface) p-4 max-[359px]:gap-[8px] max-[359px]:p-[12px]">
                <input type="radio" name="allocation-method" checked={allocationMethod === "proportional"} onChange={() => setAllocationMethod("proportional")} className="mt-0.5 size-4 shrink-0 accent-gray-950 max-[359px]:size-[20px]" />
                <span className="min-w-0"><span className="block text-sm font-semibold text-gray-900">Adjust all {difference < 0 ? "winners" : "losing players"} proportionally</span><span className="mt-1 block text-sm text-gray-600">{difference < 0 ? "Larger wins are reduced more. Losing results stay unchanged." : "Larger losses receive more of the adjustment. Winning results stay unchanged."}</span></span>
              </label>
              <label className="flex cursor-pointer gap-3 rounded-lg border border-(--ante-border) bg-(--ante-surface) p-4 max-[359px]:gap-[8px] max-[359px]:p-[12px]">
                <input type="radio" name="allocation-method" checked={allocationMethod === "selected"} onChange={() => setAllocationMethod("selected")} className="mt-0.5 size-4 shrink-0 accent-gray-950 max-[359px]:size-[20px]" />
                <span className="min-w-0"><span className="block text-sm font-semibold text-gray-900">Choose affected players</span><span className="mt-1 block text-sm text-gray-600">Split it proportionally between the players you select.</span></span>
              </label>
              <label className="flex cursor-pointer gap-3 rounded-lg border border-(--ante-border) bg-(--ante-surface) p-4 max-[359px]:gap-[8px] max-[359px]:p-[12px]">
                <input type="radio" name="allocation-method" checked={allocationMethod === "custom"} onChange={() => setAllocationMethod("custom")} className="mt-0.5 size-4 shrink-0 accent-gray-950 max-[359px]:size-[20px]" />
                <span className="min-w-0"><span className="block text-sm font-semibold text-gray-900">Enter exact amounts</span><span className="mt-1 block text-sm text-gray-600">Set each eligible player&apos;s share.</span></span>
              </label>
            </fieldset>

            {allocationMethod === "selected" ? (
              <fieldset className="mt-4 space-y-2">
                <legend className="text-sm font-semibold text-gray-900">Players sharing the adjustment</legend>
                {allocationEligible.map((player) => {
                  const checked = selectedPlayerIds.includes(player.playerId);
                  return <label key={player.playerId} className="flex items-center justify-between rounded-lg border border-(--ante-border) bg-(--ante-surface) px-4 py-3 text-sm text-gray-800"><span>{player.name} <span className="text-gray-500">({formatCurrency(Math.abs(player.net))})</span></span><input type="checkbox" checked={checked} onChange={() => setSelectedPlayerIds((current) => checked ? current.filter((id) => id !== player.playerId) : [...current, player.playerId])} className="h-4 w-4 accent-gray-950" /></label>;
                })}
                {!allocationValid ? <p className="text-sm text-red-700">Select players with at least {formatCurrency(Math.abs(difference))} in eligible results.</p> : null}
              </fieldset>
            ) : null}

            {allocationMethod === "custom" ? (
              <fieldset className="mt-4 min-w-0 space-y-3">
                <legend className="text-sm font-semibold text-gray-900">Exact adjustment by player</legend>
                <p className="text-sm leading-6 text-gray-600">
                  Amounts must add up to <ExactAllocationAmount value={formatCurrency(Math.abs(difference))} />. No player can be adjusted past even.
                </p>
                <div className="space-y-3">
                  {allocationEligible.map((player) => (
                    <div key={player.playerId} className={`${styles.cashOutRow} ${styles.exactAllocationRow} gap-3 rounded-lg border border-(--ante-border) bg-(--ante-surface) px-[12px] py-3`}>
                      <div className="min-w-0 flex-1 basis-[10em]">
                        <p className="text-sm font-medium text-gray-900">{player.name}</p>
                        <p className="mt-0.5 text-xs text-gray-500">Up to <ExactAllocationAmount value={formatCurrency(Math.abs(player.net))} /></p>
                      </div>
                      <ExactAllocationField
                        name={player.name}
                        limit={Math.abs(player.net)}
                        value={customAmounts[player.playerId] ?? ""}
                        onChange={(value) => setCustomAmounts((current) => ({
                          ...current,
                          [player.playerId]: value,
                        }))}
                      />
                    </div>
                  ))}
                </div>
                <p className={allocationValid ? "text-sm text-emerald-700" : "text-sm text-red-700"}>
                  Assigned <ExactAllocationAmount value={formatCurrency(customAllocatedTotal)} />
                  {" of "}<ExactAllocationAmount value={formatCurrency(Math.abs(difference))} />
                  {customHasInvalidAmount ? ". Use at most two decimal places and stay within each player’s result." : "."}
                </p>
              </fieldset>
            ) : null}

            {allocation && allocationValid ? (
              <div className="mt-5 rounded-lg border border-gray-200 bg-gray-50 px-4 pb-3">
                <p className="pt-3 text-xs font-semibold uppercase tracking-widest text-gray-500">Result preview</p>
                <DiscrepancyImpact
                  amount={Math.abs(difference)}
                  allocation={allocation}
                  beforeNets={rawNets}
                  finalNets={fullNightNets}
                />
              </div>
            ) : null}

            <div className="mt-6 flex flex-col gap-2 sm:flex-row">
              <Button size="md" className="sm:order-2" onClick={handleAllocationContinue} disabled={!allocationValid} loading={allocationSaving}>Review adjusted settlement</Button>
            </div>
          </Card>
        </div>
      ) : (
        <div className="mt-6 space-y-6">
          {reviewing ? (
            <section aria-labelledby="proposed-payments-heading" className="space-y-4">
              <h2 id="proposed-payments-heading" ref={setStageHeadingRef} tabIndex={-1} className="app-display-title scroll-mt-6 text-[1.375rem] leading-[1.15] tracking-[-0.025em] focus:outline-none">
                Review who pays whom
              </h2>
              <SettlementReviewPayments
                payments={earlyCashOutTransfers.map((transfer) => ({
                  key: settlementPaymentKey("early_exit", transfer),
                  transfer,
                }))}
                status={paymentStatus}
                hasMissingDetails={hasMissingEarlyDetails}
              />
              <section aria-labelledby="final-review-heading" className="space-y-2">
                <h3 id="final-review-heading" className="text-sm font-semibold text-gray-950">Final cash-out payments</h3>
                {activeTabTransfers.length > 0 ? (
                  <>
                    <p className="text-sm text-gray-600">
                      {activeTabTransfers.length} proposed {activeTabTransfers.length === 1 ? "payment" : "payments"} · {displayedTab === "bank" ? `Through ${bankPlayer?.name ?? "one player"}` : "Direct payments"}
                    </p>
                    <TransferList
                      transfers={activeTabTransfers}
                      gameId={snapshot.game.id}
                      mode={displayedTab}
                      actionsEnabled={false}
                    />
                  </>
                ) : <p className="text-sm text-gray-600">No new transfers from final cash-outs.</p>}
              </section>
              {savedAllocation && allocation ? (
                <section aria-labelledby="agreed-adjustment-heading" className="rounded-xl border border-(--ante-border) bg-(--ante-surface) p-4">
                  <h3 id="agreed-adjustment-heading" className="text-sm font-semibold text-gray-950">Agreed adjustment</h3>
                  <DiscrepancyImpact
                    amount={Math.abs(difference)}
                    allocation={allocation}
                    beforeNets={rawNets}
                    finalNets={fullNightNets}
                  />
                </section>
              ) : null}
            </section>
          ) : (
            <p
              ref={setStageHeadingRef}
              tabIndex={-1}
              className="scroll-mt-6 text-sm text-gray-600 focus:outline-none"
            >
              Settlement locked
            </p>
          )}
          {reviewing ? (
            <>
              <section aria-labelledby="finalization-heading" className="rounded-xl border border-(--ante-border) bg-(--ante-surface) p-4 sm:p-5">
                <div>
                  <h2 id="finalization-heading" className="app-display-title text-[1.375rem] leading-[1.15] tracking-[-0.025em]">Ready to settle?</h2>
                  <p role="status" className="mt-1 text-sm leading-6 text-gray-700">
                    Locking makes cash-outs final and opens payment tracking. Players send payments separately.
                  </p>
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <ConfirmButton
                    variant="primary"
                    confirmVariant="primary"
                    size="md"
                    className="h-auto min-h-11 flex-1 basis-[11em] py-2 max-[359px]:basis-full sm:grow-0"
                    loading={finalizing}
                    confirmationTitle="Lock the final settlement?"
                    confirmationDescription="Cash-outs can no longer be edited. Everyone will see who to pay and can mark payments sent."
                    confirmLabel="Lock settlement"
                    onConfirm={handleFinalize}
                  >
                    Lock settlement
                  </ConfirmButton>
                  <Button variant="ghost" size="md" className="h-auto min-h-11 flex-1 basis-[10em] py-2 max-[359px]:basis-full sm:grow-0" onClick={() => setMode("entry")}>
                    Edit cash-outs
                  </Button>
                </div>
              </section>
              <details className="group rounded-xl border border-(--ante-border) bg-(--ante-surface)">
                <summary className="app-touch-row flex cursor-pointer list-none items-center gap-2 px-4 py-2 text-sm font-medium text-gray-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gray-950">
                  <ChevronRight aria-hidden className="h-4 w-4 shrink-0 transition-transform group-open:rotate-90" />
                  Change payment method
                </summary>
                <fieldset className="min-w-0 border-t border-(--ante-border) p-4">
                  <legend className="sr-only">Payment method</legend>
                  <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="flex cursor-pointer gap-3 rounded-lg border border-(--ante-border) p-3 has-[:checked]:border-gray-950 has-[:checked]:bg-gray-50">
                      <input type="radio" name="settlement-method" checked={tab === "min"} onChange={() => setTab("min")} className="mt-0.5 h-4 w-4 shrink-0 accent-gray-950" />
                      <span className="min-w-0 flex-1 break-words"><span className="block text-sm font-semibold text-gray-900">Direct payments</span><span className="mt-1 block text-xs leading-5 text-gray-600">Match players who owe with players who are owed.</span></span>
                    </label>
                    <label className="flex cursor-pointer gap-3 rounded-lg border border-(--ante-border) p-3 has-[:checked]:border-gray-950 has-[:checked]:bg-gray-50">
                      <input type="radio" name="settlement-method" checked={tab === "bank"} onChange={() => setTab("bank")} className="mt-0.5 h-4 w-4 shrink-0 accent-gray-950" />
                      <span className="min-w-0 flex-1 break-words"><span className="block text-sm font-semibold text-gray-900">Payments through one player</span><span className="mt-1 block text-xs leading-5 text-gray-600">One player collects what others owe and pays those who won. This settles end-of-game wins and losses; it does not pay out buy-ins already collected in cash.</span></span>
                    </label>
                  </div>
                  {tab === "bank" ? (
                    <div className="mt-4 max-w-sm">
                      <label htmlFor="final-bank-player-select" className="mb-1 block text-sm font-medium text-gray-700">Who collects and pays?</label>
                      <Select value={bankPlayerId} onValueChange={setBankPlayerId}>
                        <SelectTrigger id="final-bank-player-select"><SelectValue placeholder="Choose a player" /></SelectTrigger>
                        <SelectContent>
                          {eligibleBankPlayers.map((player) => (
                            <SelectItem key={player.id} value={player.id}>{player.name}{player.is_host ? " (Host)" : ""}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <p className="mt-2 text-xs leading-5 text-gray-500">Use this when players settle their wins and losses at the end. The host can handle payments even if they did not play.</p>
                    </div>
                  ) : null}
                </fieldset>
              </details>
              <details data-testid="full-settlement-plan" className="group rounded-xl border border-(--ante-border) bg-(--ante-surface)">
                <summary className="app-touch-row flex cursor-pointer list-none items-center gap-2 px-4 py-2 text-sm font-medium text-gray-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gray-950">
                  <ChevronRight aria-hidden className="h-4 w-4 shrink-0 transition-transform group-open:rotate-90" />
                  Settlement details
                </summary>
                <div className="space-y-4 border-t border-(--ante-border) p-3 sm:p-5">
                  {earlyCashOutLedger}
                  {hostRecord}
                </div>
              </details>
            </>
          ) : null}

          {!trackingFirst ? personalSummary : null}
          {isEnded && identityResolved && !currentPlayerId ? (
            <p className="text-sm text-gray-600">
              You weren&apos;t seated at this table. View all table payments below.
            </p>
          ) : null}

          {snapshot.game.status === "ended" ? (
            <details
              id="payment-ledger"
              ref={paymentLedgerRef}
              onFocusCapture={() => { trackingLayoutChosenFor.current = snapshot.game.id; }}
              data-testid="payment-ledger"
              className="group/ledger rounded-xl border border-(--ante-border) bg-(--ante-surface)"
            >
              <summary
                onClick={() => { trackingLayoutChosenFor.current = snapshot.game.id; }}
                className="app-touch-row flex cursor-pointer list-none items-center gap-2 rounded-xl px-4 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gray-950"
              >
                <ChevronRight aria-hidden className="h-4 w-4 shrink-0 transition-transform group-open/ledger:rotate-90" />
                <span>
                  {showTrackingPriority ? (
                    <>
                      <span className="block text-base font-semibold text-gray-950 group-open/ledger:hidden">
                        {trackingLabel}
                      </span>
                      <span className="hidden text-base font-semibold text-gray-950 group-open/ledger:block">
                        Track table payments
                      </span>
                      <span className="mt-0.5 block text-sm text-gray-700">All table payments</span>
                    </>
                  ) : <span className="block text-sm font-semibold text-gray-950">All table payments</span>}
                  <span className="mt-0.5 block text-sm text-gray-700">
                    {paymentStatus.phase === "known" || paymentStatus.phase === "stale"
                      ? <>{settledPaymentCount} of {paymentCount} {paymentCount === 1 ? "payment" : "payments"} marked sent{paymentStatus.phase === "stale" ? " · status needs refresh" : null}{lockedEarlyCashOuts.length ? " · includes early cash-outs" : null}</>
                      : paymentStatus.phase === "loading"
                        ? "Checking payment status"
                        : "Payment status unavailable"}
                  </span>
                  {!showTrackingPriority && hasTableOnlyTracking && remainingPaymentCount > 0 ? (
                    <span className="mt-0.5 block text-sm font-medium text-gray-950">{trackingLabel}</span>
                  ) : null}
                </span>
              </summary>
              <div className="space-y-4 border-t border-(--ante-border) p-3 sm:p-5">
                {!currentPlayerId && paymentStatus.phase !== "known" ? <PaymentStatusNotice status={paymentStatus} /> : null}
                {hasTableOnlyTracking ? (
                  <p className="text-sm text-gray-700">Check after players pay each other outside Mainpot. Uncheck to undo.</p>
                ) : null}
                <LockedEarlyCashOuts
                  cashOuts={lockedEarlyCashOuts}
                  payments={earlyCashOutPayments}
                  players={players}
                  currentPlayerId={currentPlayerId}
                  isHost={isHost}
                  paymentStatus={paymentStatus}
                />
                <section aria-labelledby="final-settlement-payments-heading">
                  <h2 id="final-settlement-payments-heading" className="mb-2 text-sm font-semibold text-gray-950">
                    Final settlement
                  </h2>
                  {displayedTab === "bank" ? <p className="mb-2 text-sm text-gray-600">{bankPlayer?.name ?? "The bank"} collects and pays.</p> : null}
                  <TransferList
                    transfers={activeTabTransfers}
                    gameId={snapshot.game.id}
                    mode={displayedTab}
                    currentPlayerId={currentPlayerId}
                    isHost={isHost}
                    actionsEnabled
                    inLedger
                    paymentStatus={paymentStatus}
                    emptyMessage="No new transfers from final cash-outs."
                  />
                </section>
                {isHost && allocation ? (
                  <DiscrepancyImpact
                    amount={Math.abs(difference)}
                    allocation={allocation}
                    beforeNets={rawNets}
                    finalNets={fullNightNets}
                  />
                ) : null}
                {hostRecord}
                {!isHost ? (
                  <section aria-labelledby="locked-table-players">
                    <h2 id="locked-table-players" className="mb-2 text-sm font-semibold text-gray-950">Players</h2>
                    <ul className="divide-y divide-gray-200 border-y border-gray-200">
                      {players.map((player) => (
                        <li key={player.id} className="py-2 text-sm text-gray-900"><bdi>{player.name}</bdi></li>
                      ))}
                    </ul>
                  </section>
                ) : null}
              </div>
            </details>
          ) : null}
          {trackingFirst ? personalSummary : null}

          {snapshot.game.status === "ended" ? (
            <SettlementSummary
              snapshot={snapshot}
              game={snapshot.game}
              transfers={activeTabTransfers}
              earlyCashOutTransfers={earlyCashOutTransfers}
              nets={fullNightNets}
              mode={displayedTab}
              bankName={bankPlayer?.name}
              totalBoughtIn={totalBoughtIn}
              finalized
              featuredPlayerId={currentPlayerId ?? undefined}
              discrepancyAllocation={allocation}
              discrepancyAmount={balanced ? 0 : Math.abs(difference)}
              beforeDiscrepancyNets={rawNets}
            />
          ) : null}

        </div>
      )}
      {isEnded ? <div className="mt-4">{startAnotherTableAction}</div> : null}
      {(players.length === 0 || mode !== "entry") && guestExpiryNotice ? <div className="mt-2">{guestExpiryNotice}</div> : null}
      {snapshot.game.status === "ended" && !feedbackSent && !feedbackDismissed ? (
        <section aria-labelledby="feedback-heading" className="mt-8 border-t border-(--ante-border) pt-4 wrap-break-word">
          <form onSubmit={handleFeedbackSubmit} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <div>
                <h2 id="feedback-heading" className="text-sm font-medium text-gray-600">
                  How easy was Mainpot to use?
                </h2>
                <p className="text-xs text-gray-600">1 difficult · 5 easy</p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Ease of use score">
                  {[1, 2, 3, 4, 5].map((score) => (
                    <label key={score} className="relative cursor-pointer">
                      <input
                        type="radio"
                        name="feedback-score"
                        value={score}
                        checked={feedbackScore === score}
                        aria-label={`${score} of 5${score === 1 ? ": difficult" : score === 5 ? ": easy" : ""}`}
                        onChange={() => setFeedbackScore(score)}
                        className="peer sr-only"
                      />
                      <span className="grid h-11 w-11 place-items-center rounded-lg border border-(--ante-border) bg-(--ante-surface) text-sm font-semibold text-gray-700 transition hover:border-gray-400 hover:bg-gray-50 peer-checked:border-gray-950 peer-checked:bg-gray-950 peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-gray-950 peer-focus-visible:ring-offset-2">
                        {score}
                      </span>
                    </label>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={dismissFeedback}
                  aria-label="Dismiss feedback prompt"
                  className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-gray-500 transition hover:bg-gray-100 hover:text-gray-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-950"
                >
                  <X aria-hidden size={16} />
                </button>
              </div>
            </div>
            {feedbackScore !== null ? (
              <div className="space-y-3 pt-1">
                <label className="block text-sm font-medium text-gray-700" htmlFor="feedback-confusing">
                  What was confusing? <span className="font-normal text-gray-600">(optional)</span>
                  <textarea
                    id="feedback-confusing"
                    value={confusing}
                    onChange={(event) => setConfusing(event.target.value)}
                    maxLength={1000}
                    rows={3}
                    className="mt-2 w-full rounded-lg border border-(--ante-field-border) bg-(--ante-surface) px-3 py-2 font-normal text-gray-900 focus:border-gray-950 focus:outline-none focus:ring-2 focus:ring-gray-950/10"
                  />
                </label>
                <Button type="submit" size="md" className="h-auto min-h-11 max-w-full py-2" loading={feedbackSaving}>Send feedback</Button>
              </div>
            ) : null}
          </form>
        </section>
      ) : null}
    </main>
  );
}
