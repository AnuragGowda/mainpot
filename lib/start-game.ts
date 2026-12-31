import { getCurrentUserId } from "./auth-client";
import { createGame, usingLocalStorage } from "./data";
import { classifyProductOpsFailure, trackProductOpsEvent } from "./product-ops";
import { markPostGameEntry } from "./push-client";
import { withTimeout } from "./request-timeout";
import { setActiveGame, setLastBuyIn, setPlayerName, setTabHint } from "./session";
import { findHostedGames } from "./use-resumable-games";

/** What starting a game takes, on /create and on Home. */
export const PRESETS = ["10", "20", "50"];

/** The presets, with the nearest one giving its place to another amount, so the row stays in order. */
export function buyInRow(amount: string) {
  if (PRESETS.includes(amount)) return PRESETS;
  const distance = (preset: string) => Math.abs(Number(preset) - Number(amount));
  const nearest = PRESETS.reduce((best, preset) => (distance(preset) < distance(best) ? preset : best));
  return PRESETS.map((preset) => (preset === nearest ? amount : preset));
}

export const defaultGameName = () => `${new Date().toLocaleDateString("en-US", { weekday: "long" })} Night`;

/** A check that fails or drags never stands in the way of hosting. */
export const findOpenGames = () => withTimeout(findHostedGames(), "Could not check for open games.", 4_000).catch(() => []);

/** Makes the game and resolves to its code. */
export async function startGame(gameName: string, hostName: string, buyIn: number) {
  setPlayerName(hostName);
  const userId = await withTimeout(getCurrentUserId(), "Could not confirm your session. Check your connection and try again.");
  const { code } = await createGame(gameName, hostName, buyIn, userId);
  setActiveGame(code, { notify: false });
  setLastBuyIn(buyIn);
  markPostGameEntry(code);
  setTabHint("ante_post_create_source_game", code);
  return code;
}

/** Records a failed start and says what to show for it. */
export function startFailure(err: unknown) {
  trackProductOpsEvent("game.create_failed", {
    reason: classifyProductOpsFailure(err),
    storage_mode: usingLocalStorage() ? "local_storage" : "supabase",
  });
  const message =
    err instanceof Error
      ? err.message
      : err && typeof err === "object" && "message" in err && typeof err.message === "string"
        ? err.message
        : "Something went wrong. Please try again.";
  return message === "Finish your active guest game before starting another."
    ? "Guest accounts can keep two unfinished tables. Resume or finish one before starting another."
    : message;
}
