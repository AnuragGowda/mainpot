begin;

-- Let the host take back a locked result to fix a count, while nothing is paid.

-- The lock guard stands aside only for the reopening update below.
drop trigger validate_locked_settlement_plan on public.games;
create trigger validate_locked_settlement_plan
before update of status, settlement_mode, settlement_bank_player_id, discrepancy_allocation on public.games
for each row when (
  current_setting('mainpot.reopen_count', true) is distinct from 'on'
  or old.status is distinct from 'ended' or new.status is distinct from 'settling'
)
execute function public.validate_locked_settlement_plan();

-- A mark sent while the host reopens must not land on the plan that was taken back.
create function mainpot_private.refuse_mark_on_open_game()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare current_status text;
begin
  select status into current_status from public.games where id = new.game_id for share;
  if current_status is distinct from 'ended' then
    raise exception 'The count is being fixed. Wait for the new payments.';
  end if;
  return new;
end;
$$;
revoke all on function mainpot_private.refuse_mark_on_open_game() from public, anon, authenticated;
create trigger refuse_mark_on_open_game
before insert or update of settled on public.settlement_payments
-- Early cash-outs are paid while the game runs, so only the final plan's rows are held back.
for each row when (new.settled and new.mode <> 'early_exit')
execute function mainpot_private.refuse_mark_on_open_game();

create function mainpot_private.reopen_count_guarded(input_game_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  found_game public.games%rowtype;
  locked_at timestamptz;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;

  select * into found_game from public.games where id = input_game_id for update;
  if not found then raise exception 'Game not found.'; end if;
  if found_game.host_user_id is distinct from auth.uid() or not exists (
    select 1 from public.players
    where game_id = input_game_id and is_host and user_id = auth.uid() and left_at is null
  ) then
    raise exception 'Only the host can fix a count.';
  end if;
  -- A repeated tap or a second host device has nothing left to do.
  if found_game.status = 'settling' then return; end if;
  if found_game.status <> 'ended' then raise exception 'The count is not locked.'; end if;

  select coalesce(max(created_at), found_game.ended_at) into locked_at
  from public.game_events where game_id = input_game_id and event_type = 'game_finalized';
  if locked_at < now() - interval '48 hours' then raise exception 'This game has closed.'; end if;
  if exists (select 1 from public.settlement_payments where game_id = input_game_id and mode <> 'early_exit' and settled) then
    raise exception 'Unmark the paid payments first.';
  end if;

  -- Everything that locking wrote. Locking again writes it anew.
  delete from public.settlement_payments where game_id = input_game_id and mode <> 'early_exit';
  delete from public.game_participants where game_id = input_game_id;
  delete from public.push_dispatches where game_id = input_game_id and event_type = 'game_finalized';
  delete from public.game_events where game_id = input_game_id and event_type = 'game_finalized';

  perform set_config('mainpot.reopen_count', 'on', true);
  update public.games
  -- A guest room's expiry is set again, as when counting started.
  set status = 'settling',
      expires_at = case when host_is_anonymous then null else expires_at end
  where id = input_game_id;
  perform set_config('mainpot.reopen_count', 'off', true);
end;
$$;
revoke all on function mainpot_private.reopen_count_guarded(uuid) from public, anon;
grant execute on function mainpot_private.reopen_count_guarded(uuid) to authenticated;

create function public.reopen_count_guarded(input_game_id uuid)
returns void
language sql
security invoker
set search_path = ''
as $$
  select mainpot_private.reopen_count_guarded(input_game_id);
$$;
revoke all on function public.reopen_count_guarded(uuid) from public, anon;
grant execute on function public.reopen_count_guarded(uuid) to authenticated;

commit;
