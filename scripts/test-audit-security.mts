import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const supabaseCommand = process.platform === "win32" ? "supabase.cmd" : "supabase";
const supabaseWorkdir = process.env.SUPABASE_WORKDIR;
const expectedApiUrl = process.env.SUPABASE_EXPECTED_API_URL;

function localStatus() {
  const args = [
    ...(supabaseWorkdir ? ["--workdir", supabaseWorkdir] : []),
    "status",
    "--output",
    "json",
  ];
  const status = JSON.parse(execFileSync(supabaseCommand, args, { encoding: "utf8" }));
  if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:|$)/.test(status.API_URL ?? "")) {
    throw new Error(`Refusing to run against non-local Supabase URL: ${status.API_URL}`);
  }
  if (expectedApiUrl && status.API_URL !== expectedApiUrl) {
    throw new Error(`Supabase API URL did not match the disposable test stack: ${status.API_URL}`);
  }
  return status;
}

const status = localStatus();
const url = status.API_URL;
const anonKey = status.PUBLISHABLE_KEY ?? status.ANON_KEY;
const serviceKey = status.SERVICE_ROLE_KEY;
if (!url || !anonKey || !serviceKey) throw new Error("Local Supabase credentials are incomplete.");

const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
const games: string[] = [];
const users: string[] = [];

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
}

async function expectDenied(
  operation: () => PromiseLike<{ data: unknown; error: unknown }>,
  label: string,
) {
  const result = await operation();
  assert(result.error || (Array.isArray(result.data) && result.data.length === 0), `${label} is denied`);
  return result;
}

async function permanent(label: string): Promise<{ id: string; client: SupabaseClient }> {
  const email = `audit-${label}-${randomUUID()}@example.test`;
  const password = `Audit-${randomUUID()}`;
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { display_name: label },
  });
  if (createError || !created.user) throw createError ?? new Error("Could not create test user");
  users.push(created.user.id);

  const client = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { error: signInError } = await client.auth.signInWithPassword({ email, password });
  if (signInError) throw signInError;
  return { id: created.user.id, client };
}

async function createGame(client: SupabaseClient, label: string) {
  const code = Array.from(
    { length: 6 },
    () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 30)],
  ).join("");
  const { data, error } = await client.rpc("create_game_guarded", {
    input_code: code,
    input_game_name: label,
    input_host_name: label,
    input_buy_in: 20,
    input_session_id: randomUUID(),
    input_host_is_playing: true,
  });
  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as {
    game_id: string;
    player_id: string;
    code: string;
  } | null;
  assert(row?.game_id && row.player_id && row.code, "guarded game creation returns identifiers");
  games.push(row.game_id);
  return row;
}

async function joinGame(client: SupabaseClient, code: string, name: string) {
  const { data, error } = await client.rpc("join_game_guarded", {
    input_code: code,
    input_player_name: name,
    input_session_id: randomUUID(),
  });
  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as { player_id: string } | null;
  assert(row?.player_id, "guarded join returns a player identifier");
  return row;
}

async function run() {
  const hostA = await permanent("audit-host-a");
  const hostB = await permanent("audit-host-b");
  const invitee = await permanent("audit-invitee");
  const outsider = await permanent("audit-outsider");
  const gameA = await createGame(hostA.client, "Audit game A");
  const gameB = await createGame(hostB.client, "Audit game B");
  const hostBInGameA = await joinGame(hostB.client, gameA.code, "Audit actor");

  const feedbackOwn = await hostA.client.from("game_feedback").insert({
    game_id: gameA.game_id, player_id: gameA.player_id, score: 4, confusing: "synthetic feedback",
  }).select("id").single();
  assert(!feedbackOwn.error && feedbackOwn.data?.id, "participant can submit feedback for their own seat");
  // Nobody's seat, so nobody can read it back.
  const feedbackUnattributed = await hostA.client.from("game_feedback").insert({
    game_id: gameA.game_id, player_id: null, score: 3,
  });
  assert(!feedbackUnattributed.error, "participant can submit unattributed feedback");
  const readComment = (client: SupabaseClient) => client.from("game_feedback").select("confusing").eq("id", feedbackOwn.data.id);
  assert((await readComment(hostA.client)).data?.length === 1, "the author can read their own rating comment");
  await expectDenied(() => readComment(hostB.client), "another player reading a rating comment");
  const rescore = (client: SupabaseClient) => client.from("game_feedback").update({ score: 2 }).eq("id", feedbackOwn.data.id).select("id");
  assert((await rescore(hostA.client)).data?.length === 1, "the author can change their score");
  await expectDenied(() => rescore(hostB.client), "another player changing a score");
  await expectDenied(() => hostA.client.from("game_feedback").insert({
    game_id: gameA.game_id, player_id: hostBInGameA.player_id, score: 4,
  }).select("id"), "another participant's feedback attribution");
  await expectDenied(() => hostA.client.from("game_feedback").insert({
    game_id: gameA.game_id, player_id: gameB.player_id, score: 4,
  }).select("id"), "cross-game feedback attribution");
  await expectDenied(() => outsider.client.from("game_feedback").insert({
    game_id: gameA.game_id, player_id: null, score: 4,
  }).select("id"), "non-participant feedback");
  console.log("✓ feedback permits own-seat and unattributed submissions and rejects other attribution");

  const beforeEvents = await admin.from("game_events").select("id").eq("game_id", gameB.game_id);
  assert(!beforeEvents.error, "service role can count Game B events");
  await expectDenied(
    () => hostA.client.from("game_events").insert({
      game_id: gameB.game_id,
      event_type: "buy_in_updated",
      actor_player_id: gameA.player_id,
    }).select("id"),
    "cross-game event actor",
  );
  await expectDenied(
    () => hostA.client.from("game_events").insert({
      game_id: gameA.game_id,
      event_type: "buy_in_updated",
      actor_player_id: gameA.player_id,
      subject_player_id: gameB.player_id,
    }).select("id"),
    "cross-game event subject",
  );
  const afterDenied = await admin.from("game_events").select("id").eq("game_id", gameB.game_id);
  assert(afterDenied.data?.length === beforeEvents.data?.length, "denied cross-game events are not persisted");

  const validEvent = await hostA.client.from("game_events").insert({
    game_id: gameA.game_id,
    event_type: "host_returned_to_create",
    actor_player_id: gameA.player_id,
  }).select("id").single();
  assert(!validEvent.error && validEvent.data?.id, "host return notice remains appendable");
  await expectDenied(
    () => hostB.client.from("game_events").insert({
    game_id: gameA.game_id,
    event_type: "buy_in_updated",
    actor_player_id: hostBInGameA.player_id,
    }).select("id"),
    "participant financial audit append",
  );
  await expectDenied(
    () => hostA.client.from("game_events").update({ amount: 999 }).eq("id", validEvent.data.id).select("id"),
    "audit event update",
  );
  await expectDenied(
    () => hostA.client.from("game_events").delete().eq("id", validEvent.data.id).select("id"),
    "audit event delete",
  );
  const canonicalEvent = await admin.from("game_events").select("amount").eq("id", validEvent.data.id).single();
  assert(!canonicalEvent.error && canonicalEvent.data?.amount === null, "audit event stays immutable");
  console.log("✓ audit events reject cross-game references and remain append-only");

  const pendingFriendship = await hostA.client.from("friendships").insert({
    requester_id: hostA.id,
    addressee_id: invitee.id,
    status: "pending",
  }).select("id").single();
  assert(!pendingFriendship.error && pendingFriendship.data?.id, "sender creates a pending friendship");
  await expectDenied(
    () => hostA.client.from("friendships").update({ status: "accepted" }).eq("id", pendingFriendship.data.id).select("id"),
    "sender direct friendship acceptance",
  );
  await expectDenied(
    () => hostA.client.rpc("respond_to_friend_request", {
      input_friendship_id: pendingFriendship.data.id,
      input_status: "accepted",
    }),
    "sender guarded friendship acceptance",
  );
  const acceptedFriendship = await invitee.client.rpc("respond_to_friend_request", {
    input_friendship_id: pendingFriendship.data.id,
    input_status: "accepted",
  });
  assert(!acceptedFriendship.error && acceptedFriendship.data?.status === "accepted", "recipient accepts friendship");
  await expectDenied(
    () => invitee.client.rpc("respond_to_friend_request", {
      input_friendship_id: pendingFriendship.data.id,
      input_status: "declined",
    }),
    "terminal friendship response",
  );
  await expectDenied(
    () => hostA.client.from("friendships").insert({
      requester_id: hostA.id,
      addressee_id: hostA.id,
      status: "pending",
    }).select("id"),
    "self friendship",
  );
  await expectDenied(
    () => hostA.client.from("friendships").insert({
      requester_id: hostA.id,
      addressee_id: outsider.id,
      status: "accepted",
    }).select("id"),
    "pre-accepted friendship",
  );
  const cancelledFriendship = await hostB.client.from("friendships").insert({
    requester_id: hostB.id,
    addressee_id: outsider.id,
    status: "pending",
  }).select("id").single();
  assert(!cancelledFriendship.error && cancelledFriendship.data?.id, "sender creates cancellable request");
  const cancelled = await hostB.client.from("friendships").delete().eq("id", cancelledFriendship.data.id).select("id");
  assert(!cancelled.error && cancelled.data?.length === 1, "sender can cancel a pending request");
  const declinedFriendship = await hostB.client.from("friendships").insert({
    requester_id: hostB.id,
    addressee_id: outsider.id,
    status: "pending",
  }).select("id").single();
  assert(!declinedFriendship.error && declinedFriendship.data?.id, "sender creates declinable request");
  const declinedFriendshipResponse = await outsider.client.rpc("respond_to_friend_request", {
    input_friendship_id: declinedFriendship.data.id,
    input_status: "declined",
  });
  assert(!declinedFriendshipResponse.error && declinedFriendshipResponse.data?.status === "declined", "recipient declines friendship");
  const removedFriendship = await hostA.client.from("friendships").delete().eq("id", pendingFriendship.data.id).select("id");
  assert(!removedFriendship.error && removedFriendship.data?.length === 1, "either party can remove an accepted friendship");
  console.log("✓ only friendship recipients can resolve pending requests");

  const invitation = await hostA.client.rpc("send_game_invite", {
    input_game_id: gameA.game_id,
    input_invitee_id: invitee.id,
  });
  assert(!invitation.error && invitation.data?.id, "host creates a pending invitation");
  const inboxBeforeAccept = await invitee.client.rpc("get_my_incoming_game_invites");
  assert(inboxBeforeAccept.data?.length === 1, "invitee receives one inbox row");
  const inboxGame = inboxBeforeAccept.data?.[0]?.game as Record<string, unknown>;
  assert(inboxGame.name === "Audit game A" && !("code" in inboxGame), "inbox exposes only display metadata");
  const noGameBeforeAccept = await invitee.client.from("games").select("id").eq("id", gameA.game_id);
  assert(!noGameBeforeAccept.error && noGameBeforeAccept.data?.length === 0, "pending invite does not grant game access");
  const noEventsBeforeAccept = await invitee.client.from("game_events").select("id").eq("game_id", gameA.game_id);
  assert(!noEventsBeforeAccept.error && noEventsBeforeAccept.data?.length === 0, "pending invite does not grant ledger reads");
  const outsiderInbox = await outsider.client.rpc("get_my_incoming_game_invites");
  assert(!outsiderInbox.error && outsiderInbox.data?.length === 0, "unrelated account has no invitation metadata");
  await expectDenied(
    () => hostA.client.rpc("respond_to_game_invite", {
      input_invite_id: invitation.data.id,
      input_status: "accepted",
    }),
    "inviter accepting an invitation",
  );
  await expectDenied(
    () => invitee.client.from("game_invites").update({ game_id: gameB.game_id }).eq("id", invitation.data.id).select("id"),
    "invite endpoint rewrite",
  );
  const acceptedInvite = await invitee.client.rpc("respond_to_game_invite", {
    input_invite_id: invitation.data.id,
    input_status: "accepted",
  });
  assert(!acceptedInvite.error && acceptedInvite.data === gameA.code, "accepting returns the redirect code");
  const gameAfterAccept = await invitee.client.from("games").select("id").eq("id", gameA.game_id);
  assert(!gameAfterAccept.error && gameAfterAccept.data?.length === 1, "accepted invite grants game access");

  const endedInviteGame = await createGame(hostA.client, "Audit ended invite game");
  const endedInvitation = await hostA.client.rpc("send_game_invite", {
    input_game_id: endedInviteGame.game_id,
    input_invitee_id: invitee.id,
  });
  assert(!endedInvitation.error && endedInvitation.data?.id, "host creates ended-game invitation fixture");
  await expectDenied(() => hostA.client.from("games").update({ status: "ended" }).eq("id", endedInviteGame.game_id).select("id"), "skipping the cash-out phase");
  const inviteSettling = await hostA.client.from("games").update({ status: "settling" }).eq("id", endedInviteGame.game_id);
  assert(!inviteSettling.error, "invitation fixture enters settlement");
  const inviteCashOut = await hostA.client.rpc("save_cash_out", {
    input_game_id: endedInviteGame.game_id,
    input_player_id: endedInviteGame.player_id,
    input_amount: 20,
    input_operation_key: randomUUID(),
  });
  assert(!inviteCashOut.error && inviteCashOut.data, "invitation fixture has a balanced cash-out");
  const ended = await hostA.client.from("games").update({ status: "ended", ended_at: new Date().toISOString() }).eq("id", endedInviteGame.game_id);
  assert(!ended.error, "host ends invitation fixture");
  const inboxAfterEnd = await invitee.client.rpc("get_my_incoming_game_invites");
  assert(inboxAfterEnd.data?.length === 0, "ended games are absent from the invitation inbox");

  const reInviteGame = await createGame(hostA.client, "Audit re-invite game");
  const declinedInvite = await hostA.client.rpc("send_game_invite", {
    input_game_id: reInviteGame.game_id,
    input_invitee_id: invitee.id,
  });
  assert(!declinedInvite.error && declinedInvite.data?.id, "host creates re-invite fixture");
  const decline = await invitee.client.rpc("respond_to_game_invite", {
    input_invite_id: declinedInvite.data.id,
    input_status: "declined",
  });
  assert(!decline.error && decline.data === null, "decline returns no room code");
  const resent = await hostA.client.rpc("send_game_invite", {
    input_game_id: reInviteGame.game_id,
    input_invitee_id: invitee.id,
  });
  assert(!resent.error && resent.data?.status === "pending", "host explicitly re-sends a declined invitation");
  console.log("✓ invitation inbox is scoped, acceptance grants access, and declined invitations can be re-sent");

  const bankGame = await createGame(hostA.client, "Audit bank plan");
  const bankSeat = await joinGame(invitee.client, bankGame.code, "Selected banker");
  await expectDenied(() => hostA.client.from("games").update({ settlement_mode: "bank", settlement_bank_player_id: bankSeat.player_id }).eq("id", bankGame.game_id).select("id"), "bank plan changes during active play");
  const approve = await hostA.client.from("buy_ins").update({ verified: true }).eq("game_id", bankGame.game_id);
  assert(!approve.error, "host approves opening entries for bank fixture");
  const settling = await hostA.client.from("games").update({ status: "settling" }).eq("id", bankGame.game_id);
  assert(!settling.error, "bank fixture enters settlement");
  await expectDenied(() => invitee.client.from("games").update({ settlement_mode: "bank", settlement_bank_player_id: bankSeat.player_id }).eq("id", bankGame.game_id).select("id"), "participant cannot choose the shared settlement plan");
  await expectDenied(() => hostA.client.from("games").update({ status: "ended", settlement_mode: "bank", settlement_bank_player_id: gameB.player_id }).eq("id", bankGame.game_id).select("id"), "bank from another game");
  await expectDenied(() => hostA.client.from("games").update({ status: "ended" }).eq("id", bankGame.game_id).select("id"), "missing cash-outs prevent locking");
  const bankCashOuts = await Promise.all([
    [bankGame.player_id, 20],
    [bankSeat.player_id, 20],
  ].map(([playerId, amount]) => hostA.client.rpc("save_cash_out", {
    input_game_id: bankGame.game_id,
    input_player_id: playerId,
    input_amount: amount,
    input_operation_key: randomUUID(),
  })));
  assert(bankCashOuts.every((cashOut) => !cashOut.error && cashOut.data), "bank fixture has complete balanced cash-outs");
  const locked = await hostA.client.from("games").update({ status: "ended", settlement_mode: "bank", settlement_bank_player_id: bankSeat.player_id }).eq("id", bankGame.game_id).select("settlement_mode,settlement_bank_player_id").single();
  assert(!locked.error && locked.data?.settlement_mode === "bank" && locked.data?.settlement_bank_player_id === bankSeat.player_id, "host locks selected player as shared bank");
  const shared = await invitee.client.from("games").select("settlement_mode,settlement_bank_player_id").eq("id", bankGame.game_id).single();
  assert(!shared.error && shared.data?.settlement_bank_player_id === bankSeat.player_id, "participant reads the same persisted banker");
  await expectDenied(() => hostA.client.from("games").update({ settlement_mode: "min", settlement_bank_player_id: null }).eq("id", bankGame.game_id).select("id"), "ended bank plan is immutable");
  console.log("✓ settlement bank selection is host-only, game-scoped, shared, and immutable after lock");

  const requested = await hostA.client.rpc("request_account_deletion");
  assert(!requested.error && requested.data?.status === "pending", "account holder requests deletion");
  const foreignCancellation = await outsider.client.rpc("cancel_account_deletion");
  assert(foreignCancellation.error, "outsider cannot cancel another account's request");
  const cancelledDeletion = await hostA.client.rpc("cancel_account_deletion");
  assert(!cancelledDeletion.error && cancelledDeletion.data?.status === "cancelled", "owner cancels a pending request");
  const replayCancellation = await hostA.client.rpc("cancel_account_deletion");
  assert(!replayCancellation.error && replayCancellation.data?.status === "cancelled", "cancellation safely replays a lost response");
  const rerequested = await hostA.client.rpc("request_account_deletion");
  assert(!rerequested.error && rerequested.data?.status === "pending", "cancelled request can be resubmitted");
  const processing = await admin.from("account_deletion_requests").update({ status: "processing" }).eq("user_id", hostA.id);
  assert(!processing.error, "staff begins processing fixture");
  assert((await hostA.client.rpc("cancel_account_deletion")).error, "owner cannot cancel once staff processing begins");
  assert((await hostA.client.rpc("request_account_deletion")).error, "owner cannot reset processing by submitting again");
  console.log("✓ deletion cancellation is owner-only, pending-only, and idempotent");

}

try {
  await run();
  console.log("Audit security regression checks passed.");
} finally {
  for (const gameId of games) await admin.from("games").delete().eq("id", gameId);
  for (const userId of users) await admin.auth.admin.deleteUser(userId);
}
