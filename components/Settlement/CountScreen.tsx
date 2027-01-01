"use client";

import { SyncNoticeSlot } from "@/components/SyncNotice";
import { useRef, useState, type Ref } from "react";
import AcePeek from "@/components/AcePeek";
import ScrollList from "@/components/ScrollList";
import GameLogPanel from "@/components/GameRoom/GameLog";
import RoomSectionBoundary from "@/components/GameRoom/RoomSectionBoundary";
import Button from "@/components/ui/Button";
import Sheet from "@/components/ui/Sheet";
import { ToastSlot, useToast } from "@/components/ui/Toast";
import { addBuyIn, getGameSnapshot, removeBuyIn, saveDiscrepancyAllocation, updateBuyIn } from "@/lib/data";
import { formatMoney, round2 } from "@/lib/format";
import { getPlayerCashOut, playerInvested, totalPot } from "@/lib/game";
import { randomUUID } from "@/lib/session";
import type { PlayerNet } from "@/lib/settlement";
import { allocationRecord, buildSettlementPlan, countDifference, splitStands } from "@/lib/settlement-plan";
import type { GameSnapshot, Player } from "@/lib/types";
import CashOutEntry, { type CashOutEntryHandle, type CashOutEntryProps } from "./CashOutEntry";
import FundingNotes from "./FundingNotes";

const NO_DECLINED: ReadonlySet<string> = new Set<string>();

export default function CountScreen({ snapshot, currentPlayerId, isHost, nets, headingRef, expiryNotice, onSaveCashOut, onKeepPlaying, keepingPlaying, entryRef, onRefresh, onSeePays, onChooseWho }: {
  snapshot: GameSnapshot;
  currentPlayerId: string | null;
  isHost: boolean;
  /** Results before any split. */
  nets: PlayerNet[];
  headingRef: Ref<HTMLHeadingElement>;
  expiryNotice: React.ReactNode;
  onSaveCashOut: CashOutEntryProps["onSaveCashOut"];
  onKeepPlaying: () => void;
  keepingPlaying: boolean;
  entryRef: React.RefObject<CashOutEntryHandle | null>;
  onRefresh?: () => Promise<void>;
  onSeePays: () => void;
  onChooseWho: () => void;
}) {
  const { game, players } = snapshot;
  const { toast } = useToast();
  const [sheet, setSheet] = useState<"rebuy" | "split" | "log" | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const rebuyKeys = useRef(new Map<string, string>());
  const list = useRef<HTMLElement>(null);

  const difference = countDifference(snapshot);
  const balanced = Math.abs(difference) < 0.005;
  const size = formatMoney(Math.abs(difference));
  const pot = totalPot(snapshot);
  const counted = round2(pot - difference);
  const missing = players.filter((player) => !getPlayerCashOut(snapshot, player.id));
  const split = !balanced && splitStands(snapshot);
  const ready = missing.length === 0 && (balanced || split);
  const mismatch = missing.length === 0 && !balanced && !split;
  const tooMuch = difference < 0;
  const buyIns = Math.abs(difference) / game.buy_in_amount;
  const wholeBuyIns = Math.abs(buyIns - Math.round(buyIns)) < 1e-6 && Math.round(buyIns) >= 1;
  // What the mismatch card offers is left off the line under the counts.
  const cardOffers = mismatch && isHost && wholeBuyIns ? (tooMuch ? "rebuy" : "log") : null;
  const buyInWords = Math.round(buyIns) === 1 ? "one buy-in" : `${Math.round(buyIns)} buy-ins`;

  // Nothing is left to count, so the last person most likely has no chips.
  const onlyZeroLeft = balanced && missing.length === 1 && (isHost || missing[0].id === currentPlayerId);
  const status = onlyZeroLeft ? `All ${formatMoney(pot)} counted. Does ${missing[0].name} have $0?`
    : split && missing.length === 0 ? `${size} split. All set.`
    : mismatch ? `${size} ${tooMuch ? "too much" : "missing"}`
    : missing.length === 0 ? `${note ? `${note} ` : ""}All ${formatMoney(pot)} counted.`
      : `${formatMoney(counted)} of ${formatMoney(pot)} counted, ${missing.length > 1 ? `${missing.length} players to go`
        : missing[0].id === currentPlayerId ? "just you to go" : `${missing[0].name} to go`}`;

  const eligible = nets.filter((player) => (tooMuch ? player.net > 0.005 : player.net < -0.005)).map((player) => player.playerId);
  const preview = buildSettlementPlan(snapshot, { allocation: { method: "proportional", roundingVersion: 2, playerIds: eligible } });
  const shares = preview.allocatedNets
    .map((player) => ({ ...player, change: round2(player.net - (nets.find((item) => item.playerId === player.playerId)?.net ?? 0)) }))
    .filter((player) => Math.abs(player.change) >= 0.005);

  function goToMissing() {
    const input = list.current?.querySelector<HTMLInputElement>(`[data-player="${missing[0]?.id}"] input`);
    input?.focus({ preventScroll: true });
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    input?.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
  }

  async function answerZero() {
    const draft = list.current?.querySelector<HTMLInputElement>(`[data-player="${missing[0].id}"] input`)?.value;
    if (draft) return goToMissing();
    await run(async () => {
      await onSaveCashOut(missing[0].id, 0, randomUUID());
      await onRefresh?.();
    }, "Could not save the count, try again.");
  }

  async function run(work: () => Promise<void>, failed: string) {
    if (busy) return;
    setBusy(true);
    try {
      await work();
      setSheet(null);
    } catch (error) {
      toast(error instanceof Error ? error.message : failed, "error");
    } finally {
      setBusy(false);
    }
  }

  const addRebuy = (player: Player) => run(async () => {
    // Counts still being typed must be saved before the ledger is read again.
    if (await entryRef.current?.flush() === false) return;
    // A held key retries the same add. Once its entry shows, that add was saved.
    const saved = (key: string, entries: GameSnapshot["buyIns"]) => entries.some((entry) => entry.operation_key === key);
    let key = rebuyKeys.current.get(player.id);
    if (!key || saved(key, snapshot.buyIns)) rebuyKeys.current.set(player.id, key = randomUUID());
    try {
      const type = snapshot.buyIns.some((entry) => entry.player_id === player.id) ? "rebuy" : "buy_in";
      await addBuyIn(game.id, player.id, game.buy_in_amount, type, null, key);
    } catch (error) {
      const latest = await getGameSnapshot(game.id).catch(() => null);
      if (!latest || !saved(key, latest.buyIns)) throw error;
    }
    rebuyKeys.current.delete(player.id);
    await onRefresh?.();
    setNote(`Added ${formatMoney(game.buy_in_amount)} for ${player.name}.`);
  }, "Could not add the rebuy, try again.");

  const splitIt = () => run(async () => {
    if (!preview.allocation) return;
    await saveDiscrepancyAllocation(game.id, allocationRecord(preview.allocation, Math.abs(difference)));
    await onRefresh?.();
  }, "Could not save the split, try again.");

  /** A log correction. Counts still being typed are saved first, as for a rebuy. */
  async function correct(write: () => Promise<void>) {
    if (await entryRef.current?.flush() === false) throw new Error("Save the counts first, then try again.");
    await write();
    await onRefresh?.();
  }

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto flex h-[calc(100dvh-var(--safe-area-top))] w-full max-w-md flex-col wrap-anywhere focus:outline-none lg:max-w-[32rem] lg:pt-[calc(7vh-1rem)]">
      <header className="max-h-[28dvh] shrink-0 overflow-y-auto px-5 pt-(--ante-room) pb-[calc(var(--ante-room)/2)]">
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-2">
          <div className="min-w-0 flex-1 basis-48">
            <h1 id="active-table-heading" ref={headingRef} tabIndex={-1} className="app-display-title text-[1.75rem] focus:outline-none lg:text-[2rem]">Count chips</h1>
            <p className="text-gray-600">{isHost ? "What does everyone have left?" : "How much do you have left?"}</p>
          </div>
          {isHost ? <Button variant="secondary" className="h-auto! min-h-11 py-1" loading={keepingPlaying} onClick={onKeepPlaying}>Keep playing</Button> : null}
        </div>
      </header>

      <ScrollList ref={list} data-room-scroll className="relative min-h-0 flex-[0_1_auto] px-5 pb-4">
        <CashOutEntry ref={entryRef} snapshot={snapshot} currentPlayerId={currentPlayerId} isHost={isHost} onSaveCashOut={onSaveCashOut} />
        <div className="flex flex-wrap items-center gap-x-4">
          <div className="min-w-0 flex-1 basis-44">
            <RoomSectionBoundary key={game.id} gameId={game.id} name="Activity" onRetry={onRefresh}>
              <GameLogPanel snapshot={snapshot} declinedEventIds={NO_DECLINED} lineText="Buy-ins wrong?" linked={cardOffers !== "log"} open={sheet === "log"}
                onOpen={() => setSheet("log")} onClose={() => setSheet(null)} isHost={isHost}
                onEdit={(id, amount, key) => correct(() => updateBuyIn(id, amount, key))}
                onRemove={(id) => correct(() => removeBuyIn(id))} onRestored={async () => { await onRefresh?.(); }} />
            </RoomSectionBoundary>
          </div>
          {isHost && cardOffers !== "rebuy" ? (
            <button type="button" onClick={() => setSheet("rebuy")}
              className="min-h-12 text-[0.96875rem] font-semibold text-(--ante-accent) underline underline-offset-3 focus-visible:outline-2">Add a rebuy</button>
          ) : null}
        </div>
        <div className="mt-3 space-y-3 empty:hidden">
          <FundingNotes snapshot={snapshot} />
          {expiryNotice}
        </div>
      </ScrollList>

      {/* Ace gets only the room the list leaves, so he never changes whether it fits. */}
      <div className="flex min-h-0 flex-[1_0_0] flex-col justify-end [container-type:size] lg:flex-[0_1000_3.5rem]">
        {mismatch ? null : (
          <div className="hidden justify-end border-b border-(--ante-border) px-5 [@container(min-height:3.5rem)]:flex [@media(max-height:599px)]:hidden!">
            <AcePeek pose={ready ? "glad" : "neutral"} />
          </div>
        )}
      </div>
      <SyncNoticeSlot />

      <div className="max-h-[50dvh] shrink-0 overflow-y-auto overscroll-contain px-5 pt-1 pb-[calc(0.875rem+env(safe-area-inset-bottom))] text-center">
        <ToastSlot />
        {mismatch && isHost ? (
          <section aria-label="The count does not add up" className="mb-3 rounded-2xl bg-white p-4 text-left shadow-[0_0_0_1px_var(--ante-border),0_4px_16px_rgb(40_20_50/0.14)]">
            <p role="status" className="text-[1.3125rem] font-bold text-red-700">{size} {tooMuch ? "too much" : "missing"}</p>
            <p className="mt-1 text-gray-600">
              {!wholeBuyIns ? "Recount the stacks, or split it."
                : tooMuch ? `That’s ${buyInWords}. Did someone forget a rebuy?`
                  : `That’s ${buyInWords}. Check the log for an extra one.`}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {wholeBuyIns ? (
                <Button className="h-auto! min-h-12 flex-[1_0_auto] py-2" onClick={() => setSheet(tooMuch ? "rebuy" : "log")}>{tooMuch ? "Add a rebuy" : "Edit log"}</Button>
              ) : null}
              <Button variant={wholeBuyIns ? "secondary" : "primary"} className="h-auto! min-h-12 flex-[1_0_auto] py-2" onClick={() => setSheet("split")}>Split the {size}</Button>
            </div>
          </section>
        ) : null}
        {mismatch && isHost ? null : missing.length && (isHost || missing[0].id === currentPlayerId) ? (
          <button type="button" onClick={() => void (onlyZeroLeft ? answerZero() : goToMissing())} disabled={busy}
            className="min-h-11 font-semibold focus-visible:outline-2">{status}</button>
        ) : <p role="status" className="flex min-h-11 items-center justify-center font-semibold">{status}</p>}
        {isHost ? mismatch ? null : (
          <Button fullWidth className="h-auto! min-h-[54px] py-2" disabled={!ready} onClick={onSeePays}>See who pays</Button>
        ) : missing.length === 0 ? (
          <p role="status" className="text-sm text-gray-600">
            {game.host_name} is {balanced || split ? "checking the numbers" : "sorting it out"}.
          </p>
        ) : null}
      </div>

      {sheet === "rebuy" ? (
        <Sheet title="Who forgot a rebuy?" busy={busy} onClose={() => setSheet(null)}>
          <p className="mt-1 mb-3 text-gray-600">It’s added to the log, and the counts stay.</p>
          <ScrollList className="[@media(min-height:30em)]:max-h-[52dvh]">
          <ul>
            {players.filter((player) => !player.left_at && !snapshot.earlyCashOuts.some((item) => item.player_id === player.id && item.status === "locked")).map((player) => (
              <li key={player.id} className="border-t border-(--ante-border)">
                <button type="button" disabled={busy} onClick={() => void addRebuy(player)}
                  className="flex min-h-(--ante-row) w-full flex-col justify-center py-2 text-left focus-visible:outline-2 focus-visible:outline-(--ante-accent)">
                  <span className="text-lg font-semibold"><bdi>{player.name}</bdi></span>
                  <span className="text-sm text-gray-600">in for {formatMoney(playerInvested(snapshot, player.id))}, has {formatMoney(getPlayerCashOut(snapshot, player.id)?.amount ?? 0)}</span>
                </button>
              </li>
            ))}
          </ul>
          </ScrollList>
        </Sheet>
      ) : null}
      {sheet === "split" ? (
        <Sheet title={`Split the ${size}`} busy={busy} onClose={() => setSheet(null)}>
          <p className="mt-1 mb-3 text-gray-600">
            {tooMuch ? "It comes off the winners. Whoever won more gives up more." : "It goes back to the players who lost. Whoever lost more gets more."}
          </p>
          <ScrollList className="[@media(min-height:30em)]:max-h-[40dvh]">
          <ul aria-label="Who gives up or gets how much">
            {shares.map((player) => (
              <li key={player.playerId} className="flex min-h-(--ante-row) items-center justify-between gap-3 border-t border-(--ante-border) py-2">
                <span className="min-w-0"><bdi>{player.name}</bdi></span>
                <span className="font-semibold whitespace-nowrap tabular-nums">{player.change > 0 ? "+" : "−"}{formatMoney(Math.abs(player.change))}</span>
              </li>
            ))}
          </ul>
          </ScrollList>
          <Button fullWidth className="mt-3 h-[54px]!" loading={busy} disabled={!shares.length} onClick={() => void splitIt()}>Split it</Button>
          <Button variant="ghost" fullWidth className="mt-1" disabled={busy} onClick={() => { setSheet(null); onChooseWho(); }}>Choose who instead</Button>
        </Sheet>
      ) : null}
    </main>
  );
}
