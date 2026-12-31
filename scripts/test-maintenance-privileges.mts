import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const command = process.platform === "win32" ? "supabase.cmd" : "supabase";
const workdir = process.env.SUPABASE_WORKDIR;
const status = JSON.parse(execFileSync(command, [
  ...(workdir ? ["--workdir", workdir] : []), "status", "--output", "json",
], { encoding: "utf8" }));
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:|$)/.test(status.API_URL ?? "")
  || (process.env.SUPABASE_EXPECTED_API_URL && status.API_URL !== process.env.SUPABASE_EXPECTED_API_URL)) {
  throw new Error("Maintenance permission tests require the expected disposable local database.");
}
const projectId = JSON.parse(execFileSync("docker", ["inspect", "supabase_db_mainpot-e2e", "--format", "{{json .Name}}"], { encoding: "utf8" }));
if (projectId !== "/supabase_db_mainpot-e2e") throw new Error("Disposable database container not found.");

function sql(query: string) {
  return execFileSync("docker", ["exec", "-i", "supabase_db_mainpot-e2e", "psql", "-U", "postgres", "-d", "postgres", "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1"], {
    input: query, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"],
  }).trim();
}
function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const assertions = `
do $verify$
begin
  if has_function_privilege('anon', 'public.purge_expired_mainpot_data()', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.purge_expired_mainpot_data()', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.purge_expired_product_ops_outbox()', 'EXECUTE') then
    raise exception 'Browser identities can execute maintenance';
  end if;
  if has_function_privilege('authenticated', 'public.consume_rate_limit(text,integer,integer)', 'EXECUTE')
    or has_function_privilege('anon', 'public.consume_rate_limit(text,integer,integer)', 'EXECUTE') then
    raise exception 'Internal rate limit helper exposed to browser identities';
  end if;
  if has_function_privilege('authenticated', 'public.game_has_status(uuid,text)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'mainpot_private.game_has_status(uuid,text)', 'EXECUTE')
    or not has_function_privilege('service_role', 'public.game_has_status(uuid,text)', 'EXECUTE') then
    raise exception 'Game status helper privileges are incorrect';
  end if;
  if (select count(distinct d.objid) from pg_depend d
      where d.classid = 'pg_policy'::regclass
        and d.refobjid = 'mainpot_private.game_has_status(uuid,text)'::regprocedure) <> 8
    or exists (select 1 from pg_depend d where d.classid = 'pg_policy'::regclass
      and d.refobjid = 'public.game_has_status(uuid,text)'::regprocedure) then
    raise exception 'Game status policy dependencies did not move intact';
  end if;
  if not has_function_privilege('service_role', 'public.purge_expired_mainpot_data()', 'EXECUTE')
    or not has_function_privilege('service_role', 'public.purge_expired_product_ops_outbox()', 'EXECUTE') then
    raise exception 'Trusted maintenance role lost access';
  end if;
  if exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.prosecdef and p.prokind='f'
    and not exists(select 1 from pg_depend d where d.classid='pg_proc'::regclass
      and d.objid=p.oid and d.refclassid='pg_extension'::regclass and d.deptype='e')
    -- The release script reads the applied migration names, which are public in this repository.
    and p.oid <> 'public.applied_migrations()'::regprocedure
    and has_function_privilege('anon',p.oid,'EXECUTE')) then
    raise exception 'Unauthenticated definer grant remains';
  end if;
  if not has_function_privilege('authenticated',
    'public.create_game_idempotent(text,text,text,numeric,text,boolean,uuid)', 'EXECUTE') then
    raise exception 'Guarded user creation lost access';
  end if;
end;
$verify$;
`;
sql(assertions);
sql(readFileSync(new URL("./test-friend-results.sql", import.meta.url), "utf8"));
console.log("✓ only a person and their accepted friends can read their results");
sql(`begin;
do $retention$
declare
  expired_game uuid := gen_random_uuid();
  current_game uuid := gen_random_uuid();
  saved_game uuid := gen_random_uuid();
  room_id uuid;
  host_id uuid;
  player_id uuid;
  retained_guest uuid := gen_random_uuid();
  expired_only_guest uuid := gen_random_uuid();
  orphan_guest uuid := gen_random_uuid();
  recent_guest uuid := gen_random_uuid();
begin
  insert into public.games (
    id, code, name, host_session_id, host_name, buy_in_amount, host_is_anonymous, expires_at
  ) values
    (expired_game, 'PURGEX', 'Expired guest room', 'cleanup-host', 'Host', 20, true, now() - interval '1 day'),
    (current_game, 'PURGEC', 'Current guest room', 'cleanup-host', 'Host', 20, true, now() + interval '1 day'),
    (saved_game, 'PURGES', 'Saved account room', 'cleanup-host', 'Host', 20, false, null);

  insert into auth.users (id, is_anonymous, created_at) values
    (retained_guest, true, now() - interval '31 days'),
    (expired_only_guest, true, now() - interval '31 days'),
    (orphan_guest, true, now() - interval '31 days'),
    (recent_guest, true, now());
  insert into public.game_access (game_id, user_id) values
    (current_game, retained_guest), (saved_game, retained_guest),
    (expired_game, retained_guest), (expired_game, expired_only_guest);

  foreach room_id in array array[expired_game, current_game, saved_game] loop
    insert into public.players (game_id, session_id, name, is_host)
      values (room_id, 'cleanup-host', 'Host', true) returning id into host_id;
    insert into public.players (game_id, session_id, name)
      values (room_id, 'cleanup-player', 'Player') returning id into player_id;
    insert into public.buy_ins (game_id, player_id, amount, verified)
      values (room_id, player_id, 20, true);
    insert into public.cash_outs (game_id, player_id, amount)
      values (room_id, player_id, 15);
    insert into public.early_cash_outs (
      game_id, player_id, bank_player_id, cash_out_amount, verified_buy_in_amount,
      funding_adjustment, net_amount, status, locked_at
    ) values (room_id, player_id, host_id, 15, 20, 0, -5, 'locked', now());
    insert into public.settlement_payments (game_id, from_player_id, to_player_id, amount, mode)
      values (room_id, player_id, host_id, 5, 'early_exit');
  end loop;

  begin
    delete from public.buy_ins where game_id = expired_game;
    raise exception 'The expired room still requires whole-game cleanup';
  exception when raise_exception then
    if sqlerrm <> 'Buy-ins involving a locked early cash-out cannot be changed' then raise; end if;
  end;
  begin
    delete from public.cash_outs where game_id = expired_game;
    raise exception 'A locked cash-out should reject a direct delete';
  exception when raise_exception then
    if sqlerrm <> 'A locked early cash-out cannot be changed' then raise; end if;
  end;

  perform public.purge_expired_mainpot_data();
  perform public.purge_expired_mainpot_data();
  if exists (select 1 from public.games where id = expired_game)
    or exists (select 1 from public.players where game_id = expired_game)
    or exists (select 1 from public.buy_ins where game_id = expired_game)
    or exists (select 1 from public.cash_outs where game_id = expired_game)
    or exists (select 1 from public.early_cash_outs where game_id = expired_game)
    or exists (select 1 from public.settlement_payments where game_id = expired_game) then
    raise exception 'Expired guest room and ledger should be removed';
  end if;
  if not exists (select 1 from auth.users where id = retained_guest)
    or (select count(*) from public.game_access where user_id = retained_guest and game_id in (current_game, saved_game)) <> 2
    or exists (select 1 from public.game_access where game_id = expired_game)
    or exists (select 1 from auth.users where id in (expired_only_guest, orphan_guest))
    or not exists (select 1 from auth.users where id = recent_guest) then
    raise exception 'Retained access, expired-only guests, or age boundary behaved incorrectly';
  end if;
  if (select count(*) from public.games where id in (current_game, saved_game)) <> 2
    or (select count(*) from public.early_cash_outs where game_id in (current_game, saved_game) and status = 'locked') <> 2
    or (select count(*) from public.buy_ins where game_id in (current_game, saved_game)) <> 2
    or (select count(*) from public.cash_outs where game_id in (current_game, saved_game)) <> 2
    or (select count(*) from public.settlement_payments where game_id in (current_game, saved_game)) <> 2 then
    raise exception 'Cleanup changed an unexpired guest room or a saved account room';
  end if;
end;
$retention$;
rollback;`);
console.log("✓ expired guest rooms with locked cash-outs are purged, and current and saved ledgers are preserved");

// A guest room's creation record names its host and regulars, so it leaves with
// the room. Replaying the migration also covers rooms purged before it existed.
const creationRecords = readFileSync(new URL("../supabase/migrations/20261231020000_purge_guest_creation_records.sql", import.meta.url), "utf8")
  .replace(/^begin;\s*$/gm, "").replace(/^commit;\s*$/gm, "");
// The room's host signs the game requests. The purge runs as the scheduled job
// does, with no signed-in user, so each request clears its claims afterwards.
const recordHost = "00000000-0000-4000-8000-00000000f00d";
const asRecordHost = `select set_config('request.jwt.claims',
  '{"sub":"${recordHost}","role":"authenticated","is_anonymous":true}', true);`;
const asScheduledJob = "select set_config('request.jwt.claims', '', true);";
const createKeptRoom = `select game_id from public.create_game_idempotent('KEEPRQ', 'Kept room', 'Host', 20,
  'record-session', true, '00000000-0000-4000-8000-00000000c0de')`;
sql(`begin;
insert into auth.users (id, is_anonymous) values ('${recordHost}', true);
${asRecordHost}
create temporary table kept_room on commit drop as ${createKeptRoom};
${asScheduledJob}
insert into mainpot_private.game_creation_requests (
  operation_key, owner_user_id, session_id, code, game_name, host_name, buy_in_amount, host_is_playing
) values (gen_random_uuid(), '${recordHost}', 'record-session', 'GONERQ', 'Purged before', 'Host', 20, true);
${creationRecords}
select public.purge_expired_mainpot_data();
${asRecordHost}
create temporary table replayed_room on commit drop as ${createKeptRoom};
${asScheduledJob}
do $records$
begin
  if exists (select 1 from mainpot_private.game_creation_requests where code = 'GONERQ') then
    raise exception 'A record left by an earlier purge should be cleared';
  end if;
  if (select game_id from replayed_room) is distinct from (select game_id from kept_room)
    or (select count(*) from mainpot_private.game_creation_requests where code = 'KEEPRQ') <> 1 then
    raise exception 'A current room must keep its repeat protection';
  end if;
end;
$records$;
update public.games set expires_at = now() - interval '1 minute' where code = 'KEEPRQ';
select public.purge_expired_mainpot_data();
do $records$
begin
  if exists (select 1 from public.games where code = 'KEEPRQ')
    or exists (select 1 from mainpot_private.game_creation_requests where code = 'KEEPRQ') then
    raise exception 'A purged guest room should leave no creation record';
  end if;
end;
$records$;
rollback;`);
console.log("✓ a guest room's creation record is purged with it, and repeat protection holds until then");

const migration = readFileSync(new URL("../supabase/migrations/20260926203813_restrict_hosted_function_defaults.sql", import.meta.url), "utf8")
  .replace(/^begin;\s*$/gm, "").replace(/^commit;\s*$/gm, "");
// Simulate hosted explicit grants, repair them, and prove future defaults in one
// rolled-back transaction. The production cleanup function is never invoked.
sql(`begin;
grant execute on function public.purge_expired_mainpot_data() to anon, authenticated;
${migration}
${assertions}
create function public.mainpot_default_permission_probe() returns boolean language sql security definer as 'select true';
do $probe$ begin
  if has_function_privilege('anon','public.mainpot_default_permission_probe()','EXECUTE')
    or has_function_privilege('authenticated','public.mainpot_default_permission_probe()','EXECUTE') then
    raise exception 'New functions inherit unintended browser grants';
  end if;
end $probe$;
rollback;`);

const key = status.PUBLISHABLE_KEY ?? status.ANON_KEY;
const client = createClient(status.API_URL, key, { auth: { persistSession: false, autoRefreshToken: false } });
const admin = createClient(status.API_URL, status.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
let userId: string | undefined;
try {
  const unauthenticated = await client.rpc("purge_expired_mainpot_data");
  assert(unauthenticated.error, "Unauthenticated cleanup must be denied at the API");
  const signedIn = await client.auth.signInAnonymously();
  assert(!signedIn.error && signedIn.data.user, "Disposable guest sign-in must work");
  userId = signedIn.data.user.id;
  const authenticated = await client.rpc("purge_expired_mainpot_data");
  assert(authenticated.error, "Signed-in guest cleanup must be denied at the API");
  console.log("✓ hosted default and explicit grants cannot expose maintenance; guarded user RPCs and the service role retain access");
} finally {
  if (userId) await admin.auth.admin.deleteUser(userId);
}
