import type { BrowserContext, Route } from "@playwright/test";

/** A signed-in account with made-up games and friends, for the fake Supabase of the password config. */
const api = new URL("http://127.0.0.1:3198");
export const userId = "aeeec311-9e36-4896-a87c-1ea14bb20db1";
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const user = { id: userId, email: "maya@example.invalid", is_anonymous: false, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };

export interface Fixture {
  games?: number;
  name?: string;
  friends?: { name: string; net: number; games: number }[];
  /** People who have asked this account, and people it has asked. */
  incoming?: string[];
  outgoing?: string[];
  /** Accounts a search can find, by username. */
  players?: { username: string; name: string }[];
  /** Who played in each earlier game this account hosted, newest first. */
  earlier?: string[][];
  /** An unfinished game this account hosts but this browser never saved. */
  open?: string;
  /** A second one of the same name, started a day earlier. */
  twin?: boolean;
  openCount?: number;
  /** The open games are someone else's: this account only joined them. */
  joined?: boolean;
  profile?: Record<string, string | null>;
  /** The database does not answer for the account's money in. */
  noMoneyIn?: boolean;
  /** This many of the newest games had nobody else in them. */
  solo?: number;
  /** The database has no function for a friend's results yet. */
  noFriendResults?: boolean;
  /** Every night lost. */
  losing?: boolean;
  /** The newest game is the one in `owes`, finished just now. */
  recent?: boolean;
  /** The game in `owes` closed long ago. */
  closed?: boolean;
  /** A finished game in which the account still owes Riley $20. */
  owes?: boolean;
  /** The game in `owes` has not finished. */
  status?: "active" | "settling";
  /** The counts in `owes` come up $10 short. */
  short?: boolean;
}

export async function signInWithFixture(context: BrowserContext, baseURL: string, fixture: Fixture = {}) {
  const count = fixture.games ?? 0;
  const friends = fixture.friends ?? [];
  const writes: { method: string; path: string; body: unknown }[] = [];
  let profile: Record<string, string | null> = { id: userId, username: "maya", display_name: fixture.name ?? "Maya", bio: "Kept bio", ...fixture.profile };
  let marked: unknown[] = [];
  const person = (id: string, name: string, username = id) => ({ id, username, display_name: name });
  const others = [
    ...friends.map((friend, f) => person(`friend${f}`, friend.name)),
    ...(fixture.incoming ?? []).map((name, i) => person(`asker${i}`, name)),
    ...(fixture.outgoing ?? []).map((name, i) => person(`asked${i}`, name)),
  ];
  const players = (fixture.players ?? []).map((player, i) => person(`player${i}`, player.name, player.username));
  let ties = others.map((other) => ({
    id: `f-${other.id}`, other,
    mine: !other.id.startsWith("asker"),
    status: other.id.startsWith("friend") ? "accepted" : "pending",
  }));
  let deletion: { status: string; requested_at: string } | null = null;
  // Nights of four hours, two wins in three, newest first.
  const nets = Array.from({ length: count }, (_, i) => (fixture.losing || i % 3 === 2 ? -20 : i === 0 ? 145 : 10));
  const gameAt = (i: number) => {
    const started = Date.parse("2026-03-06T19:00:00Z") - i * 7 * 86_400_000;
    if (fixture.recent && i === 0) return { id: "owed", code: "OWE234", name: "Owed game", buy_in_amount: 20, created_at: new Date().toISOString(), ended_at: new Date().toISOString() };
    return { id: `g${i}`, code: "ABC234", name: i === 1 ? "The Extraordinarily Long Thursday Night Home Game Regulars" : `Friday game ${count - i}`, buy_in_amount: 20, created_at: new Date(started).toISOString(), ended_at: new Date(started + 4 * 3_600_000).toISOString() };
  };
  const openGames = fixture.open ? ["OPN234", "OPN345", "OPN456", "OPN567"].slice(0, fixture.openCount ?? (fixture.twin ? 2 : 1)).map((code, i) => ({ id: code, code, name: fixture.open!, status: "active", buy_in_amount: 20, host_name: fixture.joined ? "Riley" : "Maya", host_user_id: fixture.joined ? "other" : userId, created_at: new Date(Date.now() - i * 86_400_000).toISOString(), ended_at: null, expires_at: null })) : [];

  const exp = Math.floor(Date.now() / 1000) + 3600;
  await context.addCookies([{
    name: `sb-${api.hostname.split(".")[0]}-auth-token`,
    value: `base64-${encode({ access_token: `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: userId, role: "authenticated", exp, fixture: true })}.c3ludGhldGlj`, token_type: "bearer", refresh_token: "fixture", expires_in: 3600, expires_at: exp, user })}`,
    url: baseURL,
  }]);

  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "content-range" };
  await context.route(`${api.origin}/**`, async (route: Route) => {
    const request = route.request();
    const method = request.method();
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const url = new URL(request.url());
    const path = url.pathname.replace("/rest/v1/", "");
    const reply = (json: unknown, headers: Record<string, string> = {}) => route.fulfill({ json, headers: { ...cors, ...headers } });
    if (method !== "GET" && method !== "HEAD" && !path.startsWith("rpc/get_")) writes.push({ method, path, body: request.postDataJSON() });

    if (path === "/auth/v1/user") return reply(user);
    if (path === "games" && url.searchParams.get("select")?.startsWith("players!")) {
      return reply((fixture.earlier ?? []).map((names) => ({ players: names.map((name) => ({ name, user_id: name === "Maya" ? userId : null })) })));
    }
    if (path === "rpc/add_host_player") {
      const { input_game_id, input_name } = request.postDataJSON();
      return reply({ id: "added", game_id: input_game_id, name: input_name, is_host: false, user_id: null, session_id: null, left_at: null, joined_at: new Date().toISOString() });
    }
    if (path === "rpc/create_game_idempotent") return reply({ code: "NEW234", game_id: "new" });
    if (fixture.owes) {
      const at = new Date(Date.now() - (fixture.closed ? 30 * 86_400_000 : 0)).toISOString();
      const game = { id: "owed", code: "OWE234", name: "Owed game", status: fixture.status ?? "ended", buy_in_amount: 20, host_name: "Maya", host_user_id: userId, settlement_mode: "min", created_at: at, ended_at: fixture.status ? null : at, expires_at: null };
      const seats = [["p1", "Maya", userId, true, 0], ["p2", "Riley", "other", false, fixture.short ? 30 : 40]] as const;
      if (path === "rpc/get_game_by_code" || path === "games") return reply([game]);
      if (path === "players" && !url.searchParams.get("game_id")?.startsWith("in.") && !url.searchParams.get("select")?.startsWith("games!")) return reply(seats.map(([id, name, user_id, is_host]) => ({ id, game_id: game.id, name, user_id, is_host, left_at: null, joined_at: at })));
      if (path === "buy_ins") return reply(seats.map(([id]) => ({ id: `b${id}`, game_id: game.id, player_id: id, amount: 20, type: "buy_in", verified: true, created_at: at })));
      if (path === "cash_outs") return reply(fixture.status === "active" ? [] : seats.map(([id, , , , amount]) => ({ id: `c${id}`, game_id: game.id, player_id: id, amount, created_at: at })));
      if (path === "rpc/set_settlement_payment_status_guarded") {
        const body = request.postDataJSON();
        marked = [{ mode: body.input_mode, from_player_id: body.input_from_player_id, to_player_id: body.input_to_player_id, amount: body.input_amount, settled: body.input_settled }];
      }
      if (path === "settlement_payments") return reply(marked);
    }
    if (path === "rpc/get_my_profile") return reply(profile);
    if (path === "profiles") {
      if (method === "PATCH") profile = { ...profile, ...request.postDataJSON() };
      return reply([]);
    }
    if (path === "rpc/request_account_deletion") deletion = { status: "pending", requested_at: "2026-03-07T12:00:00Z" };
    if (path === "rpc/cancel_account_deletion") deletion = { status: "cancelled", requested_at: "2026-03-07T12:00:00Z" };
    if (path === "account_deletion_requests") return reply(deletion ? [deletion] : []);
    if (path === "rpc/get_my_money_in") {
      if (fixture.noMoneyIn) return route.fulfill({ status: 404, headers: cors, json: { message: "Could not find the function" } });
      return reply(nets.map((_, i) => ({ game_id: `g${i}`, money_in: 40 })));
    }
    if (path === "rpc/get_friend_results") {
      if (fixture.noFriendResults) return route.fulfill({ status: 404, headers: cors, json: { message: "Could not find the function" } });
      const id = request.postDataJSON().input_friend_id;
      const friend = friends[Number(id.replace("friend", ""))];
      // A week apart, the newest first: its whole result, then nights that broke even.
      return reply(Array.from({ length: friend?.games ?? 0 }, (_, i) => ({ ended_at: gameAt(i).ended_at, net_result: i ? 0 : friend.net })));
    }
    if (path === "game_participants") {
      const rows = nets.map((net, i) => ({ game_id: `g${i}`, net_result: net, games: gameAt(i) }));
      return reply(rows, { "content-range": `0-${Math.max(0, count - 1)}/${count}` });
    }
    // The account's own unfinished seats: it has none beyond the games it hosts.
    if (path === "players" && url.searchParams.get("select")?.startsWith("games!")) return reply([]);
    if (path === "players") return reply(Array.from({ length: count }, (_, i) => (i < (fixture.solo ?? 0) ? ["a"] : ["a", "b", "c", "d"]).map(() => ({ game_id: `g${i}` }))).flat());
    if (path === "rpc/respond_to_friend_request") {
      const { input_friendship_id: id, input_status: status } = request.postDataJSON();
      ties = ties.map((tie) => (tie.id === id ? { ...tie, status } : tie));
      return reply([]);
    }
    if (path === "friendships") {
      if (method === "POST") {
        const other = players.find((player) => player.id === request.postDataJSON().addressee_id)!;
        ties.push({ id: `f-${other.id}`, other, mine: true, status: "pending" });
        return reply([]);
      }
      if (method === "DELETE") {
        ties = ties.filter((tie) => `eq.${tie.id}` !== url.searchParams.get("id"));
        return reply([]);
      }
      const status = url.searchParams.get("status")?.slice(3);
      const either = url.searchParams.get("or") ?? "";
      return reply(ties.filter((tie) => (status ? tie.status === status : either.includes(tie.other.id)))
        .filter((tie) => status !== "pending" || (url.searchParams.has("requester_id") ? tie.mine : !tie.mine))
        .map(({ id, other, mine, status }) => ({
          id, status, requester_id: mine ? userId : other.id, addressee_id: mine ? other.id : userId,
          profiles: other, requester_profile: mine ? profile : other, addressee_profile: mine ? other : profile,
        })));
    }
    if (path === "profiles_public") return reply([]);
    if (openGames.length && path === "games") return reply(openGames);
    if (path === "rpc/search_profiles") {
      const wanted = String(request.postDataJSON().input_query).toLowerCase();
      return reply([...players, ...others].filter((player) => player.username.includes(wanted)));
    }
    if (openGames.length && path === "rpc/get_game_by_code") return reply(openGames.filter((game) => game.code === request.postDataJSON().input_code));
    return reply([]);
  });
  return { writes };
}
