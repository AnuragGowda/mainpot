import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const cli = process.platform === "win32" ? "supabase.cmd" : "supabase";
const workdir = process.env.SUPABASE_WORKDIR;
const expected = process.env.SUPABASE_EXPECTED_API_URL;
const status = JSON.parse(execFileSync(cli, [...(workdir ? ["--workdir", workdir] : []), "status", "--output", "json"], { encoding: "utf8" }));
const url = status.API_URL, anon = status.PUBLISHABLE_KEY ?? status.ANON_KEY, service = status.SERVICE_ROLE_KEY;
if (url !== "http://127.0.0.1:55321" || expected !== url || !anon || !service) throw new Error("Back-to-game checks require the disposable mainpot-e2e stack.");
const admin = createClient(url, service, { auth: { autoRefreshToken: false, persistSession: false } });
const games: string[] = [], users: string[] = [];
const assert: (ok: unknown, message: string) => asserts ok = (ok, message) => { if (!ok) throw new Error(`Assertion failed: ${message}`); };
const anonymous = createClient(url, anon, { auth: { autoRefreshToken: false, persistSession: false } });
async function user(label: string) {
  const email = `resume-${label}-${randomUUID()}@example.test`, password = `Resume-${randomUUID()}`;
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) throw error ?? new Error("Could not create fixture user");
  users.push(data.user.id);
  const client = createClient(url, anon, { auth: { autoRefreshToken: false, persistSession: false } });
  const signedIn = await client.auth.signInWithPassword({ email, password });
  if (signedIn.error) throw signedIn.error;
  return client;
}
async function ok<T>(work: PromiseLike<{ data: T; error: unknown }>) {
  const { data, error } = await work;
  if (error) throw error;
  return data as NonNullable<T>;
}

const psql = ["exec", "-i", "supabase_db_mainpot-e2e", "psql", "-U", "postgres", "-d", "postgres", "-X", "-v", "ON_ERROR_STOP=1", "-At"];
/** Holds the game row so both calls are in flight together before either can finish. */
async function whileGameLocked<T>(gameId: string, work: () => Promise<T>[]) {
  const locker = spawn("docker", psql, { stdio: ["pipe", "pipe", "inherit"] });
  try {
    await new Promise<void>((resolve, reject) => {
      locker.once("error", reject);
      locker.once("exit", () => reject(new Error("psql exited before locking the game")));
      locker.stdout.on("data", (chunk: Buffer) => { if (chunk.toString().includes("__LOCKED__")) resolve(); });
      locker.stdin.write(`begin; select id from public.games where id = '${gameId}' for update; \\echo __LOCKED__\n`);
    });
    const calls = work();
    const settled = Promise.all(calls);
    const blocked = () => Number(execFileSync("docker", [...psql, "-c", "select count(*) from pg_stat_activity where wait_event_type = 'Lock' and query ilike '%resume_game_guarded%'"], { encoding: "utf8" }));
    for (let tries = 0; blocked() < calls.length; tries += 1) {
      assert(tries < 100, "both calls wait on the held game");
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    locker.stdin.write("commit;\n");
    return await settled;
  } finally {
    locker.stdin.end();
    if (locker.exitCode === null) locker.kill();
  }
}

async function run() {
  const host = await user("host"), guest = await user("guest"), outsider = await user("outsider");
  const end = (gameId: string) => host.rpc("start_settlement_guarded", { input_game_id: gameId });
  const resume = (gameId: string, client: SupabaseClient = host) => client.rpc("resume_game_guarded", { input_game_id: gameId });
  const finalize = (gameId: string) => host.rpc("finalize_settlement_guarded", { input_game_id: gameId, input_mode: "min", input_bank_player_id: null });
  const count = (gameId: string, playerId: string, amount: number, key: string = randomUUID()) =>
    host.rpc("save_cash_out", { input_game_id: gameId, input_player_id: playerId, input_amount: amount, input_operation_key: key });
  const buyIn = async (gameId: string, playerId: string, amount: number) => {
    const rows = await ok(host.rpc("create_buy_in_idempotent", { input_game_id: gameId, input_player_id: playerId, input_amount: amount, input_type: "rebuy", input_fronted_by_player_id: null, input_operation_key: randomUUID() }));
    return (rows as { id: string }[])[0].id;
  };
  const counts = async (gameId: string) => Object.fromEntries((await ok(admin.from("cash_outs").select("player_id,amount").eq("game_id", gameId))).map((row) => [row.player_id, Number(row.amount)]));
  /** Rows come back in no fixed order. */
  const sameCounts = (left: Record<string, number>, right: Record<string, number>) =>
    Object.keys(left).length === Object.keys(right).length && Object.entries(right).every(([id, amount]) => left[id] === amount);
  const status = async (gameId: string) => (await ok(admin.from("games").select("status,ended_at,discrepancy_allocation").eq("id", gameId).single()));
  const events = async (gameId: string, type: string) => (await ok(admin.from("game_events").select("id").eq("game_id", gameId).eq("event_type", type))).length;

  const directInsert = (gameId: string, playerId: string) =>
    host.from("buy_ins").insert({ game_id: gameId, player_id: playerId, amount: 20, type: "rebuy", verified: true });

  async function table(label: string, hostIsPlaying = true) {
    const gameCode = Array.from({ length: 6 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 30)]).join("");
    const rows = await ok(host.rpc("create_game_guarded", { input_code: gameCode, input_game_name: label, input_host_name: "Sam", input_buy_in: 20, input_session_id: randomUUID(), input_host_is_playing: hostIsPlaying }));
    const { game_id: gameId, player_id: hostId } = (rows as { game_id: string; player_id: string }[])[0];
    games.push(gameId);
    const seat = await ok(guest.rpc("join_game_guarded", { input_code: gameCode, input_player_name: "Guest", input_session_id: randomUUID() }));
    const guestId = (seat as { player_id: string }[])[0].player_id;
    for (const pending of await ok(admin.from("buy_ins").select("id").eq("game_id", gameId).eq("verified", false))) {
      await ok(host.rpc("apply_host_buy_in_action", { input_buy_in_id: pending.id, input_action: "verify" }));
    }
    await ok(end(gameId));
    const key = randomUUID();
    if (hostIsPlaying) await ok(count(gameId, hostId, 15));
    await ok(count(gameId, guestId, 25, key));
    return { gameId, hostId, guestId, key };
  }

  const main = await table("Back to game");
  assert((await resume(main.gameId, guest)).error, "a player cannot go back");
  assert((await resume(main.gameId, outsider)).error, "an outsider cannot go back");
  assert((await resume(main.gameId, anonymous)).error, "anon cannot go back");
  assert((await status(main.gameId)).status === "settling", "refused calls leave counting open");
  await ok(host.rpc("save_discrepancy_allocation_guarded", { input_game_id: main.gameId, input_allocation: { method: "proportional", amount: 0, player_ids: [], player_allocations: [] } }));

  const hostUserId = users[0];
  const notifyEnd = async () => ok(admin.rpc("enqueue_push_dispatch", { input_game_id: main.gameId, input_event: "game_settling", input_sender_user_id: hostUserId, input_subject_player_id: null }));
  await notifyEnd();
  // A guest room near the end of the retention window that counting started.
  await ok(admin.from("games").update({ host_is_anonymous: true, expires_at: new Date(Date.now() + 3_600_000).toISOString() }).eq("id", main.gameId).select("id"));

  const twice = await whileGameLocked(main.gameId, () => [0, 1].map(async () => await resume(main.gameId)));
  assert(twice.every((result) => !result.error), "a double call succeeds");
  const reopened = await status(main.gameId);
  assert(reopened.status === "active" && reopened.ended_at === null && reopened.discrepancy_allocation === null, "the game is active again with no stale decision");
  assert(await events(main.gameId, "game_resumed") === 1, "one activity entry for a double call");
  assert(Object.keys(await counts(main.gameId)).length === 0, "no cash-outs sit in the active ledger");

  const room = await ok(admin.from("games").select("created_at,expires_at").eq("id", main.gameId).single());
  assert(Date.parse(room.expires_at) - Date.parse(room.created_at) === 7 * 86_400_000, "a guest room gets its full lifetime back");

  const added = await buyIn(main.gameId, main.guestId, 10);
  await ok(host.rpc("correct_buy_in_as_host", { input_buy_in_id: added, input_amount: 12, input_operation_key: randomUUID() }));
  const removed = await buyIn(main.gameId, main.guestId, 99);
  await ok(host.rpc("apply_host_buy_in_action", { input_buy_in_id: removed, input_action: "remove" }));
  await ok(end(main.gameId));
  const restored = await counts(main.gameId);
  assert(restored[main.hostId] === 15 && restored[main.guestId] === 25, "typed counts come back");
  assert(await notifyEnd(), "ending again notifies again");
  await ok(count(main.gameId, main.guestId, 25, main.key));
  assert(await events(main.gameId, "cash_out_updated") === 2, "an old retry is still recognised");
  assert((await finalize(main.gameId)).error, "the added rebuy is counted against the chips");
  await ok(count(main.gameId, main.guestId, 37));
  await ok(finalize(main.gameId));
  assert((await resume(main.gameId)).error && (await status(main.gameId)).status === "ended", "a finalized game stays closed");

  const observer = await table("Observer host", false);
  await ok(resume(observer.gameId));
  await buyIn(observer.gameId, observer.hostId, 20);
  await ok(end(observer.gameId));
  assert(!(observer.hostId in await counts(observer.gameId)), "the automatic host zero is not restored once they play");

  const early = await table("Early exit after going back");
  await ok(resume(early.gameId));
  const request = await ok(host.rpc("request_early_cash_out", { input_game_id: early.gameId, input_player_id: early.guestId, input_cash_out_amount: 30, input_session_id: randomUUID() }));
  await ok(host.rpc("approve_early_cash_out", { input_early_cash_out_id: (request as { id: string }).id }));
  await ok(end(early.gameId));
  assert((await counts(early.gameId))[early.guestId] === 30, "the early exit replaces the old count");
  await ok(resume(early.gameId));
  assert((await counts(early.gameId))[early.guestId] === 30, "a locked early exit stays in the ledger");

  const gone = await table("Removal after going back");
  await ok(resume(gone.gameId));
  await ok(host.rpc("remove_player_guarded", { input_game_id: gone.gameId, input_player_id: gone.guestId }));
  await ok(end(gone.gameId));
  assert(Object.keys(await counts(gone.gameId)).join() === gone.hostId, "a removed player's count goes with them");

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const race = await table(`Race ${attempt}`);
    const [back, locked] = await Promise.all([resume(race.gameId), finalize(race.gameId)]);
    assert(Boolean(back.error) !== Boolean(locked.error), "exactly one of going back and finalizing wins");
    assert((await status(race.gameId)).status === (back.error ? "ended" : "active"), "the winner decides the phase");
  }
  console.log("✓ only the host can go back to the game, counts survive, and finalized games stay closed");

  const forgot = await table("Forgotten rebuy");
  const rebuy = (client: SupabaseClient, playerId: string, key: string = randomUUID()) =>
    client.rpc("add_rebuy_during_count_guarded", { input_game_id: forgot.gameId, input_player_id: playerId, input_operation_key: key });
  const entries = async () => (await ok(admin.from("buy_ins").select("id").eq("game_id", forgot.gameId))).length;
  await ok(resume(forgot.gameId));
  assert((await rebuy(host, forgot.guestId)).error, "a running game uses the normal rebuy");
  await ok(end(forgot.gameId));
  await ok(count(forgot.gameId, forgot.hostId, 25));
  await ok(count(forgot.gameId, forgot.guestId, 35));
  const typed = await counts(forgot.gameId);
  const before = await entries();
  for (const client of [guest, outsider, anonymous]) assert((await rebuy(client, forgot.guestId)).error, "only the host can add it");
  assert((await directInsert(forgot.gameId, forgot.guestId)).error, "a direct insert is still refused while counting");
  assert((await rebuy(host, observer.hostId)).error, "another table's seat is refused");
  const key = randomUUID();
  await ok(rebuy(host, forgot.guestId, key));
  await ok(rebuy(host, forgot.guestId, key));
  assert(await entries() === before + 1, "a retry adds nothing");
  assert((await status(forgot.gameId)).status === "settling", "the count goes on");
  assert(sameCounts(await counts(forgot.gameId), typed), "typed counts stay");
  assert(await events(forgot.gameId, "buy_in_added") >= 1, "it appears in the log");

  // The log stays open to the host during the count.
  const [rebought] = await ok(admin.from("buy_ins").select("id").eq("game_id", forgot.gameId).eq("operation_key", key));
  const [opening] = await ok(admin.from("buy_ins").select("id").eq("game_id", forgot.gameId).eq("player_id", forgot.hostId));
  const split = () => ok(host.rpc("save_discrepancy_allocation_guarded", { input_game_id: forgot.gameId, input_allocation: { method: "proportional", amount: 0, player_ids: [], player_allocations: [] } }));
  const cleared = async () => (await status(forgot.gameId)).discrepancy_allocation === null;
  const correct = (client: SupabaseClient, id: string) => client.rpc("correct_buy_in_as_host", { input_buy_in_id: id, input_amount: 15, input_operation_key: randomUUID() });
  const act = (client: SupabaseClient, id: string, action: string) => client.rpc("apply_host_buy_in_action", { input_buy_in_id: id, input_action: action });
  const putBack = (client: SupabaseClient) => client.rpc("create_buy_in_idempotent", { input_game_id: forgot.gameId, input_player_id: forgot.guestId, input_amount: 20, input_type: "rebuy", input_fronted_by_player_id: null, input_operation_key: randomUUID() });
  for (const client of [guest, outsider, anonymous]) {
    for (const call of [correct(client, rebought.id), act(client, rebought.id, "remove"), putBack(client)]) assert((await call).error, "only the host can change the log");
  }
  await split();
  await ok(correct(host, rebought.id));
  assert(await cleared(), "a correction clears the split");
  assert((await act(host, opening.id, "remove")).error, "a counted player keeps their only buy-in");
  await split();
  await ok(act(host, rebought.id, "remove"));
  assert(await entries() === before && await cleared(), "a removal clears the split");
  await split();
  await ok(putBack(host));
  assert(await entries() === before + 1 && await cleared(), "a removed entry can be put back");
  assert(sameCounts(await counts(forgot.gameId), typed), "typed counts stay through corrections");

  await ok(finalize(forgot.gameId));
  assert((await rebuy(host, forgot.guestId)).error && await entries() === before + 1, "a locked result refuses it");
  for (const call of [correct(host, opening.id), act(host, opening.id, "remove"), putBack(host)]) assert((await call).error, "a finished game refuses changes");
  console.log("✓ only the host can add, correct or remove entries during the count, and a locked result refuses it");

  // A locked result can be taken back while nothing is paid. The host counted $15, the guest $25.
  const fix = await table("Fix a count");
  const reopen = (client: SupabaseClient = host) => client.rpc("reopen_count_guarded", { input_game_id: fix.gameId });
  const mark = (settled: boolean, amount: number) => host.rpc("set_settlement_payment_status_guarded", { input_game_id: fix.gameId, input_from_player_id: fix.hostId, input_to_player_id: fix.guestId, input_amount: amount, input_mode: "min", input_settled: settled, input_session_id: randomUUID() });
  const nets = async () => (await ok(admin.from("game_participants").select("net_result").eq("game_id", fix.gameId))).map((row) => Number(row.net_result)).sort((a, b) => a - b);
  const paymentRows = async () => (await ok(admin.from("settlement_payments").select("id").eq("game_id", fix.gameId))).length;
  await ok(finalize(fix.gameId));
  assert(JSON.stringify(await nets()) === "[-5,5]", "locking saves both results");
  for (const client of [guest, outsider, anonymous]) assert((await reopen(client)).error, "only the host can fix a count");
  await ok(mark(true, 5));
  assert((await reopen()).error && (await status(fix.gameId)).status === "ended", "a marked payment refuses it");
  await ok(mark(false, 5));
  await ok(reopen());
  await ok(reopen());
  assert((await status(fix.gameId)).status === "settling", "the count is open again");
  assert((await nets()).length === 0 && await paymentRows() === 0, "the saved results and payments are gone");
  assert(await events(fix.gameId, "game_finalized") === 0, "the lock is gone from the log");
  assert(sameCounts(await counts(fix.gameId), { [fix.hostId]: 15, [fix.guestId]: 25 }), "counts stay");
  assert((await mark(true, 5)).error, "nothing can be marked while counting");
  await ok(count(fix.gameId, fix.hostId, 10));
  await ok(count(fix.gameId, fix.guestId, 30));
  await ok(finalize(fix.gameId));
  assert(JSON.stringify(await nets()) === "[-10,10]", "locking again saves the new results once");
  assert(await events(fix.gameId, "game_finalized") === 1, "one lock in the log");
  console.log("✓ only the host can fix a locked count while nothing is paid, and locking again saves it once");

  // A player paid out early stays paid through all of it.
  const left = await table("Paid early");
  await ok(resume(left.gameId));
  const paidOut = await ok(host.rpc("add_host_player", { input_game_id: left.gameId, input_name: "Early", input_buy_in: 20, input_operation_key: randomUUID() })) as { id: string };
  const exit = await ok(host.rpc("request_early_cash_out", { input_game_id: left.gameId, input_player_id: paidOut.id, input_cash_out_amount: 30, input_session_id: randomUUID() })) as { id: string };
  await ok(host.rpc("approve_early_cash_out", { input_early_cash_out_id: exit.id }));
  await ok(host.rpc("set_early_cash_out_payment_status", { input_early_cash_out_id: exit.id, input_settled: true, input_session_id: randomUUID() }));
  const paidEarly = async () => (await ok(admin.from("settlement_payments").select("settled").eq("game_id", left.gameId).eq("mode", "early_exit"))).filter((row) => row.settled).length;
  assert(await paidEarly() === 1, "an early cash-out is paid while the game runs");
  await ok(end(left.gameId));
  await ok(count(left.gameId, left.hostId, 15));
  await ok(count(left.gameId, left.guestId, 15));
  await ok(finalize(left.gameId));
  await ok(host.rpc("reopen_count_guarded", { input_game_id: left.gameId }));
  assert(await paidEarly() === 1, "reopening leaves the early payment marked");
  await ok(finalize(left.gameId));
  assert(await paidEarly() === 1, "and it stays marked after locking again");
  console.log("✓ a paid early cash-out does not stand in the way and stays paid");
}
try { await run(); } finally { for (const id of games) await admin.from("games").delete().eq("id", id); for (const id of users) await admin.auth.admin.deleteUser(id); }
