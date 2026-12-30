begin;

-- A rebuy someone forgot can be added while the chips are being counted,
-- without going back to the game. Counts already typed stay.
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

  -- The one exception: add_rebuy_during_count_guarded records a forgotten rebuy.
  if tg_table_name = 'buy_ins' and current_status is distinct from 'active'
    and not (tg_op = 'INSERT' and current_status = 'settling'
      and current_setting('mainpot.count_rebuy', true) is not distinct from 'on') then
    raise exception 'The active ledger is already closed';
  end if;
  if tg_table_name = 'cash_outs' and current_status is distinct from 'settling' then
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
revoke all on function mainpot_private.serialize_ledger_phase() from public;

create function mainpot_private.add_rebuy_during_count_guarded(
  input_game_id uuid,
  input_player_id uuid,
  input_operation_key uuid
)
returns public.buy_ins
language plpgsql
security definer
set search_path = ''
as $$
declare
  found_game public.games%rowtype;
  active_host public.players%rowtype;
  target public.players%rowtype;
  saved public.buy_ins%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if input_operation_key is null then raise exception 'A valid operation key is required.'; end if;

  -- Lock the game before its host seat, matching every lifecycle RPC.
  select * into found_game from public.games where id = input_game_id for update;
  if not found then raise exception 'Game not found.'; end if;
  if found_game.host_user_id is distinct from auth.uid() then
    raise exception 'Only the host can add a rebuy during the count.';
  end if;
  select * into active_host
  from public.players
  where game_id = input_game_id and is_host and user_id = auth.uid() and left_at is null
  for update;
  if not found then raise exception 'Only the active host can add a rebuy during the count.'; end if;

  -- A retried tap returns the entry it already made.
  select * into saved from public.buy_ins
  where game_id = input_game_id and operation_key = input_operation_key;
  if found then
    if saved.player_id <> input_player_id then raise exception 'This operation key was already used.'; end if;
    return saved;
  end if;

  if found_game.status = 'ended' then raise exception 'Finalized games are read-only.'; end if;
  if found_game.status <> 'settling' then raise exception 'The chips are not being counted.'; end if;
  select * into target from public.players where id = input_player_id and game_id = input_game_id;
  if not found then raise exception 'Player not found.'; end if;

  perform set_config('mainpot.count_rebuy', 'on', true);
  insert into public.buy_ins (game_id, player_id, amount, type, verified, operation_key)
  values (
    input_game_id, input_player_id, found_game.buy_in_amount,
    case when exists (select 1 from public.buy_ins where game_id = input_game_id and player_id = input_player_id)
      then 'rebuy' else 'buy_in' end,
    true, input_operation_key
  )
  returning * into saved;
  perform set_config('mainpot.count_rebuy', '', true);

  -- An agreed split was for the old difference.
  update public.games set discrepancy_allocation = null where id = input_game_id;

  insert into public.game_events (game_id, event_type, actor_player_id, subject_player_id, amount, metadata)
  values (input_game_id, 'buy_in_added', active_host.id, target.id, saved.amount,
    jsonb_build_object('player_name', target.name, 'buy_in_id', saved.id, 'buy_in_type', saved.type));
  return saved;
end;
$$;
revoke all on function mainpot_private.add_rebuy_during_count_guarded(uuid, uuid, uuid) from public, anon;
grant execute on function mainpot_private.add_rebuy_during_count_guarded(uuid, uuid, uuid) to authenticated;

create function public.add_rebuy_during_count_guarded(
  input_game_id uuid,
  input_player_id uuid,
  input_operation_key uuid
)
returns public.buy_ins
language sql
security invoker
set search_path = ''
as $$
  select mainpot_private.add_rebuy_during_count_guarded(input_game_id, input_player_id, input_operation_key);
$$;
revoke all on function public.add_rebuy_during_count_guarded(uuid, uuid, uuid) from public, anon;
grant execute on function public.add_rebuy_during_count_guarded(uuid, uuid, uuid) to authenticated;

commit;
