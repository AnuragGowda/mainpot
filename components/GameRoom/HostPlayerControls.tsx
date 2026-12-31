"use client";

import { useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import Button from "@/components/ui/Button";
import Sheet from "@/components/ui/Sheet";
import Input from "@/components/ui/Input";
import { addBuyIn, addHostPlayer, undoEarlyCashOut } from "@/lib/data";
import { settlementPaymentKey } from "@/lib/payments";
import type { SettlementPaymentStatusState } from "@/lib/use-settlement-payment-status";
import { copyText } from "@/lib/clipboard";
import { mintHostManagedSeatClaim, seatClaimUrl } from "@/lib/seat-claim";
import { formatMoney, hostOwes, round2 } from "@/lib/format";
import { validateCurrencyAmount } from "@/lib/currency-input";
import { PLAYER_NAME_MAX_LENGTH } from "@/lib/name-validation";
import { randomUUID } from "@/lib/session";
import { calculateEarlyCashOutNet, getEarlyCashOutCarry, getEarlyCashOutTransfer, laterLeaver } from "@/lib/settlement";
import RoomAmountInput, { moveAmountCaret } from "./RoomAmountInput";
import { isSupabaseConfigured } from "@/lib/supabase";
import { restorePlayerToTable } from "@/lib/seat-recovery";
import type { EarlyCashOut, GameSnapshot, Player } from "@/lib/types";
import { playerVerifiedInvested } from "@/lib/game";

function FormSheet({ title, description, busy, error, submitLabel, blocked, onSubmit, onClose, children, footer }: {
  title: string;
  description?: string;
  busy: boolean;
  error: string;
  submitLabel: string;
  blocked?: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <Sheet title={title} onClose={onClose} busy={busy}>
      {description ? <p className="mt-1 text-gray-600">{description}</p> : null}
      <form onSubmit={onSubmit} className="mt-4 space-y-4" noValidate>
        {children}
        {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : null}
        <Button type="submit" fullWidth className="h-12!" loading={busy} disabled={blocked}>{submitLabel}</Button>
      </form>
      {footer}
    </Sheet>
  );
}

export function AddPlayerSheet({ snapshot, onSaved, onClose }: { snapshot: GameSnapshot; onSaved: () => Promise<void>; onClose: () => void }) {
  const [name, setName] = useState("");
  const [amount, setAmount] = useState(String(snapshot.game.buy_in_amount));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<{ signature: string; key: string } | null>(null);
  const inFlight = useRef(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    if (!amount.trim()) { setError("Enter an opening buy-in, or 0 to add it later."); return; }
    const amountError = validateCurrencyAmount(amount);
    if (amountError) { setError(amountError); return; }
    inFlight.current = true;
    setBusy(true);
    setError("");
    const signature = JSON.stringify([name.trim(), round2(Number(amount))]);
    if (request.current?.signature !== signature) request.current = { signature, key: randomUUID() };
    try {
      await addHostPlayer(snapshot.game.id, name, Number(amount), request.current.key);
      // A refresh failure must not offer to submit an already-committed player again.
      onClose();
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add the player. Try again.");
    } finally { inFlight.current = false; setBusy(false); }
  }
  return <FormSheet title="Add a player" description="You’ll keep track for them. No phone needed."
    busy={busy} error={error} submitLabel="Add player" onSubmit={submit} onClose={onClose}>
    <Input label="Player name" data-autofocus value={name} onChange={(event) => setName(event.target.value)} maxLength={PLAYER_NAME_MAX_LENGTH} autoComplete="off" disabled={busy} />
    <RoomAmountInput label="Opening buy-in" inputMode="decimal" value={amount} onChange={(event) => { setAmount(event.target.value); setError(""); }} disabled={busy} />
    <p className="text-sm text-gray-600">Not bought in yet? Put 0.</p>
  </FormSheet>;
}

export function ReturnToTableButton({ snapshot, player, onSaved }: { snapshot: GameSnapshot; player: Player; onSaved: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const hasUnresolvedEarlyExit = snapshot.earlyCashOuts.some(
    (item) => item.player_id === player.id && (item.status === "requested" || item.status === "locked"),
  );

  if (
    !player.left_at
    || player.is_host
    || snapshot.game.status !== "active"
    || hasUnresolvedEarlyExit
  ) return null;

  async function restore() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      await restorePlayerToTable(snapshot.game.id, player.id);
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not return this player to the table.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return <div className="flex shrink-0 flex-col items-end gap-1">
    <Button type="button" variant="secondary" size="sm" loading={busy} onClick={restore}
      aria-label={`Return ${player.name} to table`} className="whitespace-nowrap">
      Return to table
    </Button>
    {error ? <p role="alert" className="max-w-44 text-right text-xs leading-4 text-red-700">{error}</p> : null}
  </div>;
}

/** An early cash-out is for a seated player with money in; the host hands over first. */
export function canCashOut(snapshot: GameSnapshot, player: Player) {
  return !player.is_host && !player.left_at
    && snapshot.buyIns.some((entry) => entry.player_id === player.id)
    && !snapshot.earlyCashOuts.some((item) => item.player_id === player.id && item.status !== "cancelled");
}

/** The host's number for a player's chips, to cash them out or to correct what they sent. */
export function CashOutSheet({ snapshot, player, request, onCashOut, onClose }: {
  snapshot: GameSnapshot;
  player: Player;
  /** The leave request being corrected. */
  request?: EarlyCashOut;
  onCashOut: (player: Player, chips: number) => Promise<void>;
  onClose: () => void;
}) {
  const [amount, setAmount] = useState(request ? String(request.cash_out_amount) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const waiting = snapshot.buyIns.some((entry) => !entry.verified
    && (entry.player_id === player.id || entry.fronted_by_player_id === player.id));
  const net = amount && !validateCurrencyAmount(amount)
    ? round2(calculateEarlyCashOutNet(snapshot.buyIns, player.id, Number(amount))
        + getEarlyCashOutCarry(snapshot.earlyCashOuts, player.id))
    : null;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || waiting) return;
    const invalid = validateCurrencyAmount(amount);
    if (invalid) { setError(invalid); return; }
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      await onCashOut(player, round2(Number(amount)));
      onClose();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not cash out. Try again."); }
    finally { inFlight.current = false; setBusy(false); }
  }

  return <FormSheet title={request ? `${player.name}’s chips` : `Cash out ${player.name}`} description={request ? undefined : "Enter their chips. You two settle up now."}
    busy={busy} error={error} submitLabel={request ? "Save" : "Cash out"} blocked={waiting} onSubmit={submit} onClose={onClose}>
    <RoomAmountInput label="Chips" data-autofocus inputMode="decimal" value={amount} disabled={busy}
      onChange={(event) => { setAmount(event.target.value); setError(""); }} />
    {waiting ? <p role="alert" className="text-sm text-amber-800">Answer {player.name}’s request first.</p> : null}
    {net != null ? (
      <p className="font-semibold">{hostOwes(player.name, net)}</p>
    ) : null}
  </FormSheet>;
}

function MenuRow({ label, hint, danger = false, onClick }: { label: string; hint?: string; danger?: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick}
      className={`flex min-h-[62px] w-full flex-col justify-center border-t border-(--ante-border) py-2 text-left focus-visible:outline-2 focus-visible:outline-(--ante-accent) ${danger ? "text-red-700" : ""}`}>
      <span className="text-lg font-semibold">{label}</span>
      {hint ? <span className="text-sm text-gray-600">{hint}</span> : null}
    </button>
  );
}

/** Hands a player the host added by name their seat, by a private link that works once. */
function MoveToPhone({ gameId, gameCode, player }: { gameId: string; gameCode: string; player: Player }) {
  const [link, setLink] = useState<string | null>(null);
  const [refused, setRefused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function send() {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      let url = link;
      if (!url) {
        url = seatClaimUrl(gameCode, (await mintHostManagedSeatClaim(gameId, player.id)).token);
        setLink(url);
      }
      if (navigator.share) {
        await navigator.share({ title: `Mainpot seat for ${player.name}`, url });
        setMessage("The link works for 15 minutes.");
      } else {
        await copyText(url);
        setMessage("Link copied. It works for 15 minutes.");
      }
      setRefused(false);
    } catch (error) {
      const name = (error as { name?: string }).name;
      // iPhones refuse a share that starts too long after the tap; the next tap has the link ready.
      if (name === "NotAllowedError") setRefused(true);
      else if (name !== "AbortError") setMessage(error instanceof Error ? error.message : "Could not make the link. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <MenuRow label={refused ? "Share link" : "Move to their phone"} hint="They keep their buy-ins" onClick={() => void send()} />
      <p role="status" className={message ? "pb-2 text-sm text-gray-600" : "sr-only"}>{message}</p>
    </>
  );
}

/** The one thing to do about someone who left early: take it back. */
function BringBackSheet({ snapshot, player, exit, paymentStatus, onSaved, onClose }: {
  snapshot: GameSnapshot;
  player: Player;
  exit: EarlyCashOut;
  paymentStatus: SettlementPaymentStatusState;
  onSaved: () => Promise<void>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const transfer = getEarlyCashOutTransfer(exit, snapshot.players);
  const paid = transfer && paymentStatus.settledKeys.has(settlementPaymentKey("early_exit", transfer));
  const later = laterLeaver(snapshot, exit);
  const blocked = paid ? "Untick the payment first." : later ? `Bring ${later.name} back first.` : null;

  async function bringBack() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      await undoEarlyCashOut(exit.id, exit.updated_at);
      onClose();
      await onSaved();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not bring them back. Try again."); }
    finally { inFlight.current = false; setBusy(false); }
  }

  return (
    <Sheet title={player.name} onClose={onClose} busy={busy}>
      <p className="mt-1 text-gray-600">Left with {formatMoney(exit.cash_out_amount)}</p>
      {error ? <p role="alert" className="mt-3 text-sm text-red-700">{error}</p> : null}
      {blocked ? <p className="mt-4">{blocked}</p> : (
        <Button fullWidth className="mt-4 h-12!" loading={busy} onClick={() => void bringBack()}>Bring {player.name} back</Button>
      )}
    </Sheet>
  );
}

/** Everything the host does for one seat, opened from the player's name. */
export function PlayerSheet({ snapshot, player, currentPlayerId, paymentStatus, onCashOut, onFix, onMakeHost, onSaved, onRemovePlayer, onMarkRepaid, onClose }: {
  snapshot: GameSnapshot;
  player: Player;
  currentPlayerId: string;
  paymentStatus: SettlementPaymentStatusState;
  onCashOut: () => void;
  /** Opens the log on this player's entries. */
  onFix: () => void;
  onMakeHost: (player: Player) => void;
  onSaved: () => Promise<void>;
  onRemovePlayer: (playerId: string) => Promise<void>;
  onMarkRepaid: (buyInId: string) => Promise<void>;
  onClose: () => void;
}) {
  const [view, setView] = useState<"menu" | "amount" | "remove" | "host">("menu");
  const [someoneElse, setSomeoneElse] = useState(false);
  const [lender, setLender] = useState("");
  const [amount, setAmount] = useState(String(snapshot.game.buy_in_amount));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [amountError, setAmountError] = useState("");
  const request = useRef<{ signature: string; key: string; type: "buy_in" | "rebuy" } | null>(null);
  const inFlight = useRef(false);
  const amountInput = useRef<HTMLInputElement>(null);
  const self = player.id === currentPlayerId;
  const lenders = snapshot.players.filter((item) => item.id !== player.id && !item.left_at);
  const advances = snapshot.buyIns.filter((item) => item.player_id === player.id && item.fronted_by_player_id);
  const pendingCashOut = snapshot.earlyCashOuts.some((item) => item.player_id === player.id && item.status === "requested");
  const hasBuyIn = snapshot.buyIns.some((item) => item.player_id === player.id);
  const closed = Boolean(player.left_at);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    // The native input holds the latest keystroke even if a submit immediately
    // follows it before React has committed the controlled-state update.
    const submitted = amountInput.current?.value ?? amount;
    const invalid = validateCurrencyAmount(submitted, { allowZero: false });
    if (invalid) {
      setAmountError(invalid);
      amountInput.current?.focus({ preventScroll: true });
      amountInput.current?.scrollIntoView({ block: "center", behavior: "instant" });
      return;
    }
    const frontedBy = someoneElse ? lender : null;
    if (someoneElse && !lender) { setError("Choose who paid."); return; }
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const parsed = round2(Number(submitted));
      const signature = JSON.stringify([parsed, frontedBy]);
      if (request.current?.signature !== signature) request.current = { signature, key: randomUUID(), type: hasBuyIn ? "rebuy" : "buy_in" };
      await addBuyIn(snapshot.game.id, player.id, parsed, request.current.type, frontedBy, request.current.key);
      onClose();
      await onSaved();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not save this entry. Try again."); }
    finally { inFlight.current = false; setBusy(false); }
  }

  const exit = snapshot.earlyCashOuts.find((item) => item.player_id === player.id && item.status === "locked");
  if (exit) {
    return <BringBackSheet snapshot={snapshot} player={player} exit={exit} paymentStatus={paymentStatus} onSaved={onSaved} onClose={onClose} />;
  }

  if (view === "amount" && !closed) {
    return <FormSheet title={player.name} description="Added straight to the ledger."
      busy={busy} error={error} submitLabel="Add" onSubmit={submit} onClose={onClose}>
      <RoomAmountInput ref={amountInput} label="Amount" data-autofocus inputMode="decimal" onKeyDown={moveAmountCaret} value={amount}
        error={amountError} disabled={busy} onChange={(event) => { setAmount(event.target.value); setAmountError(""); setError(""); }} />
      {lenders.length ? (
        <div className="space-y-2">
          <label className="flex min-h-11 items-center gap-3">
            <input type="checkbox" className="size-5 shrink-0 accent-(--ante-accent)" checked={someoneElse} disabled={busy}
              onChange={(event) => { setSomeoneElse(event.target.checked); setLender(""); setError(""); }} />
            <span>Someone else paid and {self ? "I still owe" : `${player.name} still owes`} them</span>
          </label>
          {someoneElse ? (
            <select aria-label="Who paid?" value={lender} disabled={busy} onChange={(event) => { setLender(event.target.value); setError(""); }}
              className="h-12 w-full rounded-lg border border-(--ante-field-border) bg-white px-3">
              <option value="">Choose a player</option>
              {lenders.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          ) : null}
        </div>
      ) : null}
    </FormSheet>;
  }

  if (view === "remove") {
    // Keyed so it opens afresh, with Cancel focused.
    return <Sheet key="remove" title={`Remove ${player.name}?`} onClose={onClose}>
      <p className="mt-1 text-gray-600">Their buy-ins and cash-out will be removed from this game.</p>
      <Button variant="secondary" fullWidth className="mt-4 h-12! text-red-700!" onClick={() => { onClose(); void onRemovePlayer(player.id); }}>Remove</Button>
      <Button variant="ghost" fullWidth className="mt-1" data-autofocus onClick={() => setView("menu")}>Cancel</Button>
    </Sheet>;
  }

  if (view === "host") {
    return <Sheet key="host" title={`Make ${player.name} the host?`} onClose={onClose}>
      <p className="mt-1 text-gray-600">They take over the table. Only they can give it back.</p>
      <Button fullWidth className="mt-4 h-12!" onClick={() => { onClose(); onMakeHost(player); }}>Make {player.name} host</Button>
      <Button variant="ghost" fullWidth className="mt-1" data-autofocus onClick={() => setView("menu")}>Cancel</Button>
    </Sheet>;
  }

  return (
    <Sheet title={player.name} onClose={onClose}>
      <p className="mt-1 mb-3 text-gray-600">
        {player.left_at ? "This player has left the table." : `In for ${formatMoney(playerVerifiedInvested(snapshot, player.id))}`}
      </p>
      {canCashOut(snapshot, player) ? <MenuRow label="Cash out" hint="They’re leaving now" onClick={onCashOut} /> : null}
      {pendingCashOut ? <p className="border-t border-(--ante-border) py-3 text-gray-600">They’re already asking to leave.</p> : null}
      {closed ? null : <MenuRow label="Add a different amount" onClick={() => setView("amount")} />}
      {snapshot.buyIns.some((item) => item.player_id === player.id && item.verified) ? <MenuRow label="Fix a buy-in" hint="Change or remove one" onClick={onFix} /> : null}
      {!closed && !player.is_host && player.session_id ? <MenuRow label="Make host" onClick={() => setView("host")} /> : null}
      {advances.map((entry) => (
        <MenuRow key={entry.id} label={`Mark ${formatMoney(entry.amount)} to ${snapshot.players.find((item) => item.id === entry.fronted_by_player_id)?.name} repaid`}
          onClick={() => void onMarkRepaid(entry.id)} />
      ))}
      {isSupabaseConfigured && !pendingCashOut && !closed && !player.is_host && !player.left_at && !player.user_id && !player.session_id ? (
        <MoveToPhone key={player.id} gameId={snapshot.game.id} gameCode={snapshot.game.code} player={player} />
      ) : null}
      {!player.is_host && !player.left_at ? <MenuRow label="Remove from game" danger onClick={() => setView("remove")} /> : null}
    </Sheet>
  );
}
