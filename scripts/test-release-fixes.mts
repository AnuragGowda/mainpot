import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const cli = process.platform === "win32" ? "supabase.cmd" : "supabase";
const workdir = process.env.SUPABASE_WORKDIR;
const status = JSON.parse(execFileSync(cli, [...(workdir ? ["--workdir", workdir] : []), "status", "--output", "json"], { encoding: "utf8" }));
const url = status.API_URL, anonKey = status.PUBLISHABLE_KEY ?? status.ANON_KEY, serviceKey = status.SERVICE_ROLE_KEY;
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:|$)/.test(url ?? "") || !anonKey || !serviceKey) throw new Error("Release checks run only against a local stack.");
const options = { auth: { autoRefreshToken: false, persistSession: false } };
const admin = createClient(url, serviceKey, options);
const games: string[] = [], users: string[] = [];
const assert: (ok: unknown, message: string) => asserts ok = (ok, message) => { if (!ok) throw new Error(`Assertion failed: ${message}`); };

async function ok<T>(query: PromiseLike<{ data: T; error: unknown }>): Promise<NonNullable<T>> {
  const { data, error } = await query;
  if (error) throw error;
  return data as NonNullable<T>;
}
async function refused(query: PromiseLike<{ error: { message: string } | null }>, pattern: RegExp, label: string) {
  const { error } = await query;
  assert(error && pattern.test(error.message), `${label}: ${error?.message ?? "was allowed"}`);
}
async function guest() {
  const client = createClient(url, anonKey, options);
  const { data, error } = await client.auth.signInAnonymously();
  if (error || !data.user) throw error ?? new Error("Guest sign-in failed.");
  users.push(data.user.id);
  return { client, id: data.user.id };
}
async function account(metadata: Record<string, string> = {}) {
  const email = `release-${randomUUID()}@example.test`, password = `Release-${randomUUID()}`;
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: metadata });
  if (error || !data.user) throw error ?? new Error("Could not create the account.");
  users.push(data.user.id);
  const client = createClient(url, anonKey, options);
  const signedIn = await client.auth.signInWithPassword({ email, password });
  if (signedIn.error) throw signedIn.error;
  return { client, id: data.user.id };
}
type User = Awaited<ReturnType<typeof guest>>;

async function join(user: User, code: string, name: string, session: string = randomUUID()) {
  const rows = await ok(user.client.rpc("join_game_guarded", { input_code: code, input_player_name: name, input_session_id: session }));
  return (rows as { player_id: string }[])[0].player_id;
}
async function table(host: User) {
  const code = Array.from({ length: 6 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 30)]).join("");
  const rows = await ok(host.client.rpc("create_game_guarded", { input_code: code, input_game_name: "Release", input_host_name: "Host", input_buy_in: 20, input_session_id: randomUUID() }));
  const { game_id: id, player_id: hostSeat } = (rows as { game_id: string; player_id: string }[])[0];
  games.push(id);
  return { id, code, hostSeat };
}
type Table = Awaited<ReturnType<typeof table>>;
const add = (by: User, game: Table, seat: string, amount: number, lender: string | null = null) => by.client.rpc("create_buy_in_idempotent", {
  input_game_id: game.id, input_player_id: seat, input_amount: amount, input_type: "rebuy", input_fronted_by_player_id: lender, input_operation_key: randomUUID(),
});
// Fixtures state their whole ledger, so the opening entries make way for it.
const clearLedger = (game: Table) => ok(admin.from("buy_ins").delete().eq("game_id", game.id));
const startCount = async (host: User, game: Table) => {
  await ok(admin.from("buy_ins").update({ verified: true }).eq("game_id", game.id));
  await ok(host.client.rpc("start_settlement_guarded", { input_game_id: game.id }));
};
const count = (host: User, game: Table, seat: string, amount: number) =>
  ok(host.client.rpc("save_cash_out", { input_game_id: game.id, input_player_id: seat, input_amount: amount, input_operation_key: randomUUID() }));
const lock = (host: User, game: Table) => ok(host.client.rpc("finalize_settlement_guarded", { input_game_id: game.id, input_mode: "min", input_bank_player_id: null }));
const results = async (game: Table) => {
  const rows = await ok(admin.from("game_participants").select("player_id,net_result").eq("game_id", game.id));
  return new Map(rows.map((row) => [row.player_id, Number(row.net_result)]));
};

async function guestLimit() {
  const host = await account(), player = await guest();
  const game = await table(host);
  const session = randomUUID();
  const seat = await join(player, game.code, "Repeater", session);
  const config = await ok(admin.from("app_config").select("max_events_per_game").eq("id", true).single());
  await ok(admin.from("app_config").update({ max_events_per_game: 25 }).eq("id", true));
  try {
    let stopped = false;
    for (let i = 0; i < 20 && !stopped; i++) {
      const asked = await player.client.rpc("request_early_cash_out", { input_game_id: game.id, input_player_id: seat, input_cash_out_amount: 5, input_session_id: session });
      if (asked.error) { stopped = /too many requests/.test(asked.error.message); break; }
      const cancelled = await player.client.rpc("cancel_early_cash_out", { input_early_cash_out_id: asked.data.id, input_session_id: session });
      if (cancelled.error) {
        stopped = /too many requests/.test(cancelled.error.message);
        await ok(host.client.rpc("cancel_early_cash_out", { input_early_cash_out_id: asked.data.id, input_session_id: randomUUID() }));
      }
    }
    assert(stopped, "a repeating guest is stopped");
    await ok(add(host, game, seat, 5));
    await startCount(host, game);
  } finally {
    await ok(admin.from("app_config").update({ max_events_per_game: config.max_events_per_game }).eq("id", true));
  }
  console.log("✓ only a guest's repeats are limited; the host can always end the game");
}

async function lookupLimit() {
  const host = await account(), stranger = await guest();
  const game = await table(host);
  const open = (user: User, code: string) => user.client.rpc("get_game_by_code", { input_code: code });
  for (let i = 0; i < 65; i++) assert((await ok(open(host, game.code))).length === 1, "your own game always opens");
  for (let i = 0; i < 60; i++) await ok(open(stranger, "ZZZZZZ"));
  await refused(open(stranger, "ZZZZZZ"), /Too many requests/, "a guessed code");
  await refused(open(stranger, game.code), /Too many requests/, "a right guess after too many");
  console.log("✓ guessing codes is limited; reopening your own game is not");
}

async function retention() {
  const host = await account(), player = await guest();
  const game = await table(host);
  const seat = await join(player, game.code, "Guest");
  await ok(admin.from("games").update({ created_at: new Date(Date.now() - 8 * 86_400_000).toISOString() }).eq("id", game.id));
  await ok(host.client.rpc("transfer_game_host", { target_game_id: game.id, target_player_id: seat }));
  await ok(admin.rpc("purge_expired_mainpot_data"));
  assert((await ok(admin.from("games").select("id").eq("id", game.id))).length === 1, "an older game handed to a guest is kept");
  console.log("✓ a handover does not expire an older game");
}

async function oneResult() {
  const host = await account(), friend = await account();
  const loan = await table(host);
  const loanSeat = await join(friend, loan.code, "Bob");
  await clearLedger(loan);
  await ok(add(host, loan, loan.hostSeat, 20));
  await ok(add(host, loan, loanSeat, 20, loan.hostSeat));
  await startCount(host, loan);
  await count(host, loan, loan.hostSeat, 20);
  await count(host, loan, loanSeat, 20);
  await lock(host, loan);
  const even = await results(loan);
  assert(even.get(loan.hostSeat) === 0 && even.get(loanSeat) === 0, "a loan changes no result");

  const short = await table(host);
  const shortSeat = await join(friend, short.code, "Bob");
  await clearLedger(short);
  await ok(add(host, short, short.hostSeat, 80));
  await ok(add(host, short, shortSeat, 100));
  await startCount(host, short);
  await count(host, short, short.hostSeat, 160);
  await count(host, short, shortSeat, 0);
  await ok(host.client.rpc("save_discrepancy_allocation_guarded", { input_game_id: short.id,
    input_allocation: { method: "proportional", rounding_version: 2, player_ids: [shortSeat], amount: 20 } }));
  await lock(host, short);
  const split = await results(short);
  assert(split.get(short.hostSeat) === 80 && split.get(shortSeat) === -80, "a split is part of the saved result");
  console.log("✓ saved results include a split and ignore loans");
}

async function profiles() {
  const google = await account({ name: "Gina Lee" }), unnamed = await account(), stranger = await account({ name: `Stranger ${randomUUID().slice(0, 8)}` });
  const player = await guest();
  const names = await ok(admin.from("profiles").select("id,display_name").in("id", [google.id, unnamed.id]));
  assert(names.find((row) => row.id === google.id)?.display_name === "Gina Lee", "Google's name is used");
  assert(names.find((row) => row.id === unnamed.id)?.display_name === null, "no name comes from the email");
  assert((await ok(player.client.from("profiles").select("id"))).length === 0, "a guest cannot list profiles");
  assert((await ok(google.client.from("profiles").select("id").eq("id", stranger.id))).length === 0, "a stranger is hidden");
  const name = (await ok(admin.from("profiles").select("display_name").eq("id", stranger.id).single())).display_name;
  const found = await ok(google.client.rpc("search_profiles", { input_query: name })) as object[];
  assert(found.length === 1 && Object.keys(found[0]).sort().join() === "display_name,id,username", "search returns names only");
  await ok(google.client.from("friendships").insert({ requester_id: google.id, addressee_id: stranger.id, status: "pending" }));
  assert((await ok(google.client.from("profiles").select("id").eq("id", stranger.id))).length === 1, "a pending request shows the profile");
  const game = await table(google);
  await join(unnamed, game.code, "Table mate");
  assert((await ok(google.client.from("profiles").select("id").eq("id", unnamed.id))).length === 1, "a table mate is visible");
  console.log("✓ profiles are named without email and visible only to people who know each other");
}

async function ledger() {
  const host = await account(), player = await guest();
  const game = await table(host);
  const seat = await join(player, game.code, "Guest");
  for (const amount of [-500, 0]) await refused(add(player, game, seat, amount), /check constraint/, `buy-in of ${amount}`);
  await refused(player.client.from("buy_ins").insert({ game_id: game.id, player_id: seat, amount: 5 }), /permission denied/, "direct insert");
  await refused(host.client.from("buy_ins").update({ verified: true }).eq("game_id", game.id), /permission denied/, "direct approval");
  await refused(host.client.from("buy_ins").delete().eq("game_id", game.id), /permission denied/, "direct delete");
  await refused(player.client.from("players").update({ left_at: new Date().toISOString() }).eq("id", seat), /permission denied/, "direct seat update");
  for (const patch of [{ buy_in_amount: -3 }, { created_at: new Date(0).toISOString() }, { host_is_anonymous: false }, { code: "AAAAAA" }]) {
    await refused(host.client.from("games").update(patch).eq("id", game.id), /permission denied/, `game edit ${Object.keys(patch)[0]}`);
  }
  await ok(host.client.from("games").update({ acquisition_source: null }).eq("id", game.id));
  await refused(host.client.from("games").insert({ code: "AAAAAA", name: "Direct", host_session_id: randomUUID(), host_name: "Host", host_user_id: host.id, buy_in_amount: -3 }), /permission denied/, "direct game");
  await refused(host.client.from("games").delete().eq("id", game.id), /permission denied/, "direct game delete");
  console.log("✓ the ledger, seats and games refuse bad amounts and unlogged edits");

  // The same phone after sign-out: a new user with the old session id.
  const session = randomUUID(), first = await guest(), again = await guest();
  await join(first, game.code, "Phone", session);
  await refused(again.client.rpc("join_game_guarded", { input_code: game.code, input_player_name: "Phone", input_session_id: session }), /already in this game/, "same name");
  await join(again, game.code, "Phone again", session);
  console.log("✓ a signed-out phone can rejoin");

  await ok(admin.from("buy_ins").update({ verified: true }).eq("game_id", game.id));
  await ok(player.client.rpc("leave_game_guarded", { input_game_id: game.id, input_player_id: seat }));
  await startCount(host, game);
  await ok(add(host, game, game.hostSeat, 20));
  await refused(add(host, game, seat, 20), /left the table/, "rebuy for a player who left");
  console.log("✓ a forgotten rebuy uses the ordinary buy-in");

  const versions = await ok(createClient(url, anonKey, options).rpc("applied_migrations")) as string[];
  assert(versions.includes("20261231100000"), "the public key can read migration versions");
  console.log("✓ the release script can ask which migrations ran");
}

try {
  await guestLimit();
  await lookupLimit();
  await retention();
  await oneResult();
  await profiles();
  await ledger();
} finally {
  for (const id of games) await admin.from("games").delete().eq("id", id);
  for (const id of users) await admin.auth.admin.deleteUser(id);
}
