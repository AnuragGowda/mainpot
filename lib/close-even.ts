import { addCashOut, endGame, getGameSnapshot, markEnded } from "./data";
import { round2 } from "./format";
import { getPlayerCashOut, playerVerifiedInvested } from "./game";
import type { GameSnapshot } from "./types";

/** "Everyone gets back what they put in" holds: nothing is waiting, nobody has been paid out early and no chips have been counted. */
export function canCloseEven(snapshot: GameSnapshot) {
  return snapshot.game.status !== "ended"
    && snapshot.buyIns.every((buyIn) => buyIn.verified)
    && snapshot.earlyCashOuts.every((cashOut) => cashOut.status === "cancelled")
    // Someone who put nothing in is counted at $0 without anyone counting.
    && snapshot.players.every((player) => !getPlayerCashOut(snapshot, player.id) || !playerVerifiedInvested(snapshot, player.id));
}

/** Finishes a game with nobody having won or lost. Does nothing once that is no longer true. */
export async function closeEven(gameId: string) {
  const before = await getGameSnapshot(gameId);
  if (!canCloseEven(before)) return;
  if (before.game.status === "active") await endGame(gameId);
  // Read again, for a buy-in that landed just before counting began.
  const snapshot = await getGameSnapshot(gameId);
  for (const player of snapshot.players) {
    await addCashOut(gameId, player.id, round2(playerVerifiedInvested(snapshot, player.id)));
  }
  await markEnded(gameId);
}
