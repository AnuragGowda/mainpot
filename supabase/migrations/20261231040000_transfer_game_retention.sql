-- How long a game is kept, and whether it reaches history, follows who hosts it
-- now. Same function as before apart from host_is_anonymous and expires_at.
create or replace function mainpot_private.transfer_game_host(
  target_game_id uuid,
  target_player_id uuid
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  previous_host_id uuid;
  next_host public.players%rowtype;
  next_is_guest boolean;
begin
  if not public.game_has_status(target_game_id, 'active') then
    raise exception 'Host controls can only be transferred during an active game';
  end if;
  if not public.is_game_host(target_game_id) then
    raise exception 'Only the host can transfer the table';
  end if;

  select id into previous_host_id
  from public.players
  where game_id = target_game_id and is_host = true;

  if previous_host_id = target_player_id then
    raise exception 'Choose another active player as the new host';
  end if;

  select * into next_host
  from public.players
  where id = target_player_id and game_id = target_game_id and left_at is null;
  if not found then
    raise exception 'That player is no longer at the table';
  end if;

  if next_host.session_id is null then
    raise exception 'Choose a player who has joined on their own device.';
  end if;

  next_is_guest := coalesce((select is_anonymous from auth.users where id = next_host.user_id), true);

  perform set_config('mainpot.host_transfer', 'true', true);
  update public.players
  set is_host = (id = target_player_id)
  where game_id = target_game_id;

  update public.games
  set host_user_id = next_host.user_id,
      host_session_id = next_host.session_id,
      host_name = next_host.name,
      host_is_anonymous = next_is_guest,
      expires_at = case when next_is_guest then created_at + make_interval(days => (
        select guest_max_age_days from public.app_config where id = true
      )) end
  where id = target_game_id;

  insert into public.game_events (
    game_id, event_type, actor_player_id, subject_player_id, metadata
  ) values (
    target_game_id, 'host_transferred', previous_host_id, target_player_id,
    jsonb_build_object('player_name', next_host.name)
  );
end;
$$;
