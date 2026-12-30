import { settlementPaymentKey } from "./payments";
import { buildSettlementPlan } from "./settlement-plan";
import type { GameSnapshot } from "./types";

const OPEN_FOR_MS = 48 * 60 * 60 * 1000;

/** When the chip count was locked, from the log, else the game's end time. */
export function countLockedAt(snapshot: GameSnapshot): Date | null {
  const locked = snapshot.events
    .filter((event) => event.event_type === "game_finalized")
    .map((event) => event.created_at)
    .sort()
    .at(-1) ?? snapshot.game.ended_at;
  return locked ? new Date(locked) : null;
}

export function closesAt(snapshot: GameSnapshot): Date | null {
  const locked = countLockedAt(snapshot);
  return locked ? new Date(locked.getTime() + OPEN_FOR_MS) : null;
}

/** Whether a result locked at `lockedAt` can still be paid. */
export function withinOpenWindow(lockedAt: Date, now = Date.now()): boolean {
  return now < lockedAt.getTime() + OPEN_FOR_MS;
}

export function closedByTime(snapshot: GameSnapshot, now = Date.now()): boolean {
  const closing = closesAt(snapshot);
  return closing === null || now >= closing.getTime();
}

/** "Sunday night": the evening before still counts until 5 in the morning. */
export function closingDay(date: Date) {
  const hour = date.getHours();
  const shifted = new Date(date.getTime() - 5 * 60 * 60 * 1000);
  const day = shifted.toLocaleDateString("en-US", { weekday: "long" });
  const part = hour >= 17 || hour < 5 ? "night" : hour < 12 ? "morning" : "afternoon";
  return `${day} ${part}`;
}

/**
 * A game stays open until every payment is marked, or for 48 hours after the
 * count was locked. `left` counts the unmarked payments either way.
 */
export function gameOpenState(snapshot: GameSnapshot, markedKeys: ReadonlySet<string>, now = Date.now()) {
  if (snapshot.game.status !== "ended") return { open: true, left: 0 };
  const left = buildSettlementPlan(snapshot).payments
    .filter(({ mode, transfer }) => !markedKeys.has(settlementPaymentKey(mode, transfer))).length;
  const closing = closesAt(snapshot);
  return { open: left > 0 && closing !== null && now < closing.getTime(), left };
}
