"use client";

import { SyncNoticeSlot } from "@/components/SyncNotice";
import { useState, type Ref } from "react";
import Button from "@/components/ui/Button";
import ScrollList from "@/components/ScrollList";
import Sheet from "@/components/ui/Sheet";
import { formatMoney } from "@/lib/format";
import { getPlayerNetChanges } from "@/lib/settlement";
import type { buildSettlementPlan } from "@/lib/settlement-plan";
import type { FinalSettlementMode, Player } from "@/lib/types";
import { missingEarlyPaymentDetails } from "./PaymentStatusNotice";

const link = "app-link min-h-11 focus-visible:outline-2";

/** The host's last look at who pays who, before the counts are locked. */
export default function ReviewScreen({ plan, headingRef, mode, bankId, players, settled, locking, expiryNotice, onPayEachOther, onPayThrough, onLooksRight, onFix }: {
  plan: ReturnType<typeof buildSettlementPlan>;
  headingRef: Ref<HTMLHeadingElement>;
  mode: FinalSettlementMode;
  /** Who collects and pays when everything goes through one player. */
  bankId: string;
  players: Player[];
  /** False while the counts and the split no longer agree. */
  settled: boolean;
  locking: boolean;
  expiryNotice: React.ReactNode;
  onPayEachOther: () => void;
  onPayThrough: (playerId: string) => void;
  onLooksRight: () => void;
  onFix: () => void;
}) {
  const [choosing, setChoosing] = useState(false);
  const { transfers, earlyPayments, lockedEarlyCashOuts, difference, allocation, nets, allocatedNets } = plan;
  const bankName = players.find((player) => player.id === bankId)?.name;
  const others = players.filter((player) => !player.left_at && player.id !== bankId);
  const changes = allocation ? getPlayerNetChanges(nets, allocatedNets).filter((item) => Math.abs(item.adjustment) >= 0.005) : [];
  const missingDetails = lockedEarlyCashOuts.some((item) =>
    item.net_amount !== 0 && !earlyPayments.some(({ earlyCashOut }) => earlyCashOut.id === item.id));
  const choice = (active: boolean) => `min-h-11 min-w-0 flex-[1_0_9rem] rounded-[10px] border-2 px-3 py-2 font-semibold focus-visible:outline-2 bg-(--ante-soft) ${active ? "border-(--ante-accent) text-(--ante-accent)" : "border-transparent"}`;

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto flex h-[calc(100dvh-var(--safe-area-top))] w-full max-w-md flex-col wrap-anywhere focus:outline-none lg:max-w-[32rem] lg:pt-[calc(7vh-1rem)]">
      <header className="max-h-[28dvh] shrink-0 overflow-y-auto px-5 pt-(--ante-room) pb-[calc(var(--ante-room)/2)]">
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-2">
          <div className="min-w-0 flex-1 basis-48">
            <h1 id="active-table-heading" ref={headingRef} tabIndex={-1} className="app-display-title text-[min(1.75rem,7.5vw)] focus:outline-none lg:text-[2rem]">Who pays who</h1>
            <p className="text-gray-600">Check it before everyone sees it.</p>
          </div>
          <Button variant="secondary" className="h-auto! min-h-11 py-1" disabled={locking} onClick={onFix}>Fix a count</Button>
        </div>
      </header>

      <ScrollList data-room-scroll className="relative min-h-0 flex-1 px-5 pb-4 lg:flex-[0_1_auto]">
        {transfers.length ? (
          <ul aria-label="Payments" className="ante-table">
            {transfers.map((transfer) => (
              <li key={`${transfer.fromPlayerId}-${transfer.toPlayerId}`} className="flex min-h-(--ante-row) flex-wrap items-center justify-between gap-x-4 py-2 text-lg lg:text-xl">
                <span className="min-w-0"><bdi>{transfer.from}</bdi> pays <bdi>{transfer.to}</bdi></span>
                <span className="font-semibold tabular-nums">{formatMoney(transfer.amount)}</span>
              </li>
            ))}
          </ul>
        ) : <p className="ante-table py-4 text-lg">Nobody owes anything.</p>}

        <div className="space-y-2 pt-3 text-sm text-gray-600 empty:hidden">
          {changes.length ? (
            <p>
              {formatMoney(Math.abs(difference))} count difference split:{" "}
              {changes.map((item) => `${item.name} ${item.adjustment > 0 ? "+" : "−"}${formatMoney(Math.abs(item.adjustment))}`).join(", ")}.
            </p>
          ) : null}
          {earlyPayments.length ? (
            <p>Settled when they left early: {earlyPayments.map(({ transfer }) => `${transfer.from} pays ${transfer.to} ${formatMoney(transfer.amount)}`).join(", ")}.</p>
          ) : null}
          {missingDetails ? <p className="text-amber-900">{missingEarlyPaymentDetails}</p> : null}
        </div>

        {transfers.length ? (
          <>
            <div role="group" aria-label="How to pay" className="mt-4 flex flex-wrap gap-2">
              <button type="button" aria-pressed={mode === "min"} className={choice(mode === "min")} onClick={onPayEachOther}>Pay each other</button>
              {bankName ? (
                <button type="button" aria-pressed={mode === "bank"} className={choice(mode === "bank")} onClick={() => onPayThrough(bankId)}>All through {bankName}</button>
              ) : null}
            </div>
            {others.length ? <button type="button" className={link} onClick={() => setChoosing(true)}>Other ways</button> : null}
          </>
        ) : null}
        {expiryNotice ? <div className="mt-3">{expiryNotice}</div> : null}
      </ScrollList>

      <SyncNoticeSlot />

      <div className="max-h-[50dvh] shrink-0 overflow-y-auto overscroll-contain px-5 pt-1 pb-[calc(0.875rem+env(safe-area-inset-bottom))] text-center">
        <p role="status" className="py-2 text-sm text-gray-600 empty:py-0">
          {settled ? null : "A count changed. Fix a count to carry on."}
        </p>
        <Button fullWidth className="h-auto! min-h-[54px] py-2" loading={locking} disabled={!settled} onClick={onLooksRight}>Looks right</Button>
      </div>

      {choosing ? (
        <Sheet title="Who collects and pays?" onClose={() => setChoosing(false)}>
          <p className="mt-1 mb-3 text-gray-600">This settles wins and losses at the end. It doesn’t hand back buy-ins already collected in cash.</p>
          <ScrollList className="[@media(min-height:30em)]:max-h-[52dvh]">
          <ul>
            {others.map((player) => (
              <li key={player.id} className="border-t border-(--ante-border)">
                <button type="button" className="min-h-(--ante-row) w-full text-left text-lg font-semibold focus-visible:outline-2"
                  onClick={() => { onPayThrough(player.id); setChoosing(false); }}>
                  All through <bdi>{player.name}</bdi>
                </button>
              </li>
            ))}
          </ul>
          </ScrollList>
        </Sheet>
      ) : null}
    </main>
  );
}
