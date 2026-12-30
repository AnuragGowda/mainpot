begin;

-- The host can correct, remove and put back entries while the chips are counted,
-- and can undo an approval while the game is running. The functions are the
-- earlier ones with those paths added.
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
    and not (tg_op = 'INSERT' and current_status = 'settling'
      and current_setting('mainpot.count_rebuy', true) is not distinct from 'on')
    and not (current_status = 'settling'
      and current_setting('mainpot.count_edit', true) is not distinct from 'on') then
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

create or replace function mainpot_private.apply_host_buy_in_action(input_buy_in_id uuid,input_action text)
returns void language plpgsql security definer set search_path='' as $$
declare saved public.buy_ins%rowtype; found_game public.games%rowtype; actor_id uuid; borrower_name text; lender_name text; event_name text;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 if input_action is null or input_action not in ('remove','verify','unapprove','repay_advance') then raise exception 'Invalid buy-in action'; end if;
 select * into saved from public.buy_ins b where b.id=input_buy_in_id; if not found then return; end if;
 select * into found_game from public.games g where g.id=saved.game_id for update;
 if not found or found_game.host_user_id is distinct from auth.uid() then raise exception 'Only the current host can change entries'; end if;
 if found_game.status <> 'active' and not (found_game.status = 'settling' and input_action = 'remove') then
   raise exception 'The active ledger is already closed.';
 end if;
 select * into saved from public.buy_ins b where b.id=input_buy_in_id for update; if not found then return; end if;
 if input_action='verify' and saved.verified then return; end if;
 if input_action='repay_advance' and saved.fronted_by_player_id is null then return; end if;
 select p.id into actor_id from public.players p where p.game_id=saved.game_id and p.user_id=auth.uid() and p.is_host and p.left_at is null order by p.joined_at limit 1;
 if actor_id is null then raise exception 'Only the active host can change entries'; end if;
 select p.name into borrower_name from public.players p where p.id=saved.player_id; select p.name into lender_name from public.players p where p.id=saved.fronted_by_player_id;
 -- Undoing an approval turns the entry back into a waiting request.
 if input_action='unapprove' then
   if not saved.verified then return; end if;
   delete from public.game_events e where e.game_id=saved.game_id and e.event_type='buy_in_verified' and e.metadata->>'buy_in_id'=saved.id::text;
   if not found then raise exception 'Only an approved request can be put back.'; end if;
   update public.buy_ins b set verified=false where b.id=input_buy_in_id;
   return;
 end if;
 if found_game.status = 'settling' then
   if exists (select 1 from public.cash_outs c where c.game_id=saved.game_id and c.player_id=saved.player_id)
     and not exists (select 1 from public.buy_ins b where b.game_id=saved.game_id and b.player_id=saved.player_id and b.id<>saved.id) then
     raise exception '% has chips counted. Change the amount instead.', borrower_name;
   end if;
   perform set_config('mainpot.count_edit', 'on', true);
 end if;
 if input_action='remove' then delete from public.buy_ins b where b.id=input_buy_in_id; event_name:='buy_in_removed';
 elsif input_action='verify' then update public.buy_ins b set verified=true where b.id=input_buy_in_id; event_name:='buy_in_verified';
 else update public.buy_ins b set fronted_by_player_id=null where b.id=input_buy_in_id; event_name:='buy_in_advance_repaid'; end if;
 insert into public.game_events(game_id,event_type,actor_player_id,subject_player_id,amount,metadata) values(saved.game_id,event_name,actor_id,saved.player_id,saved.amount,jsonb_build_object('player_name',borrower_name,'buy_in_id',saved.id,'buy_in_type',saved.type,'fronted_by_name',lender_name));
 if found_game.status = 'settling' then
   perform set_config('mainpot.count_edit', '', true);
   -- An agreed split was for the old difference.
   update public.games set discrepancy_allocation=null where id=saved.game_id;
 end if;
end $$;

create or replace function mainpot_private.correct_buy_in_as_host(
  input_buy_in_id uuid,
  input_amount numeric,
  input_operation_key uuid
) returns public.buy_ins
language plpgsql
security definer
set search_path = ''
as $$
declare
  previous public.buy_ins%rowtype;
  corrected public.buy_ins%rowtype;
  correction mainpot_private.buy_in_corrections%rowtype;
  subject public.players%rowtype;
  host_player_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if input_operation_key is null then raise exception 'A correction key is required.'; end if;
  if input_amount is null or input_amount < 0.01 or input_amount > 99999999.99
    or input_amount::text in ('NaN', 'Infinity', '-Infinity')
    or round(input_amount, 2) <> input_amount then
    raise exception 'Enter an amount between $0.01 and $99,999,999.99 with no more than two decimals.';
  end if;

  -- Discover the game without locking the entry, then acquire the shared
  -- ledger lock order: game first, buy-in second. Keep ended games lockable so
  -- a successful correction can still be replayed after finalization.
  select * into previous from public.buy_ins where id = input_buy_in_id;
  if not found then raise exception 'Buy-in not found.'; end if;
  if not public.is_game_host(previous.game_id) then raise exception 'Only the host can correct a buy-in.'; end if;
  perform 1 from public.games where id = previous.game_id for update;
  select * into previous from public.buy_ins where id = input_buy_in_id for update;
  if not found then raise exception 'Buy-in not found.'; end if;
  if not public.is_game_host(previous.game_id) then raise exception 'Only the host can correct a buy-in.'; end if;

  -- A retry is still an authorization check. Do not disclose or replay a
  -- correction merely because another caller knows its UUID.
  select * into correction
  from mainpot_private.buy_in_corrections
  where operation_key = input_operation_key;
  if found then
    if correction.buy_in_id <> input_buy_in_id or correction.amount <> round(input_amount, 2) then
      raise exception 'This correction key belongs to a different buy-in.';
    end if;
    return previous;
  end if;

  if not (public.game_has_status(previous.game_id, 'active') or public.game_has_status(previous.game_id, 'settling')) then
    raise exception 'The active ledger is already closed.';
  end if;

  perform set_config('mainpot.host_buy_in_correction', 'true', true);
  if public.game_has_status(previous.game_id, 'settling') then
    perform set_config('mainpot.count_edit', 'on', true);
  end if;
  update public.buy_ins
  set amount = round(input_amount, 2), verified = true
  where id = previous.id
  returning * into corrected;
  perform set_config('mainpot.count_edit', '', true);
  -- An agreed split was for the old difference.
  update public.games set discrepancy_allocation = null where id = corrected.game_id and status = 'settling';

  insert into mainpot_private.buy_in_corrections(operation_key, buy_in_id, amount)
  values (input_operation_key, corrected.id, corrected.amount);

  select * into subject from public.players where id = corrected.player_id;
  select id into host_player_id from public.players
  where game_id = corrected.game_id and is_host = true and left_at is null
  limit 1;
  insert into public.game_events(game_id, event_type, actor_player_id, subject_player_id, amount, metadata)
  values (
    corrected.game_id, 'buy_in_updated', host_player_id, corrected.player_id, corrected.amount,
    jsonb_build_object(
      'player_name', subject.name,
      'buy_in_id', corrected.id,
      'buy_in_type', corrected.type,
      'previous_amount', previous.amount,
      'verified_by_correction', true
    )
  );
  return corrected;
end;
$$;

create or replace function mainpot_private.create_buy_in_idempotent(
  input_game_id uuid, input_player_id uuid, input_amount numeric,
  input_type text, input_fronted_by_player_id uuid, input_operation_key uuid
) returns table (
  id uuid, game_id uuid, player_id uuid, amount numeric, type text,
  fronted_by_player_id uuid, verified boolean, created_at timestamptz, created boolean
) language plpgsql security definer set search_path='' as $$
declare saved public.buy_ins%rowtype; found_game public.games%rowtype; target public.players%rowtype;
  was_created boolean; actor_id uuid; borrower_name text; lender_name text;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if input_operation_key is null then raise exception 'An operation key is required.'; end if;
  if input_type is null or input_type not in ('buy_in','rebuy') then raise exception 'Invalid buy-in type'; end if;
  select * into found_game from public.games g where g.id=input_game_id for update;
  if not found then raise exception 'Game not found.'; end if;
  select * into target from public.players p where p.id=input_player_id and p.game_id=input_game_id for update;
  if not found then raise exception 'Player not found.'; end if;
  if target.user_id is distinct from auth.uid() and found_game.host_user_id is distinct from auth.uid() then
    raise exception 'Only the player or current host can add this buy-in.';
  end if;
  -- An authorized exact receipt is safe to replay after the game advances or
  -- the player departs. Temporal checks below apply only to a new ledger row.
  select * into saved from public.buy_ins b
    where b.operation_key=input_operation_key and b.game_id=input_game_id and b.player_id=input_player_id
      and b.amount=input_amount and b.type=input_type
      and b.fronted_by_player_id is not distinct from input_fronted_by_player_id;
  if found then
    return query select saved.id,saved.game_id,saved.player_id,saved.amount,saved.type,saved.fronted_by_player_id,saved.verified,saved.created_at,false;
    return;
  end if;
  if exists (select 1 from public.buy_ins b where b.operation_key=input_operation_key) then
    raise exception 'The operation key belongs to a different buy-in.';
  end if;
  -- While the chips are counted only the host adds, to put a removed entry back.
  if found_game.status <> 'active' and not (found_game.status = 'settling' and found_game.host_user_id = auth.uid()) then
    raise exception 'The active ledger is already closed.';
  end if;
  if found_game.status = 'settling' then perform set_config('mainpot.count_edit', 'on', true); end if;
  if target.left_at is not null then raise exception 'This player has left the table.'; end if;
  if input_fronted_by_player_id is not null and not exists (select 1 from public.players p where p.id=input_fronted_by_player_id and p.game_id=input_game_id) then
    raise exception 'The fronting player must be at this table.';
  end if;
  insert into public.buy_ins(game_id,player_id,amount,type,fronted_by_player_id,verified,operation_key)
  values(input_game_id,input_player_id,input_amount,input_type,input_fronted_by_player_id,found_game.host_user_id=auth.uid(),input_operation_key)
  on conflict(operation_key) do nothing returning * into saved;
  was_created:=found;
  perform set_config('mainpot.count_edit', '', true);
  if was_created then
    update public.games g set discrepancy_allocation=null where g.id=input_game_id and g.status='settling';
  end if;
  if not was_created then
    select * into saved from public.buy_ins b where b.operation_key=input_operation_key and b.game_id=input_game_id and b.player_id=input_player_id and b.amount=input_amount and b.type=input_type and b.fronted_by_player_id is not distinct from input_fronted_by_player_id;
    if not found then raise exception 'The operation key belongs to a different buy-in.'; end if;
  else
    select p.id into actor_id from public.players p where p.game_id=input_game_id and p.user_id=auth.uid() and p.left_at is null order by p.is_host desc,p.joined_at limit 1;
    if actor_id is null then raise exception 'An active player identity is required.'; end if;
    select p.name into borrower_name from public.players p where p.id=input_player_id;
    select p.name into lender_name from public.players p where p.id=input_fronted_by_player_id;
    insert into public.game_events(game_id,event_type,actor_player_id,subject_player_id,amount,metadata)
    values(input_game_id,'buy_in_added',actor_id,input_player_id,saved.amount,jsonb_build_object('player_name',borrower_name,'buy_in_id',saved.id,'buy_in_type',saved.type,'fronted_by_name',lender_name));
  end if;
  return query select saved.id,saved.game_id,saved.player_id,saved.amount,saved.type,saved.fronted_by_player_id,saved.verified,saved.created_at,was_created;
end $$;

commit;
