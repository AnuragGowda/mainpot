import { getBrowserSupabase } from "./supabase-browser";
import { round2 } from "./format";
import type { FriendStats, GameHistory, Game, UserStats } from "./types";

/** Account-wide recovery works even when this browser has no saved room code. */
export async function getUnfinishedGames(userId: string): Promise<Game[]> {
  const supabase = getBrowserSupabase();
  if (!supabase) return [];
  const [hosted, seats] = await Promise.all([
    supabase.from("games").select("*").eq("host_user_id", userId).in("status", ["active", "settling"]),
    supabase.from("players").select("games!players_game_id_fkey!inner(*)").eq("user_id", userId).is("left_at", null)
      .in("games.status", ["active", "settling"]),
  ]);
  if (hosted.error) throw new Error(`Could not load hosted tables: ${hosted.error.message}`);
  if (seats.error) throw new Error(`Could not load joined tables: ${seats.error.message}`);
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

/** The figures on the You page. */
export function computeUserStats(games: PlayedGame[]): UserStats {
  const total = (values: number[]) => round2(values.reduce((sum, value) => sum + value, 0));
  const timed = games
    .map(({ net, startedAt, endedAt }) => ({ net, ms: endedAt ? Date.parse(endedAt) - Date.parse(startedAt) : 0 }))
    .filter(({ ms }) => ms > 0 && ms <= LONGEST_GAME_MS);
  const hours = total(timed.map(({ ms }) => ms)) / 3_600_000;
  let sum = 0;
  return {
    running: [...games].sort((a, b) => a.startedAt.localeCompare(b.startedAt))
      .map(({ net, startedAt }) => ({ at: startedAt, total: (sum = round2(sum + net)) })),
    gamesPlayed: games.length,
    totalPL: total(games.map(({ net }) => net)),
    moneyIn: games.some(({ moneyIn }) => moneyIn === null) ? null : total(games.map(({ moneyIn }) => moneyIn!)),
    winningNights: games.filter(({ net }) => net > 0).length,
    bestNight: Math.max(0, ...games.map(({ net }) => net)),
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
    if (error) throw new Error(`Failed to load player counts: ${error.message}`);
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
  if (error) throw new Error(`Failed to load results: ${error.message}`);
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
    throw new Error(`Failed to load game history: ${error.message}`);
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

/**
 * Fetches aggregate stats for the user's accepted friends, sorted by totalPL
 * descending. Returns [] when Supabase is unconfigured.
 */
export async function getFriendsStats(userId: string): Promise<FriendStats[]> {
  const supabase = getBrowserSupabase();
  if (!supabase) {
    return [];
  }

  const { data: friendships, error } = await supabase
    .from("friendships")
    .select("requester_id, addressee_id")
    .eq("status", "accepted")
    .or(`requester_id.eq.${userId},addressee_id.eq.${userId}`);

  if (error) {
    throw new Error(`Failed to load friends: ${error.message}`);
  }

  const friendIds = new Set<string>();
  for (const row of (friendships ?? []) as Array<{
    requester_id: string;
    addressee_id: string;
  }>) {
    friendIds.add(
      row.requester_id === userId ? row.addressee_id : row.requester_id
    );
  }
  if (friendIds.size === 0) {
    return [];
  }

  const friendIdList = Array.from(friendIds);

  const [profilesResult, participantsResult] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, username, display_name, avatar_url")
      .in("id", friendIdList),
    supabase
      .from("game_participants")
      .select("user_id, net_result")
      .in("user_id", friendIdList),
  ]);

  if (profilesResult.error) {
    throw new Error(
      `Failed to load friend profiles: ${profilesResult.error.message}`
    );
  }
  if (participantsResult.error) {
    throw new Error(
      `Failed to load friend stats: ${participantsResult.error.message}`
    );
  }

  const profiles = new Map(
    ((profilesResult.data ?? []) as Array<{
      id: string;
      username: string | null;
      display_name: string | null;
      avatar_url: string | null;
    }>).map((profile) => [profile.id, profile])
  );

  const totals = new Map<string, { totalPL: number; gamesPlayed: number }>();
  for (const row of (participantsResult.data ?? []) as Array<{
    user_id: string;
    net_result: number | string | null;
  }>) {
    const entry = totals.get(row.user_id) ?? { totalPL: 0, gamesPlayed: 0 };
    entry.totalPL += Number(row.net_result ?? 0);
    entry.gamesPlayed += 1;
    totals.set(row.user_id, entry);
  }

  return friendIdList
    .map((friendId) => {
      const profile = profiles.get(friendId);
      const aggregate = totals.get(friendId) ?? { totalPL: 0, gamesPlayed: 0 };
      return {
        userId: friendId,
        username: profile?.username ?? null,
        displayName: profile?.display_name ?? null,
        avatarUrl: profile?.avatar_url ?? null,
        totalPL: round2(aggregate.totalPL),
        gamesPlayed: aggregate.gamesPlayed,
      };
    })
    .sort((a, b) => b.totalPL - a.totalPL);
}
