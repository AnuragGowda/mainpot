const SESSION_ID_KEY = "ante_session_id";
const PLAYER_NAME_KEY = "ante_player_name";
const ACTIVE_GAME_KEY = "ante_active_game";
const ACTIVE_GAMES_KEY = "ante_active_games";
const MAX_RECOVERABLE_GAMES = 3;
export const ACTIVE_GAMES_CHANGED = "mainpot:active-games-changed";

/**
 * Returns a random UUID v4 using crypto.randomUUID() when available,
 * falling back to a Math.random-based manual UUID v4.
 */
export function randomUUID(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }

  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
    const r = (Math.random() * 16) | 0;
    const v = char === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * Returns the existing session id for this browser, or generates and
 * persists a new one. Stored in localStorage under "ante_session_id".
 */
export function getSessionId(): string {
  if (typeof window === "undefined") {
    return randomUUID();
  }

  let sessionId = window.localStorage.getItem(SESSION_ID_KEY);
  if (!sessionId) {
    sessionId = randomUUID();
    window.localStorage.setItem(SESSION_ID_KEY, sessionId);
  }
  return sessionId;
}

// Only for convenience state. Session identity, pending writes and the game
// ledger must continue to report storage failures to the caller.
function optionalRead(storage: "localStorage" | "sessionStorage", key: string): string | null {
  try {
    return window[storage].getItem(key);
  } catch {
    return null;
  }
}

function optionalWrite(storage: "localStorage" | "sessionStorage", key: string, value: string | null): boolean {
  try {
    if (value === null) window[storage].removeItem(key);
    else window[storage].setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function setTabHint(key: string, value: string | null): void {
  optionalWrite("sessionStorage", key, value);
}

export function getPlayerName(): string | null {
  return optionalRead("localStorage", PLAYER_NAME_KEY);
}

export function setPlayerName(name: string): void {
  optionalWrite("localStorage", PLAYER_NAME_KEY, name);
}

const BUY_IN_KEY = "mainpot:buy-in";

/** The buy-in this phone last started a game with. */
export function getLastBuyIn(): string | null {
  return optionalRead("localStorage", BUY_IN_KEY);
}

export function setLastBuyIn(amount: number): void {
  optionalWrite("localStorage", BUY_IN_KEY, String(amount));
}

const ASKING_KEY = "mainpot:asking:";

/** A seat this device took by asking for a buy-in, not yet given chips. */
export function setAskingToJoin(playerId: string, asking: boolean): void {
  optionalWrite("localStorage", ASKING_KEY + playerId, asking ? "1" : null);
}

export function isAskingToJoin(playerId: string): boolean {
  return optionalRead("localStorage", ASKING_KEY + playerId) === "1";
}

export function getActiveGame(): string | null {
  return optionalRead("localStorage", ACTIVE_GAME_KEY);
}

/**
 * Returns the recent room codes this device can resume. The legacy single
 * value remains for existing installs and for callers that need one default.
 */
export function getActiveGames(): string[] {
  if (typeof window === "undefined") return [];
  const fallback = getActiveGame();
  try {
    const raw = window.localStorage.getItem(ACTIVE_GAMES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    const codes = Array.isArray(parsed)
      ? parsed.filter((value): value is string => typeof value === "string" && value.length > 0)
      : [];
    return Array.from(new Set([...(fallback ? [fallback] : []), ...codes])).slice(0, MAX_RECOVERABLE_GAMES);
  } catch {
    return fallback ? [fallback] : [];
  }
}

/** Skip same-document notifications only when the caller is replacing that document. */
export function setActiveGame(code: string, options: { notify?: boolean } = {}): boolean {
  if (typeof window === "undefined") return false;
  const next = JSON.stringify([code, ...getActiveGames().filter((existing) => existing !== code)]
    .slice(0, MAX_RECOVERABLE_GAMES));
  const previous = optionalRead("localStorage", ACTIVE_GAMES_KEY);
  const previousActive = getActiveGame();
  const saved = previousActive === code || optionalWrite("localStorage", ACTIVE_GAME_KEY, code);
  const indexed = previous === next || optionalWrite("localStorage", ACTIVE_GAMES_KEY, next);
  if (options.notify !== false && ((indexed && previous !== next) || (saved && previousActive !== code))) {
    window.dispatchEvent(new Event(ACTIVE_GAMES_CHANGED));
  }
  return saved || indexed;
}

/** Keeps a finished game that is still open, without pushing out a saved table. */
export function keepFinishedGame(code: string): void {
  const saved = getActiveGames();
  if (saved.includes(code) || saved.length >= MAX_RECOVERABLE_GAMES) return;
  if (optionalWrite("localStorage", ACTIVE_GAMES_KEY, JSON.stringify([...saved, code]))) {
    window.dispatchEvent(new Event(ACTIVE_GAMES_CHANGED));
  }
}

export function clearActiveGame(code?: string): void {
  if (typeof window === "undefined") {
    return;
  }
  const previous = getActiveGames();
  const remaining = code ? previous.filter((existing) => existing !== code) : [];
  if (code && previous.length === remaining.length) return;
  optionalWrite("localStorage", ACTIVE_GAME_KEY, remaining[0] ?? null);
  optionalWrite("localStorage", ACTIVE_GAMES_KEY, remaining.length ? JSON.stringify(remaining) : null);
  if (previous.length) window.dispatchEvent(new Event(ACTIVE_GAMES_CHANGED));
}
