import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const cli = process.platform === "win32" ? "supabase.cmd" : "supabase";
const workdir = process.env.SUPABASE_WORKDIR;
const status = JSON.parse(execFileSync(cli, [
  ...(workdir ? ["--workdir", workdir] : []), "status", "--output", "json",
], { encoding: "utf8" }));
const url = status.API_URL;
const anonKey = status.PUBLISHABLE_KEY ?? status.ANON_KEY;
const serviceKey = status.SERVICE_ROLE_KEY;
if (url !== "http://127.0.0.1:55321" || url !== process.env.SUPABASE_EXPECTED_API_URL || !anonKey || !serviceKey) {
  throw new Error("Push fault injection requires the disposable mainpot-e2e stack.");
}
const authOptions = { autoRefreshToken: false, persistSession: false };
const admin = createClient(url, serviceKey, { auth: authOptions });
const users: string[] = [];
const games: string[] = [];

function sql(query: string) {
  return execFileSync("docker", [
    "exec", "-i", "supabase_db_mainpot-e2e", "psql", "-U", "postgres", "-d", "postgres",
    "-X", "-qAt", "-v", "ON_ERROR_STOP=1",
  ], { input: query, encoding: "utf8" }).trim();
}

function check<T>(response: { data: T; error: unknown }): T {
  if (response.error) throw response.error;
  return response.data;
}

async function guest(label: string) {
  const client = createClient(url, anonKey, { auth: authOptions });
  const { user } = check(await client.auth.signInAnonymously({ options: { data: { display_name: label } } }));
  assert(user);
  users.push(user.id);
  return { client, id: user.id };
}

async function join(client: SupabaseClient, code: string, name: string): Promise<string> {
  const data = check(await client.rpc("join_game_guarded", {
    input_code: code, input_player_name: name, input_session_id: randomUUID(),
  }));
  return data[0].player_id;
}

interface Delivery {
  delivery_id: string;
  lease_token: string;
  subscription_updated_at: string;
  endpoint: string;
  subject_name: string;
  ttl_seconds: number;
}

const queue = (id?: string) => admin.rpc("claim_push_deliveries", { input_dispatch_id: id ?? null });
const acknowledge = async (delivery: Delivery, outcome: string) => check(await admin.rpc("finish_push_delivery", {
  input_delivery_id: delivery.delivery_id,
  input_lease_token: delivery.lease_token,
  input_outcome: outcome,
  input_subscription_updated_at: delivery.subscription_updated_at,
}));

try {
  const host = await guest("Push host");
  const sender = await guest("Push sender");
  const departed = await guest("Push departed");
  const outsider = await guest("Push outsider");
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const code = Array.from({ length: 6 }, () => letters[Math.floor(Math.random() * letters.length)]).join("");
  const [game] = check(await host.client.rpc("create_game_guarded", {
    input_code: code, input_game_name: "Push fixture", input_host_name: "Host",
    input_buy_in: 20, input_session_id: randomUUID(),
  }));
  games.push(game.game_id);
  const senderSeat = await join(sender.client, game.code, "Sender");
  const departedSeat = await join(departed.client, game.code, "Departed");
  check(await departed.client.rpc("leave_game_guarded", { input_game_id: game.game_id, input_player_id: departedSeat }));

  const randomPrefix = randomUUID();
  const endpoint = (device: string) => `https://web.push.apple.com/${randomPrefix}-${device}`;
  check(await admin.from("push_subscriptions").insert([
    [host.id, "success"], [host.id, "retry"], [host.id, "expired"], [host.id, "renewed"],
    [sender.id, "sender"], [departed.id, "departed"], [outsider.id, "outsider"],
  ].map(([user_id, device]) => ({ user_id, endpoint: endpoint(device), p256dh: "push-fixture", auth: "push-fixture" }))));

  const request = {
    input_game_id: game.game_id, input_event: "player_joined",
    input_sender_user_id: sender.id, input_subject_player_id: senderSeat,
  };
  const anon = createClient(url, anonKey, { auth: authOptions });
  for (const client of [anon, sender.client]) {
    assert((await client.rpc("enqueue_push_dispatch", request)).error, "browsers cannot call the service-only enqueue");
    assert((await client.rpc("claim_push_deliveries")).error, "browsers cannot lease jobs or read push keys");
    assert((await client.from("push_deliveries").select()).error, "browsers cannot read the queue");
    for (const [schema, table] of [["cron", "job"], ["net", "http_request_queue"], ["vault", "decrypted_secrets"]]) {
      const access = await client.schema(schema).from(table).select("id");
      assert.equal(access.error?.code, "PGRST106", `${schema} must be outside the Data API`);
    }
  }
  assert.equal((await admin.rpc("enqueue_push_dispatch", { ...request, input_sender_user_id: outsider.id })).error?.code, "42501");
  assert.equal((await admin.rpc("enqueue_push_dispatch", { ...request, input_subject_player_id: departedSeat })).error?.code, "42501");
  assert.equal((await admin.rpc("enqueue_push_dispatch", { ...request, input_event: "game_settling" })).error?.code, "42501");

  const claims = (await Promise.all([admin.rpc("enqueue_push_dispatch", request), admin.rpc("enqueue_push_dispatch", request)]))
    .map(check).filter(Boolean);
  assert.equal(claims.length, 1, "concurrent enqueue produces one event");
  const [dispatchId] = claims;
  sql(`
    create function public.test_reject_push_expansion() returns trigger language plpgsql as
      $$ begin raise exception 'Injected push queue failure'; end $$;
    create trigger test_reject_push_expansion before insert on public.push_deliveries
      for each row execute function public.test_reject_push_expansion();
  `);
  try {
    assert((await queue(dispatchId)).error?.message.includes("Injected push queue failure"));
    const dispatch = check(await admin.from("push_dispatches").select("expanded_at").eq("id", dispatchId).single());
    assert.equal(dispatch?.expanded_at, null, "failed expansion leaves a durable unexpanded event");
  } finally {
    sql(`
      drop trigger test_reject_push_expansion on public.push_deliveries;
      drop function public.test_reject_push_expansion();
    `);
  }

  const deliveries: Delivery[] = (await Promise.all([queue(), queue()])).flatMap(check);
  assert.deepEqual(deliveries.map(row => row.endpoint).sort(), ["expired", "renewed", "retry", "success"].map(endpoint).sort());
  assert(deliveries.every(row => row.subject_name === "Sender" && row.ttl_seconds > 0 && row.ttl_seconds <= 600));
  const [successful, transient, expired, renewed] = ["success", "retry", "expired", "renewed"]
    .map(device => deliveries.find(row => row.endpoint === endpoint(device))!);
  await acknowledge(successful, "sent");
  await acknowledge(transient, "retry");
  await acknowledge(expired, "expired");
  check(await admin.from("push_subscriptions").update({
    updated_at: new Date(Date.parse(renewed.subscription_updated_at) + 1_000).toISOString(),
    auth: "push-fixture-updated",
  }).eq("endpoint", renewed.endpoint));
  await acknowledge(renewed, "expired");
  const subscriptionRows = check(await admin.from("push_subscriptions").select("endpoint").in("endpoint", [expired.endpoint, renewed.endpoint]));
  assert.deepEqual(subscriptionRows, [{ endpoint: renewed.endpoint }], "expiry deletes the rejected version only");
  assert.deepEqual(check(await queue()), [], "in-flight deliveries and backoff prevent immediate repeat sends");

  // Move the logical clock forward for those jobs without waiting on wall time.
  check(await admin.from("push_deliveries").update({ available_at: "2000-01-01T00:00:00Z" }).eq("dispatch_id", dispatchId));
  const retried: Delivery[] = check(await queue());
  assert.deepEqual(retried.map(row => row.endpoint).sort(), [renewed.endpoint, transient.endpoint].sort());
  const [retryAfterCrash] = retried;
  check(await admin.from("push_deliveries").update({ available_at: "2000-01-01T00:00:00Z" }).eq("id", retryAfterCrash.delivery_id));
  const [reclaimed]: Delivery[] = check(await queue());
  assert.equal(reclaimed.delivery_id, retryAfterCrash.delivery_id);
  assert.notEqual(reclaimed.lease_token, retryAfterCrash.lease_token, "a crashed worker's job can be re-leased");
  await acknowledge(retryAfterCrash, "sent");
  assert(check(await admin.from("push_deliveries").select("id").eq("id", reclaimed.delivery_id).maybeSingle()));
  await acknowledge(reclaimed, "sent");
  await acknowledge(retried[1], "sent");
  assert.deepEqual(check(await queue()), [], "acknowledged endpoints stay completed");
  assert.equal(check(await admin.rpc("enqueue_push_dispatch", request)), null, "completed events keep deduplicating");

  // The lifecycle audience includes participants who have already left.
  check(await host.client.from("buy_ins").update({ verified: true }).eq("game_id", game.game_id));
  check(await host.client.rpc("start_settlement_guarded", { input_game_id: game.game_id }));
  const lifecycleInput = {
    ...request, input_event: "game_settling", input_subject_player_id: null,
  };
  assert.equal((await admin.rpc("enqueue_push_dispatch", lifecycleInput)).error?.code, "42501");
  const lifecycleId = check(await admin.rpc("enqueue_push_dispatch", { ...lifecycleInput, input_sender_user_id: host.id }));
  const lifecycle: Delivery[] = check(await queue(lifecycleId));
  assert.deepEqual(lifecycle.map(row => row.endpoint).sort(), ["departed", "renewed", "retry", "sender", "success"].map(endpoint).sort());

  const senderDelivery = lifecycle.find(row => row.endpoint === endpoint("sender"))!;
  const bounded = lifecycle.find(row => row !== senderDelivery)!;
  check(await admin.from("push_deliveries").update({ attempts: 6 }).eq("id", bounded.delivery_id));
  await acknowledge(bounded, "retry");
  assert.equal(check(await admin.from("push_deliveries").select("id").eq("id", bounded.delivery_id).maybeSingle()), null);
  await acknowledge(senderDelivery, "retry");
  sql(`update public.players set user_id = null where id = '${senderSeat}';`);
  check(await admin.from("push_deliveries").update({ available_at: "2000-01-01T00:00:00Z" }).eq("id", senderDelivery.delivery_id));
  assert.deepEqual(check(await queue()), [], "a revoked recipient cannot be re-leased");
  assert.equal(check(await admin.from("push_deliveries").select("id").eq("id", senderDelivery.delivery_id).maybeSingle()), null);
  await Promise.all(lifecycle.filter(row => row !== senderDelivery && row !== bounded).map(row => acknowledge(row, "sent")));

  // Historical claims do not start delivering after a migration.
  check(await admin.from("push_dispatches").insert({ game_id: game.game_id, event_type: "game_finalized", dedupe_key: "game_finalized" }));
  assert.deepEqual(check(await queue()), []);
  assert.equal(sql(`
    select count(*) from cron.job where jobname in ('retry-mainpot-push-deliveries', 'prune-mainpot-push-deliveries') and active;
    select count(*) from vault.decrypted_secrets where name = 'mainpot_push_retry_secret';
  `), "2\n0", "local schedules are registered without a production credential");
  const retryCommand = sql("select command from cron.job where jobname = 'retry-mainpot-push-deliveries';");
  assert.equal(sql(retryCommand), "", "cron requests nothing when the Vault opt-in is absent");
  const postgresSignature = sql("select encode(extensions.hmac('mainpot-push-retry:1234', repeat('x', 32), 'sha256'), 'hex');");
  assert.equal(postgresSignature, createHmac("sha256", "x".repeat(32)).update("mainpot-push-retry:1234").digest("hex"));
  console.log("✓ Push retries recover from expansion and provider failure, preserve device dedupe and audience rules, and fence concurrent workers");
} finally {
  if (games.length) check(await admin.from("games").delete().in("id", games));
  for (const id of users) await admin.auth.admin.deleteUser(id);
}
