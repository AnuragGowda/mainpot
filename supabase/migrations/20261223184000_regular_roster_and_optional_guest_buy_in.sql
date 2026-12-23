begin;

alter table mainpot_private.game_creation_requests
  add column regular_names text[] not null default '{}'::text[];

create or replace function mainpot_private.create_game_idempotent(
  input_code text,
  input_game_name text,
  input_host_name text,
  input_buy_in numeric,
  input_session_id text,
  input_host_is_playing boolean,
  input_operation_key uuid,
  input_regular_names text[]
) returns table(code text, game_id uuid, player_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  request mainpot_private.game_creation_requests%rowtype;
  created record;
  host_player_id uuid;
  regular_name text;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if input_operation_key is null then raise exception 'A game creation key is required.'; end if;

  if input_regular_names is null or cardinality(input_regular_names) > 11 then
    raise exception 'Choose up to 11 other players.';
  end if;

  insert into mainpot_private.game_creation_requests(
    operation_key, owner_user_id, session_id, code, game_name, host_name,
    buy_in_amount, host_is_playing, regular_names
  ) values (
    input_operation_key, auth.uid(), input_session_id, upper(btrim(input_code)),
    btrim(input_game_name), btrim(input_host_name), round(input_buy_in, 2),
    input_host_is_playing, input_regular_names
  ) on conflict (operation_key) do nothing;

  -- An operation-key conflict waits for an in-flight creator to commit or
  -- roll back. Locking then makes the replay decision and the initial create
  -- one serial operation.
  select * into request
  from mainpot_private.game_creation_requests
  where operation_key = input_operation_key
  for update;

  if request.owner_user_id <> auth.uid() then
    raise exception 'This game creation request belongs to another account.';
  end if;
  if request.session_id is distinct from input_session_id
    or request.code is distinct from upper(btrim(input_code))
    or request.game_name is distinct from btrim(input_game_name)
    or request.host_name is distinct from btrim(input_host_name)
    or request.buy_in_amount is distinct from input_buy_in
    or request.host_is_playing is distinct from input_host_is_playing
    or request.regular_names is distinct from input_regular_names then
    raise exception 'This game creation key belongs to different game details.';
  end if;

  if request.game_id is not null then
    select player.id into host_player_id
    from public.players as player
    where player.game_id = request.game_id and player.is_host = true and player.user_id = auth.uid()
    limit 1;
    if host_player_id is null then
      raise exception 'The original game could not be recovered.';
    end if;
    return query select game.code::text, game.id, host_player_id
    from public.games as game
    where game.id = request.game_id and game.host_user_id = auth.uid();
    if found then return; end if;
    raise exception 'The original game could not be recovered.';
  end if;

  select * into created
  from public.create_game_guarded(
    input_code,
    input_game_name,
    input_host_name,
    input_buy_in,
    input_session_id,
    input_host_is_playing
  );

  -- The game and its $0 seats commit together. The original request lock
  -- covers these inserts as well as the host's optional opening buy-in.
  foreach regular_name in array input_regular_names loop
    perform mainpot_private.add_host_player(created.game_id, regular_name, 0, gen_random_uuid());
  end loop;

  update mainpot_private.game_creation_requests
  set game_id = created.game_id
  where operation_key = input_operation_key;

  return query select created.code::text, created.game_id, created.player_id;
end;
$$;

revoke all on function mainpot_private.create_game_idempotent(text, text, text, numeric, text, boolean, uuid, text[]) from public;
grant execute on function mainpot_private.create_game_idempotent(text, text, text, numeric, text, boolean, uuid, text[]) to authenticated;

create or replace function public.create_game_idempotent(
  input_code text,
  input_game_name text,
  input_host_name text,
  input_buy_in numeric,
  input_session_id text,
  input_host_is_playing boolean,
  input_operation_key uuid,
  input_regular_names text[]
) returns table(code text, game_id uuid, player_id uuid)
language sql
security invoker
set search_path = ''
as $$
  select * from mainpot_private.create_game_idempotent(
    input_code, input_game_name, input_host_name, input_buy_in,
    input_session_id, input_host_is_playing, input_operation_key, input_regular_names
  );
$$;

revoke all on function public.create_game_idempotent(text, text, text, numeric, text, boolean, uuid, text[]) from public, anon;
grant execute on function public.create_game_idempotent(text, text, text, numeric, text, boolean, uuid, text[]) to authenticated;

-- Retain the existing signature for clients creating a table without a roster.
create or replace function mainpot_private.create_game_idempotent(
  input_code text,
  input_game_name text,
  input_host_name text,
  input_buy_in numeric,
  input_session_id text,
  input_host_is_playing boolean,
  input_operation_key uuid
) returns table(code text, game_id uuid, player_id uuid)
language sql
security invoker
set search_path = ''
as $$
  select * from mainpot_private.create_game_idempotent(
    input_code, input_game_name, input_host_name, input_buy_in,
    input_session_id, input_host_is_playing, input_operation_key, '{}'::text[]
  );
$$;

create or replace function mainpot_private.join_game_guarded(
  input_code text,
  input_player_name text,
  input_session_id text,
  input_request_opening_buy_in boolean
) returns table(game_id uuid, player_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  config public.app_config%rowtype;
  found_game public.games%rowtype;
  found_player public.players%rowtype;
  opening_buy_in_id uuid;
  active_players integer;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  perform public.consume_rate_limit('join_game', 3600, 30);
  select * into config from public.app_config where id = true;

  if input_request_opening_buy_in is null then raise exception 'Choose whether to request an opening buy-in.'; end if;
  if input_player_name is null or char_length(btrim(input_player_name)) not between 1 and 32
    or input_player_name ~ '[[:cntrl:]]' or input_player_name ~ U&'[\2028\2029]' then
    raise exception 'Enter a player name of 1 to 32 characters without line breaks.';
  end if;
  if input_session_id is null or char_length(input_session_id) not between 8 and 128 then
    raise exception 'Invalid browser session';
  end if;

  select * into found_game
  from public.games
  where code = upper(btrim(input_code))
    and (expires_at is null or expires_at > now())
  limit 1
  for update;
  if not found then raise exception 'Game not found.'; end if;
  if found_game.status <> 'active' then raise exception 'This game is no longer accepting players.'; end if;

  insert into public.game_access(game_id, user_id)
  values (found_game.id, auth.uid())
  on conflict on constraint game_access_pkey do update set granted_at = now();

  select * into found_player
  from public.players as player
  where player.game_id = found_game.id
    and player.user_id = auth.uid()
  order by player.joined_at
  limit 1;
  if found then
    return query select found_game.id, found_player.id;
    return;
  end if;

  select count(*) into active_players
  from public.players as player
  where player.game_id = found_game.id and player.left_at is null;
  if active_players >= config.max_players_per_game then
    raise exception 'This game already has the maximum number of players.';
  end if;

  insert into public.players(game_id, session_id, name, is_host, user_id)
  values (found_game.id, input_session_id, btrim(input_player_name), false, auth.uid())
  returning * into found_player;

  insert into public.game_events(game_id, event_type, actor_player_id, subject_player_id, metadata)
  values (found_game.id, 'player_joined', found_player.id, found_player.id,
    jsonb_build_object('player_name', found_player.name));

  if input_request_opening_buy_in then
    insert into public.buy_ins(game_id, player_id, amount, type, verified)
    values (found_game.id, found_player.id, round(found_game.buy_in_amount, 2), 'buy_in', false)
    returning id into opening_buy_in_id;

    insert into public.game_events(game_id, event_type, actor_player_id, subject_player_id, amount, metadata)
    values (found_game.id, 'buy_in_added', found_player.id, found_player.id,
      round(found_game.buy_in_amount, 2), jsonb_build_object(
        'player_name', found_player.name,
        'buy_in_id', opening_buy_in_id,
        'buy_in_type', 'buy_in'
      ));
  end if;

  return query select found_game.id, found_player.id;
end;
$$;

revoke all on function mainpot_private.join_game_guarded(text, text, text, boolean) from public, anon;
grant execute on function mainpot_private.join_game_guarded(text, text, text, boolean) to authenticated;

create or replace function public.join_game_guarded(
  input_code text,
  input_player_name text,
  input_session_id text,
  input_request_opening_buy_in boolean
) returns table(game_id uuid, player_id uuid)
language sql
security invoker
set search_path = ''
as $$
  select * from mainpot_private.join_game_guarded(input_code, input_player_name, input_session_id, input_request_opening_buy_in);
$$;

revoke all on function public.join_game_guarded(text, text, text, boolean) from public, anon;
grant execute on function public.join_game_guarded(text, text, text, boolean) to authenticated;


-- The three-argument route preserves the existing opening request.
create or replace function mainpot_private.join_game_guarded(
  input_code text,
  input_player_name text,
  input_session_id text
) returns table(game_id uuid, player_id uuid)
language sql
security invoker
set search_path = ''
as $$
  select * from mainpot_private.join_game_guarded(input_code, input_player_name, input_session_id, true);
$$;

commit;
