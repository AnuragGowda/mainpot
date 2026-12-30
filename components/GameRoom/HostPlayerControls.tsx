"use client";

import { useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import Button from "@/components/ui/Button";
import Sheet from "@/components/ui/Sheet";
import Input from "@/components/ui/Input";
import { addBuyIn, addHostPlayer, requestEarlyCashOut } from "@/lib/data";
import { formatMoney, round2 } from "@/lib/format";
import { validateCurrencyAmount } from "@/lib/currency-input";
import { playerVerifiedInvested } from "@/lib/game";
import { PLAYER_NAME_MAX_LENGTH } from "@/lib/name-validation";
import { randomUUID } from "@/lib/session";
import { calculateEarlyCashOutNet, getEarlyCashOutCarry } from "@/lib/settlement";
import HostManagedSeatClaimLink from "./HostManagedSeatClaimLink";
import RoomAmountInput, { moveAmountCaret } from "./RoomAmountInput";
import { isSupabaseConfigured } from "@/lib/supabase";
import { restorePlayerToTable } from "@/lib/seat-recovery";
import type { GameSnapshot, Player } from "@/lib/types";

function FormSheet({ title, description, busy, error, submitLabel, onSubmit, onClose, children, footer }: {
  title: string;
  description: string;
  busy: boolean;
  error: string;
  submitLabel: string;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <Sheet title={title} onClose={onClose} busy={busy}>
      <p className="mt-1 text-gray-600">{description}</p>
      <form onSubmit={onSubmit} className="mt-4 space-y-4" noValidate>
        {children}
        {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : null}
        <Button type="submit" fullWidth className="h-12!" loading={busy}>{submitLabel}</Button>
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
  return <FormSheet title="Add a player" description="You’ll manage their entries. They don’t need a phone or account."
    busy={busy} error={error} submitLabel="Add player" onSubmit={submit} onClose={onClose}>
    <Input label="Player name" data-autofocus value={name} onChange={(event) => setName(event.target.value)} maxLength={PLAYER_NAME_MAX_LENGTH} autoComplete="off" disabled={busy} />
    <RoomAmountInput label="Opening buy-in" inputMode="decimal" value={amount} onChange={(event) => { setAmount(event.target.value); setError(""); }} disabled={busy} />
    <p className="text-xs leading-5 text-gray-500">Recorded as host-confirmed. Enter 0 if they haven’t bought in yet.</p>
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

/** Everything the host does for one seat: custom amounts, cash-out, claim link, advances and removal. */
export function ManagePlayerSheet({ snapshot, player, currentPlayerId, onSaved, onRemovePlayer, onMarkRepaid, onClose }: {
  snapshot: GameSnapshot;
  player: Player;
  currentPlayerId: string;
  onSaved: () => Promise<void>;
  onRemovePlayer: (playerId: string) => Promise<void>;
  onMarkRepaid: (buyInId: string) => Promise<void>;
  onClose: () => void;
}) {
  const [someoneElse, setSomeoneElse] = useState(false);
  const [lender, setLender] = useState("");
  // null until asked, so only a return from the question moves focus back.
  const [removing, setRemoving] = useState<boolean | null>(null);
  const self = player.id === currentPlayerId;
  const lenders = snapshot.players.filter((item) => item.id !== player.id && !item.left_at);
  const advances = snapshot.buyIns.filter((item) => item.player_id === player.id && item.fronted_by_player_id);
  const [mode, setMode] = useState<"buy-in" | "cash-out">("buy-in");
  const [amount, setAmount] = useState(String(snapshot.game.buy_in_amount));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [buyInError, setBuyInError] = useState("");
  const request = useRef<{ signature: string; key: string; type: "buy_in" | "rebuy" } | null>(null);
  const inFlight = useRef(false);
  const amountInput = useRef<HTMLInputElement>(null);
  const pendingCashOut = snapshot.earlyCashOuts.some((item) => item.player_id === player.id && item.status === "requested");
  const locked = snapshot.earlyCashOuts.some((item) => item.player_id === player.id && item.status === "locked");
  const hasBuyIn = snapshot.buyIns.some((item) => item.player_id === player.id);
  const previewFinalStack = Number(amount);
  const hasCashOutPreview = mode === "cash-out" && !validateCurrencyAmount(amount);
  const verifiedInvested = playerVerifiedInvested(snapshot, player.id);
  const previewNet = hasCashOutPreview
    ? round2(calculateEarlyCashOutNet(snapshot.buyIns, player.id, previewFinalStack)
        + getEarlyCashOutCarry(snapshot.earlyCashOuts, player.id))
    : null;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    // The native input holds the latest keystroke even if a submit immediately
    // follows it before React has committed the controlled-state update.
    const submittedAmount = amountInput.current?.value ?? amount;
    const parsed = Number(submittedAmount);
    const amountError = validateCurrencyAmount(submittedAmount, { allowZero: mode === "cash-out" });
    if (amountError) {
      if (mode === "buy-in") {
        setBuyInError(amountError);
        amountInput.current?.focus({ preventScroll: true });
        amountInput.current?.scrollIntoView({ block: "center", behavior: "instant" });
      } else {
        setError(amountError);
      }
      return;
    }
    if (locked || player.left_at || (mode === "cash-out" && pendingCashOut)) { setError("This player already has a cash-out. Review it at the table."); return; }
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      if (mode === "buy-in") {
        const frontedBy = someoneElse ? lender : null;
        if (someoneElse && !lender) { setError("Choose who paid."); return; }
        const signature = JSON.stringify([mode, round2(parsed), frontedBy]);
        if (request.current?.signature !== signature) request.current = { signature, key: randomUUID(), type: hasBuyIn ? "rebuy" : "buy_in" };
        await addBuyIn(snapshot.game.id, player.id, round2(parsed), request.current.type, frontedBy, request.current.key);
      } else {
        await requestEarlyCashOut(snapshot.game.id, player.id, round2(parsed));
      }
      onClose();
      await onSaved();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not save this entry. Try again."); }
    finally { inFlight.current = false; setBusy(false); }
  }
  const closed = locked || Boolean(player.left_at);
  const footer = (
    <div className="mt-4 space-y-2 empty:hidden">
      {advances.map((entry) => (
        <Button key={entry.id} variant="secondary" fullWidth className="h-auto! min-h-11 py-2" onClick={() => void onMarkRepaid(entry.id)}>
          Mark {formatMoney(entry.amount)} to {snapshot.players.find((item) => item.id === entry.fronted_by_player_id)?.name} repaid
        </Button>
      ))}
      {isSupabaseConfigured && !pendingCashOut && !closed ? <HostManagedSeatClaimLink gameId={snapshot.game.id} gameCode={snapshot.game.code} player={player} /> : null}
      {!player.is_host && !player.left_at ? (removing ? (
        <div role="group" aria-label={`Remove ${player.name}?`}>
          <p className="mb-2 text-sm text-gray-700">Their buy-ins and cash-out will be removed from this game.</p>
          <div className="flex gap-2">
            <Button variant="danger" className="flex-1" onClick={() => { onClose(); void onRemovePlayer(player.id); }}>Remove {player.name}</Button>
            <Button variant="secondary" className="flex-1" autoFocus onClick={() => setRemoving(false)}>Keep</Button>
          </div>
        </div>
      ) : (
        <Button variant="ghost" fullWidth className="text-red-700!" autoFocus={removing === false} onClick={() => setRemoving(true)}>Remove player</Button>
      )) : null}
    </div>
  );
  if (closed) {
    return <Sheet title={player.name} onClose={onClose}>
      <p className="mt-1 text-gray-600">{locked ? "This player has cashed out." : "This player has left the table."}</p>
      {footer}
    </Sheet>;
  }
  return <FormSheet title={player.name} description={mode === "buy-in" ? "Added straight to the ledger." : "Enter their final stack, then confirm the early cash-out at the table."}
    busy={busy} error={error} submitLabel={mode === "buy-in" ? "Add" : "Review cash-out"} onSubmit={submit} onClose={onClose} footer={footer}>
    {!self && !player.is_host ? (
      <div className="grid grid-cols-2 gap-1 rounded-lg bg-(--ante-soft) p-1" role="group" aria-label="Entry type">
        {(["buy-in", "cash-out"] as const).map((value) => <button key={value} type="button" aria-pressed={mode === value} disabled={busy || (value === "cash-out" && pendingCashOut)}
          onClick={() => { setMode(value); setAmount(value === "buy-in" ? String(snapshot.game.buy_in_amount) : ""); setBuyInError(""); setError(""); }}
          className={`min-h-11 rounded-md font-semibold focus-visible:outline-2 disabled:opacity-50 ${mode === value ? "bg-white text-gray-950" : "text-gray-600"}`}>
          {value === "buy-in" ? "Buy-in" : "Cash out early"}
        </button>)}
      </div>
    ) : null}
    <RoomAmountInput
      ref={amountInput}
      label={mode === "buy-in" ? "Amount" : "Final stack"}
      inputMode="decimal"
      onKeyDown={mode === "buy-in" ? moveAmountCaret : undefined}
      value={amount}
      error={buyInError}
      onChange={(event) => { setAmount(event.target.value); setBuyInError(""); setError(""); }}
      disabled={busy}
    />
    {mode === "buy-in" && lenders.length ? (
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
    {mode === "cash-out" && previewNet != null ? (
      <p className="font-semibold">
        In for {formatMoney(verifiedInvested)}, net {previewNet > 0 ? "+" : previewNet < 0 ? "−" : ""}{formatMoney(Math.abs(previewNet))}
      </p>
    ) : null}
    {pendingCashOut ? <p className="text-sm text-gray-600">An early cash-out is already waiting for review.</p> : null}
  </FormSheet>;
}
