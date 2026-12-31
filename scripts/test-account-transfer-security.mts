// @ts-expect-error Node executes this TypeScript script directly and requires the extension.
import { lockSettlement, startSettlement } from "./guarded-writes.mts";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const supabaseCommand = process.platform === "win32" ? "supabase.cmd" : "supabase";
const workdir = process.env.SUPABASE_WORKDIR;

function localStatus() {
  const status = JSON.parse(execFileSync(supabaseCommand, [
    ...(workdir ? ["--workdir", workdir] : []), "status", "--output", "json",
  ], { encoding: "utf8" }));
  if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:|$)/.test(status.API_URL ?? "")) {
    throw new Error(`Refusing to run against non-local Supabase URL: ${status.API_URL}`);
  }
  return status;
}

const status = localStatus();
const url = status.API_URL;
const anonKey = status.PUBLISHABLE_KEY ?? status.ANON_KEY;
const serviceKey = status.SERVICE_ROLE_KEY;
if (!url || !anonKey || !serviceKey) throw new Error("Local Supabase credentials are incomplete.");

const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
const users: string[] = [];
const games: string[] = [];

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
}

async function permanent(label: string): Promise<{ id: string; email: string; client: SupabaseClient }> {
  const email = `transfer-${label}-${randomUUID()}@example.test`;
  const password = `Transfer-${randomUUID()}`;
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) throw error ?? new Error("Could not create permanent test user");
  users.push(data.user.id);
  const client = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { error: signInError } = await client.auth.signInWithPassword({ email, password });
  if (signInError) throw signInError;
  return { id: data.user.id, email, client };
}

async function anonymous(): Promise<{ id: string; client: SupabaseClient }> {
  const client = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data, error } = await client.auth.signInAnonymously();
  if (error || !data.user) throw error ?? new Error("Could not create anonymous test user");
  users.push(data.user.id);
  return { id: data.user.id, client };
}

async function run() {
  const guest = await anonymous();
  const longLivedGuest = await anonymous();
  const conflictedAccount = await permanent("conflict");
  const recoveredAccount = await permanent("recovered");
  const outsider = await permanent("outsider");
  let transferToken = "";

  try {
    const create = await guest.client.rpc("create_game_guarded", {
      input_code: "TRNSFR",
      input_game_name: "Transfer security test",
      input_host_name: "Guest host",
      input_buy_in: 20,
      input_session_id: randomUUID(),
      input_host_is_playing: true,
    });
    if (create.error) throw create.error;
    const created = (Array.isArray(create.data) ? create.data[0] : create.data) as {
      game_id: string; player_id: string; code: string;
    };
    assert(created?.game_id && created.player_id, "anonymous guarded game creation returns identifiers");
    games.push(created.game_id);

    const joined = await conflictedAccount.client.rpc("join_game_guarded", {
      input_code: created.code,
      input_player_name: "Existing account seat",
      input_session_id: randomUUID(),
    });
    assert(!joined.error, "permanent account can hold a normal game seat before a transfer conflict");

    const permanentIssue = await recoveredAccount.client.rpc("issue_anonymous_account_transfer", { input_destination_email: null });
    assert(permanentIssue.error, "permanent accounts cannot issue guest-transfer capabilities");
    const boundTokenResult = await guest.client.rpc("issue_anonymous_account_transfer", {
      input_destination_email: recoveredAccount.email,
    });
    assert(!boundTokenResult.error && typeof boundTokenResult.data === "string", "anonymous identity can prepare an email-bound guest transfer");
    const wrongEmailClaim = await outsider.client.rpc("claim_anonymous_account_transfer", { input_token: boundTokenResult.data });
    assert(wrongEmailClaim.error, "an email-bound transfer cannot be claimed by a different account");

    const tokenRow = await admin.from("account_transfer_tokens").select("created_at").eq("source_user_id", guest.id).single();
    assert(!tokenRow.error && tokenRow.data, "maintenance can inspect the expiry fixture");
    const expireToken = await admin
      .from("account_transfer_tokens")
      .update({ expires_at: new Date(Date.parse(tokenRow.data.created_at) + 1).toISOString() })
      .eq("source_user_id", guest.id);
    if (expireToken.error) throw expireToken.error;
    const expiredClaim = await recoveredAccount.client.rpc("claim_anonymous_account_transfer", { input_token: boundTokenResult.data });
    assert(expiredClaim.error, "expired transfer capabilities cannot be claimed");

    const longLivedTokenResult = await longLivedGuest.client.rpc("issue_anonymous_account_transfer", {
      input_destination_email: recoveredAccount.email,
    });
    assert(!longLivedTokenResult.error && typeof longLivedTokenResult.data === "string", "an email-bound transfer can be prepared for confirmation");
    const longLivedTokenRow = await admin.from("account_transfer_tokens").select("created_at").eq("source_user_id", longLivedGuest.id).single();
    assert(!longLivedTokenRow.error && longLivedTokenRow.data, "maintenance can inspect the long-lived email-bound fixture");
    const createdAt = Date.parse(longLivedTokenRow.data.created_at);
    const beyondMaximum = await admin
      .from("account_transfer_tokens")
      .update({ expires_at: new Date(createdAt + (60 * 60 * 1000) + 1).toISOString() })
      .eq("source_user_id", longLivedGuest.id);
    assert(beyondMaximum.error, "an email-bound transfer cannot exceed the one-hour maximum");
    const now = Date.now();
    const ageBeyondUnbound = await admin
      .from("account_transfer_tokens")
      .update({
        created_at: new Date(now - (11 * 60 * 1000)).toISOString(),
        expires_at: new Date(now + (60 * 1000)).toISOString(),
      })
      .eq("source_user_id", longLivedGuest.id);
    if (ageBeyondUnbound.error) throw ageBeyondUnbound.error;
    const longLivedClaim = await recoveredAccount.client.rpc("claim_anonymous_account_transfer", { input_token: longLivedTokenResult.data });
    assert(!longLivedClaim.error, "an email-bound transfer remains valid after the ten-minute unbound window");

    const expiredUnboundResult = await guest.client.rpc("issue_anonymous_account_transfer", { input_destination_email: null });
    assert(!expiredUnboundResult.error && typeof expiredUnboundResult.data === "string", "anonymous identity can prepare an unbound OAuth transfer");
    const expiredUnbound = await admin
      .from("account_transfer_tokens")
      .update({
        created_at: new Date(now - (11 * 60 * 1000)).toISOString(),
        expires_at: new Date(now - (60 * 1000)).toISOString(),
      })
      .eq("source_user_id", guest.id);
    if (expiredUnbound.error) throw expiredUnbound.error;
    const expiredUnboundClaim = await recoveredAccount.client.rpc("claim_anonymous_account_transfer", { input_token: expiredUnboundResult.data });
    assert(expiredUnboundClaim.error, "an unbound transfer cannot be claimed after ten minutes");

    const alerts = await guest.client.from("push_subscriptions").insert({
      user_id: guest.id, endpoint: `https://push.example.test/${randomUUID()}`, p256dh: "p".repeat(16), auth: "a".repeat(16),
    });
    if (alerts.error) throw alerts.error;

    const tokenResult = await guest.client.rpc("issue_anonymous_account_transfer", { input_destination_email: null });
    assert(!tokenResult.error && typeof tokenResult.data === "string" && /^[0-9a-f]{64}$/.test(tokenResult.data), "anonymous identity issues an opaque transfer token");
    transferToken = tokenResult.data;

    const publicRead = await outsider.client.from("account_transfer_tokens").select("*");
    assert(publicRead.error || publicRead.data?.length === 0, "transfer tokens are not readable through the Data API");
    const guessedClaim = await outsider.client.rpc("claim_anonymous_account_transfer", { input_token: "0".repeat(64) });
    assert(guessedClaim.error, "an arbitrary token cannot claim guest players");

    const conflictClaim = await conflictedAccount.client.rpc("claim_anonymous_account_transfer", { input_token: transferToken });
    assert(conflictClaim.error, "an account with an existing seat cannot claim another seat in that game");
    const sourceAfterConflict = await admin.from("players").select("user_id").eq("id", created.player_id).single();
    assert(sourceAfterConflict.data?.user_id === guest.id, "a rejected conflict leaves guest ownership intact");

    const approved = await admin.from("buy_ins").update({ verified: true }).eq("game_id", created.game_id);
    assert(!approved.error, "guest host approves opening entries");
    const settling = await startSettlement(guest.client, created.game_id);
    assert(!settling.error, "guest table enters cash-outs");
    const joinedSeat = Array.isArray(joined.data) ? joined.data[0] : joined.data;
    const cashOuts = await Promise.all([
      [created.player_id, 25],
      [joinedSeat.player_id, 15],
    ].map(([playerId, amount]) => guest.client.rpc("save_cash_out", {
      input_game_id: created.game_id,
      input_player_id: playerId,
      input_amount: amount,
      input_operation_key: randomUUID(),
    })));
    if (cashOuts.some((cashOut) => cashOut.error)) throw cashOuts.find((cashOut) => cashOut.error)?.error;
    const finalized = await lockSettlement(guest.client, created.game_id);
    if (finalized.error) throw finalized.error;

    const successClaim = await recoveredAccount.client.rpc("claim_anonymous_account_transfer", { input_token: transferToken });
    assert(!successClaim.error, "a permanent account can claim the anonymous identity with its capability");
    const replayClaim = await recoveredAccount.client.rpc("claim_anonymous_account_transfer", { input_token: transferToken });
    assert(!replayClaim.error, "the same claimant can safely retry after a lost response");
    const differentClaim = await outsider.client.rpc("claim_anonymous_account_transfer", { input_token: transferToken });
    assert(differentClaim.error, "a consumed transfer capability cannot be claimed by a different account");

    const [game, player, result] = await Promise.all([
      admin.from("games").select("host_user_id,host_is_anonymous,expires_at").eq("id", created.game_id).single(),
      admin.from("players").select("user_id").eq("id", created.player_id).single(),
      admin.from("game_participants").select("user_id,player_id,net_result").eq("game_id", created.game_id).eq("user_id", recoveredAccount.id).single(),
    ]);
    assert(game.data?.host_user_id === recoveredAccount.id && game.data.host_is_anonymous === false && game.data.expires_at === null, "hosted games become permanent and clear guest expiry");
    assert(player.data?.user_id === recoveredAccount.id, "guest player ownership transfers atomically");
    assert(result.data?.player_id === created.player_id && Number(result.data.net_result) === 5, "ended guest games gain one correct permanent participation result");

    const moved = await recoveredAccount.client.from("push_subscriptions").select("user_id");
    assert(moved.data?.length === 1 && moved.data[0].user_id === recoveredAccount.id, "the guest's alert registration follows the account");

    // The claim grants no room access, so the account's money in comes from its own totals.
    const [rows, stored, mine, others] = await Promise.all([
      recoveredAccount.client.from("buy_ins").select("id").eq("game_id", created.game_id),
      admin.from("buy_ins").select("amount").eq("player_id", created.player_id),
      recoveredAccount.client.rpc("get_my_money_in"),
      outsider.client.rpc("get_my_money_in"),
    ]);
    assert(rows.data?.length === 0, "a claimed game's buy-in rows stay closed until the game is opened");
    const paidIn = (stored.data ?? []).reduce((sum, row) => sum + Number(row.amount), 0);
    const own = (mine.data as { game_id: string; money_in: number }[] | null)?.find((row) => row.game_id === created.game_id);
    assert(paidIn > 0 && Number(own?.money_in) === paidIn, "a player reads their whole money in for a game without room access");
    assert(!others.error && others.data?.length === 0, "money in is only ever the caller's own");

    console.log("✓ anonymous account transfer is capability-bound, conflict-safe, single-use, and preserves finalized history");
  } finally {
    for (const gameId of games) await admin.from("games").delete().eq("id", gameId);
    for (const userId of users) await admin.auth.admin.deleteUser(userId);
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
