import { execFileSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const supabaseCommand = process.platform === "win32" ? "supabase.cmd" : "supabase";
const workdir = process.env.SUPABASE_WORKDIR;
const expectedApiUrl = process.env.SUPABASE_EXPECTED_API_URL;

function localStatus() {
  const args = [...(workdir ? ["--workdir", workdir] : []), "status", "--output", "json"];
  const current = JSON.parse(execFileSync(supabaseCommand, args, { encoding: "utf8" }));
  if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:|$)/.test(current.API_URL ?? "")) {
    throw new Error(`Refusing non-local Supabase URL: ${current.API_URL}`);
  }
  if (expectedApiUrl && current.API_URL !== expectedApiUrl) {
    throw new Error("Supabase API URL did not match the disposable test stack.");
  }
  return current;
}

const current = localStatus();
const url = current.API_URL;
const anonKey = current.PUBLISHABLE_KEY ?? current.ANON_KEY;
const serviceKey = current.SERVICE_ROLE_KEY;
if (!url || !anonKey || !serviceKey) throw new Error("Local Supabase credentials are incomplete.");

const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
const users: string[] = [];
const games: string[] = [];

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
}

async function guest(label: string): Promise<{ client: SupabaseClient; userId: string }> {
  const client = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data, error } = await client.auth.signInAnonymously({ options: { data: { display_name: label } } });
  if (error || !data.user) throw error ?? new Error("Anonymous sign-in failed");
  users.push(data.user.id);
  return { client, userId: data.user.id };
}

async function run() {
  const owner = await guest("creation owner");
  const other = await guest("creation attacker");
  const input = {
    input_code: "CREA42",
    input_game_name: "Idempotent creation",
    input_host_name: "Casey",
    input_buy_in: 20,
    input_session_id: randomUUID(),
    input_host_is_playing: true,
    input_operation_key: randomUUID(),
  };
  const [first, replay] = await Promise.all([
    owner.client.rpc("create_game_idempotent", input),
    owner.client.rpc("create_game_idempotent", input),
  ]);
  const firstRow = (Array.isArray(first.data) ? first.data[0] : first.data) as { game_id?: string; player_id?: string } | null;
  const replayRow = (Array.isArray(replay.data) ? replay.data[0] : replay.data) as { game_id?: string; player_id?: string } | null;
  assert(!first.error && !replay.error && firstRow?.game_id && firstRow.player_id, `same create operation succeeds: ${first.error?.message ?? replay.error?.message ?? ""}`);
  assert(firstRow.game_id === replayRow?.game_id && firstRow.player_id === replayRow.player_id, "replay returns the original table and host seat");
  games.push(firstRow.game_id);

  const [createdGames, seats, openingBuyIns] = await Promise.all([
    admin.from("games").select("id").eq("id", firstRow.game_id),
    admin.from("players").select("id").eq("game_id", firstRow.game_id),
    admin.from("buy_ins").select("id, verified, amount").eq("game_id", firstRow.game_id),
  ]);
  assert(createdGames.data?.length === 1 && seats.data?.length === 1, "replay creates exactly one game and one host seat");
  assert(openingBuyIns.data?.length === 1 && openingBuyIns.data[0].verified && Number(openingBuyIns.data[0].amount) === 20, "replay creates exactly one verified opening buy-in");

  const stolen = await other.client.rpc("create_game_idempotent", input);
  assert(stolen.error, "another account cannot replay the owner operation key");
  const changed = await owner.client.rpc("create_game_idempotent", { ...input, input_game_name: "Changed details" });
  assert(changed.error, "the same operation key rejects changed game details");
  const changedAmount = await owner.client.rpc("create_game_idempotent", { ...input, input_buy_in: 20.001 });
  assert(changedAmount.error, "replay rejects a changed amount even when it rounds to the original");
  console.log("✓ idempotent game creation replays one table/seat/buy-in and rejects cross-account or changed payloads");

  const rosterInput = {
    ...input,
    input_code: "CREA43",
    input_host_is_playing: false,
    input_operation_key: randomUUID(),
    input_regular_names: ["Jordan Doe", "Sam"],
  };
  const publicClient = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
  assert((await publicClient.rpc("create_game_idempotent", rosterInput)).error, "unauthenticated roster creation is blocked");
  const [rosterGame, rosterReplay] = await Promise.all([
    owner.client.rpc("create_game_idempotent", rosterInput).single(),
    owner.client.rpc("create_game_idempotent", rosterInput).single(),
  ]);
  assert(!rosterGame.error && !rosterReplay.error && rosterGame.data && rosterReplay.data, "both roster creation attempts succeed");
  const rosterGameId = (rosterGame.data as { game_id: string }).game_id;
  games.push(rosterGameId);
  assert((rosterReplay.data as { game_id: string }).game_id === rosterGameId, "roster replay returns the original table");
  assert((await owner.client.rpc("create_game_idempotent", {
    ...rosterInput, input_regular_names: ["Someone else"],
  })).error, "replay rejects changed roster details");
  assert((await other.client.rpc("create_game_idempotent", rosterInput)).error, "another account cannot replay roster creation");

  // Use a separate guest because `owner` already holds the two-table guest limit (CREA42 and CREA43).
  const duplicateOwner = await guest("duplicate roster owner");
  const duplicateGame = await duplicateOwner.client.rpc("create_game_idempotent", {
    ...rosterInput, input_code: "CREA44", input_session_id: randomUUID(), input_operation_key: randomUUID(),
    input_regular_names: ["Jordan Doe", "Ｊｏｒｄａｎ  Doe"],
  });
  assert(duplicateGame.error?.code === "23505", `equivalent roster names are rejected (got ${duplicateGame.error?.code ?? "ok"}: ${duplicateGame.error?.message ?? ""})`);
  const rolledBack = await admin.from("games").select("id").eq("code", "CREA44");
  assert(!rolledBack.error && rolledBack.data.length === 0, "a roster failure rolls back the entire table");

  const managed = await admin.from("players").select("id,name,session_id,user_id").eq("game_id", rosterGameId).eq("is_host", false).order("name");
  assert(!managed.error && managed.data.length === 2, "only two regulars were seated once");
  assert(managed.data[0].name === "Jordan Doe" && managed.data[1].name === "Sam", "the roster contains the selected names");
  assert(managed.data.every(seat => seat.session_id === null && seat.user_id === null), "regulars are unclaimed managed seats");
  const beforeJoin = await other.client.from("players").select("name").eq("game_id", rosterGameId);
  assert(!beforeJoin.error && beforeJoin.data.length === 0, "an unrelated account cannot see private roster names");

  const legacyJoin = {
    input_code: rosterInput.input_code, input_player_name: "Taylor", input_session_id: randomUUID(),
  };
  const guestInput = { ...legacyJoin, input_request_opening_buy_in: false };
  assert((await publicClient.rpc("join_game_guarded", guestInput)).error, "unauthenticated join is blocked");
  assert((await other.client.rpc("join_game_guarded", {
    ...guestInput, input_player_name: "Jordan  Doe",
  })).error, "room-code join cannot assume a regular's seat by name");
  const [joined, retried] = await Promise.all([
    other.client.rpc("join_game_guarded", guestInput).single(),
    other.client.rpc("join_game_guarded", guestInput).single(),
  ]);
  assert(!joined.error && !retried.error && joined.data && retried.data, "both seat-only joins succeed");
  const guestSeat = (joined.data as { player_id: string }).player_id;
  assert(guestSeat === (retried.data as { player_id: string }).player_id, "seat-only retry returns the same seat");
  const changedJoin = await other.client.rpc("join_game_guarded", legacyJoin).single();
  assert(!changedJoin.error && (changedJoin.data as { player_id: string }).player_id === guestSeat, "a retry through the old route keeps the existing seat");

  const claimant = await guest("claimant");
  const token = randomBytes(32).toString("base64url");
  const mint = await owner.client.rpc("mint_host_managed_seat_claim", {
    input_game_id: rosterGameId, input_player_id: managed.data[0].id,
    input_token_hash: createHash("sha256").update(token).digest("hex"),
  });
  assert(!mint.error, "host can mint a private link for a regular");
  const claim = await claimant.client.rpc("claim_host_managed_seat", {
    input_game_id: rosterGameId, input_token: token, input_session_id: randomUUID(),
  });
  assert(!claim.error && claim.data?.player_id === managed.data[0].id, "using the private link keeps the original managed seat");

  const [allSeats, ledger, events] = await Promise.all([
    admin.from("players").select("id").eq("game_id", rosterGameId),
    admin.from("buy_ins").select("id").eq("game_id", rosterGameId),
    admin.from("game_events").select("id").eq("game_id", rosterGameId).eq("event_type", "buy_in_added"),
  ]);
  assert(!allSeats.error && allSeats.data.length === 4, "joins and a private claim leave exactly four seats");
  assert(!ledger.error && ledger.data.length === 0, "no opening buy-ins were created");
  assert(!events.error && events.data.length === 0, "no opening buy-in events were created");

  const buyIn = {
    input_game_id: rosterGameId, input_player_id: guestSeat, input_amount: 20, input_type: "buy_in",
    input_fronted_by_player_id: null, input_operation_key: randomUUID(),
  };
  const [requested, buyInReplay] = await Promise.all([
    other.client.rpc("create_buy_in_idempotent", buyIn), other.client.rpc("create_buy_in_idempotent", buyIn),
  ]);
  assert(!requested.error && !buyInReplay.error, "a seat-only guest can request chips and retry the same request");
  const afterBuyIn = await admin.from("buy_ins").select("id,player_id,amount,verified").eq("game_id", rosterGameId);
  assert(!afterBuyIn.error && afterBuyIn.data.length === 1 && afterBuyIn.data[0].player_id === guestSeat
    && Number(afterBuyIn.data[0].amount) === 20 && !afterBuyIn.data[0].verified, "exactly one pending request is recorded");

  const approved = await owner.client.rpc("apply_host_buy_in_action", {
    input_buy_in_id: afterBuyIn.data[0].id, input_action: "verify",
  });
  assert(!approved.error, "host can approve the later request");
  const settling = await owner.client.rpc("start_settlement_guarded", { input_game_id: rosterGameId });
  assert(!settling.error, "host can start settlement");
  assert((await claimant.client.rpc("join_game_guarded", guestInput)).error, "existing closed-room guards still prevent joining");
  console.log("✓ roster replay, atomic rollback, seat privacy, private claims and optional opening buy-in");
}

try {
  await run();
} finally {
  for (const gameId of games) await admin.from("games").delete().eq("id", gameId);
  for (const userId of users) await admin.auth.admin.deleteUser(userId);
}
