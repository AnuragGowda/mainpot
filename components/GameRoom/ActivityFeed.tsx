"use client";

import { useMemo, useRef, useState } from "react";
import type { GameEvent, GameSnapshot } from "@/lib/types";
import { validateCurrencyAmount } from "@/lib/currency-input";
import { formatCurrency } from "@/lib/format";
import { randomUUID } from "@/lib/session";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import ConfirmButton from "./ConfirmButton";
import RoomAmountInput, { moveAmountCaret } from "./RoomAmountInput";

export interface ActivityFeedProps {
  snapshot: GameSnapshot;
  isHost: boolean;
  requestEvidence: { requestedIds: ReadonlySet<string>; declinedEventIds: ReadonlySet<string> };
  onEdit: (buyInId: string, amount: number, operationKey: string) => Promise<void>;
  onRemoveBuyIn: (buyInId: string) => void;
  onRemovePlayer: (playerId: string) => void;
}

function legacyEvents(snapshot: GameSnapshot): GameEvent[] {
  const events: GameEvent[] = [];
  for (const player of snapshot.players) {
    events.push({
      id: `legacy-join-${player.id}`,
      game_id: snapshot.game.id,
      event_type: "player_joined",
      actor_player_id: player.id,
      subject_player_id: player.id,
      amount: null,
      metadata: { player_name: player.name },
      created_at: player.joined_at,
    });
  }
  for (const buyIn of snapshot.buyIns) {
    const player = snapshot.players.find((item) => item.id === buyIn.player_id);
    const frontedBy = snapshot.players.find(
      (item) => item.id === buyIn.fronted_by_player_id
    );
    events.push({
      id: `legacy-buy-in-${buyIn.id}`,
      game_id: snapshot.game.id,
      event_type: "buy_in_added",
      actor_player_id: buyIn.player_id,
      subject_player_id: buyIn.player_id,
      amount: buyIn.amount,
      metadata: {
        player_name: player?.name,
        buy_in_id: buyIn.id,
        buy_in_type: buyIn.type,
        fronted_by_name: frontedBy?.name,
      },
      created_at: buyIn.created_at,
    });
  }
  return events.sort((a, b) => a.created_at.localeCompare(b.created_at));
}

function approvedGuestRequestIds(newestFirst: GameEvent[]) {
  const approvals = new Map<string, GameEvent>();
  const transferTimes = new Set<string>();
  for (const event of newestFirst) {
    if (event.event_type === "host_transferred") transferTimes.add(event.created_at);
    const id = event.metadata.buy_in_id;
    if (id && !approvals.has(id) && (event.event_type === "buy_in_verified"
      || (event.event_type === "buy_in_updated" && event.metadata.verified_by_correction === true))) {
      approvals.set(id, event);
    }
  }

  const requestedIds = new Set<string>();
  let hostAtEntry: string | null = null;
  for (const event of newestFirst.slice().reverse()) {
    if (event.event_type === "game_created" || event.event_type === "host_transferred") {
      hostAtEntry = event.subject_player_id;
    }
    const id = event.metadata.buy_in_id;
    // A host can edit a verified entry too. Match the exact approval and
    // establish who held the host role when the player submitted the entry.
    if (event.event_type !== "buy_in_added" || !id || !hostAtEntry || !event.actor_player_id
      || event.actor_player_id !== event.subject_player_id || event.actor_player_id === hostAtEntry
      || transferTimes.has(event.created_at)) continue;

    const approval = approvals.get(id);
    if (approval?.subject_player_id === event.subject_player_id && approval.created_at >= event.created_at) {
      requestedIds.add(id);
    }
  }
  return requestedIds;
}

function eventDisplay(
  event: GameEvent,
  actorName: string | null,
  requested: boolean,
  declined: boolean,
): { text: string; amount: string | null } {
  const playerName = event.metadata.player_name ?? "A player";
  const amount = event.amount == null ? null : formatCurrency(event.amount);
  const actor = actorName ?? "The host";
  const possession = actorName === playerName ? "their" : `${playerName}’s`;
  const entryType = event.metadata.buy_in_type === "rebuy" ? "rebuy" : "buy-in";
  const fronted = event.metadata.fronted_by_name ? ` · ${event.metadata.fronted_by_name} paid (still owed)` : "";

  switch (event.event_type) {
    case "game_created":
      return { text: `${playerName} opened the table`, amount: null };
    case "player_joined":
      if (event.metadata.returned_to_table === true) return { text: `${playerName} returned to the table`, amount: null };
      return {
        text: event.metadata.added_by_host ? `${actor} added ${playerName}` : `${playerName} joined`,
        amount: null,
      };
    case "buy_in_added":
      return {
        text: requested
          ? `${playerName} requested a ${entryType}${fronted}`
          : `${playerName} ${entryType === "rebuy" ? "rebought" : "bought in"}${fronted}`,
        amount,
      };
    case "buy_in_advance_repaid":
      return {
        text: `${actor} marked ${playerName}’s advance from ${event.metadata.fronted_by_name ?? "another player"} repaid`,
        amount,
      };
    case "buy_in_updated":
      return {
        text: `${actor} edited ${possession} ${entryType} from ${formatCurrency(Number(event.metadata.previous_amount ?? 0))} to ${amount ?? formatCurrency(0)}${event.metadata.verified_by_correction === true ? " and confirmed it" : ""}`,
        amount: null,
      };
    case "buy_in_removed":
      return {
        text: declined
          ? `${actor} declined ${possession} ${entryType} request`
          : `${actor} removed ${possession} ${entryType}`,
        amount,
      };
    case "buy_in_verified":
      return { text: `${actor} approved ${possession} ${entryType}`, amount };
    case "player_left":
      return { text: `${playerName} left the table`, amount: null };
    case "player_removed":
      return { text: `${actor} removed ${playerName} from the table`, amount: null };
    case "host_transferred":
      return { text: `${actor} made ${playerName} the host`, amount: null };
    case "early_cash_out_requested":
      return { text: `${playerName} requested early cash-out`, amount };
    case "early_cash_out_cancelled":
      return { text: `${actor} cancelled ${playerName}’s early cash-out`, amount: null };
    case "early_cash_out_locked": {
      const net = Number(event.metadata.net_amount ?? 0);
      const payment = net > 0.005
        ? `${event.metadata.bank_player_name ?? "the host"} pays ${playerName} ${formatCurrency(net)}`
        : net < -0.005
          ? `${playerName} pays ${event.metadata.bank_player_name ?? "the host"} ${formatCurrency(Math.abs(net))}`
          : "no payment needed";
      return { text: `${actor} locked ${playerName}’s early cash-out — ${payment}`, amount };
    }
    case "cash_out_updated":
      return { text: `${playerName} cashed out`, amount };
    case "game_settling":
      return { text: `${actor} closed the table for settlement`, amount: null };
    case "game_resumed":
      return { text: `${actor} went back to the game`, amount: null };
    case "game_finalized":
      return { text: `${actor} finalized the game`, amount: null };
    case "host_returned_to_create":
      return { text: `${actor} started another game`, amount: null };
    default:
      return { text: "Updated the game", amount: null };
  }
}

/** Keeps each money amount in a description on one line while names still wrap. */
function wholeAmounts(text: string) {
  return text.split(/(\$[\d,]+(?:\.\d+)?)/).map((part, index) =>
    index % 2 ? <span key={index} className="whitespace-nowrap">{part}</span> : part,
  );
}

function EventMark({ type }: { type: GameEvent["event_type"] }) {
  const symbol = type.includes("buy_in")
    ? "$"
    : type.includes("early_cash_out")
      ? "↗"
    : type.includes("player")
      ? "+"
      : type.includes("cash_out")
        ? "↗"
        : "✓";
  const tone = type.includes("removed")
    ? "bg-red-50 text-red-600"
    : type.includes("buy_in")
      ? "bg-emerald-50 text-emerald-700"
      : "bg-gray-100 text-gray-600";
  return (
    <span aria-hidden="true" className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-semibold @max-[10rem]/activity:hidden ${tone}`}>
      {symbol}
    </span>
  );
}

export default function ActivityFeed({
  snapshot,
  isHost,
  requestEvidence,
  onEdit,
  onRemoveBuyIn,
  onRemovePlayer,
}: ActivityFeedProps) {
  const [openEventId, setOpenEventId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [editOperationKey, setEditOperationKey] = useState<string | null>(null);
  const [amountError, setAmountError] = useState("");
  const [editError, setEditError] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);
  const amountInput = useRef<HTMLInputElement>(null);

  const events = useMemo(() => {
    const source = snapshot.events.length ? snapshot.events : legacyEvents(snapshot);
    return source
      .map((event, index) => ({ event, index }))
      .sort(
        (a, b) =>
          b.event.created_at.localeCompare(a.event.created_at) || b.index - a.index
      )
      .map(({ event }) => event);
  }, [snapshot]);

  const latestByBuyIn = useMemo(() => {
    const map = new Map<string, string>();
    for (const event of events) {
      const buyInId = event.metadata.buy_in_id;
      if (buyInId && !map.has(buyInId)) map.set(buyInId, event.id);
    }
    return map;
  }, [events]);
  const latestSeatEntry = useMemo(() => {
    const map = new Map<string, string>();
    for (const event of events) {
      const playerId = event.subject_player_id;
      if (event.event_type === "player_joined" && playerId && !map.has(playerId)) {
        map.set(playerId, event.id);
      }
    }
    return map;
  }, [events]);
  const historicalRequests = useMemo(() => approvedGuestRequestIds(events), [events]);

  function startEdit(eventId: string, amount: number) {
    setEditingId(eventId);
    setEditValue(String(amount));
    setEditOperationKey(randomUUID());
    setAmountError("");
    setEditError("");
  }

  function changeEditAmount(next: string) {
    if (next !== editValue) setEditOperationKey(randomUUID());
    setEditValue(next);
    setAmountError("");
  }

  async function saveEdit(buyInId: string) {
    const error = validateCurrencyAmount(editValue, { allowZero: false });
    if (error) {
      setAmountError(error);
      const field = amountInput.current;
      field?.focus({ preventScroll: true });
      field?.scrollIntoView({ block: "center", behavior: "instant" });
      requestAnimationFrame(() => {
        if (!field || field !== document.activeElement) return;
        // The shared focus guard reveals the field. Keep its error above the dock too.
        const dock = document.querySelector('[data-focus-obstacle="bottom"]');
        const message = document.getElementById(field.getAttribute("aria-describedby") ?? "");
        if (!dock || !message) return;
        const overlap = message.getBoundingClientRect().bottom - dock.getBoundingClientRect().top;
        const scroll = Math.min(overlap + 8, field.getBoundingClientRect().top - 8);
        if (scroll > 0) window.scrollBy({ top: scroll, behavior: "instant" });
      });
      return;
    }
    const operationKey = editOperationKey ?? randomUUID();
    setSavingId(buyInId);
    setEditError("");
    try {
      await onEdit(buyInId, Number(editValue), operationKey);
      setEditingId(null);
      setOpenEventId(null);
      setEditOperationKey(null);
    } catch (error) {
      setEditError(error instanceof Error ? error.message : "Could not save this correction. Retry to safely continue.");
    } finally {
      setSavingId(null);
    }
  }

  return (
    <section aria-labelledby="activity-heading">
      <div className="mb-3 flex items-end justify-between">
        <div>
          <h2 id="activity-heading" className="app-display-title text-[1.375rem] leading-[1.15] tracking-[-0.025em]">Activity</h2>
          <p className="text-sm text-gray-500">Newest first.</p>
        </div>
        <span className="text-xs text-gray-600">{events.length} {events.length === 1 ? "event" : "events"}</span>
      </div>
      <Card padding="none" className="overflow-hidden rounded-xl shadow-none">
        <ol className="@container/activity divide-y divide-gray-100">
          {events.map((event) => {
            const actor = snapshot.players.find((player) => player.id === event.actor_player_id);
            const subject = snapshot.players.find((player) => player.id === event.subject_player_id);
            const buyInId = event.metadata.buy_in_id;
            const buyIn = buyInId ? snapshot.buyIns.find((item) => item.id === buyInId) : null;
            const { text: description, amount: eventAmount } = eventDisplay(event, actor?.name ?? null,
              Boolean(buyInId && (buyIn?.verified === false || requestEvidence.requestedIds.has(buyInId)
                || historicalRequests.has(buyInId))),
              requestEvidence.declinedEventIds.has(event.id));
            const actionDescription = eventAmount ? `${description} ${eventAmount}` : description;
            const canManageBuyIn = Boolean(
              isHost && buyIn?.verified && buyInId && latestByBuyIn.get(buyInId) === event.id
            );
            const canRemovePlayer = Boolean(
              isHost &&
                subject &&
                latestSeatEntry.get(subject.id) === event.id &&
                !subject.is_host &&
                !subject.left_at
            );
            const showMenu = canManageBuyIn || canRemovePlayer;
            const editing = editingId === event.id;
            return (
              <li key={event.id} className="px-4 py-3 @max-[10rem]/activity:px-[12px] sm:px-5">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <EventMark type={event.event_type} />
                  <div className="min-w-0 flex-[1_1_min(9em,55%)] @max-[10rem]/activity:basis-full">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                      <p className="min-w-0 wrap-anywhere text-sm leading-5 text-gray-900">
                        {wholeAmounts(description)}
                      </p>
                      {eventAmount ? (
                        <span className="ms-auto shrink-0 whitespace-nowrap text-sm font-semibold tabular-nums text-gray-950">
                          {eventAmount}
                        </span>
                      ) : null}
                    </div>
                    <time dateTime={event.created_at} className="mt-0.5 block text-xs text-gray-500">
                      {new Date(event.created_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                    </time>
                  </div>
                  {showMenu ? (
                    <button
                      type="button"
                      aria-label={`Actions for ${actionDescription}`}
                      aria-expanded={openEventId === event.id}
                      onClick={() => setOpenEventId((current) => current === event.id ? null : event.id)}
                      className="ms-auto grid h-11 w-11 shrink-0 place-items-center rounded-md text-lg leading-none text-gray-600 transition hover:bg-gray-100 hover:text-gray-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-950"
                    >
                      ···
                    </button>
                  ) : null}
                </div>

                {openEventId === event.id && showMenu ? (
                  <div className={`mt-3 rounded-lg bg-gray-50 p-[12px] sm:ml-11 ${editing ? "@max-[14rem]/activity:-mx-4 @max-[14rem]/activity:px-[8px] sm:@max-[14rem]/activity:-mx-5" : ""}`}>
                    {editing && buyIn ? (
                      <form className="flex flex-wrap items-end gap-2" noValidate onSubmit={(event) => {
                        event.preventDefault();
                        if (!savingId) void saveEdit(buyIn.id);
                      }}>
                        <RoomAmountInput ref={amountInput} aria-label={`Edit ${buyIn.type === "rebuy" ? "rebuy" : "buy-in"} amount for ${subject?.name ?? "player"}`} type="number" min={0.01} step={0.01} inputMode="decimal" onKeyDown={moveAmountCaret} value={editValue} error={amountError} onChange={(event) => changeEditAmount(event.target.value)} onStep={changeEditAmount} disabled={savingId === buyIn.id} />
                        {editError ? <p role="alert" className="w-full wrap-anywhere text-sm text-red-700">{editError}</p> : null}
                        <Button type="submit" size="sm" loading={savingId === buyIn.id} disabled={savingId !== null}>Save</Button>
                        <Button size="sm" variant="ghost" disabled={savingId === buyIn.id} onClick={() => { setEditingId(null); setEditOperationKey(null); setAmountError(""); setEditError(""); }}>Cancel</Button>
                      </form>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {canManageBuyIn && buyIn ? (
                          <>
                            <Button size="sm" variant="ghost" onClick={() => startEdit(event.id, buyIn.amount)}>Edit {buyIn.type === "rebuy" ? "rebuy" : "buy-in"}</Button>
                            <ConfirmButton
                              size="sm"
                              variant="ghost"
                              className="text-red-600 hover:bg-red-50"
                              confirmationTitle={`Remove this ${buyIn.type === "rebuy" ? "rebuy" : "buy-in"}?`}
                              confirmationDescription={<>This removes {formatCurrency(buyIn.amount)} from {subject?.name ?? "this player"}&apos;s ledger.</>}
                              confirmLabel="Remove entry"
                              onConfirm={() => onRemoveBuyIn(buyIn.id)}
                            >
                              Remove {buyIn.type === "rebuy" ? "rebuy" : "buy-in"}
                            </ConfirmButton>
                          </>
                        ) : null}
                        {canRemovePlayer && subject ? (
                          <ConfirmButton
                            size="sm"
                            variant="ghost"
                            className="text-red-600 hover:bg-red-50"
                            confirmationTitle={`Remove ${subject.name}?`}
                            confirmationDescription="Their buy-ins and cash-out will be removed from this game."
                            confirmLabel="Remove player"
                            onConfirm={() => onRemovePlayer(subject.id)}
                          >
                            Remove player
                          </ConfirmButton>
                        ) : null}
                      </div>
                    )}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
        {!events.length ? <p className="px-5 py-10 text-center text-sm text-gray-500">Activity will appear here as the game moves.</p> : null}
      </Card>
    </section>
  );
}
