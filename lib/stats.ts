import { readable } from "@/lib/readable-error";
import { getBrowserSupabase } from "./supabase-browser";
import { round2 } from "./format";
import type { GameHistory, Game, UserStats } from "./types";

/** Account-wide recovery works even when this browser has no saved room code. */
export async function getUnfinishedGames(userId: string): Promise<Game[]> {
  const supabase = getBrowserSupabase();
  if (!supabase) return [];
  const [hosted, seats] = await Promise.all([
    supabase.from("games").select("*").eq("host_user_id", userId).in("status", ["active", "settling"]),
    supabase.from("players").select("games!players_game_id_fkey!inner(*)").eq("user_id", userId).is("left_at", null)
      .in("games.status", ["active", "settling"]),
  ]);
  if (hosted.error) throw readable(hosted.error, "Could not load hosted tables");
  if (seats.error) throw readable(seats.error, "Could not load joined tables");
  const joined = (seats.data ?? []) as unknown as Array<{ games: Game }>;
  const games = [...(hosted.data ?? []) as Game[], ...joined.map((seat) => seat.games)];
  return [...new Map(games.map((game) => [game.id, game])).values()]
    .filter((game) => !game.expires_at || new Date(game.expires_at).getTime() > Date.now())
    .map((game) => ({ ...game, buy_in_amount: Number(game.buy_in_amount) }))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

// ---------------------------------------------------------------------------
// Pure stats computation
// ---------------------------------------------------------------------------

/** Longer than this and the host most likely ended the game the next day. */
const LONGEST_GAME_MS = 16 * 60 * 60 * 1000;
/** Time and hourly figures wait for this many games with believable times. */
const TIMED_GAMES_NEEDED = 3;

export interface PlayedGame {
  net: number;
  /** Null when it could not be read in full. */
  moneyIn: number | null;
  startedAt: string;
  endedAt: string | null;
}

/** The figures on the You and stats pages. */
export function computeUserStats(games: PlayedGame[]): UserStats {
  const total = (values: number[]) => round2(values.reduce((sum, value) => sum + value, 0));
  const timed = games
    .map(({ net, startedAt, endedAt }) => ({ net, ms: endedAt ? Date.parse(endedAt) - Date.parse(startedAt) : 0 }))
    .filter(({ ms }) => ms > 0 && ms <= LONGEST_GAME_MS);
  const hours = total(timed.map(({ ms }) => ms)) / 3_600_000;
  let sum = 0;
  const running = [...games].sort((a, b) => a.startedAt.localeCompare(b.startedAt))
    .map(({ net, startedAt }) => ({ at: startedAt, net, total: (sum = round2(sum + net)) }));
  const night = (better: (a: number, b: number) => boolean) => running.reduce<{ net: number; at: string } | null>(
    (found, { net, at }) => better(net, found?.net ?? 0) ? { net, at } : found, null);
  return {
    running,
    gamesPlayed: games.length,
    totalPL: total(games.map(({ net }) => net)),
    moneyIn: games.some(({ moneyIn }) => moneyIn === null) ? null : total(games.map(({ moneyIn }) => moneyIn!)),
    winningNights: games.filter(({ net }) => net > 0).length,
    bestNight: night((net, best) => net > best),
    worstNight: night((net, worst) => net < worst),
    timed: timed.length >= TIMED_GAMES_NEEDED && Math.round(hours) > 0
      ? { hours: Math.round(hours), perHour: round2(total(timed.map(({ net }) => net)) / hours) }
      : null,
  };
}

// ---------------------------------------------------------------------------
// Data functions (Supabase-backed; empty/zeroed when unconfigured)
// ---------------------------------------------------------------------------

/** Players in each game, read a few games at a time to stay under the row and URL limits. */
async function countPlayers(supabase: NonNullable<ReturnType<typeof getBrowserSupabase>>, gameIds: string[]) {
  const batches = Array.from({ length: Math.ceil(gameIds.length / 50) }, (_, i) => gameIds.slice(i * 50, i * 50 + 50));
  const counts = new Map<string, number>();
  for (const { data, error } of await Promise.all(batches.map((ids) => supabase.from("players").select("game_id").in("game_id", ids)))) {
    if (error) throw readable(error, "Failed to load player counts");
    for (const { game_id } of (data ?? []) as Array<{ game_id: string }>) counts.set(game_id, (counts.get(game_id) ?? 0) + 1);
  }
  return counts;
}

/** Every finished game of the account that anyone else was in, with what the player put in. Throws rather than total a partial list. */
export async function getPlayedGames(userId: string): Promise<PlayedGame[]> {
  const supabase = getBrowserSupabase();
  if (!supabase) return [];
  // Buy-ins read directly stop at rooms this account has access to, silently; its own totals do not.
  const [{ count, data, error }, money] = await Promise.all([
    supabase
      .from("game_participants")
      .select("game_id, net_result, games(created_at, ended_at)", { count: "exact" })
      .eq("user_id", userId),
    supabase.rpc("get_my_money_in"),
  ]);
  if (error) throw readable(error, "Failed to load results");
  const rows = (data ?? []) as unknown as Array<{
    net_result: number | string | null;
    game_id: string;
    games: { created_at: string; ended_at: string | null } | null;
  }>;
  if (rows.length !== (count ?? rows.length) || rows.some((row) => row.net_result == null || !row.games)) {
    throw new Error("Not every result could be read.");
  }
  const paidIn = new Map(((money.error ? [] : money.data ?? []) as { game_id: string; money_in: number | string }[])
    .map((row) => [row.game_id, Number(row.money_in)]));
  const players = await countPlayers(supabase, rows.map((row) => row.game_id));
  return rows.filter((row) => players.get(row.game_id) !== 1).map(({ game_id, net_result, games }) => ({
    net: Number(net_result),
    moneyIn: paidIn.get(game_id) ?? null,
    startedAt: games!.created_at,
    endedAt: games!.ended_at,
  }));
}

interface ParticipantWithGameRow {
  game_id: string;
  net_result: number | string | null;
  games: {
    id: string;
    code: string;
    name: string;
    buy_in_amount: number | string;
    ended_at: string | null;
    created_at: string;
  } | null;
}

/**
 * Fetches the user's game history (most recent first), each with the game's
 * name, buy-in, net result, and player count. Leaves out games nobody else was
 * in, then applies `limit`/`offset` after sorting by date descending. Returns []
 * when Supabase is unconfigured.
 */
export async function getUserGames(
  userId: string,
  limit = 10,
  offset = 0
): Promise<GameHistory[]> {
  const supabase = getBrowserSupabase();
  if (!supabase) {
    return [];
  }

  const { data: participants, error } = await supabase
    .from("game_participants")
    .select(
      "game_id, net_result, games(id, code, name, buy_in_amount, ended_at, created_at)"
    )
    .eq("user_id", userId)
    .order("created_at", { ascending: false });

  if (error) {
    throw readable(error, "Failed to load game history");
  }

  // PostgREST returns `games` as a single to-one object at runtime, though
  // supabase-js statically types embedded resources as arrays.
  const all = ((participants ?? []) as unknown as ParticipantWithGameRow[])
    .filter((row): row is ParticipantWithGameRow & { games: NonNullable<ParticipantWithGameRow["games"]> } => !!row.games)
    .sort((a, b) => Date.parse(b.games.ended_at ?? b.games.created_at) - Date.parse(a.games.ended_at ?? a.games.created_at));
  const playerCounts = await countPlayers(supabase, all.map((row) => row.game_id));
  const rows = all.filter((row) => playerCounts.get(row.game_id) !== 1).slice(offset, offset + limit);

  return rows.map(({ game_id, games: game, net_result }) => ({
    gameId: game_id,
    gameCode: game.code,
    gameName: game.name,
    date: new Date(game.ended_at ?? game.created_at),
    netResult: Number(net_result ?? 0),
    buyInAmount: Number(game.buy_in_amount),
    playerCount: playerCounts.get(game_id) ?? 0,
  }));
}

/** A friend's finished games: when each ended and their result, all that a friend may see. */
export async function getFriendResults(friendId: string): Promise<PlayedGame[]> {
  const supabase = getBrowserSupabase();
  if (!supabase) return [];
  const { data, error } = await supabase.rpc("get_friend_results", { input_friend_id: friendId });
  if (error) throw readable(error, "Failed to load friend stats");
  return ((data ?? []) as { ended_at: string; net_result: number | string }[])
    .map((row) => ({ net: Number(row.net_result), moneyIn: null, startedAt: row.ended_at, endedAt: null }));
}

/** Each friend's total by id, summed from the same nights their own page shows. */
export async function getFriendsStats(friendIds: string[]): Promise<Record<string, number>> {
  return Object.fromEntries(await Promise.all(friendIds.map(async (id) =>
    [id, computeUserStats(await getFriendResults(id)).totalPL] as const)));
}
