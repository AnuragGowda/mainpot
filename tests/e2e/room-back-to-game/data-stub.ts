import type { CashOut } from "../../../lib/types";

export * from "../../../lib/data";

declare global {
  interface Window {
    calls: string[];
    finishSave: (saved: boolean) => void;
  }
}

window.calls = [];

/** Holds each save open until the test settles it. */
export function addCashOut(gameId: string, playerId: string, amount: number): Promise<CashOut> {
  window.calls.push(`save ${amount}`);
  return new Promise((resolve, reject) => {
    window.finishSave = (saved) => (saved
      ? resolve({ id: "saved", game_id: gameId, player_id: playerId, amount, created_at: new Date().toISOString() })
      : reject(new Error("Synthetic failed write")));
  });
}

export async function resumeGame(): Promise<void> {
  window.calls.push("resume");
}
