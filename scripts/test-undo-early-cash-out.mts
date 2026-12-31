import { execFileSync, spawn } from "node:child_process";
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
const add = (by: User, game: Table, seat: string, amount: number, lender: string | null = null) => by.client.rpc("create_buy_in_idempotent", {
  input_game_id: game.id, input_player_id: seat, input_amount: amount, input_type: "rebuy", input_fronted_by_player_id: lender, input_operation_key: randomUUID(),
});
const count = (host: User, game: Table, seat: string, amount: number) =>
  ok(host.client.rpc("save_cash_out", { input_game_id: game.id, input_player_id: seat, input_amount: amount, input_operation_key: randomUUID() }));
const lock = (host: User, game: Table) => ok(host.client.rpc("finalize_settlement_guarded", { input_game_id: game.id, input_mode: "min", input_bank_player_id: null }));
/** A table of guests, each in for the 20 that joining asks for, with nothing waiting. */
async function seated(...names: string[]) {
  const host = await guest();
  const game = await table(host);
  const players: (User & { seat: string })[] = [];
  for (const name of names) {
    const user = await guest();
    const seat = await join(user, game.code, name);
    players.push({ ...user, seat });
  }
  await ok(admin.from("buy_ins").update({ verified: true }).eq("game_id", game.id));
  return { host, game, players };
}
type Exit = { id: string; updated_at: string };
/** `bank` is whoever hosts now. */
async function ask(bank: User, game: Table, seat: string, chips: number) {
  return await ok(bank.client.rpc("request_early_cash_out", {
    input_game_id: game.id, input_player_id: seat, input_cash_out_amount: chips, input_session_id: randomUUID(),
  })) as Exit;
}
async function leave(bank: User, game: Table, seat: string, chips: number) {
  const asked = await ask(bank, game, seat, chips);
  return await ok(bank.client.rpc("approve_early_cash_out", { input_early_cash_out_id: asked.id })) as Exit;
}
const undo = (by: User, exit: Exit) => by.client.rpc("undo_early_cash_out", { input_early_cash_out_id: exit.id, input_expected_updated_at: exit.updated_at });
const tick = (by: User, exit: Exit, paid: boolean) => by.client.rpc("set_early_cash_out_payment_status", {
  input_early_cash_out_id: exit.id, input_settled: paid, input_session_id: randomUUID(),
});
const exitStatus = async (exit: Exit) => (await ok(admin.from("early_cash_outs").select("status").eq("id", exit.id).single())).status;
const payments = async (game: Table) => await ok(admin.from("settlement_payments").select("settled").eq("game_id", game.id));
const cashOuts = async (game: Table, seat: string) => (await ok(admin.from("cash_outs").select("id").eq("game_id", game.id).eq("player_id", seat))).length;
const seatLeft = async (seat: string) => Boolean((await ok(admin.from("players").select("left_at").eq("id", seat).single())).left_at);
const logged = async (game: Table, type: string) => (await ok(admin.from("game_events").select("metadata").eq("game_id", game.id).eq("event_type", type))).length;

const psql = ["exec", "-i", "supabase_db_mainpot-e2e", "psql", "-U", "postgres", "-d", "postgres", "-X", "-At", "-v", "ON_ERROR_STOP=1"];
async function waiting(count: number) {
  const deadline = Date.now() + 5_000;
  while (Number(execFileSync("docker", [...psql, "-c", "select count(*) from pg_stat_activity where wait_event_type = 'Lock'"], { encoding: "utf8" })) < count) {
    assert(Date.now() < deadline, `${count} calls are waiting on a lock`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}
type Answer = { error: { message: string } | null };
/** Holds one row, lines `first` and then `second` up behind it, and lets go. */
async function raced(table: "games" | "players", id: string, first: () => PromiseLike<Answer>, second: () => PromiseLike<Answer>) {
  const holder = spawn("docker", psql, { stdio: ["pipe", "pipe", "inherit"] });
  try {
    const held = new Promise<void>((resolve, reject) => {
      holder.stdout.on("data", (chunk) => { if (String(chunk).includes("held")) resolve(); });
      holder.once("error", reject);
      holder.once("exit", () => reject(new Error("psql could not hold the row")));
    });
    holder.stdin.write(`begin;\nselect 1 from public.${table} where id = '${id}' for ${table === "games" ? "update" : "share"};\nselect 'held';\n`);
    await held;
    const one = Promise.resolve(first());
    await waiting(1);
    const two = Promise.resolve(second());
    await waiting(2);
    holder.stdin.write("commit;\n");
    return await Promise.all([one, two]);
  } finally {
    holder.stdin.end();
  }
}

async function takesBack() {
  const { host, game, players: [alex] } = await seated("Alex");
  const exit = await leave(host, game, alex.seat, 35);
  const buyIns = await ok(admin.from("buy_ins").select("id").eq("game_id", game.id).order("id"));
  await refused(undo(alex, exit), /Only the host/, "the player who left");
  await refused(undo(await guest(), exit), /Only the host/, "a stranger");
  const signedOut = createClient(url, anonKey, options);
  await refused(signedOut.rpc("undo_early_cash_out", { input_early_cash_out_id: exit.id, input_expected_updated_at: exit.updated_at }), /permission denied/, "no sign-in");

  await ok(tick(host, exit, true));
  await refused(undo(host, exit), /Untick the payment first/, "a ticked payment");
  assert(await exitStatus(exit) === "locked" && await seatLeft(alex.seat) && await cashOuts(game, alex.seat) === 1, "a refusal changes nothing");
  await ok(tick(host, exit, false));
  const done = await undo(host, exit);
  assert(!done.error, done.error?.message ?? "");
  assert(await exitStatus(exit) === "cancelled" && !await seatLeft(alex.seat), "they are seated again");
  assert(await cashOuts(game, alex.seat) === 0 && (await payments(game)).length === 0, "the cash-out and its payment are gone");
  const after = await ok(admin.from("buy_ins").select("id").eq("game_id", game.id).order("id"));
  assert(JSON.stringify(after) === JSON.stringify(buyIns), "buy-ins are untouched");
  const returned = await ok(admin.from("game_events").select("metadata").eq("game_id", game.id).eq("event_type", "player_joined").eq("subject_player_id", alex.seat));
  assert(returned.some((row) => (row.metadata as { returned_to_table?: boolean }).returned_to_table === true), "the log says they returned");
  assert(await logged(game, "early_cash_out_cancelled") === 1, "the log says the leave was taken back");

  const retry = await undo(host, exit);
  assert(!retry.error, `a retry is safe: ${retry.error?.message}`);
  assert(await logged(game, "early_cash_out_cancelled") === 1, "a retry adds nothing");
  await refused(tick(host, exit, true), /not locked/, "ticking a payment that was taken back");

  const again = await leave(host, game, alex.seat, 10);
  await refused(undo(host, exit), /cash-out changed/, "a sheet that showed the earlier leave");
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
  for (const exit of [second, first]) {
    const { error } = await undo(sam, exit);
    assert(!error, error?.message ?? "");
  }
  console.log("✓ a result that a later leaver carried comes back after theirs");
}

async function closedTable() {
  const { host, game, players: [alex, sam] } = await seated("Alex", "Sam");
  const exit = await leave(host, game, alex.seat, 35);
  const unchanged = async (label: string) => assert(await exitStatus(exit) === "locked" && await cashOuts(game, alex.seat) === 1, `${label} changes nothing`);
  const config = await ok(admin.from("app_config").select("max_players_per_game").eq("id", true).single());
  await ok(admin.from("app_config").update({ max_players_per_game: 2 }).eq("id", true));
  try {
    await refused(undo(host, exit), /maximum number of players/, "a full table");
    await unchanged("a full table");
  } finally {
    await ok(admin.from("app_config").update({ max_players_per_game: config.max_players_per_game }).eq("id", true));
  }
  const { expires_at } = await ok(admin.from("games").select("expires_at").eq("id", game.id).single());
  await ok(admin.from("games").update({ expires_at: new Date(0).toISOString() }).eq("id", game.id));
  await refused(undo(host, exit), /while the table is active|Only the host/, "an expired game");
  await ok(admin.from("games").update({ expires_at }).eq("id", game.id));
  await ok(host.client.rpc("start_settlement_guarded", { input_game_id: game.id }));
  await refused(undo(host, exit), /while the table is active/, "during the count");
  await count(host, game, game.hostSeat, 15);
  await count(host, game, sam.seat, 10);
  await lock(host, game);
  await refused(undo(host, exit), /while the table is active/, "an ended game");
  await unchanged("a closed table");
  console.log("✓ a full, expired, counting or ended table refuses");
}

async function atOnce() {
  const { host, game, players: [alex] } = await seated("Alex");
  const exit = await leave(host, game, alex.seat, 35);
  const both = await Promise.all([undo(host, exit), undo(host, exit)]);
  assert(both.every((result) => !result.error), `two taps both succeed: ${both.map((result) => result.error?.message)}`);
  assert(await logged(game, "early_cash_out_cancelled") === 1, "and take it back once");

  for (let i = 0; i < 8; i++) {
    const next = await leave(host, game, alex.seat, 35);
    const [ticked, undone] = await Promise.all([tick(host, next, true), undo(host, next)]);
    const paid = (await payments(game)).some((row) => row.settled);
    assert(Boolean(ticked.error) !== Boolean(undone.error), `exactly one of a tick and an undo wins: ${ticked.error?.message} / ${undone.error?.message}`);
    assert(paid === (await exitStatus(next) === "locked"), "no tick is left behind without its exit");
    if (undone.error) {
      await ok(tick(host, next, false));
      const { error } = await undo(host, next);
      assert(!error, error?.message ?? "");
    }
  }
  console.log("✓ two undos, or a tick and an undo, at once leave one result");
}

/** Each takes the game and then needs the host's seat, so an undo must not hold that seat first. */
async function noDeadlock() {
  async function leftTable() {
    const table = await seated("Alex", "Sam");
    const exit = await leave(table.host, table.game, table.players[0].seat, 35);
    return { ...table, exit };
  }
  {
    const { host, game, exit } = await leftTable();
    const [started, undone] = await raced("players", game.hostSeat,
      () => host.client.rpc("start_settlement_guarded", { input_game_id: game.id }), () => undo(host, exit));
    assert(!started.error, `Start settlement: ${started.error?.message}`);
    assert(/while the table is active/.test(undone.error?.message ?? ""), `the undo behind it: ${undone.error?.message ?? "was allowed"}`);
  }
  {
    const { host, game, players: [, sam], exit } = await leftTable();
    const asked = await ask(host, game, sam.seat, 5);
    const [approved, undone] = await raced("players", game.hostSeat,
      () => host.client.rpc("approve_early_cash_out", { input_early_cash_out_id: asked.id }), () => undo(host, exit));
    assert(!approved.error && !undone.error, `approving another and an undo: ${approved.error?.message} / ${undone.error?.message}`);
  }
  {
    const { host, game, exit } = await leftTable();
    const [bought, undone] = await raced("players", game.hostSeat,
      () => add(host, game, game.hostSeat, 20), () => undo(host, exit));
    assert(!bought.error && !undone.error, `the host's rebuy and an undo: ${bought.error?.message} / ${undone.error?.message}`);
  }
  {
    // A sheet left open, against the approval of the same player's new request.
    const { host, game, players: [alex], exit } = await leftTable();
    const { error } = await undo(host, exit);
    assert(!error, error?.message ?? "");
    const asked = await ask(host, game, alex.seat, 30);
    const [undone, approved] = await raced("games", game.id, () => undo(host, exit), () => host.client.rpc("approve_reviewed_early_cash_out", {
      input_early_cash_out_id: asked.id, input_expected_updated_at: asked.updated_at, input_expected_cash_out_amount: 30,
      input_expected_bank_player_id: game.hostSeat, input_expected_verified_buy_in: 20, input_expected_net: 10,
    }));
    assert(!approved.error, `the reviewed approval: ${approved.error?.message}`);
    assert(/has not left early/.test(undone.error?.message ?? ""), `the stale undo: ${undone.error?.message ?? "was allowed"}`);
  }
  console.log("✓ Start settlement, approvals and the host's rebuy never deadlock with an undo");
}

try {
  await takesBack();
  await laterLeaver();
  await closedTable();
  await atOnce();
  await noDeadlock();
} finally {
  for (const id of games) await admin.from("games").delete().eq("id", id);
  for (const id of users) await admin.auth.admin.deleteUser(id);
}
