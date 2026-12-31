import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const cli = process.platform === "win32" ? "supabase.cmd" : "supabase";
const workdir = process.env.SUPABASE_WORKDIR;
const status = JSON.parse(execFileSync(cli, [...(workdir ? ["--workdir", workdir] : []), "status", "--output", "json"], { encoding: "utf8" }));
const url = status.API_URL, anonKey = status.PUBLISHABLE_KEY ?? status.ANON_KEY, serviceKey = status.SERVICE_ROLE_KEY;
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:|$)/.test(url ?? "") || !anonKey || !serviceKey) throw new Error("Undo-leave checks run only against a local stack.");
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
type User = Awaited<ReturnType<typeof guest>>;

async function join(user: User, code: string, name: string, session: string = randomUUID()) {
  const rows = await ok(user.client.rpc("join_game_guarded", { input_code: code, input_player_name: name, input_session_id: session }));
  return (rows as { player_id: string }[])[0].player_id;
}
async function table(host: User) {
  const code = Array.from({ length: 6 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 30)]).join("");
  const rows = await ok(host.client.rpc("create_game_guarded", { input_code: code, input_game_name: "Undo leave", input_host_name: "Host", input_buy_in: 20, input_session_id: randomUUID() }));
  const { game_id: id, player_id: hostSeat } = (rows as { game_id: string; player_id: string }[])[0];
  games.push(id);
  return { id, code, hostSeat };
}
type Table = Awaited<ReturnType<typeof table>>;
/** A table of guests, each in for 20 with nothing waiting. */
async function seated(...names: string[]) {
  const host = await guest();
  const game = await table(host);
  const players: (User & { seat: string })[] = [];
  for (const name of names) {
    const user = await guest();
    const seat = await join(user, game.code, name);
    await ok(host.client.rpc("create_buy_in_idempotent", {
      input_game_id: game.id, input_player_id: seat, input_amount: 20, input_type: "buy_in", input_fronted_by_player_id: null, input_operation_key: randomUUID(),
    }));
    players.push({ ...user, seat });
  }
  await ok(admin.from("buy_ins").update({ verified: true }).eq("game_id", game.id));
  return { host, game, players };
}
/** `bank` is whoever hosts now. Returns the exit's id. */
async function leave(bank: User, game: Table, seat: string, chips: number) {
  const asked = await ok(bank.client.rpc("request_early_cash_out", {
    input_game_id: game.id, input_player_id: seat, input_cash_out_amount: chips, input_session_id: randomUUID(),
  })) as { id: string };
  await ok(bank.client.rpc("approve_early_cash_out", { input_early_cash_out_id: asked.id }));
  return asked.id;
}
const undo = (by: User, exit: string) => by.client.rpc("undo_early_cash_out", { input_early_cash_out_id: exit });
const tick = (by: User, exit: string, paid: boolean) => by.client.rpc("set_early_cash_out_payment_status", {
  input_early_cash_out_id: exit, input_settled: paid, input_session_id: randomUUID(),
});
const exitStatus = async (exit: string) => (await ok(admin.from("early_cash_outs").select("status").eq("id", exit).single())).status;
const payments = async (game: Table) => await ok(admin.from("settlement_payments").select("settled").eq("game_id", game.id));
const cashOuts = async (game: Table, seat: string) => (await ok(admin.from("cash_outs").select("id").eq("game_id", game.id).eq("player_id", seat))).length;
const seatLeft = async (seat: string) => Boolean((await ok(admin.from("players").select("left_at").eq("id", seat).single())).left_at);

async function takesBack() {
  const { host, game, players: [alex] } = await seated("Alex");
  const exit = await leave(host, game, alex.seat, 35);
  const buyIns = await ok(admin.from("buy_ins").select("id").eq("game_id", game.id).order("id"));
  await refused(undo(alex, exit), /Only the host/, "the player who left");
  await refused(undo(await guest(), exit), /Only the host/, "a stranger");
  const signedOut = createClient(url, anonKey, options);
  await refused(signedOut.rpc("undo_early_cash_out", { input_early_cash_out_id: exit }), /permission denied/, "no sign-in");

  await ok(tick(host, exit, true));
  await refused(undo(host, exit), /Untick the payment first/, "a ticked payment");
  assert(await exitStatus(exit) === "locked" && await seatLeft(alex.seat) && await cashOuts(game, alex.seat) === 1, "a refusal changes nothing");
  await ok(tick(host, exit, false));
  await ok(undo(host, exit));
  assert(await exitStatus(exit) === "cancelled" && !await seatLeft(alex.seat), "they are seated again");
  assert(await cashOuts(game, alex.seat) === 0 && (await payments(game)).length === 0, "the cash-out and its payment are gone");
  const after = await ok(admin.from("buy_ins").select("id").eq("game_id", game.id).order("id"));
  assert(JSON.stringify(after) === JSON.stringify(buyIns), "buy-ins are untouched");
  const returned = await ok(admin.from("events").select("metadata").eq("game_id", game.id).eq("event_type", "player_joined").eq("subject_player_id", alex.seat));
  assert(returned.some((row) => (row.metadata as { returned_to_table?: boolean }).returned_to_table === true), "the log says they returned");
  await refused(undo(host, exit), /has not left early/, "a second time");
  await refused(tick(host, exit, true), /not locked/, "ticking a payment that was taken back");

  const again = await leave(host, game, alex.seat, 10);
  assert(await exitStatus(again) === "locked" && await cashOuts(game, alex.seat) === 1, "they can leave again");
  console.log("✓ the host takes back a confirmed early leave, and nobody else can");
}

async function laterLeaver() {
  const { host, game, players: [alex, sam] } = await seated("Alex", "Sam");
  const first = await leave(host, game, alex.seat, 35);
  await ok(host.client.rpc("transfer_game_host", { target_game_id: game.id, target_player_id: sam.seat }));
  const second = await leave(sam, game, game.hostSeat, 5);
  await refused(undo(host, first), /Only the host/, "the former host");
  await refused(undo(sam, first), /Bring Host back first/, "a result carried into a later one");
  await ok(undo(sam, second));
  await ok(undo(sam, first));
  console.log("✓ a result that a later leaver carried comes back after theirs");
}

async function closedTable() {
  const { host, game, players: [alex] } = await seated("Alex");
  const exit = await leave(host, game, alex.seat, 35);
  const config = await ok(admin.from("app_config").select("max_players_per_game").eq("id", true).single());
  await ok(admin.from("app_config").update({ max_players_per_game: 1 }).eq("id", true));
  try {
    await refused(undo(host, exit), /maximum number of players/, "a full table");
    assert(await exitStatus(exit) === "locked" && await cashOuts(game, alex.seat) === 1, "a full table changes nothing");
  } finally {
    await ok(admin.from("app_config").update({ max_players_per_game: config.max_players_per_game }).eq("id", true));
  }
  await ok(admin.from("games").update({ status: "settling" }).eq("id", game.id));
  await refused(undo(host, exit), /while the table is active/, "during the count");
  await ok(admin.from("games").update({ status: "settled" }).eq("id", game.id));
  await refused(undo(host, exit), /while the table is active/, "an ended game");
  await ok(admin.from("games").update({ status: "active", expires_at: new Date(0).toISOString() }).eq("id", game.id));
  await refused(undo(host, exit), /while the table is active|Only the host/, "an expired game");
  assert(await exitStatus(exit) === "locked", "the exit stays");
  console.log("✓ a full, counting, ended or expired table refuses");
}

async function atOnce() {
  const { host, game, players: [alex] } = await seated("Alex");
  const exit = await leave(host, game, alex.seat, 35);
  const both = await Promise.all([undo(host, exit), undo(host, exit)]);
  assert(both.filter((result) => !result.error).length === 1, "one of two undos wins");
  assert(/has not left early/.test(both.find((result) => result.error)!.error!.message), "the other is told why");

  for (let i = 0; i < 8; i++) {
    const next = await leave(host, game, alex.seat, 35);
    const [ticked, undone] = await Promise.all([tick(host, next, true), undo(host, next)]);
    const paid = (await payments(game)).some((row) => row.settled);
    assert(Boolean(ticked.error) !== Boolean(undone.error), `exactly one of a tick and an undo wins: ${ticked.error?.message} / ${undone.error?.message}`);
    assert(paid === (await exitStatus(next) === "locked"), "no tick is left behind without its exit");
    if (undone.error) {
      await ok(tick(host, next, false));
      await ok(undo(host, next));
    }
  }
  console.log("✓ two undos, or a tick and an undo, at once leave one result");
}

try {
  await takesBack();
  await laterLeaver();
  await closedTable();
  await atOnce();
} finally {
  for (const id of games) await admin.from("games").delete().eq("id", id);
  for (const id of users) await admin.auth.admin.deleteUser(id);
}
