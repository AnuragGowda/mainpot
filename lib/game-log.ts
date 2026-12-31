import { formatMoney } from "@/lib/format";
import type { BuyIn, BuyInType, GameEvent, GameSnapshot } from "@/lib/types";

export interface LogEntry {
  id: string;
  at: string;
  text: string;
  /** Who changed or removed a ledger entry. */
  note?: string;
  removed?: boolean;
  /** Whose buy-in or rebuy the line is about. */
  playerId?: string | null;
  /** A buy-in, rebuy or cash-out, not other table history. */
  money?: boolean;
  /** A confirmed buy-in or rebuy that the host can correct. */
  buyIn?: BuyIn;
  /** Enough of a removed entry to add it back once, keyed by the removed id. */
  restore?: { playerId: string; amount: number; type: BuyInType; frontedByPlayerId: string | null; operationKey: string };
}

/** Rebuilds history for games that predate the activity table. */
function addedEvent(snapshot: GameSnapshot, buyIn: BuyIn): GameEvent {
  const name = (id: string | null) => snapshot.players.find((player) => player.id === id)?.name;
  return {
    id: `legacy-buy-in-${buyIn.id}`,
    game_id: buyIn.game_id,
    event_type: "buy_in_added",
    actor_player_id: buyIn.player_id,
    subject_player_id: buyIn.player_id,
    amount: buyIn.amount,
    metadata: { player_name: name(buyIn.player_id), buy_in_id: buyIn.id, buy_in_type: buyIn.type, fronted_by_name: name(buyIn.fronted_by_player_id) },
    created_at: buyIn.created_at,
  };
}

function isApproval(event: GameEvent) {
  return event.event_type === "buy_in_verified"
    || (event.event_type === "buy_in_updated" && event.metadata.verified_by_correction === true);
}

/** Entries a player submitted while someone else was hosting. */
function playerRequestIds(oldestFirst: GameEvent[]) {
  const ids = new Set<string>();
  let host: string | null = null;
  const transferTimes = new Set(oldestFirst.filter((event) => event.event_type === "host_transferred").map((event) => event.created_at));
  for (const event of oldestFirst) {
    if (event.event_type === "game_created" || event.event_type === "host_transferred") host = event.subject_player_id;
    const id = event.metadata.buy_in_id;
    if (event.event_type === "buy_in_added" && id && host && event.actor_player_id
      && event.actor_player_id === event.subject_player_id && event.actor_player_id !== host
      && !transferTimes.has(event.created_at)) ids.add(id);
  }
  return ids;
}

/** The sentence for table history that is not a buy-in or rebuy. */
function noteText(event: GameEvent, actor: string): string | null {
  const player = event.metadata.player_name ?? "A player";
  const amount = formatMoney(Number(event.amount ?? 0));
  switch (event.event_type) {
    case "player_joined":
      return event.metadata.returned_to_table === true ? `${player} returned to the table` : null;
    case "buy_in_advance_repaid":
      return `${actor} marked ${player}’s ${amount} advance from ${event.metadata.fronted_by_name ?? "another player"} repaid`;
    case "player_left":
      return `${player} left the table`;
    case "player_removed":
      return `${actor} removed ${player} from the table`;
    case "game_resumed":
      return `${actor} went back to the game`;
    case "host_transferred":
      return `${actor} made ${player} the host`;
    case "early_cash_out_requested":
      return `${player} asked to cash out early with ${amount}`;
    case "early_cash_out_cancelled":
      return `${actor} cancelled ${player}’s early cash-out`;
    case "early_cash_out_locked": {
      const net = Number(event.metadata.net_amount ?? 0);
      const bank = event.metadata.bank_player_name ?? "the host";
      const payment = net > 0.005 ? `${bank} pays ${player} ${formatMoney(net)}`
        : net < -0.005 ? `${player} pays ${bank} ${formatMoney(-net)}` : "no payment needed";
      return `${actor} locked ${player}’s early cash-out, ${payment}`;
    }
    default:
      return null;
  }
}

/** One line per buy-in or rebuy, plus notable table history, newest first. */
export function buildGameLog(snapshot: GameSnapshot, declinedEventIds: ReadonlySet<string> = new Set()): LogEntry[] {
  const known = new Set(snapshot.events.map((event) => event.metadata.buy_in_id));
  const events = [
    ...snapshot.events,
    ...snapshot.buyIns.filter((buyIn) => !known.has(buyIn.id)).map((buyIn) => addedEvent(snapshot, buyIn)),
  ].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const actorName = (event: GameEvent) => snapshot.players.find((player) => player.id === event.actor_player_id)?.name ?? "The host";
  const requests = playerRequestIds(events);
  const byBuyIn = new Map<string, GameEvent[]>();
  const entries: (LogEntry & { order: number })[] = [];

  events.forEach((event, order) => {
    const id = event.metadata.buy_in_id;
    if (id && event.event_type !== "buy_in_advance_repaid") {
      byBuyIn.set(id, [...(byBuyIn.get(id) ?? []), event]);
      return;
    }
    const text = noteText(event, actorName(event));
    // Taking back a confirmed leave changes the money too, so it replaces that line under the table.
    const money = event.event_type === "early_cash_out_locked" || (event.event_type === "early_cash_out_cancelled"
      && events.slice(0, order).some((item) => item.event_type === "early_cash_out_locked" && item.subject_player_id === event.subject_player_id));
    if (text) entries.push({ id: event.id, at: event.created_at, text, order, ...(money ? { money } : {}) });
  });

  for (const [id, history] of byBuyIn) {
    const buyIn = snapshot.buyIns.find((item) => item.id === id);
    // A pending request is not in the ledger yet.
    if (buyIn && !buyIn.verified) continue;
    const added = history.find((event) => event.event_type === "buy_in_added") ?? history[0];
    const approval = history.filter(isApproval).at(-1);
    const removal = history.find((event) => event.event_type === "buy_in_removed");
    const updates = history.filter((event) => event.event_type === "buy_in_updated");
    const playerId = added.subject_player_id;
    const player = snapshot.players.find((item) => item.id === playerId);
    const name = player?.name ?? added.metadata.player_name ?? "A player";
    const type = buyIn?.type ?? added.metadata.buy_in_type ?? "buy_in";
    const amount = buyIn?.amount ?? Number(removal?.amount ?? added.amount ?? 0);
    const at = (approval ?? added).created_at;
    const order = events.indexOf(approval ?? added);

    if (removal?.metadata.withdrawn) {
      entries.push({ id, at: removal.created_at, order: events.indexOf(removal), text: `${name} cancelled their ${formatMoney(amount)} ${type === "rebuy" ? "rebuy" : "buy-in"} request` });
      continue;
    }

    if (removal && (declinedEventIds.has(removal.id) || (requests.has(id) && !approval))) {
      entries.push({ id, at: removal.created_at, order: events.indexOf(removal), text: `${actorName(removal)} said no to ${name}’s ${formatMoney(amount)} ${type === "rebuy" ? "rebuy" : "buy-in"}` });
      continue;
    }

    const lenderName = buyIn
      ? snapshot.players.find((item) => item.id === buyIn.fronted_by_player_id)?.name
      : removal?.metadata.fronted_by_name ?? undefined;
    const entry: LogEntry & { order: number } = {
      id,
      at,
      order,
      playerId,
      text: `${name} ${type === "rebuy" ? "rebought" : "bought in for"} ${formatMoney(amount)}${lenderName ? ` · ${lenderName} paid` : ""}`,
    };

    if (buyIn) {
      entry.buyIn = buyIn;
      entry.money = true;
      const original = Number(updates[0]?.metadata.previous_amount ?? amount);
      if (updates.length && original !== amount) entry.note = `${actorName(updates.at(-1)!)} changed it from ${formatMoney(original)}`;
    } else {
      entry.removed = true;
      entry.note = removal ? `removed by ${actorName(removal)}` : "removed";
      const lenders = lenderName ? snapshot.players.filter((item) => item.name === lenderName) : [];
      // A matching entry added since the removal already replaces this one.
      const replaced = removal && events.slice(events.indexOf(removal) + 1).some((event) =>
        event.event_type === "buy_in_added" && event.subject_player_id === playerId
        && event.metadata.buy_in_type === type && Number(event.amount) === amount);
      const locked = snapshot.earlyCashOuts.some((item) => item.status === "locked"
        && (item.player_id === playerId || item.player_id === lenders[0]?.id));
      if (removal && player && !player.left_at && !replaced && !locked && (!lenderName || lenders.length === 1)) {
        entry.restore = { playerId: player.id, amount, type, frontedByPlayerId: lenders[0]?.id ?? null, operationKey: id };
      }
    }
    entries.push(entry);
  }

  return entries.sort((a, b) => b.at.localeCompare(a.at) || b.order - a.order);
}

export function formatLogTime(at: string): string {
  return new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}
