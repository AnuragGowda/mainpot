import type { BuyIn, CashOut, GameSnapshot } from "./types";

/** All buy-ins (initial + rebuys) recorded for a player, in created order. */
export function getPlayerBuyIns<T extends Pick<BuyIn, "player_id">>(
  snapshot: { buyIns: T[] },
  playerId: string
): T[] {
  return snapshot.buyIns.filter((buyIn) => buyIn.player_id === playerId);
}

/** Total amount a player has put in via buy-ins and rebuys. */
export function playerInvested(snapshot: { buyIns: Pick<BuyIn, "player_id" | "amount">[] }, playerId: string): number {
  return getPlayerBuyIns(snapshot, playerId).reduce(
    (sum, buyIn) => sum + buyIn.amount,
    0
  );
}

/** Verified money for a player. Pending entries remain visible separately. */
export function playerVerifiedInvested(
  snapshot: GameSnapshot,
  playerId: string
): number {
  return getPlayerBuyIns(snapshot, playerId)
    .filter((buyIn) => buyIn.verified)
    .reduce((sum, buyIn) => sum + buyIn.amount, 0);
}

/** Amount awaiting host approval for a player. */
export function playerPendingAmount(
  snapshot: GameSnapshot,
  playerId: string
): number {
  return getPlayerBuyIns(snapshot, playerId)
    .filter((buyIn) => !buyIn.verified)
    .reduce((sum, buyIn) => sum + buyIn.amount, 0);
}

/** Sum of ALL buy-ins in the game — the total pot. */
export function totalPot(snapshot: { buyIns: Pick<BuyIn, "amount">[] }): number {
  return snapshot.buyIns.reduce((sum, buyIn) => sum + buyIn.amount, 0);
}

/** Money the host has approved as part of the final ledger. */
export function verifiedPot(snapshot: GameSnapshot): number {
  return snapshot.buyIns
    .filter((buyIn) => buyIn.verified)
    .reduce((sum, buyIn) => sum + buyIn.amount, 0);
}

/** Money recorded by players but not yet approved by the host. */
export function pendingPot(snapshot: GameSnapshot): number {
  return snapshot.buyIns
    .filter((buyIn) => !buyIn.verified)
    .reduce((sum, buyIn) => sum + buyIn.amount, 0);
}

/** The player's cash-out record, if any (one per player). */
export function getPlayerCashOut<T extends Pick<CashOut, "player_id">>(
  snapshot: { cashOuts: T[] },
  playerId: string
): T | undefined {
  return snapshot.cashOuts.find((cashOut) => cashOut.player_id === playerId);
}
