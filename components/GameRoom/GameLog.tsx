"use client";

import { useRef, useState } from "react";
import Button from "@/components/ui/Button";
import Sheet from "@/components/ui/Sheet";
import { addBuyIn } from "@/lib/data";
import { validateCurrencyAmount } from "@/lib/currency-input";
import { formatLogTime, type LogEntry } from "@/lib/game-log";
import { randomUUID } from "@/lib/session";
import RoomAmountInput, { moveAmountCaret, revealInvalidAmount } from "./RoomAmountInput";

interface GameLogProps {
  gameId: string;
  entries: LogEntry[];
  isHost: boolean;
  onEdit: (buyInId: string, amount: number, operationKey: string) => Promise<void>;
  onRemove: (buyInId: string) => Promise<void>;
  onRestored: () => Promise<void>;
  onClose: () => void;
}

/** Every ledger entry, newest first. Only the host gets controls. */
export default function GameLog({ gameId, entries, isHost, onEdit, onRemove, onRestored, onClose }: GameLogProps) {
  const [editing, setEditing] = useState<{ id: string; amount: string; key: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [amountError, setAmountError] = useState("");
  const amountInput = useRef<HTMLInputElement>(null);
  const inFlight = useRef(false);

  async function run(action: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
      setEditing(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save this change. Retry to safely continue.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <Sheet title="Game log" onClose={onClose} busy={busy}>
      {error && !editing ? <p role="alert" className="py-2 text-sm text-red-700">{error}</p> : null}
      <ol className="mt-1.5">
        {entries.map((entry) => {
          const { buyIn, restore } = entry;
          if (isHost && buyIn && editing?.id === entry.id) {
            const label = `${entry.text.split(/ (?:rebought|bought in for) /)[0]}’s ${buyIn.type === "rebuy" ? "rebuy" : "buy-in"}`;
            return (
              <li key={entry.id} className="border-t border-(--ante-border) py-3">
                <form noValidate onSubmit={(event) => {
                  event.preventDefault();
                  const invalid = validateCurrencyAmount(editing.amount, { allowZero: false });
                  if (invalid) {
                    setAmountError(invalid);
                    return revealInvalidAmount(amountInput.current);
                  }
                  void run(() => onEdit(buyIn.id, Number(editing.amount), editing.key));
                }}>
                  <p className="mb-2.5 font-semibold">{label}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="max-w-full" style={{ width: `max(6rem, ${editing.amount.length + 4}ch)` }}>
                      <RoomAmountInput ref={amountInput} error={amountError} type="number" min={0.01} step={0.01}
                        onStep={(amount) => setEditing({ id: entry.id, amount, key: randomUUID() })}
                        aria-label={`${label} amount`} inputMode="decimal" autoFocus onFocus={(event) => event.target.select()}
                        onKeyDown={moveAmountCaret} value={editing.amount} disabled={busy}
                        onChange={(event) => { setEditing({ id: entry.id, amount: event.target.value, key: randomUUID() }); setError(""); setAmountError(""); }} />
                    </div>
                    <Button type="submit" className="flex-1 px-2! whitespace-nowrap" loading={busy}>Save</Button>
                    <Button variant="secondary" className="flex-1 px-2! whitespace-nowrap" disabled={busy} onClick={() => void run(() => onRemove(buyIn.id))}>Remove</Button>
                  </div>
                  {error ? <p role="alert" className="mt-2 text-sm text-red-700">{error}</p> : null}
                </form>
              </li>
            );
          }
          return (
            <li key={entry.id} className="flex min-h-[62px] items-center gap-2.5 border-t border-(--ante-border) py-2.5">
              <div className="min-w-0 flex-1">
                <p className={entry.removed ? "font-medium text-gray-600 line-through" : "font-medium"}>{entry.text}</p>
                <p className="text-sm text-gray-600">
                  <time dateTime={entry.at}>{formatLogTime(entry.at)}</time>{entry.note ? `, ${entry.note}` : ""}
                </p>
              </div>
              {isHost && buyIn ? (
                <Button variant="secondary" disabled={busy} aria-label={`Edit: ${entry.text}`}
                  onClick={() => { setError(""); setAmountError(""); setEditing({ id: entry.id, amount: String(buyIn.amount), key: randomUUID() }); }}>Edit</Button>
              ) : null}
              {isHost && restore ? (
                <Button variant="secondary" disabled={busy} aria-label={`Put back: ${entry.text}`}
                  // The removed id keys the new entry, so a repeated tap cannot count it twice.
                  onClick={() => void run(async () => {
                    await addBuyIn(gameId, restore.playerId, restore.amount, restore.type, restore.frontedByPlayerId, restore.operationKey);
                    await onRestored();
                  })}>Put back</Button>
              ) : null}
            </li>
          );
        })}
      </ol>
      {!entries.length ? <p className="py-6 text-center text-gray-600">No buy-ins yet.</p> : null}
    </Sheet>
  );
}
