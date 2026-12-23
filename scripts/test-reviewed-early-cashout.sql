-- Run against a disposable database with all migrations applied.
begin;
do $$
declare
  host_user uuid := gen_random_uuid();
  guest_user uuid := gen_random_uuid();
  legacy_guest_user uuid := gen_random_uuid();
  host_session text := gen_random_uuid()::text;
  guest_session text := gen_random_uuid()::text;
  legacy_guest_session text := gen_random_uuid()::text;
  created record;
  guest_seat record;
  legacy_seat record;
  original public.early_cash_outs;
  revised public.early_cash_outs;
  locked public.early_cash_outs;
  buy_in_id uuid;
begin
  if has_function_privilege('anon', 'public.approve_reviewed_early_cash_out(uuid,timestamptz,numeric,uuid,numeric,numeric)', 'EXECUTE') then
    raise exception 'Anon gained execute permission for the approval RPC';
  end if;
  insert into auth.users (id, is_anonymous) values (host_user, true), (guest_user, true), (legacy_guest_user, true);

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', host_user::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', host_user, 'role', 'authenticated', 'is_anonymous', true)::text, true);
  select * into created from public.create_game_idempotent('RVYEW7', 'Review test', 'Casey', 20, host_session, true, gen_random_uuid());

  perform set_config('request.jwt.claim.sub', guest_user::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', guest_user, 'role', 'authenticated', 'is_anonymous', true)::text, true);
  select * into guest_seat from public.join_game_guarded(created.code, 'Jordan', guest_session);
  original := public.request_early_cash_out(created.game_id, guest_seat.player_id, 30, guest_session);
  revised := public.request_early_cash_out(created.game_id, guest_seat.player_id, 35, guest_session);
  if original.id is distinct from revised.id then raise exception 'Correction created an extra request'; end if;

  begin
    perform public.approve_reviewed_early_cash_out(revised.id, revised.updated_at, 35, created.player_id, 20, 15);
    raise exception 'Guest approved their own request';
  exception when raise_exception then
    if sqlerrm not like 'Only the host can approve%' then raise; end if;
  end;

  perform set_config('request.jwt.claim.sub', host_user::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', host_user, 'role', 'authenticated', 'is_anonymous', true)::text, true);
  select id into buy_in_id from public.buy_ins where player_id = guest_seat.player_id;
  perform public.apply_host_buy_in_action(buy_in_id, 'verify');

  -- The order is intentional: review, correction commits first, approval
  -- reaches the database carrying the original review. Since now() is fixed
  -- in this fixture transaction, the expected stack itself must also match.
  begin
    perform public.approve_reviewed_early_cash_out(original.id, original.updated_at, 30, created.player_id, 20, 10);
    raise exception 'The stale request was approved';
  exception when raise_exception then
    if sqlerrm not like 'This request changed%' then raise; end if;
  end;
  begin
    perform public.approve_reviewed_early_cash_out(revised.id, revised.updated_at - interval '1 second', 35, created.player_id, 20, 15);
    raise exception 'The stale request timestamp was ignored';
  exception when raise_exception then
    if sqlerrm not like 'This request changed%' then raise; end if;
  end;
  begin
    perform public.approve_reviewed_early_cash_out(revised.id, revised.updated_at, 35, created.player_id, 20, 10);
    raise exception 'The different payment was approved';
  exception when raise_exception then
    if sqlerrm not like 'The payment changed%' then raise; end if;
  end;
  if exists (select 1 from public.cash_outs where player_id = guest_seat.player_id)
    or exists (select 1 from public.players where id = guest_seat.player_id and left_at is not null)
    or exists (select 1 from public.game_events where subject_player_id = guest_seat.player_id and event_type = 'early_cash_out_locked')
    or not exists (select 1 from public.early_cash_outs where id = revised.id and status = 'requested') then
    raise exception 'Rejected approval changed the ledger or player state';
  end if;

  locked := public.approve_reviewed_early_cash_out(revised.id, revised.updated_at, 35, created.player_id, 20, 15);
  if locked.status <> 'locked' or locked.net_amount <> 15 or locked.bank_player_id <> created.player_id then
    raise exception 'The current review did not lock the expected $15 payment';
  end if;
  begin
    perform public.approve_reviewed_early_cash_out(revised.id, revised.updated_at, 35, created.player_id, 20, 15);
    raise exception 'Duplicate approval unexpectedly succeeded';
  exception when raise_exception then
    if sqlerrm not like 'This early cash-out is no longer pending%' then raise; end if;
  end;
  if (select count(*) from public.cash_outs where player_id = guest_seat.player_id and amount = 35) <> 1
    or (select count(*) from public.game_events where subject_player_id = guest_seat.player_id and event_type = 'early_cash_out_locked') <> 1 then
    raise exception 'Successful approval did not write exactly one cash-out and audit event';
  end if;
  perform public.set_early_cash_out_payment_status(locked.id, true, host_session);
  perform public.set_early_cash_out_payment_status(locked.id, true, host_session);
  if (select count(*) from public.settlement_payments
      where game_id = created.game_id and mode = 'early_exit' and settled
        and from_player_id = created.player_id and to_player_id = guest_seat.player_id and amount = 15) <> 1 then
    raise exception 'A repeated payment acknowledgement did not preserve one $15 host-to-guest payment';
  end if;

  perform set_config('request.jwt.claim.sub', guest_user::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', guest_user, 'role', 'authenticated', 'is_anonymous', true)::text, true);
  begin
    perform public.request_early_cash_out(created.game_id, guest_seat.player_id, 40, guest_session);
    raise exception 'A locked cash-out reopened';
  exception when raise_exception then
    if sqlerrm not like 'This player has already left%' and sqlerrm not like 'This early cash-out is already locked%' then raise; end if;
  end;

  perform set_config('request.jwt.claim.sub', legacy_guest_user::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', legacy_guest_user, 'role', 'authenticated', 'is_anonymous', true)::text, true);
  select * into legacy_seat from public.join_game_guarded(created.code, 'Sam', legacy_guest_session, false);
  revised := public.request_early_cash_out(created.game_id, legacy_seat.player_id, 0, legacy_guest_session);
  perform set_config('request.jwt.claim.sub', host_user::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', host_user, 'role', 'authenticated', 'is_anonymous', true)::text, true);
  locked := public.approve_early_cash_out(revised.id);
  if locked.status <> 'locked' or locked.net_amount <> 0 then raise exception 'Legacy approval changed'; end if;
end;
$$;
rollback;
