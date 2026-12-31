begin;

-- The host can take back a confirmed early leave. Nothing the running app calls changes.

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

create function mainpot_private.undo_early_cash_out(input_early_cash_out_id uuid)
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

  -- An approval holds the host's seat before it takes the game, so wait for it
  -- here, not while holding the game that it needs.
  perform 1 from public.players
  where game_id = undone.game_id and is_host and left_at is null
  for key share;
  select * into found_game from public.games where id = undone.game_id for update;
  select * into undone from public.early_cash_outs where id = input_early_cash_out_id for update;

  if undone.status <> 'locked' then raise exception 'This player has not left early.'; end if;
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
  -- Checks the host again and that there is room, and logs the return. A
  -- refusal there rolls back everything above.
  perform mainpot_private.restore_player_to_table(undone.game_id, undone.player_id);
end;
$$;
revoke all on function mainpot_private.undo_early_cash_out(uuid) from public;
grant execute on function mainpot_private.undo_early_cash_out(uuid) to authenticated;

create function public.undo_early_cash_out(input_early_cash_out_id uuid)
returns void
language sql
security invoker
set search_path = ''
as $$
  select mainpot_private.undo_early_cash_out(input_early_cash_out_id);
$$;
revoke all on function public.undo_early_cash_out(uuid) from public, anon;
grant execute on function public.undo_early_cash_out(uuid) to authenticated;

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
