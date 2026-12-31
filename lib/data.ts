import { LOST_CONNECTION, readable } from "@/lib/readable-error";
import type { SupabaseClient } from "@supabase/supabase-js";
import { clearLocalFinalPayments, getSettlementPaymentStatuses, isEarlyPayment, settlementPaymentKey } from "./payments";
import { isSupabaseConfigured } from "./supabase";
import { getBrowserSupabase } from "./supabase-browser";
import { subscribeWithPollingFallback } from "./realtime-subscription";
import { resolveCurrentPlayer } from "./player-identity";
import { validateCurrencyAmount } from "./currency-input";
import { ensureCurrentUser, getCurrentUserId, requireSessionUser, SessionEndedError } from "./auth-client";
import type {
  BuyIn,
  BuyInType,
  CashOut,
  EarlyCashOut,
  Game,
  GameEvent,
  GameEventMetadata,
  GameEventType,
  DiscrepancyAllocationRecord,
  GameFeedback,
  AcquisitionSource,
  GameSnapshot,
  Player,
  FinalSettlementMode,
} from "./types";
import { calculateEarlyCashOutNet, getEarlyCashOutTransfer, getPlayerFundingAdjustment, laterLeaver } from "./settlement";
import { generateRoomCode, normalizeRoomCode } from "./roomcode";
import { getSessionId, randomUUID } from "./session";
import { round2 } from "./format";
import { productOpsEnabled, trackProductOpsEvent } from "./product-ops";
import { dispatchGamePush } from "./push-client";
import { duplicateJoinMessage, duplicateNameMessage, lobbyNameKey, validateGameName, validatePlayerName } from "./name-validation";
import { withTimeout } from "./request-timeout";

export { isSupabaseConfigured };

export type GameSyncStatus =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "offline"
  | "stale"
  | "signed-out";

interface GameSubscriptionOptions {
  onStatusChange?: (status: GameSyncStatus) => void;
}

/** True when Supabase env vars are missing and the app runs on localStorage. */
const EARLIER_GAMES = 20;

export function usingLocalStorage(): boolean {
  return !isSupabaseConfigured;
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

function assertSupabase(): SupabaseClient {
  const client = getBrowserSupabase();
  if (!client) {
    throw new Error("Supabase is not configured.");
  }
  return client;
}

/**
 * Mutations that carry an idempotency key may be aborted in the browser. The
 * server can still commit after an abort, so callers retry the same key rather
 * than treating a deadline as proof that no write happened.
 */
async function awaitAbortableMutation<T>(
  createQuery: (signal: AbortSignal) => PromiseLike<T>,
  timeoutMessage: string,
  timeoutMs = 15_000,
): Promise<T> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const result = await createQuery(controller.signal);
    if (controller.signal.aborted) throw new Error(timeoutMessage);
    return result;
  } catch (error) {
    if (controller.signal.aborted) throw new Error(timeoutMessage);
    throw readable(error as Error);
  } finally {
    window.clearTimeout(timeout);
  }
}

async function ensureSupabaseReady(): Promise<{
  client: SupabaseClient;
  userId: string;
}> {
  const client = assertSupabase();
  const user = await withTimeout(
    requireSessionUser(),
    "Could not confirm your secure session. Check your connection and try again.",
  );
  return { client, userId: user.id };
}

/** Opening, creating and joining a game are the only times a guest is created. */
async function startSession(): Promise<void> {
  await withTimeout(
    ensureCurrentUser(),
    "Could not confirm your secure session. Check your connection and try again.",
  );
}

// Supabase `numeric` columns sometimes come back as strings — coerce every
// amount to a number at the data layer so the rest of the app sees numbers.
function toGame(row: Game): Game {
  return {
    ...row,
    buy_in_amount: Number(row.buy_in_amount),
    discrepancy_allocation: row.discrepancy_allocation ?? null,
    // Games finalized before settlement plans were introduced used the
    // minimum-transfer plan. Keep their reload behavior stable.
    settlement_mode: row.settlement_mode === "bank" ? "bank" : "min",
    settlement_bank_player_id: row.settlement_bank_player_id ?? null,
  };
}

export interface FinalSettlementPlan {
  mode: FinalSettlementMode;
  bankPlayerId?: string | null;
}

function normalizedSettlementPlan(plan?: FinalSettlementPlan): Required<FinalSettlementPlan> {
  if (plan?.mode === "bank") {
    return { mode: "bank", bankPlayerId: plan.bankPlayerId ?? null };
  }
  return { mode: "min", bankPlayerId: null };
}

function toPlayer(row: Player): Player {
  return { ...row };
}

function toBuyIn(row: BuyIn): BuyIn {
  return {
    ...row,
    amount: Number(row.amount),
    fronted_by_player_id: row.fronted_by_player_id ?? null,
  };
}

function toCashOut(row: CashOut): CashOut {
  return { ...row, amount: Number(row.amount) };
}

function toEarlyCashOut(row: EarlyCashOut): EarlyCashOut {
  return {
    ...row,
    cash_out_amount: Number(row.cash_out_amount),
    verified_buy_in_amount: row.verified_buy_in_amount == null ? null : Number(row.verified_buy_in_amount),
    funding_adjustment: row.funding_adjustment == null ? null : Number(row.funding_adjustment),
    net_amount: row.net_amount == null ? null : Number(row.net_amount),
  };
}

function toGameEvent(row: GameEvent): GameEvent {
  return {
    ...row,
    amount: row.amount == null ? null : Number(row.amount),
    metadata: row.metadata ?? {},
  };
}

// ---------------------------------------------------------------------------
// localStorage (single-device) mode
// ---------------------------------------------------------------------------

const STORE_KEY = "ante_store";

interface LocalStore {
  games: Game[];
  players: Player[];
  buyIns: BuyIn[];
  cashOuts: CashOut[];
  /** Typed chip counts set aside while the host is back in the game. */
  heldCashOuts: CashOut[];
  earlyCashOuts: EarlyCashOut[];
  events: GameEvent[];
  feedback: GameFeedback[];
}

const subscribers = new Map<string, Set<(snapshot: GameSnapshot) => void>>();

function emptyStore(): LocalStore {
  return { games: [], players: [], buyIns: [], cashOuts: [], heldCashOuts: [], earlyCashOuts: [], events: [], feedback: [] };
}

function loadStore(): LocalStore {
  if (typeof window === "undefined") {
    return emptyStore();
  }
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    if (!raw) {
      return emptyStore();
    }
    const parsed = JSON.parse(raw) as Partial<LocalStore>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Invalid saved ledger.");
    }
    for (const key of ["games", "players", "buyIns", "cashOuts", "heldCashOuts", "earlyCashOuts", "events", "feedback"] as const) {
      if (parsed[key] !== undefined && !Array.isArray(parsed[key])) {
        throw new Error("Invalid saved ledger.");
      }
    }
    return {
      games: parsed.games ?? [],
      players: parsed.players ?? [],
      buyIns: parsed.buyIns ?? [],
      cashOuts: parsed.cashOuts ?? [],
      heldCashOuts: parsed.heldCashOuts ?? [],
      earlyCashOuts: parsed.earlyCashOuts ?? [],
      events: parsed.events ?? [],
      feedback: parsed.feedback ?? [],
    };
  } catch {
    throw new Error("Could not read the ledger saved in this browser. Your saved data has not been replaced. Restore browser storage access and reload, or contact support before clearing it.");
  }
}

function persistStore(store: LocalStore): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(store));
  } catch {
    throw new Error("This change was not saved. Browser storage is unavailable or full. Keep this page open, restore storage access, then retry.");
  }
}

function buildSnapshot(store: LocalStore, gameId: string): GameSnapshot | null {
  const game = store.games.find((g) => g.id === gameId);
  if (!game) {
    return null;
  }
  const players = store.players
    .filter((p) => p.game_id === gameId)
    .sort((a, b) => a.joined_at.localeCompare(b.joined_at));
  const buyIns = store.buyIns
    .filter((b) => b.game_id === gameId)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  const cashOuts = store.cashOuts
    .filter((c) => c.game_id === gameId)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  const earlyCashOuts = store.earlyCashOuts
    .filter((item) => item.game_id === gameId)
    .sort((a, b) => a.requested_at.localeCompare(b.requested_at));
  const events = store.events
    .filter((event) => event.game_id === gameId)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  return { game, players, buyIns, cashOuts, earlyCashOuts, events };
}

function lockedEarlyCashOutForPlayer(
  store: LocalStore,
  gameId: string,
  playerId: string | null
): EarlyCashOut | undefined {
  if (!playerId) return undefined;
  return store.earlyCashOuts.find(
    (item) => item.game_id === gameId && item.player_id === playerId && item.status === "locked"
  );
}

function addLocalEvent(
  store: LocalStore,
  input: {
    gameId: string;
    eventType: GameEventType;
    actorPlayerId?: string | null;
    subjectPlayerId?: string | null;
    amount?: number | null;
    metadata?: GameEventMetadata;
    createdAt?: string;
  }
): GameEvent {
  const event: GameEvent = {
    id: randomUUID(),
    game_id: input.gameId,
    event_type: input.eventType,
    actor_player_id: input.actorPlayerId ?? null,
    subject_player_id: input.subjectPlayerId ?? null,
    amount: input.amount == null ? null : round2(input.amount),
    metadata: input.metadata ?? {},
    created_at: input.createdAt ?? new Date().toISOString(),
  };
  store.events.push(event);
  return event;
}

function currentLocalPlayerId(store: LocalStore, gameId: string): string | null {
  const sessionId = getSessionId();
  return (
    store.players.find(
      (player) => player.game_id === gameId && player.session_id === sessionId
    )?.id ?? null
  );
}

function requireLocalGameStatus(
  store: LocalStore,
  gameId: string,
  status: Game["status"]
): Game {
  const game = store.games.find((item) => item.id === gameId);
  if (!game) throw new Error("Game not found.");
  if (game.status !== status) {
    throw new Error(status === "active"
      ? "The active ledger is already closed."
      : "Finalized games are read-only.");
  }
  return game;
}

function emitSnapshot(gameId: string, store: LocalStore): void {
  const snapshot = buildSnapshot(store, gameId);
  if (!snapshot) {
    return;
  }
  const callbacks = subscribers.get(gameId);
  if (!callbacks) {
    return;
  }
  callbacks.forEach((callback) => {
    try {
      callback(snapshot);
    } catch (err) {
      console.error("Error in game subscriber:", err);
    }
  });
}

async function generateUniqueRoomCode(store: LocalStore): Promise<string> {
  const usedCodes = new Set(store.games.map((g) => g.code));
  for (let attempt = 0; attempt < 10; attempt++) {
    const candidate = generateRoomCode();
    if (!usedCodes.has(candidate)) {
      return candidate;
    }
  }
  throw new Error("Could not generate a unique room code. Please try again.");
}

async function createGameLocal(
  name: string,
  hostName: string,
  buyInAmount: number,
  userId?: string | null,
  acquisitionSource?: AcquisitionSource | null,
): Promise<{ code: string; gameId: string }> {
  const store = loadStore();
  const sessionId = getSessionId();
  const code = await generateUniqueRoomCode(store);
  const now = new Date().toISOString();
  const gameId = randomUUID();

  const game: Game = {
    id: gameId,
    code,
    name,
    host_user_id: userId ?? null,
    host_session_id: sessionId,
    host_name: hostName,
    buy_in_amount: round2(buyInAmount),
    status: "active",
    host_is_anonymous: userId == null,
    expires_at: userId == null ? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString() : null,
    created_at: now,
    ended_at: null,
    settlement_mode: "min",
    settlement_bank_player_id: null,
    acquisition_source: acquisitionSource ?? null,
  };

  const player: Player = {
    id: randomUUID(),
    game_id: gameId,
    session_id: sessionId,
    name: hostName,
    is_host: true,
    joined_at: now,
    left_at: null,
    user_id: userId ?? null,
  };

  store.games.push(game);
  store.players.push(player);
  addLocalEvent(store, {
    gameId,
    eventType: "game_created",
    actorPlayerId: player.id,
    subjectPlayerId: player.id,
    metadata: { player_name: hostName },
    createdAt: now,
  });
  addLocalEvent(store, {
    gameId,
    eventType: "player_joined",
    actorPlayerId: player.id,
    subjectPlayerId: player.id,
    metadata: { player_name: hostName },
    createdAt: now,
  });
  const buyIn: BuyIn = {
    id: randomUUID(),
    game_id: gameId,
    player_id: player.id,
    amount: round2(buyInAmount),
    type: "buy_in",
    fronted_by_player_id: null,
    verified: true,
    created_at: now,
  };
  store.buyIns.push(buyIn);
  addLocalEvent(store, {
    gameId,
    eventType: "buy_in_added",
    actorPlayerId: player.id,
    subjectPlayerId: player.id,
    amount: buyIn.amount,
    metadata: {
      player_name: hostName,
      buy_in_id: buyIn.id,
      buy_in_type: "buy_in",
    },
    createdAt: now,
  });
  persistStore(store);
  emitSnapshot(gameId, store);

  return { code, gameId };
}

async function joinGameLocal(
  code: string,
  playerName: string,
  userId: string | null | undefined,
  requestOpeningBuyIn: boolean,
): Promise<{ gameId: string; playerId: string }> {
  const store = loadStore();
  const sessionId = getSessionId();
  const normalized = normalizeRoomCode(code);

  const game = store.games.find((g) => g.code === normalized);
  if (!game) {
    throw new Error("Game not found.");
  }
  if (game.status !== "active") {
    throw new Error("This game is no longer accepting players.");
  }

  const existing = resolveCurrentPlayer(
    store.players.filter(player => player.game_id === game.id), sessionId, userId ?? null,
  );
  if (existing) {
    return { gameId: game.id, playerId: existing.id };
  }

  if (store.players.some(player => player.game_id === game.id && lobbyNameKey(player.name) === lobbyNameKey(playerName))) {
    throw new Error(duplicateJoinMessage(playerName));
  }
  if (store.players.filter(player => player.game_id === game.id && !player.left_at).length >= 12) {
    throw new Error("This game already has the maximum number of players.");
  }

  const player: Player = {
    id: randomUUID(),
    game_id: game.id,
    session_id: sessionId,
    name: playerName,
    is_host: false,
    joined_at: new Date().toISOString(),
    left_at: null,
    user_id: userId ?? null,
  };
  store.players.push(player);
  addLocalEvent(store, {
    gameId: game.id,
    eventType: "player_joined",
    actorPlayerId: player.id,
    subjectPlayerId: player.id,
    metadata: { player_name: playerName },
    createdAt: player.joined_at,
  });
  if (requestOpeningBuyIn) {
    const openingBuyIn: BuyIn = {
      id: randomUUID(),
      game_id: game.id,
      player_id: player.id,
      amount: round2(game.buy_in_amount),
      type: "buy_in",
      fronted_by_player_id: null,
      verified: false,
      created_at: player.joined_at,
    };
    store.buyIns.push(openingBuyIn);
    addLocalEvent(store, {
      gameId: game.id,
      eventType: "buy_in_added",
      actorPlayerId: player.id,
      subjectPlayerId: player.id,
      amount: openingBuyIn.amount,
      metadata: {
        player_name: player.name,
        buy_in_id: openingBuyIn.id,
        buy_in_type: "buy_in",
      },
      createdAt: player.joined_at,
    });
  }
  persistStore(store);
  emitSnapshot(game.id, store);

  return { gameId: game.id, playerId: player.id };
}

async function getGameLocal(code: string): Promise<Game | null> {
  const store = loadStore();
  const normalized = normalizeRoomCode(code);
  return store.games.find((g) => g.code === normalized) ?? null;
}

async function addHostPlayerLocal(
  gameId: string,
  name: string,
  openingBuyIn: number,
  operationKey: string,
): Promise<Player> {
  const store = loadStore();
  requireLocalGameStatus(store, gameId, "active");
  const host = store.players.find((player) =>
    player.game_id === gameId && player.is_host && player.session_id === getSessionId() && !player.left_at
  );
  if (!host) throw new Error("Only the host can add players.");
  const existing = store.players.find((player) => player.host_add_operation_key === operationKey);
  if (existing) {
    if (existing.game_id !== gameId) throw new Error("This request belongs to another game.");
    const recordedAmount = store.buyIns.find((buyIn) => buyIn.operation_key === operationKey)?.amount ?? 0;
    if (existing.name !== name || recordedAmount !== openingBuyIn) {
      throw new Error("This request was already used for a different player or buy-in.");
    }
    return existing;
  }
  if (store.players.some(player => player.game_id === gameId && lobbyNameKey(player.name) === lobbyNameKey(name))) {
    throw new Error(duplicateNameMessage(name));
  }
  if (store.players.filter((player) => player.game_id === gameId && !player.left_at).length >= 12) {
    throw new Error("This game already has the maximum number of players.");
  }
  const player = recordHostManagedPlayerLocal(store, host, name, openingBuyIn, operationKey);
  persistStore(store);
  emitSnapshot(gameId, store);
  return player;
}

function recordHostManagedPlayerLocal(
  store: LocalStore,
  host: Player,
  name: string,
  openingBuyIn: number,
  operationKey: string,
): Player {
  const gameId = host.game_id;
  const now = new Date().toISOString();
  const player: Player = {
    id: randomUUID(), game_id: gameId, name, session_id: null, user_id: null,
    host_add_operation_key: operationKey, is_host: false, joined_at: now, left_at: null,
  };
  store.players.push(player);
  addLocalEvent(store, {
    gameId, eventType: "player_joined", actorPlayerId: host.id, subjectPlayerId: player.id,
    metadata: { player_name: name, added_by_host: true }, createdAt: now,
  });
  if (openingBuyIn > 0) {
    const buyIn: BuyIn = {
      id: randomUUID(), game_id: gameId, player_id: player.id, amount: openingBuyIn,
      type: "buy_in", fronted_by_player_id: null, verified: true, created_at: now,
      operation_key: operationKey,
    };
    store.buyIns.push(buyIn);
    addLocalEvent(store, {
      gameId, eventType: "buy_in_added", actorPlayerId: host.id, subjectPlayerId: player.id,
      amount: openingBuyIn,
      metadata: { player_name: name, buy_in_id: buyIn.id, buy_in_type: "buy_in" }, createdAt: now,
    });
  }
  return player;
}

function subscribeToGameLocal(
  gameId: string,
  callback: (snapshot: GameSnapshot) => void,
  options?: GameSubscriptionOptions,
): () => void {
  let callbacks = subscribers.get(gameId);
  if (!callbacks) {
    callbacks = new Set();
    subscribers.set(gameId, callbacks);
  }
  callbacks.add(callback);
  options?.onStatusChange?.("connected");

  return () => {
    callbacks?.delete(callback);
    if (callbacks && callbacks.size === 0) {
      subscribers.delete(gameId);
    }
  };
}

/** The ledger is open while the game is active; during the count only its host may change it. */
function requireEditableLedger(store: LocalStore, gameId: string): Game {
  const game = store.games.find((item) => item.id === gameId);
  if (game?.status !== "settling") return requireLocalGameStatus(store, gameId, "active");
  const actorPlayerId = currentLocalPlayerId(store, gameId);
  if (!store.players.some((player) => player.id === actorPlayerId && player.is_host)) {
    throw new Error("Only the host can change entries during the count.");
  }
  return game;
}
async function addBuyInLocal(
  gameId: string,
  playerId: string,
  amount: number,
  type: BuyInType,
  frontedByPlayerId: string | null,
  operationKey: string
): Promise<BuyIn> {
  const store = loadStore();
  const game = requireEditableLedger(store, gameId);
  const existing = store.buyIns.find(
    (buyIn) => buyIn.operation_key === operationKey
  );
  if (existing) {
    return existing;
  }
  const player = store.players.find(
    (item) => item.id === playerId && item.game_id === gameId,
  );
  if (!player) throw new Error("The buy-in player is not in this game.");
  const frontedBy = frontedByPlayerId
    ? store.players.find(
        (item) => item.id === frontedByPlayerId && item.game_id === gameId,
      )
    : null;
  if (frontedByPlayerId && !frontedBy) {
    throw new Error("The player advancing this buy-in is not in this game.");
  }
  if (frontedByPlayerId === playerId) {
    throw new Error("A player cannot advance their own buy-in.");
  }
  if (
    lockedEarlyCashOutForPlayer(store, gameId, playerId)
    || lockedEarlyCashOutForPlayer(store, gameId, frontedByPlayerId)
  ) {
    throw new Error("Buy-ins involving a locked early cash-out cannot be changed.");
  }
  const actorPlayerId = currentLocalPlayerId(store, gameId);
  const actorIsHost = store.players.some(
    (player) => player.id === actorPlayerId && player.is_host
  );
  if (!actorIsHost && actorPlayerId !== playerId) {
    throw new Error("Only the player or host can add this buy-in.");
  }
  if (player.left_at) throw new Error("This player has already left the table.");
  const buyIn: BuyIn = {
    id: randomUUID(),
    game_id: gameId,
    player_id: playerId,
    amount: round2(amount),
    type,
    fronted_by_player_id: frontedByPlayerId ?? null,
    verified: actorIsHost,
    created_at: new Date().toISOString(),
    operation_key: operationKey,
  };
  store.buyIns.push(buyIn);
  // A split agreed for the old difference no longer applies.
  game.discrepancy_allocation = null;
  addLocalEvent(store, {
    gameId,
    eventType: "buy_in_added",
    actorPlayerId,
    subjectPlayerId: playerId,
    amount: buyIn.amount,
    metadata: {
      player_name: player?.name,
      buy_in_id: buyIn.id,
      buy_in_type: type,
      fronted_by_name: frontedBy?.name,
    },
    createdAt: buyIn.created_at,
  });
  persistStore(store);
  emitSnapshot(gameId, store);
  return buyIn;
}

async function removeBuyInLocal(buyInId: string, withdrawn = false): Promise<void> {
  const store = loadStore();
  const buyIn = store.buyIns.find((b) => b.id === buyInId);
  const game = buyIn ? requireEditableLedger(store, buyIn.game_id) : null;
  if (
    buyIn
    && (
      lockedEarlyCashOutForPlayer(store, buyIn.game_id, buyIn.player_id)
      || lockedEarlyCashOutForPlayer(store, buyIn.game_id, buyIn.fronted_by_player_id)
    )
  ) {
    throw new Error("Buy-ins involving a locked early cash-out cannot be changed.");
  }
  if (buyIn && game) {
    const player = store.players.find((item) => item.id === buyIn.player_id);
    if (
      game.status === "settling"
      && !store.buyIns.some((other) => other.id !== buyIn.id && other.player_id === buyIn.player_id)
      && store.cashOuts.some((item) => item.player_id === buyIn.player_id)
    ) {
      throw new Error(`${player?.name} has chips counted. Change the amount instead.`);
    }
    game.discrepancy_allocation = null;
    addLocalEvent(store, {
      gameId: buyIn.game_id,
      eventType: "buy_in_removed",
      actorPlayerId: currentLocalPlayerId(store, buyIn.game_id),
      subjectPlayerId: buyIn.player_id,
      amount: buyIn.amount,
      metadata: {
        player_name: player?.name,
        buy_in_id: buyIn.id,
        buy_in_type: buyIn.type,
        ...(withdrawn ? { withdrawn } : {}),
      },
    });
  }
  store.buyIns = store.buyIns.filter((b) => b.id !== buyInId);
  persistStore(store);
  if (buyIn) {
    emitSnapshot(buyIn.game_id, store);
  }
}

async function verifyBuyInLocal(buyInId: string): Promise<void> {
  const store = loadStore();
  const buyIn = store.buyIns.find((b) => b.id === buyInId);
  if (buyIn) requireLocalGameStatus(store, buyIn.game_id, "active");
  if (
    buyIn
    && (
      lockedEarlyCashOutForPlayer(store, buyIn.game_id, buyIn.player_id)
      || lockedEarlyCashOutForPlayer(store, buyIn.game_id, buyIn.fronted_by_player_id)
    )
  ) {
    throw new Error("Buy-ins involving a locked early cash-out cannot be changed.");
  }
  if (buyIn) {
    buyIn.verified = true;
    const player = store.players.find((item) => item.id === buyIn.player_id);
    addLocalEvent(store, {
      gameId: buyIn.game_id,
      eventType: "buy_in_verified",
      actorPlayerId: currentLocalPlayerId(store, buyIn.game_id),
      subjectPlayerId: buyIn.player_id,
      amount: buyIn.amount,
      metadata: {
        player_name: player?.name,
        buy_in_id: buyIn.id,
        buy_in_type: buyIn.type,
      },
    });
  }
  persistStore(store);
  if (buyIn) {
    emitSnapshot(buyIn.game_id, store);
  }
}

async function unverifyBuyInLocal(buyInId: string): Promise<void> {
  const store = loadStore();
  const buyIn = store.buyIns.find((b) => b.id === buyInId);
  if (!buyIn?.verified) return;
  requireLocalGameStatus(store, buyIn.game_id, "active");
  const actorPlayerId = currentLocalPlayerId(store, buyIn.game_id);
  if (!store.players.some((player) => player.id === actorPlayerId && player.is_host)) {
    throw new Error("Only the host can change entries.");
  }
  const approval = (event: GameEvent) => event.event_type === "buy_in_verified" && event.metadata.buy_in_id === buyInId;
  if (!store.events.some(approval)) throw new Error("Only an approved request can be put back.");
  store.events = store.events.filter((event) => !approval(event));
  buyIn.verified = false;
  persistStore(store);
  emitSnapshot(buyIn.game_id, store);
}

async function updateBuyInLocal(
  buyInId: string,
  amount: number,
  operationKey: string,
): Promise<void> {
  const store = loadStore();
  const buyIn = store.buyIns.find((b) => b.id === buyInId);
  const game = buyIn ? requireEditableLedger(store, buyIn.game_id) : null;
  if (
    buyIn
    && (
      lockedEarlyCashOutForPlayer(store, buyIn.game_id, buyIn.player_id)
      || lockedEarlyCashOutForPlayer(store, buyIn.game_id, buyIn.fronted_by_player_id)
    )
  ) {
    throw new Error("Buy-ins involving a locked early cash-out cannot be changed.");
  }
  if (buyIn && game) {
    const actorPlayerId = currentLocalPlayerId(store, buyIn.game_id);
    const actor = store.players.find((player) => player.id === actorPlayerId);
    if (!actor?.is_host) throw new Error("Only the host can correct a buy-in.");
    if (buyIn.host_edit_operation_key === operationKey) return;
    const previousAmount = buyIn.amount;
    buyIn.amount = round2(amount);
    buyIn.verified = true;
    buyIn.host_edit_operation_key = operationKey;
    game.discrepancy_allocation = null;
    const player = store.players.find((item) => item.id === buyIn.player_id);
    addLocalEvent(store, {
      gameId: buyIn.game_id,
      eventType: "buy_in_updated",
      actorPlayerId,
      subjectPlayerId: buyIn.player_id,
      amount: buyIn.amount,
      metadata: {
        player_name: player?.name,
        buy_in_id: buyIn.id,
        buy_in_type: buyIn.type,
        previous_amount: previousAmount,
        verified_by_correction: true,
      },
    });
  }
  persistStore(store);
  if (buyIn) {
    emitSnapshot(buyIn.game_id, store);
  }
}

async function markBuyInAdvanceRepaidLocal(buyInId: string): Promise<void> {
  const store = loadStore();
  const buyIn = store.buyIns.find((item) => item.id === buyInId);
  if (!buyIn?.fronted_by_player_id) return;
  requireLocalGameStatus(store, buyIn.game_id, "active");
  if (
    lockedEarlyCashOutForPlayer(store, buyIn.game_id, buyIn.player_id)
    || lockedEarlyCashOutForPlayer(store, buyIn.game_id, buyIn.fronted_by_player_id)
  ) {
    throw new Error("Buy-ins involving a locked early cash-out cannot be changed.");
  }
  const actorPlayerId = currentLocalPlayerId(store, buyIn.game_id);
  const actor = store.players.find((player) => player.id === actorPlayerId);
  if (!actor?.is_host) throw new Error("Only the host can mark an advance repaid.");

  const borrower = store.players.find((player) => player.id === buyIn.player_id);
  const lender = store.players.find(
    (player) => player.id === buyIn.fronted_by_player_id,
  );
  buyIn.fronted_by_player_id = null;
  addLocalEvent(store, {
    gameId: buyIn.game_id,
    eventType: "buy_in_advance_repaid",
    actorPlayerId,
    subjectPlayerId: buyIn.player_id,
    amount: buyIn.amount,
    metadata: {
      player_name: borrower?.name,
      buy_in_id: buyIn.id,
      buy_in_type: buyIn.type,
      fronted_by_name: lender?.name,
    },
  });
  persistStore(store);
  emitSnapshot(buyIn.game_id, store);
}

async function removePlayerLocal(playerId: string): Promise<void> {
  const store = loadStore();
  const player = store.players.find((p) => p.id === playerId);
  if (player) {
    requireLocalGameStatus(store, player.game_id, "active");
    const actor = store.players.find(item => item.id === currentLocalPlayerId(store, player.game_id));
    if (!actor?.is_host || actor.left_at) throw new Error("Only the active host can remove a player.");
    if (player.is_host) throw new Error("Transfer the host role and leave instead of deleting the host seat.");
    addLocalEvent(store, {
      gameId: player.game_id,
      eventType: "player_removed",
      actorPlayerId: currentLocalPlayerId(store, player.game_id),
      subjectPlayerId: player.id,
      metadata: { player_name: player.name },
    });
  }
  store.players = store.players.filter((p) => p.id !== playerId);
  // Mirror the DB cascade: removing a player removes their buy-ins/cash-outs.
  store.buyIns = store.buyIns.filter((b) => b.player_id !== playerId);
  store.cashOuts = store.cashOuts.filter((c) => c.player_id !== playerId);
  store.earlyCashOuts = store.earlyCashOuts.filter(
    (item) => item.player_id !== playerId && item.bank_player_id !== playerId
  );
  persistStore(store);
  if (player) {
    emitSnapshot(player.game_id, store);
  }
}

/** Host-approved return keeps the original seat and all financial entries. */
export async function restorePlayerToTableLocal(gameId: string, playerId: string): Promise<void> {
  const store = loadStore();
  requireLocalGameStatus(store, gameId, "active");
  const host = store.players.find(player => player.game_id === gameId
    && player.is_host && !player.left_at && player.session_id === getSessionId());
  if (!host) throw new Error("Only the host can return a player to the table.");
  const player = store.players.find(item => item.id === playerId && item.game_id === gameId);
  if (!player || player.is_host) throw new Error("Choose a non-host player in this game.");
  if (store.earlyCashOuts.some(item => item.player_id === playerId
    && item.game_id === gameId && (item.status === "requested" || item.status === "locked"))) {
    throw new Error("This player has a pending or locked early cash-out and cannot return.");
  }
  if (!player.left_at) return;
  if (store.players.filter(item => item.game_id === gameId && !item.left_at).length >= 12) {
    throw new Error("This game already has the maximum number of players.");
  }
  seatAgainLocal(store, host.id, player);
  persistStore(store);
  emitSnapshot(gameId, store);
}

function seatAgainLocal(store: LocalStore, hostId: string, player: Player): void {
  player.left_at = null;
  addLocalEvent(store, { gameId: player.game_id, eventType: "player_joined", actorPlayerId: hostId,
    subjectPlayerId: player.id, metadata: { player_name: player.name, returned_to_table: true } });
}

/** Takes back a confirmed early leave: the cash-out goes and the seat returns. */
async function undoEarlyCashOutLocal(earlyCashOutId: string, expectedUpdatedAt: string): Promise<void> {
  const paid = await getSettlementPaymentStatuses(loadStore().earlyCashOuts.find((item) => item.id === earlyCashOutId)?.game_id ?? "");
  const store = loadStore();
  const request = store.earlyCashOuts.find((item) => item.id === earlyCashOutId);
  const host = store.players.find((item) => item.game_id === request?.game_id
    && item.is_host && !item.left_at && item.session_id === getSessionId());
  if (!request || !host) throw new Error("Only the host can bring this player back.");
  if (request.status === "cancelled") return;
  if (request.status !== "locked") throw new Error("This player has not left early.");
  if (request.updated_at !== expectedUpdatedAt) throw new Error("This cash-out changed. Check it and try again.");
  requireLocalGameStatus(store, request.game_id, "active");
  const transfer = getEarlyCashOutTransfer(request, store.players);
  if (transfer && paid.some((item) => item.settled && item.key === settlementPaymentKey("early_exit", transfer))) {
    throw new Error("Untick the payment first.");
  }
  const later = laterLeaver(store, request);
  if (later) throw new Error(`Bring ${later.name} back first.`);
  if (store.players.filter((item) => item.game_id === request.game_id && !item.left_at).length >= 12) {
    throw new Error("This game already has the maximum number of players.");
  }
  const player = store.players.find((item) => item.id === request.player_id)!;
  Object.assign(request, {
    status: "cancelled" as const, cancelled_at: new Date().toISOString(), updated_at: new Date().toISOString(), locked_at: null,
    bank_player_id: null, verified_buy_in_amount: null, funding_adjustment: null, net_amount: null,
  });
  store.cashOuts = store.cashOuts.filter((item) => item.game_id !== request.game_id || item.player_id !== player.id);
  addLocalEvent(store, { gameId: request.game_id, eventType: "early_cash_out_cancelled", actorPlayerId: host.id,
    subjectPlayerId: player.id, amount: request.cash_out_amount, metadata: { player_name: player.name } });
  seatAgainLocal(store, host.id, player);
  persistStore(store);
  emitSnapshot(request.game_id, store);
}

async function leaveGameLocal(playerId: string): Promise<void> {
  const store = loadStore();
  const player = store.players.find((p) => p.id === playerId);
  if (player) requireLocalGameStatus(store, player.game_id, "active");
  if (player) {
    player.left_at = new Date().toISOString();
    addLocalEvent(store, {
      gameId: player.game_id,
      eventType: "player_left",
      actorPlayerId: player.id,
      subjectPlayerId: player.id,
      metadata: { player_name: player.name },
      createdAt: player.left_at,
    });
  }
  persistStore(store);
  if (player) {
    emitSnapshot(player.game_id, store);
  }
}

async function requestEarlyCashOutLocal(
  gameId: string,
  playerId: string,
  cashOutAmount: number
): Promise<EarlyCashOut> {
  const store = loadStore();
  requireLocalGameStatus(store, gameId, "active");
  const player = store.players.find(
    (item) => item.id === playerId && item.game_id === gameId
  );
  if (!player) throw new Error("Player not found.");
  const actorPlayerId = currentLocalPlayerId(store, gameId);
  const actorIsHost = store.players.some((item) => item.id === actorPlayerId && item.is_host);
  if (player.session_id !== getSessionId() && !actorIsHost) {
    throw new Error("Only the player or host can request an early cash-out.");
  }
  if (player.left_at) throw new Error("You already left this table.");
  if (player.is_host) throw new Error("Transfer the host role before requesting an early cash-out.");
  const amountError = validateCurrencyAmount(cashOutAmount);
  if (amountError) throw new Error(amountError);

  const existing = store.earlyCashOuts.find(
    (item) => item.game_id === gameId && item.player_id === playerId
  );
  if (existing?.status === "locked") {
    throw new Error("This early cash-out is already locked.");
  }
  const now = new Date().toISOString();
  const request: EarlyCashOut = existing ?? {
    id: randomUUID(),
    game_id: gameId,
    player_id: playerId,
    bank_player_id: null,
    cash_out_amount: 0,
    verified_buy_in_amount: null,
    funding_adjustment: null,
    net_amount: null,
    status: "requested",
    requested_at: now,
    locked_at: null,
    cancelled_at: null,
    updated_at: now,
  };
  Object.assign(request, {
    bank_player_id: null,
    cash_out_amount: round2(cashOutAmount),
    verified_buy_in_amount: null,
    funding_adjustment: null,
    net_amount: null,
    status: "requested" as const,
    requested_at: now,
    locked_at: null,
    cancelled_at: null,
    updated_at: now,
  });
  if (!existing) store.earlyCashOuts.push(request);
  addLocalEvent(store, {
    gameId,
    eventType: "early_cash_out_requested",
    actorPlayerId,
    subjectPlayerId: playerId,
    amount: request.cash_out_amount,
    metadata: { player_name: player.name },
    createdAt: now,
  });
  persistStore(store);
  emitSnapshot(gameId, store);
  return request;
}

async function cancelEarlyCashOutLocal(earlyCashOutId: string): Promise<EarlyCashOut> {
  const store = loadStore();
  const request = store.earlyCashOuts.find((item) => item.id === earlyCashOutId);
  if (!request) throw new Error("Early cash-out request not found.");
  requireLocalGameStatus(store, request.game_id, "active");
  if (request.status !== "requested") {
    throw new Error("Only a pending early cash-out can be cancelled.");
  }
  const player = store.players.find((item) => item.id === request.player_id);
  const actor = store.players.find(
    (item) => item.game_id === request.game_id && item.session_id === getSessionId()
  );
  if (!actor || (!actor.is_host && actor.id !== request.player_id)) {
    throw new Error("Only the player or host can cancel this request.");
  }
  const now = new Date().toISOString();
  request.status = "cancelled";
  request.cancelled_at = now;
  request.updated_at = now;
  addLocalEvent(store, {
    gameId: request.game_id,
    eventType: "early_cash_out_cancelled",
    actorPlayerId: actor.id,
    subjectPlayerId: request.player_id,
    amount: request.cash_out_amount,
    metadata: { player_name: player?.name },
    createdAt: now,
  });
  persistStore(store);
  emitSnapshot(request.game_id, store);
  return request;
}

interface EarlyCashOutApprovalReview {
  updatedAt: string;
  cashOutAmount: number;
  bankPlayerId: string;
  verifiedBuyInAmount: number;
  net: number;
}

async function approveEarlyCashOutLocal(earlyCashOutId: string, review?: EarlyCashOutApprovalReview): Promise<EarlyCashOut> {
  const store = loadStore();
  const request = store.earlyCashOuts.find((item) => item.id === earlyCashOutId);
  if (!request) throw new Error("Early cash-out request not found.");
  requireLocalGameStatus(store, request.game_id, "active");
  if (request.status !== "requested") {
    throw new Error("This early cash-out is no longer pending.");
  }
  const bank = store.players.find(
    (item) => item.game_id === request.game_id
      && item.is_host
      && !item.left_at
      && item.session_id === getSessionId()
  );
  if (!bank) throw new Error("Only the host can approve an early cash-out.");
  if (review && (request.updated_at !== review.updatedAt || request.cash_out_amount !== review.cashOutAmount)) {
    throw new Error("This request changed. Review the current cash-out before continuing.");
  }
  const player = store.players.find(
    (item) => item.id === request.player_id && item.game_id === request.game_id
  );
  if (!player || player.left_at) throw new Error("This player has already left the table.");
  if (player.is_host) throw new Error("Transfer the host role before cashing out early.");
  const hasPending = store.buyIns.some(
    (buyIn) => buyIn.game_id === request.game_id
      && !buyIn.verified
      && (buyIn.player_id === player.id || buyIn.fronted_by_player_id === player.id)
  );
  if (hasPending) throw new Error("Resolve every pending buy-in involving this player first.");
  if (store.cashOuts.some((item) => item.game_id === request.game_id && item.player_id === player.id)) {
    throw new Error("This player already has a cash-out.");
  }

  const verifiedBuyIns = store.buyIns.filter(
    (buyIn) => buyIn.game_id === request.game_id && buyIn.verified
  );
  const invested = verifiedBuyIns
    .filter((buyIn) => buyIn.player_id === player.id)
    .reduce((total, buyIn) => total + buyIn.amount, 0);
  const priorCarry = store.earlyCashOuts
    .filter((item) => item.game_id === request.game_id && item.bank_player_id === player.id && item.status === "locked")
    .reduce((total, item) => total + (item.net_amount ?? 0), 0);
  const funding = round2(getPlayerFundingAdjustment(verifiedBuyIns, player.id) + priorCarry);
  const net = round2(calculateEarlyCashOutNet(verifiedBuyIns, player.id, request.cash_out_amount) + priorCarry);
  if (review && (bank.id !== review.bankPlayerId || round2(invested) !== review.verifiedBuyInAmount || net !== review.net)) {
    throw new Error("The payment changed. Review the updated cash-out before locking.");
  }
  const now = new Date().toISOString();
  Object.assign(request, {
    bank_player_id: bank.id,
    verified_buy_in_amount: round2(invested),
    funding_adjustment: funding,
    net_amount: net,
    status: "locked" as const,
    locked_at: now,
    cancelled_at: null,
    updated_at: now,
  });
  store.cashOuts.push({
    id: randomUUID(),
    game_id: request.game_id,
    player_id: player.id,
    amount: request.cash_out_amount,
    created_at: now,
  });
  player.left_at = now;
  addLocalEvent(store, {
    gameId: request.game_id,
    eventType: "early_cash_out_locked",
    actorPlayerId: bank.id,
    subjectPlayerId: player.id,
    amount: request.cash_out_amount,
    metadata: { player_name: player.name, bank_player_name: bank.name, net_amount: net },
    createdAt: now,
  });
  addLocalEvent(store, {
    gameId: request.game_id,
    eventType: "player_left",
    actorPlayerId: player.id,
    subjectPlayerId: player.id,
    metadata: { player_name: player.name, cash_out_locked: true },
    createdAt: now,
  });
  persistStore(store);
  emitSnapshot(request.game_id, store);
  return request;
}

async function transferHostLocal(gameId: string, targetPlayerId: string): Promise<void> {
  const store = loadStore();
  const game = requireLocalGameStatus(store, gameId, "active");
  const currentHost = store.players.find(
    (player) => player.game_id === gameId && player.is_host
  );
  const nextHost = store.players.find(
    (player) => player.id === targetPlayerId && player.game_id === gameId && !player.left_at
  );
  if (!game || !currentHost || !nextHost) {
    throw new Error("That player is no longer at the table.");
  }
  if (currentHost.session_id !== getSessionId()) {
    throw new Error("Only the host can transfer the table.");
  }
  if (!nextHost.session_id) {
    throw new Error("Choose a player who has joined on their own device.");
  }
  for (const player of store.players.filter((player) => player.game_id === gameId)) {
    player.is_host = player.id === targetPlayerId;
  }
  game.host_session_id = nextHost.session_id;
  game.host_user_id = nextHost.user_id;
  game.host_name = nextHost.name;
  addLocalEvent(store, {
    gameId,
    eventType: "host_transferred",
    actorPlayerId: currentHost.id,
    subjectPlayerId: nextHost.id,
    metadata: { player_name: nextHost.name },
  });
  persistStore(store);
  emitSnapshot(gameId, store);
}

async function addCashOutLocal(
  gameId: string,
  playerId: string,
  amount: number
): Promise<CashOut> {
  const store = loadStore();
  requireLocalGameStatus(store, gameId, "settling");
  const existing = store.cashOuts.find(
    (c) => c.game_id === gameId && c.player_id === playerId
  );
  if (existing) {
    if (lockedEarlyCashOutForPlayer(store, gameId, playerId)) {
      throw new Error("A locked early cash-out cannot be changed.");
    }
    existing.amount = round2(amount);
    const player = store.players.find((item) => item.id === playerId);
    addLocalEvent(store, {
      gameId,
      eventType: "cash_out_updated",
      actorPlayerId: currentLocalPlayerId(store, gameId),
      subjectPlayerId: playerId,
      amount: existing.amount,
      metadata: { player_name: player?.name },
    });
    persistStore(store);
    emitSnapshot(gameId, store);
    return existing;
  }

  const cashOut: CashOut = {
    id: randomUUID(),
    game_id: gameId,
    player_id: playerId,
    amount: round2(amount),
    created_at: new Date().toISOString(),
  };
  store.cashOuts.push(cashOut);
  const player = store.players.find((item) => item.id === playerId);
  addLocalEvent(store, {
    gameId,
    eventType: "cash_out_updated",
    actorPlayerId: currentLocalPlayerId(store, gameId),
    subjectPlayerId: playerId,
    amount: cashOut.amount,
    metadata: { player_name: player?.name },
    createdAt: cashOut.created_at,
  });
  persistStore(store);
  emitSnapshot(gameId, store);
  return cashOut;
}

async function endGameLocal(gameId: string): Promise<void> {
  const store = loadStore();
  const game = requireLocalGameStatus(store, gameId, "active");
  const held = store.heldCashOuts.filter((row) => row.game_id === gameId);
  store.heldCashOuts = store.heldCashOuts.filter((row) => row.game_id !== gameId);
  // A removed player or an early exit since going back supersedes the old count.
  store.cashOuts.push(...held.filter((row) =>
    store.players.some((player) => player.id === row.player_id)
    && !store.cashOuts.some((cashOut) => cashOut.game_id === gameId && cashOut.player_id === row.player_id)
  ));
  const host = store.players.find(
    (player) => player.game_id === gameId && player.is_host && !player.left_at,
  );
  if (
    host
    && !store.buyIns.some((buyIn) => buyIn.game_id === gameId && buyIn.player_id === host.id)
    && !store.cashOuts.some((cashOut) => cashOut.game_id === gameId && cashOut.player_id === host.id)
  ) {
    store.cashOuts.push({
      id: randomUUID(),
      game_id: gameId,
      player_id: host.id,
      amount: 0,
      created_at: new Date().toISOString(),
    });
  }
  game.status = "settling";
  game.ended_at = new Date().toISOString();
  addLocalEvent(store, {
    gameId,
    eventType: "game_settling",
    actorPlayerId: currentLocalPlayerId(store, gameId),
    createdAt: game.ended_at,
  });
  persistStore(store);
  emitSnapshot(gameId, store);
}

async function resumeGameLocal(gameId: string): Promise<void> {
  const store = loadStore();
  const game = store.games.find((item) => item.id === gameId);
  if (!game) throw new Error("Game not found.");
  const actorPlayerId = currentLocalPlayerId(store, gameId);
  const host = store.players.find((player) => player.id === actorPlayerId && player.is_host && !player.left_at);
  if (!host) throw new Error("Only the host can go back to the game.");
  if (game.status === "active") return;
  requireLocalGameStatus(store, gameId, "settling");
  const hostBoughtIn = store.buyIns.some((buyIn) => buyIn.game_id === gameId && buyIn.player_id === host.id);
  const taken = store.cashOuts.filter((row) =>
    row.game_id === gameId && !lockedEarlyCashOutForPlayer(store, gameId, row.player_id)
  );
  store.cashOuts = store.cashOuts.filter((row) => !taken.includes(row));
  store.heldCashOuts.push(...taken.filter((row) => row.player_id !== host.id || row.amount !== 0 || hostBoughtIn));
  game.status = "active";
  game.ended_at = null;
  game.discrepancy_allocation = null;
  addLocalEvent(store, { gameId, eventType: "game_resumed", actorPlayerId: host.id });
  persistStore(store);
  emitSnapshot(gameId, store);
}

async function reopenCountLocal(gameId: string): Promise<void> {
  const store = loadStore();
  const game = store.games.find((item) => item.id === gameId);
  if (!game) throw new Error("Game not found.");
  const actorPlayerId = currentLocalPlayerId(store, gameId);
  if (!store.players.some((player) => player.id === actorPlayerId && player.is_host && !player.left_at)) {
    throw new Error("Only the host can fix a count.");
  }
  if (game.status === "settling") return;
  requireLocalGameStatus(store, gameId, "ended");
  if ((await getSettlementPaymentStatuses(gameId)).some((payment) => payment.settled && !isEarlyPayment(payment))) {
    throw new Error("Unmark the paid payments first.");
  }
  await clearLocalFinalPayments(gameId);
  store.events = store.events.filter((event) => event.game_id !== gameId || event.event_type !== "game_finalized");
  game.status = "settling";
  persistStore(store);
  emitSnapshot(gameId, store);
}

async function reopenCountSupabase(gameId: string): Promise<void> {
  const client = assertSupabase();
  const { error } = await awaitAbortableMutation((signal) => client.rpc("reopen_count_guarded", {
    input_game_id: gameId,
  }).abortSignal(signal), "We couldn't confirm whether the count opened again. Reload before retrying.");
  if (error) throw readable(error);
}

async function markEndedLocal(gameId: string, plan?: FinalSettlementPlan): Promise<void> {
  const store = loadStore();
  const game = requireLocalGameStatus(store, gameId, "settling");
  const actorPlayerId = currentLocalPlayerId(store, gameId);
  const actor = store.players.find((player) => player.id === actorPlayerId);
  if (!actor?.is_host) throw new Error("Only the host can lock the settlement.");
  const normalizedPlan = normalizedSettlementPlan(plan);
  if (normalizedPlan.mode === "bank") {
    const banker = store.players.find(
      (player) => player.id === normalizedPlan.bankPlayerId
        && player.game_id === gameId
        && !player.left_at,
    );
    if (!banker) throw new Error("Choose an active player to act as the bank.");
  }
  game.settlement_mode = normalizedPlan.mode;
  game.settlement_bank_player_id = normalizedPlan.bankPlayerId;
  game.status = "ended";
  addLocalEvent(store, {
    gameId,
    eventType: "game_finalized",
    actorPlayerId,
  });
  persistStore(store);
  emitSnapshot(gameId, store);
}

async function saveDiscrepancyAllocationLocal(
  gameId: string,
  allocation: DiscrepancyAllocationRecord
): Promise<void> {
  const store = loadStore();
  const game = requireLocalGameStatus(store, gameId, "settling");
  game.discrepancy_allocation = allocation;
  addLocalEvent(store, {
    gameId,
    eventType: "discrepancy_allocated",
    actorPlayerId: currentLocalPlayerId(store, gameId),
    amount: allocation.amount,
    metadata: { method: allocation.method, player_count: allocation.player_ids.length },
  });
  persistStore(store);
  emitSnapshot(gameId, store);
}

async function getGameSnapshotLocal(gameId: string): Promise<GameSnapshot> {
  const store = loadStore();
  const snapshot = buildSnapshot(store, gameId);
  if (!snapshot) {
    throw new Error("Game not found.");
  }
  return snapshot;
}

// ---------------------------------------------------------------------------
// Supabase mode
// ---------------------------------------------------------------------------

async function currentSupabasePlayerId(
  client: SupabaseClient,
  gameId: string
): Promise<string | null> {
  const user = await withTimeout(
    requireSessionUser(),
    "Could not confirm your secure session. Check your connection and try again.",
  );
  const { data, error } = await client
    .from("players")
    .select("id,user_id,session_id")
    .eq("game_id", gameId);
  if (error) throw readable(error);
  return resolveCurrentPlayer(data ?? [], getSessionId(), user.id)?.id ?? null;
}

async function requireSupabaseGameStatus(
  client: SupabaseClient,
  gameId: string,
  status: Game["status"]
): Promise<void> {
  const { data, error } = await client
    .from("games")
    .select("status")
    .eq("id", gameId)
    .maybeSingle();
  if (error) throw readable(error);
  if (!data) throw new Error("Game not found.");
  if ((data as { status: Game["status"] }).status !== status) {
    throw new Error(status === "active"
      ? "The active ledger is already closed."
      : "Finalized games are read-only.");
  }
}

async function addSupabaseEvent(
  client: SupabaseClient,
  input: {
    gameId: string;
    eventType: GameEventType;
    actorPlayerId?: string | null;
    subjectPlayerId?: string | null;
    amount?: number | null;
    metadata?: GameEventMetadata;
  }
): Promise<void> {
  const actorPlayerId =
    input.actorPlayerId === undefined
      ? await currentSupabasePlayerId(client, input.gameId)
      : input.actorPlayerId;
  const { error } = await client.from("game_events").insert({
    game_id: input.gameId,
    event_type: input.eventType,
    actor_player_id: actorPlayerId ?? null,
    subject_player_id: input.subjectPlayerId ?? null,
    amount: input.amount ?? null,
    metadata: input.metadata ?? {},
  });
  if (error) {
    if (error.code === "PGRST202") throw new Error("Update this game database to finalize safely.");
    throw readable(error);
  }
}

const GAME_CREATION_REQUEST_KEY = "ante_game_creation_request";

interface StoredGameCreationRequest {
  operationKey: string;
  code: string;
  signature: string;
}

function gameCreationSignature(input: {
  name: string;
  hostName: string;
  buyInAmount: number;
  sessionId: string;
  userId: string;
}): string {
  return JSON.stringify(input);
}

function getGameCreationRequest(signature: string): StoredGameCreationRequest {
  try {
    const raw = window.localStorage.getItem(GAME_CREATION_REQUEST_KEY);
    const stored = raw ? JSON.parse(raw) as Partial<StoredGameCreationRequest> : null;
    if (
      stored?.signature === signature
      && typeof stored.operationKey === "string"
      && typeof stored.code === "string"
      && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(stored.operationKey)
      && /^[A-HJ-NP-Z2-9]{6}$/.test(stored.code)
    ) {
      return stored as StoredGameCreationRequest;
    }
  } catch {
    // Replace a malformed recovery record with a fresh request below.
  }
  const request = { operationKey: randomUUID(), code: generateRoomCode(), signature };
  window.localStorage.setItem(GAME_CREATION_REQUEST_KEY, JSON.stringify(request));
  return request;
}

function clearGameCreationRequest(operationKey: string): void {
  try {
    const raw = window.localStorage.getItem(GAME_CREATION_REQUEST_KEY);
    const stored = raw ? JSON.parse(raw) as Partial<StoredGameCreationRequest> : null;
    if (stored?.operationKey === operationKey) {
      window.localStorage.removeItem(GAME_CREATION_REQUEST_KEY);
    }
  } catch {
    // Cleanup must never turn a confirmed room into a failed creation.
  }
}

async function createGameSupabase(
  name: string,
  hostName: string,
  buyInAmount: number,
  _userId?: string | null,
  acquisitionSource?: AcquisitionSource | null,
): Promise<{ code: string; gameId: string }> {
  await startSession();
  const { client, userId } = await ensureSupabaseReady();
  const sessionId = getSessionId();
  const signature = gameCreationSignature({
    name,
    hostName,
    buyInAmount,
    sessionId,
    userId,
  });
  let request = getGameCreationRequest(signature);

  for (let attempt = 0; attempt < 10; attempt++) {
    const { data, error } = await awaitAbortableMutation((signal) => client
      .rpc("create_game_idempotent", {
        input_code: request.code,
        input_game_name: name,
        input_host_name: hostName,
        input_buy_in: buyInAmount,
        input_session_id: sessionId,
        input_host_is_playing: true,
        input_operation_key: request.operationKey,
      })
      .abortSignal(signal)
      .single(), "We couldn't confirm whether your game was created. Retry to safely continue.");

    if (!error && data) {
      const row = data as { code: string; game_id: string };
      clearGameCreationRequest(request.operationKey);
      if (acquisitionSource) {
        // The ledger has committed. Reporting the optional acquisition source
        // must never turn that success into a false creation failure.
        void Promise.resolve(client
          .from("games")
          .update({ acquisition_source: acquisitionSource })
          .eq("id", row.game_id))
          .catch(() => undefined);
      }
      return { code: row.code, gameId: row.game_id };
    }
    if (error?.code === "23505" && !error.message.includes("name")) {
      // A room-code collision is known not to have committed this request, so
      // a new operation/code is safe. All unknown outcomes retain their key.
      clearGameCreationRequest(request.operationKey);
      request = getGameCreationRequest(signature);
      continue;
    }
    if (error?.code === "23505") throw new Error(duplicateNameMessage(hostName));
    if (error?.code === "PGRST202") {
      throw new Error("Update this game database to enable safe game creation retries.");
    }
    throw error ? readable(error) : new Error("Could not create the game.");
  }
  throw new Error("Could not generate a unique room code. Please try again.");
}

const JOIN_UNCONFIRMED = "We couldn't confirm whether you joined. Retry to safely continue.";

async function joinGameSupabase(
  code: string,
  playerName: string,
  requestOpeningBuyIn: boolean,
): Promise<{ gameId: string; playerId: string }> {
  await startSession();
  const { client } = await ensureSupabaseReady();
  const sessionId = getSessionId();
  const normalized = normalizeRoomCode(code);

  const { data, error } = await awaitAbortableMutation((signal) => client
    .rpc("join_game_guarded", {
      input_code: normalized,
      input_player_name: playerName,
      input_session_id: sessionId,
      ...(requestOpeningBuyIn ? {} : { input_request_opening_buy_in: false }),
    })
    .abortSignal(signal)
    .single(), JOIN_UNCONFIRMED);
  if (error) {
    throw new Error(error.code === "23505" && error.message.includes("name")
      ? duplicateJoinMessage(playerName) : readable(error).message);
  }
  const row = data as { game_id: string; player_id: string };
  return { gameId: row.game_id, playerId: row.player_id };
}

async function getGameSupabase(code: string): Promise<Game | null> {
  const { client } = await ensureSupabaseReady();
  const normalized = normalizeRoomCode(code);
  const { data, error } = await client
    .rpc("get_game_by_code", { input_code: normalized })
    .maybeSingle();
  if (error) {
    if (error.message.startsWith("Too many requests")) throw new Error(error.message);
    throw readable(error);
  }
  if (!data) {
    return null;
  }
  return toGame(data as Game);
}

function subscribeToGameSupabase(
  gameId: string,
  callback: (snapshot: GameSnapshot) => void,
  options?: GameSubscriptionOptions,
): () => void {
  const client = assertSupabase();
  let disposed = false;
  let refreshInFlight = false;
  let refreshQueued = false;
  let syncStatus: GameSyncStatus | null = null;
  let browserOffline = !navigator.onLine;

  function reportStatus(status: GameSyncStatus): boolean {
    // Nothing later in this subscription can bring an ended session back.
    if (disposed || syncStatus === status || syncStatus === "signed-out") return false;
    syncStatus = status;
    options?.onStatusChange?.(status);
    return true;
  }

  reportStatus(browserOffline ? "offline" : "connecting");

  // Several table changes can arrive at once. Serialize refreshes so an older
  // request can never finish last and overwrite a newer room snapshot.
  async function requestRefresh(): Promise<void> {
    if (disposed || syncStatus === "signed-out") return;
    if (refreshInFlight) {
      refreshQueued = true;
      return;
    }

    refreshInFlight = true;
    try {
      do {
        refreshQueued = false;
        try {
          // A request that never answers would block every later refresh.
          const snapshot = await withTimeout(getGameSnapshot(gameId), "The table took too long to refresh.", 10_000);
          if (!disposed) {
            callback(snapshot);
            if (!browserOffline) reportStatus("connected");
          }
        } catch (err) {
          if (err instanceof SessionEndedError) {
            window.clearInterval(reconciliation);
            reportStatus("signed-out");
            return;
          }
          const changed = reportStatus(browserOffline ? "offline" : "stale");
          if (changed) console.error("Failed to refresh game snapshot:", err);
        }
      } while (refreshQueued && !disposed);
    } finally {
      refreshInFlight = false;
    }
  }

  // Postgres Changes is the fast path. Keep a small reconciliation loop as a
  // safety net for a change committed while a browser channel is reconnecting
  // or subscribing, so a room cannot remain stale indefinitely.
  const reconciliation = window.setInterval(() => {
    void requestRefresh();
  }, 2_000);

  const stopRealtime = subscribeWithPollingFallback(client, `game-${gameId}`, (channel) => {
    channel.on(
      "postgres_changes",
      { event: "*", schema: "public", table: "games", filter: `id=eq.${gameId}` },
      () => {
        void requestRefresh();
      }
    )
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "players",
        filter: `game_id=eq.${gameId}`,
      },
      () => {
        void requestRefresh();
      }
    )
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "buy_ins",
        filter: `game_id=eq.${gameId}`,
      },
      () => {
        void requestRefresh();
      }
    )
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "cash_outs",
        filter: `game_id=eq.${gameId}`,
      },
      () => {
        void requestRefresh();
      }
    )
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "early_cash_outs",
        filter: `game_id=eq.${gameId}`,
      },
      () => {
        void requestRefresh();
      }
    )
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "game_events",
        filter: `game_id=eq.${gameId}`,
      },
      () => {
        void requestRefresh();
      }
    )
    .subscribe((status) => {
      // A mutation can land after the initial snapshot loads but before this
      // channel is fully subscribed. Refreshing at that boundary closes the
      // gap so hosts do not remain on a stale roster until the next event.
      if (status === "SUBSCRIBED") {
        void requestRefresh();
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        reportStatus(browserOffline ? "offline" : "reconnecting");
      } else if (status === "CLOSED" && !disposed) {
        reportStatus(browserOffline ? "offline" : "reconnecting");
      }
    });
  }, () => reportStatus(browserOffline ? "offline" : "reconnecting"));

  const handleOffline = () => {
    browserOffline = true;
    reportStatus("offline");
  };
  const handleOnline = () => {
    browserOffline = false;
    reportStatus("reconnecting");
    void requestRefresh();
  };
  const handleVisible = () => {
    if (document.visibilityState === "visible") void requestRefresh();
  };
  window.addEventListener("offline", handleOffline);
  window.addEventListener("online", handleOnline);
  document.addEventListener("visibilitychange", handleVisible);

  return () => {
    disposed = true;
    window.clearInterval(reconciliation);
    window.removeEventListener("offline", handleOffline);
    window.removeEventListener("online", handleOnline);
    document.removeEventListener("visibilitychange", handleVisible);
    stopRealtime();
  };
}

async function addBuyInSupabase(
  gameId: string,
  playerId: string,
  amount: number,
  type: BuyInType,
  frontedByPlayerId: string | null,
  operationKey: string
): Promise<BuyIn> {
  const { client } = await ensureSupabaseReady();
  const { data, error } = await awaitAbortableMutation((signal) => client.rpc("create_buy_in_idempotent", {
    input_game_id: gameId,
    input_player_id: playerId,
    input_amount: amount,
    input_type: type,
    input_fronted_by_player_id: frontedByPlayerId,
    input_operation_key: operationKey,
  }).abortSignal(signal), "We couldn't confirm whether the buy-in was added. Retry to safely continue.");
  const result = data?.[0] as (BuyIn & { created: boolean }) | undefined;
  if (error?.code === "PGRST202") {
    throw new Error("Update this game database to enable safe, retryable buy-ins.");
  }
  if (error) throw readable(error);
  if (!result) throw new Error("Could not create or find the buy-in.");
  // The RPC commits the financial entry and activity record together.
  return toBuyIn(result);
}

async function applyHostBuyInActionSupabase(
  buyInId: string,
  action: "remove" | "verify" | "unapprove" | "repay_advance",
): Promise<void> {
  const { client } = await ensureSupabaseReady();
  const { error } = await awaitAbortableMutation((signal) => client.rpc("apply_host_buy_in_action", {
    input_buy_in_id: buyInId,
    input_action: action,
  }).abortSignal(signal), "We couldn't confirm whether this entry changed. Reload the ledger before retrying.");
  if (error?.code === "PGRST202") {
    throw new Error("Update this game database to enable safe host entry actions.");
  }
  if (error) throw readable(error);
}

async function removeBuyInSupabase(buyInId: string): Promise<void> {
  await applyHostBuyInActionSupabase(buyInId, "remove");
}

async function withdrawBuyInSupabase(buyInId: string): Promise<void> {
  const { client } = await ensureSupabaseReady();
  const { error } = await awaitAbortableMutation((signal) => client.rpc("withdraw_buy_in_request", {
    input_buy_in_id: buyInId,
  }).abortSignal(signal), "We couldn't confirm whether your request was cancelled. Try again.");
  if (error?.code === "PGRST202") {
    throw new Error("Update this game database to enable cancelling requests.");
  }
  if (error) throw readable(error);
}

async function verifyBuyInSupabase(buyInId: string): Promise<void> {
  await applyHostBuyInActionSupabase(buyInId, "verify");
}

async function updateBuyInSupabase(
  buyInId: string,
  amount: number,
  operationKey: string,
): Promise<void> {
  const { client } = await ensureSupabaseReady();
  const { error } = await awaitAbortableMutation((signal) => client.rpc("correct_buy_in_as_host", {
    input_buy_in_id: buyInId,
    input_amount: amount,
    input_operation_key: operationKey,
  }).abortSignal(signal), "We couldn't confirm whether the correction was saved. Retry to safely continue.");
  if (error?.code === "PGRST202") {
    throw new Error("Update this game database to enable safe host corrections.");
  }
  if (error) throw readable(error);
}

async function markBuyInAdvanceRepaidSupabase(buyInId: string): Promise<void> {
  await applyHostBuyInActionSupabase(buyInId, "repay_advance");
}

async function removePlayerSupabase(playerId: string): Promise<void> {
  const { client } = await ensureSupabaseReady();
  const { data: player, error: lookupError } = await client
    .from("players")
    .select("game_id")
    .eq("id", playerId)
    .single();
  if (lookupError) throw readable(lookupError);
  const { error } = await client.rpc("remove_player_guarded", {
    input_game_id: (player as { game_id: string }).game_id,
    input_player_id: playerId,
  });
  if (error?.code === "PGRST202") {
    throw new Error("Update this game database to remove players safely.");
  }
  if (error) throw readable(error);
}

async function leaveGameSupabase(playerId: string): Promise<void> {
  const { client } = await ensureSupabaseReady();
  const { data: existing, error: lookupError } = await client
    .from("players")
    .select("game_id")
    .eq("id", playerId)
    .single();
  if (lookupError) throw readable(lookupError);
  const { error } = await client.rpc("leave_game_guarded", {
    input_game_id: (existing as { game_id: string }).game_id,
    input_player_id: playerId,
  });
  if (error?.code === "PGRST202") throw new Error("Update this game database to leave safely.");
  if (error) throw readable(error);
}

function earlyCashOutMigrationError(error: { code?: string; message?: string }): Error {
  if (
    error.code === "PGRST202"
    || error.code === "PGRST205"
    || error.code === "42P01"
    || error.message?.includes("early_cash_out")
  ) {
    return new Error("This game database needs the early-cash-out migration before players can use this feature.");
  }
  return error.message ? new Error(readable(error).message) : new Error("Early cash-out could not be updated.");
}

async function requestEarlyCashOutSupabase(
  gameId: string,
  playerId: string,
  cashOutAmount: number
): Promise<EarlyCashOut> {
  const { client } = await ensureSupabaseReady();
  const { data, error } = await client.rpc("request_early_cash_out", {
    input_game_id: gameId,
    input_player_id: playerId,
    input_cash_out_amount: cashOutAmount,
    input_session_id: getSessionId(),
  });
  if (error) throw earlyCashOutMigrationError(error);
  return toEarlyCashOut(data as EarlyCashOut);
}

async function cancelEarlyCashOutSupabase(earlyCashOutId: string): Promise<EarlyCashOut> {
  const { client } = await ensureSupabaseReady();
  const { data, error } = await client.rpc("cancel_early_cash_out", {
    input_early_cash_out_id: earlyCashOutId,
    input_session_id: getSessionId(),
  });
  if (error) throw earlyCashOutMigrationError(error);
  return toEarlyCashOut(data as EarlyCashOut);
}

async function approveEarlyCashOutSupabase(earlyCashOutId: string, review?: EarlyCashOutApprovalReview): Promise<EarlyCashOut> {
  const { client } = await ensureSupabaseReady();
  const { data, error } = review
    ? await client.rpc("approve_reviewed_early_cash_out", {
        input_early_cash_out_id: earlyCashOutId,
        input_expected_updated_at: review.updatedAt,
        input_expected_cash_out_amount: review.cashOutAmount,
        input_expected_bank_player_id: review.bankPlayerId,
        input_expected_verified_buy_in: review.verifiedBuyInAmount,
        input_expected_net: review.net,
      })
    : await client.rpc("approve_early_cash_out", { input_early_cash_out_id: earlyCashOutId });
  if (error) throw earlyCashOutMigrationError(error);
  return toEarlyCashOut(data as EarlyCashOut);
}

async function undoEarlyCashOutSupabase(earlyCashOutId: string, expectedUpdatedAt: string): Promise<void> {
  const { client } = await ensureSupabaseReady();
  const { error } = await withTimeout(client.rpc("undo_early_cash_out", {
    input_early_cash_out_id: earlyCashOutId, input_expected_updated_at: expectedUpdatedAt,
  }),
    "Could not confirm the return. Reload the table before retrying.");
  if (error) throw earlyCashOutMigrationError(error);
}

async function transferHostSupabase(gameId: string, targetPlayerId: string): Promise<void> {
  const { client } = await ensureSupabaseReady();
  await requireSupabaseGameStatus(client, gameId, "active");
  const { error } = await client.rpc("transfer_game_host", {
    target_game_id: gameId,
    target_player_id: targetPlayerId,
  });
  if (error) throw readable(error);
}

async function saveCashOutSupabase(
  gameId: string,
  playerId: string,
  amount: number,
  operationKey: string,
): Promise<CashOut> {
  const { client } = await ensureSupabaseReady();
  const { data, error } = await awaitAbortableMutation((signal) => client
    .rpc("save_cash_out", {
      input_game_id: gameId,
      input_player_id: playerId,
      input_amount: amount,
      input_operation_key: operationKey,
    })
    .abortSignal(signal)
    .single(), "We couldn't confirm whether the cash-out was saved. Retry to safely continue.");
  if (error?.code === "PGRST202") {
    throw new Error("Update this game database to enable safe, retryable cash-outs.");
  }
  if (error) throw readable(error);
  if (!data) throw new Error("Could not save the cash-out.");
  return toCashOut(data as CashOut);
}

async function endGameSupabase(gameId: string): Promise<void> {
  const { client } = await ensureSupabaseReady();
  const { error } = await client.rpc("start_settlement_guarded", {
    input_game_id: gameId,
  });
  if (error?.code === "PGRST202") {
    throw new Error("Update this game database to start cash-outs safely.");
  }
  if (error) throw readable(error);
}

async function resumeGameSupabase(gameId: string): Promise<void> {
  const { client } = await ensureSupabaseReady();
  const { error } = await client.rpc("resume_game_guarded", { input_game_id: gameId });
  if (error?.code === "PGRST202") {
    throw new Error("Update this game database to go back to the game.");
  }
  if (error) throw readable(error);
}

async function markEndedSupabase(gameId: string, plan?: FinalSettlementPlan): Promise<void> {
  const { client } = await ensureSupabaseReady();
  const normalizedPlan = normalizedSettlementPlan(plan);
  const { error } = await client.rpc("finalize_settlement_guarded", {
    input_game_id: gameId,
    input_mode: normalizedPlan.mode,
    input_bank_player_id: normalizedPlan.bankPlayerId,
  });
  if (error) {
    if (
      error.code === "42703"
      || error.code === "PGRST204"
      || error.message.includes("settlement_mode")
      || error.message.includes("settlement_bank_player_id")
    ) {
      throw new Error("This game database needs the settlement-plan migration before it can lock this game.");
    }
    throw readable(error);
  }
}

async function saveDiscrepancyAllocationSupabase(
  gameId: string,
  allocation: DiscrepancyAllocationRecord
): Promise<void> {
  const { client } = await ensureSupabaseReady();
  const { error } = await client.rpc("save_discrepancy_allocation_guarded", {
    input_game_id: gameId,
    input_allocation: allocation,
  });
  if (error) {
    if (error.code === "PGRST202") throw new Error("Update this game database to save a discrepancy safely.");
    if (
      error.code === "42703"
      || error.code === "PGRST204"
      || error.message.includes("discrepancy_allocation")
    ) {
      throw new Error("This game database needs the latest discrepancy-allocation migration before it can save this decision.");
    }
    throw readable(error);
  }
}

async function getGameSnapshotSupabase(gameId: string): Promise<GameSnapshot> {
  const { client } = await ensureSupabaseReady();

  const [gameResult, playersResult, buyInsResult, cashOutsResult, earlyCashOutsResult, eventsResult] =
    await Promise.all([
      client.from("games").select("*").eq("id", gameId).maybeSingle(),
      client
        .from("players")
        .select("*")
        .eq("game_id", gameId)
        .order("joined_at", { ascending: true })
        .order("id", { ascending: true }),
      client
        .from("buy_ins")
        .select("*")
        .eq("game_id", gameId)
        .order("created_at", { ascending: true }),
      client
        .from("cash_outs")
        .select("*")
        .eq("game_id", gameId)
        .order("created_at", { ascending: true }),
      client
        .from("early_cash_outs")
        .select("*")
        .eq("game_id", gameId)
        .order("requested_at", { ascending: true }),
      client
        .from("game_events")
        .select("*")
        .eq("game_id", gameId)
        .order("created_at", { ascending: true }),
    ]);

  if (gameResult.error) {
    throw readable(gameResult.error);
  }
  if (playersResult.error) {
    throw readable(playersResult.error);
  }
  if (buyInsResult.error) {
    throw readable(buyInsResult.error);
  }
  if (cashOutsResult.error) {
    throw readable(cashOutsResult.error);
  }
  const earlyCashOutsMissing = Boolean(
    earlyCashOutsResult.error
    && (
      earlyCashOutsResult.error.code === "PGRST205"
      || earlyCashOutsResult.error.code === "42P01"
      || earlyCashOutsResult.error.message.includes("early_cash_outs")
    )
  );
  if (earlyCashOutsResult.error && !earlyCashOutsMissing) {
    throw readable(earlyCashOutsResult.error);
  }
  if (eventsResult.error) {
    throw readable(eventsResult.error);
  }
  if (!gameResult.data) {
    throw new Error("Game not found.");
  }

  return {
    game: toGame(gameResult.data as Game),
    players: ((playersResult.data ?? []) as Player[]).map(toPlayer),
    buyIns: ((buyInsResult.data ?? []) as BuyIn[]).map(toBuyIn),
    cashOuts: ((cashOutsResult.data ?? []) as CashOut[]).map(toCashOut),
    earlyCashOuts: earlyCashOutsMissing
      ? []
      : ((earlyCashOutsResult.data ?? []) as EarlyCashOut[]).map(toEarlyCashOut),
    events: ((eventsResult.data ?? []) as GameEvent[]).map(toGameEvent),
  };
}

// ---------------------------------------------------------------------------
// Public API — dispatch to localStorage or Supabase implementation
// ---------------------------------------------------------------------------

// A read that overlaps a ledger write may be older than it, and would undo what the screen just showed.
let writesSent = 0;
let writing: Promise<unknown> | null = null;

/** Every ledger write goes through here, so no refresh answers with rows from before it. */
export function ledgerWrite<T>(send: () => Promise<T>): Promise<T> {
  writesSent++;
  const sent = send();
  // Bounded, so a write that is never answered cannot stop reads for good.
  const settled: Promise<unknown> = Promise.allSettled([writing, withTimeout(sent, "The change was not confirmed.")]).then(() => {
    if (writing === settled) writing = null;
  });
  writing = settled;
  return sent;
}

export async function createGame(
  name: string,
  hostName: string,
  buyInAmount: number,
  userId?: string | null,
  acquisitionSource?: AcquisitionSource | null,
): Promise<{ code: string; gameId: string }> {
  const gameNameError = validateGameName(name);
  if (gameNameError) throw new Error(gameNameError);
  const hostNameError = validatePlayerName(hostName);
  if (hostNameError) throw new Error(hostNameError);

  const amountError = validateCurrencyAmount(buyInAmount, { allowZero: false });
  if (amountError) throw new Error(amountError);

  const normalizedGameName = name.trim();
  const normalizedHostName = hostName.trim();
  const localStorageMode = usingLocalStorage();
  const result = await (localStorageMode
    ? createGameLocal(normalizedGameName, normalizedHostName, buyInAmount, userId, acquisitionSource)
    : createGameSupabase(normalizedGameName, normalizedHostName, buyInAmount, userId, acquisitionSource));
  trackProductOpsEvent("game.created", { storage_mode: localStorageMode ? "local_storage" : "supabase" }, result.gameId);
  return result;
}

export async function recordGameEvent(
  gameId: string,
  eventType: GameEventType,
  metadata: GameEventMetadata = {}
): Promise<void> {
  if (usingLocalStorage()) {
    const store = loadStore();
    addLocalEvent(store, { gameId, eventType, metadata });
    persistStore(store);
    emitSnapshot(gameId, store);
    return;
  }
  await addSupabaseEvent(assertSupabase(), { gameId, eventType, metadata });
}

export async function submitGameFeedback(
  gameId: string,
  score: number,
  ratingId: string
): Promise<void> {
  if (!Number.isInteger(score) || score < 1 || score > 5) {
    throw new Error("Choose a score from 1 to 5.");
  }
  const playerId = usingLocalStorage()
    ? (() => currentLocalPlayerId(loadStore(), gameId))()
    : await currentSupabasePlayerId(assertSupabase(), gameId);
  if (usingLocalStorage()) {
    const store = loadStore();
    const saved = store.feedback.find((item) => item.id === ratingId);
    if (saved) saved.score = score;
    else store.feedback.push({
      id: ratingId, game_id: gameId, player_id: playerId,
      score, confusing: null, created_at: new Date().toISOString(),
    });
    persistStore(store);
    trackProductOpsEvent("feedback.submitted", { score, feedback_present: false }, gameId);
    return;
  }
  const { error } = await assertSupabase().from("game_feedback").insert({
    id: ratingId, game_id: gameId, player_id: playerId, score,
  });
  // The primary key already holds this id: an earlier tap landed, so the score is changed.
  if (error?.code === "23505" && error.message.includes("game_feedback_pkey")) {
    const changed = await assertSupabase().from("game_feedback").update({ score }).eq("id", ratingId);
    if (changed.error) throw readable(changed.error);
    return;
  }
  if (error) throw readable(error);
  trackProductOpsEvent("feedback.submitted", { score, feedback_present: false }, gameId);
}

/** Adds the optional text to a saved rating. */
export async function submitFeedbackComment(ratingId: string, text: string): Promise<void> {
  if (usingLocalStorage()) {
    const store = loadStore();
    const rating = store.feedback.find((item) => item.id === ratingId);
    if (!rating) throw new Error("That rating was not saved.");
    rating.confusing = text;
    persistStore(store);
    return;
  }
  const { data, error } = await assertSupabase().from("game_feedback").update({ confusing: text }).eq("id", ratingId).select("id");
  if (error) throw readable(error);
  if (!data?.length) throw new Error("That rating was not saved.");
}

async function findOwnSeat(code: string): Promise<{ gameId: string; playerId: string } | null> {
  try {
    const game = await getGame(code);
    if (!game) return null;
    const { players } = await getGameSnapshot(game.id);
    const seat = resolveCurrentPlayer(players, getSessionId(), await getCurrentUserId());
    return seat ? { gameId: game.id, playerId: seat.id } : null;
  } catch {
    return null;
  }
}

export async function joinGame(
  code: string,
  playerName: string,
  userId?: string | null,
  options?: { requestOpeningBuyIn?: boolean },
): Promise<{ gameId: string; playerId: string }> {
  const playerNameError = validatePlayerName(playerName);
  if (playerNameError) throw new Error(playerNameError);

  const normalizedPlayerName = playerName.trim();
  const localStorageMode = usingLocalStorage();
  const requestOpeningBuyIn = options?.requestOpeningBuyIn ?? true;
  const result = await ledgerWrite(() => localStorageMode
    ? joinGameLocal(code, normalizedPlayerName, userId, requestOpeningBuyIn)
    : joinGameSupabase(code, normalizedPlayerName, requestOpeningBuyIn)).catch(async (error: Error) => {
    // The reply can be lost after the seat was saved, so look once.
    const seat = error.message === LOST_CONNECTION || error.message === JOIN_UNCONFIRMED ? await findOwnSeat(code) : null;
    if (!seat) throw error;
    return seat;
  });
  if (productOpsEnabled()) {
    void getGameSnapshot(result.gameId).then((snapshot) => {
      if (snapshot.players.length === 2) trackProductOpsEvent("game.second_player_joined", { storage_mode: localStorageMode ? "local_storage" : "supabase" }, result.gameId);
    }).catch(() => {});
  }
  if (!localStorageMode) {
    dispatchGamePush(result.gameId, "player_joined", result.playerId);
  }
  return result;
}

export async function getGame(code: string): Promise<Game | null> {
  return usingLocalStorage() ? getGameLocal(code) : getGameSupabase(code);
}

/** Looks up a game the visitor is opening, starting a guest session if needed. */
export async function openGame(code: string): Promise<Game | null> {
  if (!usingLocalStorage()) await startSession();
  return getGame(code);
}

/** Names from the earlier games this caller hosted, newest first, to seat them again. */
export async function getEarlierNames(gameId: string): Promise<string[]> {
  let names: string[];
  if (usingLocalStorage()) {
    const store = loadStore();
    const me = getSessionId();
    const hosted = new Set(store.players.filter((player) => player.is_host && player.session_id === me).map((player) => player.game_id));
    names = store.games
      .filter((game) => game.id !== gameId && hosted.has(game.id))
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, EARLIER_GAMES)
      .flatMap((game) => store.players.filter((player) => player.game_id === game.id && player.session_id !== me))
      .map((player) => player.name);
  } else {
    const { client, userId } = await ensureSupabaseReady();
    const { data, error } = await client
      .from("games")
      .select("players!players_game_id_fkey(name, user_id)")
      .eq("host_user_id", userId)
      .neq("id", gameId)
      .order("created_at", { ascending: false })
      .limit(EARLIER_GAMES);
    if (error) throw readable(error);
    names = (data as Array<{ players: Array<{ name: string; user_id: string | null }> }>)
      .flatMap((game) => game.players.filter((player) => player.user_id !== userId))
      .map((player) => player.name);
  }
  // One of each, as the lobby tells names apart.
  const seen = new Map<string, string>();
  for (const name of names) if (!seen.has(lobbyNameKey(name))) seen.set(lobbyNameKey(name), name.trim());
  return [...seen.values()];
}

/** Adds a seat and its optional opening buy-in atomically, without signing in as that player. */
export async function addHostPlayer(
  gameId: string,
  name: string,
  openingBuyIn: number,
  operationKey: string,
): Promise<Player> {
  const nameError = validatePlayerName(name, "Enter the player's name.");
  if (nameError) throw new Error(nameError);
  const amountError = validateCurrencyAmount(openingBuyIn);
  if (amountError) throw new Error(`Invalid opening buy-in. ${amountError}`);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(operationKey)) {
    throw new Error("A valid request key is required.");
  }
  if (usingLocalStorage()) return addHostPlayerLocal(gameId, name.trim(), round2(openingBuyIn), operationKey);
  const { data, error } = await ledgerWrite(async () => {
    const { client } = await ensureSupabaseReady();
    return client.rpc("add_host_player", {
      input_game_id: gameId, input_name: name.trim(), input_buy_in: round2(openingBuyIn),
      input_operation_key: operationKey,
    });
  });
  if (error) {
    if (error.code === "PGRST202") throw new Error("Update this game database to enable host-added players.");
    throw new Error(error.code === "23505" && error.message.includes("name")
      ? duplicateNameMessage(name.trim()) : readable(error).message);
  }
  const player = Array.isArray(data) ? data[0] : data;
  if (!player) throw new Error("Could not add the player. Please try again.");
  return toPlayer(player as Player);
}

export function subscribeToGame(
  gameId: string,
  callback: (snapshot: GameSnapshot) => void,
  options?: GameSubscriptionOptions,
): () => void {
  return usingLocalStorage()
    ? subscribeToGameLocal(gameId, callback, options)
    : subscribeToGameSupabase(gameId, callback, options);
}

export async function addBuyIn(
  gameId: string,
  playerId: string,
  amount: number,
  type: BuyInType,
  frontedByPlayerId: string | null,
  operationKey: string
): Promise<BuyIn> {
  const amountError = validateCurrencyAmount(amount, { allowZero: false });
  if (amountError) throw new Error(amountError);
  return ledgerWrite(() => usingLocalStorage() ? addBuyInLocal(gameId, playerId, amount, type, frontedByPlayerId, operationKey) : addBuyInSupabase(gameId, playerId, amount, type, frontedByPlayerId, operationKey));
}

export async function removeBuyIn(buyInId: string): Promise<void> {
  return ledgerWrite(() => usingLocalStorage() ? removeBuyInLocal(buyInId) : removeBuyInSupabase(buyInId));
}

/** Undoes an approval: the entry is a waiting request again. */
export async function unverifyBuyIn(buyInId: string): Promise<void> {
  return ledgerWrite(() => usingLocalStorage() ? unverifyBuyInLocal(buyInId) : applyHostBuyInActionSupabase(buyInId, "unapprove"));
}

/** Takes back the caller's own request before the host answers it. */
export async function withdrawBuyIn(buyInId: string): Promise<void> {
  if (!usingLocalStorage()) return ledgerWrite(() => withdrawBuyInSupabase(buyInId));
  if (loadStore().buyIns.find((entry) => entry.id === buyInId)?.verified) throw new Error("The host already approved this.");
  return removeBuyInLocal(buyInId, true);
}

export async function verifyBuyIn(buyInId: string): Promise<void> {
  return ledgerWrite(() => usingLocalStorage() ? verifyBuyInLocal(buyInId) : verifyBuyInSupabase(buyInId));
}

export async function updateBuyIn(
  buyInId: string,
  amount: number,
  operationKey = randomUUID(),
): Promise<void> {
  const amountError = validateCurrencyAmount(amount, { allowZero: false });
  if (amountError) throw new Error(amountError);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(operationKey)) {
    throw new Error("A valid correction key is required.");
  }
  return ledgerWrite(() => usingLocalStorage() ? updateBuyInLocal(buyInId, amount, operationKey) : updateBuyInSupabase(buyInId, amount, operationKey));
}

export async function markBuyInAdvanceRepaid(buyInId: string): Promise<void> {
  return ledgerWrite(() => usingLocalStorage() ? markBuyInAdvanceRepaidLocal(buyInId) : markBuyInAdvanceRepaidSupabase(buyInId));
}

export async function removePlayer(playerId: string): Promise<void> {
  return ledgerWrite(() => usingLocalStorage() ? removePlayerLocal(playerId) : removePlayerSupabase(playerId));
}

export async function leaveGame(playerId: string): Promise<void> {
  return ledgerWrite(() => usingLocalStorage() ? leaveGameLocal(playerId) : leaveGameSupabase(playerId));
}

export async function requestEarlyCashOut(
  gameId: string,
  playerId: string,
  cashOutAmount: number
): Promise<EarlyCashOut> {
  const amountError = validateCurrencyAmount(cashOutAmount);
  if (amountError) throw new Error(amountError);
  return ledgerWrite(() => usingLocalStorage() ? requestEarlyCashOutLocal(gameId, playerId, cashOutAmount) : requestEarlyCashOutSupabase(gameId, playerId, cashOutAmount));
}

export async function cancelEarlyCashOut(earlyCashOutId: string): Promise<EarlyCashOut> {
  return ledgerWrite(() => usingLocalStorage() ? cancelEarlyCashOutLocal(earlyCashOutId) : cancelEarlyCashOutSupabase(earlyCashOutId));
}

export async function undoEarlyCashOut(earlyCashOutId: string, expectedUpdatedAt: string): Promise<void> {
  return ledgerWrite(() => usingLocalStorage() ? undoEarlyCashOutLocal(earlyCashOutId, expectedUpdatedAt) : undoEarlyCashOutSupabase(earlyCashOutId, expectedUpdatedAt));
}

export async function approveEarlyCashOut(earlyCashOutId: string, review?: EarlyCashOutApprovalReview): Promise<EarlyCashOut> {
  return ledgerWrite(() => usingLocalStorage() ? approveEarlyCashOutLocal(earlyCashOutId, review) : approveEarlyCashOutSupabase(earlyCashOutId, review));
}

export async function transferHost(gameId: string, targetPlayerId: string): Promise<void> {
  return ledgerWrite(() => usingLocalStorage() ? transferHostLocal(gameId, targetPlayerId) : transferHostSupabase(gameId, targetPlayerId));
}

export async function addCashOut(
  gameId: string,
  playerId: string,
  amount: number,
  operationKey = randomUUID(),
): Promise<CashOut> {
  const amountError = validateCurrencyAmount(amount, { allowZero: true });
  if (amountError) throw new Error(amountError);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(operationKey)) {
    throw new Error("A valid cash-out operation key is required.");
  }
  return ledgerWrite(() => usingLocalStorage() ? addCashOutLocal(gameId, playerId, amount) : saveCashOutSupabase(gameId, playerId, amount, operationKey));
}

export async function endGame(gameId: string): Promise<void> {
  const localStorageMode = usingLocalStorage();
  await ledgerWrite(() => localStorageMode ? endGameLocal(gameId) : endGameSupabase(gameId));
  trackProductOpsEvent("game.entered_settling", { storage_mode: localStorageMode ? "local_storage" : "supabase" }, gameId);
  if (!localStorageMode) dispatchGamePush(gameId, "game_settling");
}

export async function resumeGame(gameId: string): Promise<void> {
  return ledgerWrite(() => usingLocalStorage() ? resumeGameLocal(gameId) : resumeGameSupabase(gameId));
}

/** Takes a locked result back to the chip count, while no payment is marked. */
export async function reopenCount(gameId: string): Promise<void> {
  return ledgerWrite(() => usingLocalStorage() ? reopenCountLocal(gameId) : reopenCountSupabase(gameId));
}

export async function markEnded(gameId: string, plan?: FinalSettlementPlan): Promise<void> {
  const localStorageMode = usingLocalStorage();
  await ledgerWrite(() => localStorageMode ? markEndedLocal(gameId, plan) : markEndedSupabase(gameId, plan));
  trackProductOpsEvent("game.finalized", { storage_mode: localStorageMode ? "local_storage" : "supabase" }, gameId);
  if (!localStorageMode) dispatchGamePush(gameId, "game_finalized");
}

export async function saveDiscrepancyAllocation(
  gameId: string,
  allocation: DiscrepancyAllocationRecord
): Promise<void> {
  return ledgerWrite(() => usingLocalStorage() ? saveDiscrepancyAllocationLocal(gameId, allocation) : saveDiscrepancyAllocationSupabase(gameId, allocation));
}

export async function getGameSnapshot(gameId: string): Promise<GameSnapshot> {
  if (usingLocalStorage()) return getGameSnapshotLocal(gameId);
  for (;;) {
    if (writing) await writing;
    const sentBefore = writesSent;
    const snapshot = await getGameSnapshotSupabase(gameId);
    if (writesSent === sentBefore) return snapshot;
  }
}
