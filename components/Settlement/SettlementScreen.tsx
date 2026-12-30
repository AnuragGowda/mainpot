"use client";

import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Input from "@/components/ui/Input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/Select";
import { useToast } from "@/components/ui/Toast";
import ConfirmButton from "@/components/GameRoom/ConfirmButton";
import EarlyCashOuts from "@/components/GameRoom/EarlyCashOuts";
import { addCashOut, markEnded, resumeGame, saveDiscrepancyAllocation, usingLocalStorage } from "@/lib/data";
import { formatCurrency } from "@/lib/format";
import { validateCurrencyAmount } from "@/lib/currency-input";
import { totalPot } from "@/lib/game";
import { usePlayerIdentity } from "@/lib/use-player-identity";
import { resolveCurrentPlayer } from "@/lib/player-identity";
import RoomSectionBoundary from "@/components/GameRoom/RoomSectionBoundary";
import { settlementPaymentKey } from "@/lib/payments";
import { useSettlementPaymentStatus } from "@/lib/use-settlement-payment-status";
import type { DiscrepancyAllocationMethod } from "@/lib/settlement";
import { buildSettlementPlan, countDifference } from "@/lib/settlement-plan";
import type { GameSnapshot } from "@/lib/types";
import CashOutEntry, { type CashOutEntryHandle } from "./CashOutEntry";
import CountScreen from "./CountScreen";
import DiscrepancyImpact from "./DiscrepancyImpact";
import FundingNotes from "./FundingNotes";
import NetList from "./NetList";
import SettlementSummary from "./SettlementSummary";
import SettlementReviewPayments, { paymentRecordStatus } from "./SettlementReviewPayments";
import TransferList from "./TransferList";
import styles from "./Settlement.module.css";

type SettlementMode = "entry" | "allocation" | "results";
type ResultsTab = "min" | "bank";

export interface SettlementScreenProps {
  snapshot: GameSnapshot;
  onRefresh?: () => Promise<void>;
}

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

/** A game being counted: chips, then the split of any difference, then the review that locks it. */
export default function SettlementScreen({ snapshot, onRefresh }: SettlementScreenProps) {
  const { toast, clearSuccess } = useToast();
  const { sessionId, userId } = usePlayerIdentity();
  const [mode, setMode] = useState<SettlementMode>("entry");
  const [tab, setTab] = useState<ResultsTab>("min");
  const [bankPlayerId, setBankPlayerId] = useState<string>(() => defaultBankId(snapshot.players));
  const [finalizing, setFinalizing] = useState(false);
  const [resuming, setResuming] = useState(false);
  const cashOutEntryRef = useRef<CashOutEntryHandle>(null);
  const [allocationMethod, setAllocationMethod] = useState<DiscrepancyAllocationMethod>(
    snapshot.game.discrepancy_allocation?.method ?? "proportional"
  );
  const [selectedPlayerIds, setSelectedPlayerIds] = useState<string[]>(
    snapshot.game.discrepancy_allocation?.player_ids ?? []
  );
  const [customAmounts, setCustomAmounts] = useState<Record<string, string>>(
    () => Object.fromEntries(
      (snapshot.game.discrepancy_allocation?.player_allocations ?? []).map((item) => [item.player_id, String(item.amount)])
    )
  );
  const [allocationSaving, setAllocationSaving] = useState(false);
  const stageHeadingRef = useRef<HTMLElement | null>(null);
  const setStageHeadingRef = (element: HTMLElement | null) => {
    stageHeadingRef.current = element;
  };
  const previousModeRef = useRef<SettlementMode>(mode);

  useLayoutEffect(() => {
    // The last phase's success message must not sit over this one, on arrival too.
    clearSuccess();
    if (previousModeRef.current === mode) return;
    previousModeRef.current = mode;
    stageHeadingRef.current?.focus({ preventScroll: true });
    stageHeadingRef.current?.scrollIntoView({ block: "start" });
  }, [mode, clearSuccess]);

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
      if (current && snapshot.players.some((player) => player.id === current && !player.left_at)) return current;
      return defaultBankId(snapshot.players);
    });
  }, [snapshot.players]);

  const players = snapshot.players;
  const currentPlayer = resolveCurrentPlayer(players, sessionId, userId);
  const currentPlayerId = currentPlayer?.id ?? null;
  const isHost = currentPlayer?.is_host === true;

  const difference = countDifference(snapshot);
  const balanced = Math.abs(difference) < 0.005;
  const { nets, rawNets } = buildSettlementPlan(snapshot);
  const allocationEligible = nets.filter((player) =>
    difference > 0 ? player.net < -0.005 : player.net > 0.005
  );
  const customPlayerAllocations = allocationEligible
    .map((player) => ({
      playerId: player.playerId,
      amount: validateCurrencyAmount(customAmounts[player.playerId] ?? "") ? 0 : Number(customAmounts[player.playerId]),
    }))
    .filter((item) => Number.isFinite(item.amount) && item.amount >= 0.005);
  const customAllocatedTotal = Math.round(customPlayerAllocations.reduce((sum, item) => sum + item.amount, 0) * 100) / 100;
  const customHasInvalidAmount = allocationEligible.some((player) => {
    const raw = customAmounts[player.playerId] ?? "";
    if (raw.trim() === "") return false;
    return Boolean(validateCurrencyAmount(raw)) || Number(raw) > Math.abs(player.net) + 0.005;
  });
  const customAllocationValid = customPlayerAllocations.length > 0
    && !customHasInvalidAmount
    && Math.abs(customAllocatedTotal - Math.abs(difference)) < 0.005;
  const selectedCapacity = allocationEligible
    .filter((player) => selectedPlayerIds.includes(player.playerId))
    .reduce((sum, player) => sum + Math.abs(player.net), 0);
  const allocationValid = allocationMethod === "proportional"
    || (allocationMethod === "selected"
      ? selectedPlayerIds.length > 0 && selectedCapacity + 0.005 >= Math.abs(difference)
      : customAllocationValid);

  const plan = buildSettlementPlan(snapshot, {
    mode: tab,
    bankPlayerId,
    // Only the editor previews an unsaved decision; other stages show the saved one.
    ...(mode === "allocation" ? {
      allocation: {
        method: allocationMethod,
        roundingVersion: 2 as const,
        playerIds: allocationMethod === "proportional"
          ? allocationEligible.map((player) => player.playerId)
          : allocationMethod === "custom"
            ? customPlayerAllocations.map((item) => item.playerId)
            : selectedPlayerIds,
        playerAllocations: allocationMethod === "custom" ? customPlayerAllocations : undefined,
      },
    } : {}),
  });
  const { allocation, fullNightNets, transfers: activeTabTransfers, lockedEarlyCashOuts } = plan;
  const savedAllocation = snapshot.game.discrepancy_allocation;
  const displayedTab = tab;
  const bankPlayer = players.find((player) => player.id === bankPlayerId) ?? null;
  const eligibleBankPlayers = players.filter((player) => !player.left_at);
  const earlyCashOutPayments = plan.earlyPayments;
  const earlyCashOutTransfers = earlyCashOutPayments.map(({ transfer }) => transfer);
  const hasMissingEarlyDetails = lockedEarlyCashOuts.some((item) =>
    item.net_amount !== 0 && !earlyCashOutPayments.some(({ earlyCashOut }) => earlyCashOut.id === item.id));
  const reviewing = isHost && mode === "results";
  const paymentStatus = useSettlementPaymentStatus(snapshot.game.id, reviewing && earlyCashOutPayments.length > 0);

  const guestExpiry = !usingLocalStorage() && snapshot.game.host_is_anonymous && snapshot.game.expires_at
    ? new Date(snapshot.game.expires_at)
    : null;
  const guestExpiryNotice = guestExpiry && Number.isFinite(guestExpiry.getTime()) ? (
    <p className="px-1 text-sm text-gray-600">
      Guest room access ends <time dateTime={guestExpiry.toISOString()}>{guestExpiry.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</time>.
    </p>
  ) : null;

  async function handleSaveCashOut(playerId: string, amount: number, operationKey: string) {
    try {
      return await addCashOut(snapshot.game.id, playerId, amount, operationKey);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to save cash-out.", "error");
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
      await markEnded(snapshot.game.id, { mode: tab, bankPlayerId: tab === "bank" ? bankPlayerId : null });
      toast("Game finalized", "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to finalize the game.", "error");
    } finally {
      setFinalizing(false);
    }
  }

  async function handleResume() {
    setResuming(true);
    try {
      // Going back first would refuse a count still being saved; the row shows a failed one.
      if (await cashOutEntryRef.current?.flush() === false) return;
      await resumeGame(snapshot.game.id);
      await onRefresh?.();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to go back to the game.", "error");
    } finally {
      setResuming(false);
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
          ? customPlayerAllocations.map((item) => ({ player_id: item.playerId, amount: item.amount }))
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

  if (mode === "entry") {
    return (
      <CountScreen
        snapshot={snapshot}
        currentPlayerId={currentPlayerId}
        isHost={isHost}
        nets={nets}
        headingRef={setStageHeadingRef}
        expiryNotice={guestExpiryNotice}
        entryRef={cashOutEntryRef}
        onSaveCashOut={handleSaveCashOut}
        onKeepPlaying={() => void handleResume()}
        keepingPlaying={resuming}
        onRefresh={onRefresh}
        onSeePays={() => setMode("results")}
        onChooseWho={() => setMode("allocation")}
      />
    );
  }

  const earlyCashOutLedger = lockedEarlyCashOuts.length > 0 ? (
    <RoomSectionBoundary key={`early-${snapshot.game.id}`} gameId={snapshot.game.id} name="Early cash-outs" onRetry={onRefresh}>
      <EarlyCashOuts snapshot={snapshot} currentPlayerId={currentPlayerId ?? ""} isHost={isHost} paymentStatus={paymentStatus} />
    </RoomSectionBoundary>
  ) : null;

  const hostRecord = (
    <>
      <FundingNotes snapshot={snapshot} />
      <section aria-labelledby="settlement-net-results">
        <h2 id="settlement-net-results" className="mb-2 text-sm font-semibold text-gray-950">Net results</h2>
        <NetList nets={fullNightNets} />
      </section>
      <SettlementSummary
        game={snapshot.game}
        transfers={activeTabTransfers}
        earlyCashOutTransfers={earlyCashOutTransfers}
        earlyPaymentStatuses={earlyCashOutTransfers.map((transfer) => paymentRecordStatus(paymentStatus, settlementPaymentKey("early_exit", transfer)))}
        finalPaymentStatuses={activeTabTransfers.map(() => "Proposed")}
        nets={fullNightNets}
        mode={displayedTab}
        bankName={bankPlayer?.name}
        totalBoughtIn={totalPot(snapshot)}
        earlyPaymentDetailsNotice={hasMissingEarlyDetails ? "Some locked early cash-out payment details are unavailable." : undefined}
        discrepancyAllocation={allocation}
        discrepancyAmount={balanced ? 0 : Math.abs(difference)}
        beforeDiscrepancyNets={rawNets}
      />
    </>
  );

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-md px-[20px] pt-4 pb-16 [overflow-wrap:anywhere] focus:outline-none">
      <header>
        <h1 className="app-display-title mb-4 text-[1.625rem]">{snapshot.game.name}</h1>
      </header>

      {mode === "allocation" ? (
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
            <>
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
                  <div className="mt-2 grid grid-cols-1 gap-3">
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
        </div>
      )}
      {guestExpiryNotice ? <div className="mt-4">{guestExpiryNotice}</div> : null}
    </main>
  );
}
