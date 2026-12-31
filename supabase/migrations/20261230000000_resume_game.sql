begin;

-- Let the host go from counting chips back to the game, to fix the buy-ins.
alter table public.game_events drop constraint game_events_event_type_check;
alter table public.game_events add constraint game_events_event_type_check check (event_type in (
  'game_created', 'player_joined', 'buy_in_added', 'buy_in_updated',
  'buy_in_advance_repaid', 'buy_in_removed', 'buy_in_verified',
  'player_left', 'player_removed', 'host_transferred', 'cash_out_updated',
  'game_settling', 'game_resumed', 'game_finalized', 'host_returned_to_create',
  'discrepancy_allocated', 'early_cash_out_requested',
  'early_cash_out_cancelled', 'early_cash_out_locked'
));

-- Typed chip counts wait here while the game is active again, so cash_outs
-- keeps meaning "left the table" for early exits and player removal.
create table mainpot_private.held_cash_outs (like public.cash_outs including all);
alter table mainpot_private.held_cash_outs
  add foreign key (player_id, game_id) references public.players(id, game_id) on delete cascade;
alter table mainpot_private.held_cash_outs enable row level security;
revoke all on table mainpot_private.held_cash_outs from public, anon, authenticated;

-- A save receipt must outlive its row being set aside and restored.
alter table mainpot_private.cash_out_operations
  drop constraint cash_out_operations_cash_out_id_fkey;

create function mainpot_private.resume_game_guarded(input_game_id uuid)
returns public.games
language plpgsql
security definer
set search_path = ''
as $$
declare
  found_game public.games%rowtype;
  active_host public.players%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;

  -- Lock the game before its host seat, matching every lifecycle RPC.
  select * into found_game from public.games where id = input_game_id for update;
  if not found then raise exception 'Game not found.'; end if;
  if found_game.host_user_id is distinct from auth.uid() then
    raise exception 'Only the host can go back to the game.';
  end if;
  -- A repeated tap or a second host device has nothing left to do.
  if found_game.status = 'active' then return found_game; end if;
  if found_game.status <> 'settling' then raise exception 'Finalized games are read-only.'; end if;

  select * into active_host
  from public.players
  where game_id = input_game_id and is_host and user_id = auth.uid() and left_at is null
  for update;
  if not found then raise exception 'Only the active host can go back to the game.'; end if;

  -- Runs while still settling, the only phase that allows removing cash-outs.
  with taken as (
    delete from public.cash_outs as cash_out
    where cash_out.game_id = input_game_id and not exists (
      select 1 from public.early_cash_outs as early_exit
      where early_exit.game_id = cash_out.game_id
        and early_exit.player_id = cash_out.player_id
        and early_exit.status = 'locked'
    )
    returning cash_out.*
  )
  insert into mainpot_private.held_cash_outs
  select * from taken
  -- A non-playing host's zero is automatic and is recreated by the next End game.
  where not (taken.player_id = active_host.id and taken.amount = 0 and not exists (
    select 1 from public.buy_ins where game_id = input_game_id and player_id = active_host.id
  ));

  -- Ending again should notify again, and an unsent "game ended" push is stale.
  delete from public.push_dispatches
  where game_id = input_game_id and event_type = 'game_settling';

  update public.games
  set status = 'active',
      ended_at = null,
      discrepancy_allocation = null,
      -- A guest's older game, handed over after it was made, is still kept after resuming.
      expires_at = case when host_is_anonymous then (
        select greatest(found_game.created_at + make_interval(days => guest_max_age_days),
          now() + make_interval(hours => guest_retention_hours))
        from public.app_config where id = true
      ) else expires_at end
  where id = input_game_id
  returning * into found_game;

  insert into public.game_events (game_id, event_type, actor_player_id)
  values (input_game_id, 'game_resumed', active_host.id);
  return found_game;
end;
$$;
revoke all on function mainpot_private.resume_game_guarded(uuid) from public, anon;
grant execute on function mainpot_private.resume_game_guarded(uuid) to authenticated;

create function public.resume_game_guarded(input_game_id uuid)
returns public.games
language sql
security invoker
set search_path = ''
as $$
  select mainpot_private.resume_game_guarded(input_game_id);
$$;
revoke all on function public.resume_game_guarded(uuid) from public, anon;
grant execute on function public.resume_game_guarded(uuid) to authenticated;

create function mainpot_private.restore_held_cash_outs()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  with held as (
    delete from mainpot_private.held_cash_outs where game_id = new.id returning *
  )
  insert into public.cash_outs select * from held
  on conflict (game_id, player_id) do nothing;
  return new;
end;
$$;
revoke all on function mainpot_private.restore_held_cash_outs() from public, anon, authenticated;

-- Triggers fire by name: this must precede set_zero_cash_out_for_nonplaying_host.
create trigger restore_held_cash_outs
after update of status on public.games
for each row when (old.status = 'active' and new.status = 'settling')
execute function mainpot_private.restore_held_cash_outs();

commit;
