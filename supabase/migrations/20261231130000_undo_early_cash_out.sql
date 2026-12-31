begin;

-- The host can take back a confirmed early leave.

-- Approval, as before but for one line: it takes the game before any seat, the
-- order Start settlement, buy-ins, removals and the undo below already use.
-- approve_reviewed_early_cash_out calls it and needs no change.
create or replace function public.approve_early_cash_out(
  input_early_cash_out_id uuid
) returns public.early_cash_outs
language plpgsql
security definer
set search_path = ''
as $$
declare
  requested public.early_cash_outs%rowtype;
  departing public.players%rowtype;
  bank public.players%rowtype;
  invested numeric(10,2);
  funding numeric(10,2);
  prior_carry numeric(10,2);
  final_net numeric(10,2);
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;

  select * into requested from public.early_cash_outs
  where id = input_early_cash_out_id for update;
  if not found then raise exception 'Early cash-out request not found'; end if;
  if requested.status <> 'requested' then raise exception 'This early cash-out is no longer pending'; end if;
  if not public.game_has_status(requested.game_id, 'active') then
    raise exception 'Early cash-out is only available while the table is active';
  end if;
  if not public.is_game_host(requested.game_id) then
    raise exception 'Only the host can approve an early cash-out';
  end if;

  perform 1 from public.games where id = requested.game_id for update;

  select * into departing from public.players
  where id = requested.player_id and game_id = requested.game_id
  for update;
  if not found or departing.left_at is not null then
    raise exception 'This player has already left the table';
  end if;
  if departing.is_host then raise exception 'Transfer the host role before cashing out early'; end if;

  select * into bank from public.players
  where game_id = requested.game_id and is_host and left_at is null
  for update;
  if not found then raise exception 'The table needs an active host'; end if;

  if exists (
    select 1 from public.buy_ins
    where game_id = requested.game_id
      and not verified
      and (player_id = departing.id or fronted_by_player_id = departing.id)
  ) then
    raise exception 'Resolve every pending buy-in involving this player first';
  end if;

  if exists (
    select 1 from public.cash_outs
    where game_id = requested.game_id and player_id = departing.id
  ) then
    raise exception 'This player already has a cash-out';
  end if;

  select coalesce(sum(amount), 0) into invested
  from public.buy_ins
  where game_id = requested.game_id and player_id = departing.id and verified;

  select coalesce(sum(
    case
      when fronted_by_player_id = departing.id then amount
      when player_id = departing.id and fronted_by_player_id is not null then -amount
      else 0
    end
  ), 0) into funding
  from public.buy_ins
  where game_id = requested.game_id and verified
    and (player_id = departing.id or fronted_by_player_id = departing.id);

  select coalesce(sum(net_amount), 0) into prior_carry
  from public.early_cash_outs
  where game_id = requested.game_id and bank_player_id = departing.id and status = 'locked';

  final_net := round(requested.cash_out_amount - invested + funding + prior_carry, 2);

  insert into public.cash_outs(game_id, player_id, amount)
  values (requested.game_id, departing.id, requested.cash_out_amount);

  update public.early_cash_outs set
    bank_player_id = bank.id,
    verified_buy_in_amount = invested,
    funding_adjustment = funding + prior_carry,
    net_amount = final_net,
    status = 'locked',
    locked_at = now(),
    cancelled_at = null,
    updated_at = now()
  where id = requested.id returning * into requested;

  update public.players set left_at = requested.locked_at where id = departing.id;

  insert into public.game_events (
    game_id, event_type, actor_player_id, subject_player_id, amount, metadata
  ) values (
    requested.game_id, 'early_cash_out_locked', bank.id, departing.id,
    requested.cash_out_amount,
    jsonb_build_object(
      'player_name', departing.name,
      'bank_player_name', bank.name,
      'net_amount', final_net
    )
  );
  insert into public.game_events (
    game_id, event_type, actor_player_id, subject_player_id, metadata
  ) values (
    requested.game_id, 'player_left', departing.id, departing.id,
    jsonb_build_object('player_name', departing.name, 'cash_out_locked', true)
  );
  return requested;
end;
$$;

-- The one change to an existing trigger function. It refuses every cash-out
-- delete while the game is active, so it needs to let through the one the
-- function below makes, the way mainpot.count_edit lets a count correction
-- through. Otherwise it is the previous version, word for word.
create or replace function mainpot_private.serialize_ledger_phase()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_game_id uuid;
  current_status text;
  target_player_id uuid;
begin
  -- Trusted maintenance/fixture operations already bypass RLS. User RPCs
  -- retain the authenticated JWT role even when they run as security definer.
  if auth.role() is null or auth.role() = 'service_role' then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    target_game_id := old.game_id;
    target_player_id := old.player_id;
  else
    target_game_id := new.game_id;
    target_player_id := new.player_id;
  end if;
  select status into current_status
  from public.games
  where id = target_game_id
  for update;

  -- The exceptions: the host's own functions fixing the ledger during the count.
  if tg_table_name = 'buy_ins' and current_status is distinct from 'active'
    and not (current_status = 'settling'
      and current_setting('mainpot.count_edit', true) is not distinct from 'on') then
    raise exception 'The active ledger is already closed';
  end if;
  if tg_table_name = 'cash_outs' and current_status is distinct from 'settling'
    and not (tg_op = 'DELETE' and current_status is not distinct from 'active'
      and current_setting('mainpot.undo_leave', true) is not distinct from target_player_id::text) then
    -- The host's early-exit RPC writes the cash-out immediately before it
    -- locks the matching request in the same transaction.
    if tg_op = 'DELETE' then raise exception 'Cash-outs are read-only'; end if;
    if current_status is distinct from 'active' or not public.is_game_host(target_game_id)
      or not exists (
        select 1 from public.early_cash_outs as early_exit
        where early_exit.game_id = target_game_id and early_exit.player_id = target_player_id
          and early_exit.status = 'requested' and early_exit.cash_out_amount = new.amount
      ) then
      raise exception 'Cash-outs can only change during settlement';
    end if;
  end if;
  if tg_table_name = 'early_cash_outs' then
    -- Payment completion is stored in settlement_payments; ordinary metadata
    -- updates to an already locked early exit do not pass through this branch.
    if tg_op = 'UPDATE' and new.status is not distinct from old.status then
      return new;
    end if;
    if current_status is distinct from 'active' then
      raise exception 'Early cash-outs can only change while the table is active';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create function mainpot_private.undo_early_cash_out(input_early_cash_out_id uuid, input_expected_updated_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  undone public.early_cash_outs%rowtype;
  found_game public.games%rowtype;
  later_leaver text;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into undone from public.early_cash_outs where id = input_early_cash_out_id;
  if not found or not public.is_game_host(undone.game_id) then
    raise exception 'Only the host can bring this player back.';
  end if;

  select * into found_game from public.games where id = undone.game_id for update;
  -- Read again, and not locked: an exit's status only changes under the game
  -- lock, and an approval locks its row before it asks for the game.
  select * into undone from public.early_cash_outs where id = input_early_cash_out_id;

  -- Already taken back, so a retry after a lost reply is safe.
  if undone.status = 'cancelled' then return; end if;
  if undone.status <> 'locked' then raise exception 'This player has not left early.'; end if;
  -- The row is used again if they leave again.
  if undone.updated_at is distinct from input_expected_updated_at then
    raise exception 'This cash-out changed. Check it and try again.';
  end if;
  if found_game.status <> 'active' or found_game.expires_at <= now() then
    raise exception 'Players can only return while the table is active.';
  end if;
  if exists (
    select 1 from public.settlement_payments
    where game_id = undone.game_id and mode = 'early_exit' and settled
      and from_player_id in (undone.player_id, undone.bank_player_id)
      and to_player_id in (undone.player_id, undone.bank_player_id)
  ) then
    raise exception 'Untick the payment first.';
  end if;
  -- Someone this player settled with who has since left early carried this
  -- result into their own locked one.
  select p.name into later_leaver
  from public.early_cash_outs as e
  join public.players as p on p.id = e.player_id
  where e.game_id = undone.game_id and e.player_id = undone.bank_player_id and e.status = 'locked';
  if found then raise exception 'Bring % back first.', later_leaver; end if;

  delete from public.settlement_payments
  where game_id = undone.game_id and mode = 'early_exit'
    and from_player_id in (undone.player_id, undone.bank_player_id)
    and to_player_id in (undone.player_id, undone.bank_player_id);
  -- First, or the locked-result guard refuses to delete the cash-out.
  update public.early_cash_outs set
    status = 'cancelled', cancelled_at = now(), updated_at = now(), locked_at = null,
    bank_player_id = null, verified_buy_in_amount = null, funding_adjustment = null, net_amount = null
  where id = undone.id;
  perform set_config('mainpot.undo_leave', undone.player_id::text, true);
  delete from public.cash_outs where game_id = undone.game_id and player_id = undone.player_id;
  perform set_config('mainpot.undo_leave', '', true);
  insert into public.game_events (game_id, event_type, actor_player_id, subject_player_id, amount, metadata)
  select undone.game_id, 'early_cash_out_cancelled', host.id, undone.player_id, undone.cash_out_amount,
    jsonb_build_object('player_name', departed.name)
  from public.players as host, public.players as departed
  where host.game_id = undone.game_id and host.is_host and host.left_at is null and departed.id = undone.player_id;
  -- Checks the host again and that there is room, and logs the return. A
  -- refusal there rolls back everything above.
  perform mainpot_private.restore_player_to_table(undone.game_id, undone.player_id);
end;
$$;
revoke all on function mainpot_private.undo_early_cash_out(uuid, timestamptz) from public;
grant execute on function mainpot_private.undo_early_cash_out(uuid, timestamptz) to authenticated;

create function public.undo_early_cash_out(input_early_cash_out_id uuid, input_expected_updated_at timestamptz)
returns void
language sql
security invoker
set search_path = ''
as $$
  select mainpot_private.undo_early_cash_out(input_early_cash_out_id, input_expected_updated_at);
$$;
revoke all on function public.undo_early_cash_out(uuid, timestamptz) from public, anon;
grant execute on function public.undo_early_cash_out(uuid, timestamptz) to authenticated;

-- A tick already on its way reads the exit before the undo commits, and would
-- land on a payment that no longer exists. Game first, as above.
create function mainpot_private.refuse_mark_on_undone_exit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.games where id = new.game_id for share;
  if not exists (
    select 1 from public.early_cash_outs
    where game_id = new.game_id and status = 'locked' and abs(net_amount) = new.amount
      and player_id in (new.from_player_id, new.to_player_id)
      and bank_player_id in (new.from_player_id, new.to_player_id)
  ) then
    raise exception 'This payment was taken back.';
  end if;
  return new;
end;
$$;
revoke all on function mainpot_private.refuse_mark_on_undone_exit() from public, anon, authenticated;
create trigger refuse_mark_on_undone_exit
before insert or update of settled on public.settlement_payments
for each row when (new.settled and new.mode = 'early_exit')
execute function mainpot_private.refuse_mark_on_undone_exit();

commit;
