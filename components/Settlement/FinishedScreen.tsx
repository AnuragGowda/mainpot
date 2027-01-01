"use client";

import { SyncNoticeSlot } from "@/components/SyncNotice";
import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Share2 } from "lucide-react";
import Ace from "@/components/Ace";
import AcePeek from "@/components/AcePeek";
import PageHeader from "@/components/PageHeader";
import ScrollList from "@/components/ScrollList";
import { useUndo } from "@/components/GameRoom/use-undo";
import RoomSectionBoundary from "@/components/GameRoom/RoomSectionBoundary";
import Button from "@/components/ui/Button";
import Sheet from "@/components/ui/Sheet";
import SwipeRow from "@/components/ui/SwipeRow";
import { ToastSlot, useToast } from "@/components/ui/Toast";
import { getCurrentUser } from "@/lib/auth-client";
import { backToOrigin } from "@/lib/came-from";
import { copyText } from "@/lib/clipboard";
import { reopenCount, usingLocalStorage } from "@/lib/data";
import { formatMoney, formatSignedMoney as signed, round2 } from "@/lib/format";
import { getPlayerCashOut, playerInvested, totalPot } from "@/lib/game";
import { closedByTime, closesAt, closingDay, gameOpenState } from "@/lib/game-open";
import { navigateToFreshAppPage } from "@/lib/navigation";
import { settlementPaymentKey } from "@/lib/payments";
import { resolveCurrentPlayer } from "@/lib/player-identity";
import { trackProductOpsEvent } from "@/lib/product-ops";
import { isPlayerInTransfer, type SettlementPaymentTransfer } from "@/lib/settlement";
import { buildSettlementPlan } from "@/lib/settlement-plan";
import { drawResults } from "@/lib/share-picture";
import { buildSummaryText } from "@/lib/summary";
import type { GameSnapshot } from "@/lib/types";
import { useMarkPayments } from "@/lib/use-mark-payments";
import { usePlayerIdentity } from "@/lib/use-player-identity";
import { useSettlementPaymentStatus } from "@/lib/use-settlement-payment-status";
import GameRating from "./GameRating";
import SignInForm from "@/components/SignInForm";
import PaymentStatusNotice, { missingEarlyPaymentDetails, paymentRecordStatus } from "./PaymentStatusNotice";
import WorkingOut, { workedOutKey } from "./WorkingOut";

/** The end screen waits a moment after the last tick, so the tick is seen. */
const END_SCREEN_DELAY_MS = 750;

const keyOf = ({ mode, transfer }: SettlementPaymentTransfer) => settlementPaymentKey(mode, transfer);
const sum = (payments: SettlementPaymentTransfer[]) => round2(payments.reduce((total, item) => total + item.transfer.amount, 0));

function CheckRow({ payment, label, checked, disabled, saving, onToggle }: {
  payment: SettlementPaymentTransfer;
  label: React.ReactNode;
  checked: boolean;
  disabled: boolean;
  /** A save is running; the row stays focusable. */
  saving: boolean;
  onToggle: () => void;
}) {
  return (
    <li>
      <SwipeRow direction="right" label={checked ? "Not yet" : "Paid"} disabled={disabled || saving} onSwipe={onToggle}>
        <button type="button" role="checkbox" aria-checked={checked} disabled={disabled} aria-disabled={saving || undefined} onClick={onToggle}
          className="flex min-h-(--ante-row) w-full flex-wrap items-center gap-x-3 py-2 text-left focus-visible:outline-2 focus-visible:outline-(--ante-accent) disabled:opacity-60 aria-disabled:cursor-wait aria-disabled:opacity-60">
          <span aria-hidden="true" className={`grid size-7 shrink-0 place-items-center rounded-lg border-[1.5px] ${checked ? "border-(--ante-accent) bg-(--ante-accent) text-white" : "border-(--ante-field-border) text-transparent"}`}>
            <Check size={18} strokeWidth={3} />
          </span>
          <span className="min-w-0 flex-1 basis-40 text-lg wrap-anywhere lg:text-xl">
            <bdi>{label}</bdi>
          </span>
          <span className="ml-auto text-lg font-semibold tabular-nums lg:text-xl">{formatMoney(payment.transfer.amount)}</span>
        </button>
      </SwipeRow>
    </li>
  );
}

/** True the first time this person sees a game whose payments are still open. */
function needsWorkingOut(snapshot: GameSnapshot) {
  if (typeof window === "undefined") return false;
  const closing = closesAt(snapshot);
  try {
    return Boolean(closing) && Date.now() < closing!.getTime() && !window.localStorage.getItem(workedOutKey(snapshot.game.id));
  } catch {
    return false;
  }
}

/** A finished game: your own payments first, then your result. */
export default function FinishedScreen({ snapshot }: { snapshot: GameSnapshot }) {
  const { game, players } = snapshot;
  const { toast } = useToast();
  const { sessionId, userId, resolved } = usePlayerIdentity();
  const me = resolveCurrentPlayer(players, sessionId, userId);
  const isHost = me?.is_host === true;
  const plan = buildSettlementPlan(snapshot);
  const status = useSettlementPaymentStatus(game.id);
  // What this screen just saved, shown before the next status read lands.
  const [written, setWritten] = useState<ReadonlyMap<string, boolean>>(new Map());
  // That read replaces it, so a change made on another screen is not hidden.
  useEffect(() => setWritten(new Map()), [status.settledKeys]);
  const { current: undoable, offer, undo } = useUndo();
  const [expanded, setExpanded] = useState(false);
  const [ended, setEnded] = useState<boolean | null>(null);
  const [guest, setGuest] = useState(false);
  const [saveStats, setSaveStats] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [workingOut, setWorkingOut] = useState(() => needsWorkingOut(snapshot));
  const stopWorkingOut = useCallback(() => setWorkingOut(false), []);
  useEffect(() => {
    // Saved on showing, so a reload does not show it again.
    try {
      if (workingOut) window.localStorage.setItem(workedOutKey(game.id), "1");
    } catch {
      // Blocked or full storage only means the wait may show twice.
    }
  }, [game.id, workingOut]);

  const known = status.phase === "known";
  const isMarked = (payment: SettlementPaymentTransfer) => written.get(keyOf(payment)) ?? status.settledKeys.has(keyOf(payment));
  const markedKeys = new Set(plan.payments.filter(isMarked).map(keyOf));
  // What you get comes before what you pay, and the button takes the first row not ticked.
  const mine = plan.payments.filter(({ transfer }) => isPlayerInTransfer(transfer, me?.id ?? null))
    .sort((a, b) => Number(a.transfer.fromPlayerId === me?.id) - Number(b.transfer.fromPlayerId === me?.id));
  const unmarkedMine = mine.filter((payment) => !isMarked(payment));
  const toPay = unmarkedMine.filter(({ transfer }) => transfer.fromPlayerId === me?.id);
  const toGet = unmarkedMine.filter(({ transfer }) => transfer.toPlayerId === me?.id);
  const next = unmarkedMine[0];
  const missingDetails = plan.lockedEarlyCashOuts.length > plan.earlyPayments.length
    && plan.lockedEarlyCashOuts.some((item) => item.net_amount !== 0 && !plan.earlyPayments.some(({ earlyCashOut }) => earlyCashOut.id === item.id));
  const mineDone = Boolean(me) && known && !missingDetails && unmarkedMine.length === 0;
  const { open, left } = gameOpenState(snapshot, markedKeys);
  const closing = closesAt(snapshot);

  useEffect(() => {
    if (!known || !resolved) return;
    if (!mineDone || ended === null) { setEnded(mineDone); return; }
    if (ended) return;
    const timer = window.setTimeout(() => setEnded(true), END_SCREEN_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [ended, known, mineDone, resolved]);

  useEffect(() => {
    let active = true;
    void getCurrentUser().then((user) => { if (active) setGuest(Boolean(user?.is_anonymous)); }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  const { saving, save } = useMarkPayments(game.id, (payment, marked) => {
    setWritten((current) => new Map(current).set(keyOf(payment), marked));
    status.retry();
  });

  const focusHeading = () => document.getElementById("active-table-heading")?.focus();
  // Set once something is marked, after which the view may change under the focus.
  const marking = useRef(false);

  async function mark(payments: SettlementPaymentTransfer[]) {
    marking.current = true;
    const saved = await save(payments, true);
    const [first] = saved;
    if (!first) return;
    const { fromPlayerId, toPlayerId, from, to, amount } = first.transfer;
    offer({
      message: saved.length > 1 ? `Marked ${saved.length} payments`
        : fromPlayerId === me?.id ? `Paid ${to} ${formatMoney(amount)}`
        : toPlayerId === me?.id ? `Got ${formatMoney(amount)} from ${from}`
        : `${from} paid ${to}`,
      undo: async () => { await save(saved, false); },
    });
  }

  const toggle = (payment: SettlementPaymentTransfer) => void (isMarked(payment) ? save([payment], false) : mark([payment]));
  const marked = plan.payments.filter(isMarked).length;

  const summaryText = () => buildSummaryText({
    game,
    transfers: plan.transfers,
    earlyCashOutTransfers: plan.earlyPayments.map(({ transfer }) => transfer),
    earlyPaymentStatuses: plan.earlyPayments.map((payment) => paymentRecordStatus(status, keyOf(payment))),
    finalPaymentStatuses: plan.transfers.map((transfer) => paymentRecordStatus(status, settlementPaymentKey(plan.mode, transfer))),
    earlyPaymentDetailsNotice: missingDetails ? missingEarlyPaymentDetails : undefined,
    nets: plan.fullNightNets,
    mode: plan.mode,
    bankName: plan.bankName,
    totalBoughtIn: totalPot(snapshot),
    discrepancyAllocation: plan.allocation,
    discrepancyAmount: plan.allocation ? Math.abs(plan.difference) : 0,
    beforeDiscrepancyNets: plan.rawNets,
  });

  // Drawn before the tap: iPhones refuse a share that starts too late after one.
  const picture = useRef<File | null>(null);
  const results = [...plan.fullNightNets].sort((a, b) => b.net - a.net);
  const pictureOf = JSON.stringify([game.name, game.ended_at ?? game.created_at, results.map(({ name, net }) => ({ name, net }))]);
  useEffect(() => {
    if (!navigator.canShare) return;
    let active = true;
    const [gameName, date, rows] = JSON.parse(pictureOf);
    picture.current = null;
    void drawResults({ gameName, date: new Date(date), results: rows })
      .then((file) => { if (active) picture.current = file; })
      // Without it the results are shared as text.
      .catch(() => undefined);
    return () => { active = false; };
  }, [pictureOf]);

  async function share() {
    const text = summaryText();
    if (navigator.share) {
      try {
        const files = picture.current ? [picture.current] : [];
        await navigator.share({ title: `${game.name} · Mainpot`, text, ...(files.length && navigator.canShare({ files }) ? { files } : {}) });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    try {
      await copyText(text);
      toast("Results copied", "success");
    } catch {
      toast("Couldn't share the results.", "error");
    }
  }

  async function fixACount() {
    setReopening(true);
    try {
      // The room follows the game back to the count by itself.
      await reopenCount(game.id);
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not reopen the count, try again.", "error");
      setReopening(false);
    }
  }

  function playAgain() {
    if (isHost) trackProductOpsEvent("host.returned_to_create", {}, game.id);
    navigateToFreshAppPage(`/create?name=${encodeURIComponent(game.name)}&buyin=${game.buy_in_amount}`);
  }

  // The host may take the lock back until the game closes by time, but not under a marked payment.
  const canFix = isHost && known && !closedByTime(snapshot);
  const fixBlocked = plan.payments.some((payment) => payment.mode !== "early_exit" && isMarked(payment));

  const expiry = !usingLocalStorage() && game.host_is_anonymous && game.expires_at ? new Date(game.expires_at) : null;
  const myNet = plan.fullNightNets.find((item) => item.playerId === me?.id)?.net ?? 0;
  const putIn = me ? playerInvested(snapshot, me.id) : 0;
  const finishedWith = me ? getPlayerCashOut(snapshot, me.id)?.amount ?? 0 : 0;
  const played = Boolean(me) && (putIn > 0 || finishedWith > 0);
  const adjustment = round2(myNet - (plan.rawNets.find((item) => item.playerId === me?.id)?.net ?? myNet));
  const totals = `You put in ${formatMoney(putIn)}`;
  const owes = sum(toPay);
  const gets = sum(toGet);
  // Owed and owing at once: the bigger of the two leads.
  const both = toPay.length && toGet.length ? (gets > owes ? "gets" : "owes") : null;
  // Everything goes through you, in and out: collect first, then pay out.
  const collector = plan.mode === "bank" && game.settlement_bank_player_id === me?.id && mine.length === plan.payments.length
    && mine.some(({ transfer }) => transfer.toPlayerId === me?.id) && mine.some(({ transfer }) => transfer.fromPlayerId === me?.id);
  const heading = collector && next ? (toGet.length ? `Collect ${formatMoney(gets)}` : `Pay out ${formatMoney(owes)}`)
    : both === "gets" ? `You get ${formatMoney(gets)}`
    : toPay.length ? `You owe ${formatMoney(owes)}`
    : toGet.length ? `You’re getting ${formatMoney(gets)}`
    : marked === plan.payments.length ? "All paid" : "You’re square";
  const also = collector ? (toGet.length && toPay.length ? `Then pay out ${formatMoney(owes)}` : null)
    : both === "gets" ? `You also owe ${toPay.length === 1 ? `${toPay[0].transfer.to} ` : ""}${formatMoney(owes)}`
    : both === "owes" ? `${toGet.length === 1 ? `${toGet[0].transfer.from} also owes you` : "You also get"} ${formatMoney(gets)}`
    : null;
  // A closed game has nothing left to do, whatever was ticked or can be read.
  const closed = closedByTime(snapshot);
  const showEnd = closed || (ended ?? mineDone);
  useEffect(() => { if (showEnd && marking.current && document.activeElement === document.body) focusHeading(); }, [showEnd]);
  const result = showEnd || (!me && resolved);
  const offerStats = guest && me && (isHost || !game.host_is_anonymous);
  // With nothing left to pay the result stands alone, and an open game keeps one link back to its list.
  const paidUp = known && marked === plan.payments.length && !missingDetails;
  const showPayments = !result || (!closed && (plan.payments.length ? expanded || !paidUp : missingDetails));
  const paymentsLink = result && !closed && !showPayments && plan.payments.length > 0;
  const link = "app-link min-h-11";

  // Straight under the line Ace stands on, which is then its top line too.
  const underAce = !result && mine.length <= 1;
  // Nothing is listed twice: your own stay out while the top list or the button has them.
  const listed = !result && (mine.length > 1 || next) ? plan.payments.filter((payment) => !mine.includes(payment)) : plan.payments;
  const count = !known ? "Payments" : marked === plan.payments.length ? "Paid up"
    : `${marked} of ${plan.payments.length} ${plan.payments.length === 1 ? "payment" : "payments"} done`;
  const countRow = "flex min-h-12 w-full items-center justify-between gap-3 text-left text-gray-600";
  // It marks every payment, your own too, so with nothing to open it needs no See all.
  const markAll = isHost && known && left > 0 && (listed.length ? expanded : unmarkedMine.length > 1);
  const markRest = () => void mark(plan.payments.filter((payment) => !isMarked(payment)));
  const paymentsSection = (
    <section id="payment-ledger" aria-label="All payments" className={underAce || !listed.length ? "" : "mt-4"}>
      {!plan.payments.length ? null : listed.length ? (
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
          className={`${countRow} focus-visible:outline-2 focus-visible:outline-(--ante-accent)`}>
          <span>{count}</span>
          <span className="app-link shrink-0">{expanded ? "Hide" : "See all"}</span>
        </button>
      ) : (
        <div className={countRow}>
          <p>{count}</p>
          {markAll ? <button type="button" disabled={saving} onClick={markRest} className={`${link} shrink-0 disabled:opacity-60`}>Mark all</button> : null}
        </div>
      )}
      {known && open && left > 0 && closing ? (
        <p className="text-sm text-gray-600">The game closes when everyone’s paid, or by itself on {closingDay(closing)}.</p>
      ) : null}
      {canFix && fixBlocked ? <p className="mt-2 text-sm text-gray-600">To fix a count, unmark the paid payments first.</p> : null}
      {expanded && listed.length ? isHost ? (
        <>
          <p className="mt-3 mb-1 text-sm text-gray-600">You’re the host, so you can mark anyone’s.</p>
          <ul aria-label="Everyone’s payments" className="ante-table">
            {listed.map((payment) => (
              <CheckRow key={keyOf(payment)} payment={payment} label={<><bdi>{payment.transfer.from}</bdi> to <bdi>{payment.transfer.to}</bdi></>}
                checked={isMarked(payment)} disabled={!known} saving={saving} onToggle={() => toggle(payment)} />
            ))}
          </ul>
        </>
      ) : (
        <ul aria-label="Everyone’s payments" className="ante-table">
          {listed.map((payment) => mine.includes(payment) ? (
            // Your own stays yours to take back, also after a reload.
            <CheckRow key={keyOf(payment)} payment={payment} label={<><bdi>{payment.transfer.from}</bdi> pays <bdi>{payment.transfer.to}</bdi></>}
              checked={isMarked(payment)} disabled={!known} saving={saving} onToggle={() => toggle(payment)} />
          ) : (
            <li key={keyOf(payment)} className="flex min-h-(--ante-row) flex-wrap content-center items-baseline justify-between gap-x-3 py-2">
              <span className="min-w-0 wrap-anywhere"><bdi>{payment.transfer.from}</bdi> pays <bdi>{payment.transfer.to}</bdi> {formatMoney(payment.transfer.amount)}</span>
              <span className={`text-sm font-semibold ${isMarked(payment) ? "text-(--ante-accent)" : "text-gray-600"}`}>
                {!known ? paymentRecordStatus(status, keyOf(payment)) : isMarked(payment) ? "✓ Paid" : "Not yet"}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {markAll && listed.length ? (
        <Button variant="secondary" fullWidth className="mt-2" disabled={saving} onClick={markRest}>Mark all</Button>
      ) : null}
      {missingDetails ? <p className="mt-2 text-sm text-amber-900">{missingEarlyPaymentDetails}</p> : null}
    </section>
  );

  // With only your own rows, they scroll alone and what follows stays in view.
  const own = !result && mine.length > 1 && !listed.length;
  const under = (
    <>
      {showPayments ? paymentsSection : null}
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        {paymentsLink ? <button type="button" onClick={() => setExpanded(true)} className={link}>Payments</button> : null}
        {canFix && !fixBlocked ? <button type="button" disabled={reopening} onClick={() => void fixACount()} className={`${link} disabled:opacity-60`}>Fix a count</button> : null}
      </div>
      {expiry ? (
        <p className="mt-2 text-sm text-gray-600">
          Guest room access ends <time dateTime={expiry.toISOString()}>{expiry.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</time>.
        </p>
      ) : null}
    </>
  );

  if (workingOut && !isHost && !closed) return <WorkingOut ready={resolved && status.phase !== "loading"} onDone={stopWorkingOut} />;

  const playedOn = new Date(game.ended_at ?? game.created_at);
  return (
    <main id="main-content" tabIndex={-1} className="mx-auto flex h-[calc(100dvh-var(--safe-area-top))] w-full max-w-md flex-col wrap-anywhere focus:outline-none lg:max-w-[32rem] lg:pt-[calc(7vh-1rem)]">
      <div className="shrink-0 px-5">
        <PageHeader title={game.name} back="/" backLabel="Back" onBack={backToOrigin}
          detail={playedOn.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(playedOn.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) })}
          action={known || result ? (
            <button type="button" aria-label="Share results" onClick={() => void share()} className="-mr-2.5 grid size-11 shrink-0 place-items-center rounded-lg text-gray-600">
              <Share2 aria-hidden className="size-5" />
            </button>
          ) : null} />
      </div>
      <div className="min-h-0 shrink overflow-y-auto px-5 lg:shrink-0">
        {!status.canMutate && !closed ? <div className="my-3"><PaymentStatusNotice status={status} /></div> : null}
        {!me && resolved ? (
          <h1 id="active-table-heading" tabIndex={-1} className="mt-2 text-gray-600">You weren’t seated at this table.</h1>
        ) : showEnd ? (
          <>
            {/* He stands on the line under the result. */}
            <div className="ante-floor flex flex-wrap items-end justify-between gap-x-3 pt-[calc(var(--ante-room)/2)]">
              <div className="min-w-min flex-1 pb-(--ante-room)">
                <h1 id="active-table-heading" tabIndex={-1} className="app-display-title text-[min(2.75rem,11.25vw)] leading-tight whitespace-nowrap tabular-nums lg:text-6xl">
                  {!played ? "All done" : myNet > 0 ? `Up ${formatMoney(myNet)}` : myNet < 0 ? `Down ${formatMoney(-myNet)}` : "Even"}
                </h1>
                {played ? <p className="text-gray-600">{totals}, finished with {formatMoney(finishedWith)}.</p> : null}
              </div>
              <Ace pose={myNet > 0 ? "won" : myNet < 0 ? "lost" : "neutral"} entrance="react" tappable className="h-[124px] w-[108px] shrink-0 max-[359px]:h-[101px] max-[359px]:w-[88px]"
                label={myNet > 0 ? "Ace jumps for joy" : myNet < 0 ? "Ace slumps" : undefined} />
            </div>
          </>
        ) : (
          <>
            {/* He peeks up from behind the line under what is owed. */}
            <h1 id="active-table-heading" tabIndex={-1} className="app-display-title text-[min(2.375rem,9.4vw)] leading-tight tabular-nums lg:text-5xl">{known ? heading : "Your payments"}</h1>
            <div className="ante-floor flex items-end gap-3">
              <div className="min-w-0 flex-1 pb-(--ante-room)">
                {also ? <p className="font-semibold">{also}</p> : null}
                {collector && next ? <p>Everyone pays through you.</p> : null}
                {played ? <p className="text-gray-600">{totals} and finished with {formatMoney(finishedWith)}.</p> : null}
                {!collector && next && mine.length > 1 ? <p className="text-gray-600">{next.transfer.fromPlayerId === me?.id ? "Mark it paid when you’re done." : "Mark it when it arrives."}</p> : null}
              </div>
              <AcePeek pose={mineDone ? "glad" : "neutral"} />
            </div>
          </>
        )}
      </div>

      {/* Never under about two and a half rows: with large text the title gives way first. */}
      <ScrollList data-room-scroll className={`relative px-5 ${own ? "min-h-[min(7.5rem,25dvh)] flex-[0_100000_auto]" : "min-h-[min(10rem,25dvh)] flex-1 pb-2 lg:flex-[0_1_auto]"}`}>
        {/* One payment needs only the button below. */}
        {!result && mine.length > 1 ? (
          <ul aria-label="Your payments" className="ante-rows">
            {mine.map((payment) => (
              <CheckRow key={keyOf(payment)} payment={payment} label={payment.transfer.fromPlayerId === me?.id ? `Pay ${payment.transfer.to}` : `From ${payment.transfer.from}`}
                checked={isMarked(payment)} disabled={!known} saving={saving} onToggle={() => toggle(payment)} />
            ))}
          </ul>
        ) : null}
        {showEnd && Math.abs(adjustment) >= 0.005 ? <p className="mt-2 text-sm text-gray-600">Includes {signed(adjustment)} from splitting the count difference.</p> : null}
        {showEnd && me && !closed ? (
          <div className="mt-4 mb-2 empty:hidden">
            <RoomSectionBoundary key={game.id} gameId={game.id} name="Feedback">
              <GameRating key={game.id} gameId={game.id} />
            </RoomSectionBoundary>
          </div>
        ) : null}
        {result ? (
          // The line under the result is already the first row's.
          <ul aria-label="Results" className={me ? "ante-rows" : "ante-table mt-4"}>
            {results.map((item) => (
              <li key={item.playerId} className="flex min-h-(--ante-row) items-center justify-between gap-3 py-2 lg:text-xl">
                <span className="min-w-0"><bdi>{item.name}</bdi>{item.playerId === me?.id ? " (you)" : ""}</span>
                <span className="shrink-0 font-semibold whitespace-nowrap tabular-nums">{signed(item.net)}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {own ? null : under}
      </ScrollList>
      {own ? <div className="min-h-18 flex-[1_100_auto] overflow-y-auto px-5 pb-2 lg:flex-none">{under}</div> : null}

      <SyncNoticeSlot />

      <div className="max-h-[50dvh] shrink-0 overflow-y-auto overscroll-contain px-5 pt-1 pb-[calc(0.875rem+env(safe-area-inset-bottom))]">
        <ToastSlot />
        <div role="status">
          {saving ? <p className="mb-2 text-center text-sm text-gray-600">Saving…</p> : null}
          {undoable ? (
            <div className="mb-2 flex min-h-[50px] items-center justify-between gap-3 rounded-xl bg-gray-950 pr-1.5 pl-4 text-white">
              <span className="min-w-0 wrap-anywhere">{undoable.message}</span>
              <button type="button" disabled={saving} onClick={() => void undo()} className="min-h-11 shrink-0 rounded-lg px-3 font-bold focus-visible:outline-2 focus-visible:outline-white disabled:opacity-60">Undo</button>
            </div>
          ) : null}
        </div>
        {result ? (
          <div className="flex flex-wrap gap-2">
            {/* A guest host's game is deleted when it expires, with everyone's results. */}
            {offerStats ? <Button className="h-[54px]! flex-1" onClick={() => setSaveStats(true)}>Save my stats</Button> : null}
            <Button variant={closed && !offerStats ? "primary" : "secondary"} className="h-[54px]! flex-1" onClick={playAgain}>Play again</Button>
          </div>
        ) : next ? (
          <Button fullWidth className="h-auto! min-h-[54px] py-2" loading={saving} disabled={!known} // The button is disabled while saving, which drops its focus.
            onClick={() => void mark([next]).then(focusHeading)}>
            {next.transfer.fromPlayerId === me?.id
              ? `I paid ${next.transfer.to} ${formatMoney(next.transfer.amount)}`
              : `I got ${formatMoney(next.transfer.amount)} from ${next.transfer.from}`}
          </Button>
        ) : null}
      </div>

      {saveStats ? (
        <Sheet title="Save your stats" onClose={() => setSaveStats(false)}>
          <p className="mt-1 mb-4 text-gray-600">
            {!played ? "" : myNet === 0 ? "You finished even tonight. " : `You’re ${myNet < 0 ? "down" : "up"} ${formatMoney(Math.abs(myNet))} tonight. `}Keep your history and see how you do over time.
          </p>
          <SignInForm next={`/game/${game.code}`} heading={false} />
        </Sheet>
      ) : null}
    </main>
  );
}
