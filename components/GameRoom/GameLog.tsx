"use client";

import { useRef, useState, type ReactNode } from "react";
import ScrollList from "@/components/ScrollList";
import Button from "@/components/ui/Button";
import Sheet from "@/components/ui/Sheet";
import SwipeRow from "@/components/ui/SwipeRow";
import { addBuyIn } from "@/lib/data";
import { validateCurrencyAmount } from "@/lib/currency-input";
import { buildGameLog, formatLogTime, type LogEntry } from "@/lib/game-log";
import { randomUUID } from "@/lib/session";
import type { GameSnapshot } from "@/lib/types";
import RoomAmountInput, { moveAmountCaret, revealInvalidAmount } from "./RoomAmountInput";

interface GameLogProps {
  gameId: string;
  entries: LogEntry[];
  isHost: boolean;
  onEdit: (buyInId: string, amount: number, operationKey: string) => Promise<void>;
  onRemove: (buyInId: string) => Promise<void>;
  onRestored: () => Promise<void>;
  /** Absent where the log sits on the page instead of in a sheet. */
  onClose?: () => void;
  title?: string;
}

/** The latest money entry under the table and the full log. History is only read here, so bad data stays contained. */
export default function GameLogPanel({ snapshot, declinedEventIds, open = false, onOpen, inline = false, lineText, linked = true, playerId, ...sheet }: Omit<GameLogProps, "gameId" | "entries"> & {
  snapshot: GameSnapshot;
  declinedEventIds: ReadonlySet<string>;
  open?: boolean;
  onOpen?: () => void;
  inline?: boolean;
  /** Replaces the latest entry on the line that opens the log. The caller then draws the divider above its row. */
  lineText?: string;
  /** False where "See log" is already offered elsewhere; the line is then only words. */
  linked?: boolean;
  /** Shows only the sheet, with only this player's buy-ins. */
  playerId?: string;
}) {
  const entries = buildGameLog(snapshot, declinedEventIds);
  if (inline) return <GameLog {...sheet} onClose={undefined} gameId={snapshot.game.id} entries={entries} />;
  if (playerId) {
    const name = snapshot.players.find((player) => player.id === playerId)?.name;
    return <GameLog {...sheet} title={`${name}’s buy-ins`} gameId={snapshot.game.id} entries={entries.filter((entry) => entry.playerId === playerId)} />;
  }
  const latest = entries.find((entry) => entry.money);
  const line = `flex min-h-12 w-full items-center justify-between gap-3 text-left text-[0.96875rem] text-gray-600${lineText ? "" : " border-t border-(--ante-border)"}`;
  return (
    <>
      {linked ? (
        <button type="button" aria-haspopup="dialog" onClick={onOpen}
          className={`${line} focus-visible:outline-2 focus-visible:outline-(--ante-accent)`}>
          <span className="min-w-0 wrap-anywhere">{lineText ?? (latest ? `${formatLogTime(latest.at)} ${latest.text}` : "No buy-ins yet")}</span>
          <span className="app-link shrink-0">{sheet.isHost ? "Edit log" : "See log"}</span>
        </button>
      ) : <p className={line}>{lineText}</p>}
      {open ? <GameLog {...sheet} gameId={snapshot.game.id} entries={entries} /> : null}
    </>
  );
}

/** Every ledger entry, newest first. Only the host gets controls. */
function GameLog({ gameId, entries, isHost, onEdit, onRemove, onRestored, onClose, title }: GameLogProps) {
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
    <LogFrame title={title} busy={busy} onClose={onClose}>
      {error && !editing ? <p role="alert" className="py-2 text-sm text-red-700">{error}</p> : null}
      <ScrollList as="ol" className={`mt-1.5 ${onClose ? "[@media(min-height:30em)]:max-h-[70dvh]" : ""}`}>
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
                    <Button variant="secondary" className="flex-1 px-2! whitespace-nowrap text-red-700!" disabled={busy} onClick={() => void run(() => onRemove(buyIn.id))}>Remove</Button>
                  </div>
                  {error ? <p role="alert" className="mt-2 text-sm text-red-700">{error}</p> : null}
                </form>
              </li>
            );
          }
          return (
            <li key={entry.id} className="border-t border-(--ante-border)">
            <SwipeRow direction="left" label="Remove" disabled={!isHost || !buyIn || busy} onSwipe={() => { if (buyIn) void run(() => onRemove(buyIn.id)); }}>
            <div className="flex min-h-[62px] items-center gap-2.5 py-2.5 lg:min-h-[68px]">
              <div className="min-w-0 flex-1">
                <p className={`wrap-anywhere font-medium lg:text-lg${entry.removed ? " text-gray-600 line-through" : ""}`}>{entry.text}</p>
                <p className="text-sm text-gray-600 lg:text-base">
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
            </div>
            </SwipeRow>
            </li>
          );
        })}
      </ScrollList>
      {!entries.length ? <p className="py-6 text-center text-gray-600">No buy-ins yet.</p> : null}
    </LogFrame>
  );
}

function LogFrame({ title = "Game log", busy, onClose, children }: { title?: string; busy: boolean; onClose?: () => void; children: ReactNode }) {
  if (onClose) return <Sheet title={title} onClose={onClose} busy={busy}>{children}</Sheet>;
  return <section aria-label="Game log"><h2 className="app-display-title text-xl">Game log</h2>{children}</section>;
}
