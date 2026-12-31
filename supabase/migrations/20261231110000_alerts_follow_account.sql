-- Game alerts stayed registered to the guest after their seats moved to an account.
-- The same function as 20260926054911, plus the alert registration. Safe to run again.
begin;

create or replace function public.claim_anonymous_account_transfer(input_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  transfer public.account_transfer_tokens%rowtype;
  target_user_id uuid := auth.uid();
  transferred_players integer := 0;
  transferred_hosted_games integer := 0;
  finalized_results integer := 0;
  claim_payload jsonb;
begin
  if target_user_id is null
    or coalesce((auth.jwt()->>'is_anonymous')::boolean, true) then
    raise exception 'Sign in to a permanent account before claiming guest games';
  end if;
  if input_token !~ '^[0-9a-f]{64}$' then
    raise exception 'The guest transfer token is invalid';
  end if;

  select * into transfer
  from public.account_transfer_tokens
  where token_hash = extensions.digest(input_token, 'sha256')
  for update;
  if not found then
    raise exception 'The guest transfer token is invalid or expired';
  end if;
  if transfer.claimed_by_user_id is not null then
    if transfer.claimed_by_user_id = target_user_id then
      return transfer.claim_result;
    end if;
    raise exception 'The guest transfer token has already been claimed';
  end if;
  if transfer.expires_at <= now() then
    raise exception 'The guest transfer token is invalid or expired';
  end if;
  if transfer.destination_email is not null
    and transfer.destination_email <> lower(coalesce(auth.jwt()->>'email', '')) then
    raise exception 'This guest transfer belongs to a different account email';
  end if;
  if not exists (
    select 1 from auth.users
    where id = transfer.source_user_id and is_anonymous = true
  ) then
    raise exception 'The guest transfer can no longer be claimed';
  end if;

  -- A target account must never gain a second seat or overwrite a different
  -- finalized result in a game it already belongs to.
  if exists (
    select 1
    from public.players as source_player
    join public.players as target_player
      on target_player.game_id = source_player.game_id
     and target_player.user_id = target_user_id
    where source_player.user_id = transfer.source_user_id
  ) or exists (
    select 1
    from public.players as source_player
    join public.game_participants as target_result
      on target_result.game_id = source_player.game_id
     and target_result.user_id = target_user_id
    where source_player.user_id = transfer.source_user_id
  ) then
    raise exception 'This account already has a seat or saved result in one of the guest games';
  end if;
  if exists (
    select 1
    from public.players
    where user_id = transfer.source_user_id
    group by game_id
    having count(*) > 1
  ) then
    raise exception 'Guest player records are ambiguous and cannot be transferred automatically';
  end if;

  -- Finalized anonymous players were deliberately excluded from the original
  -- end-game trigger. Insert their one canonical participation result before
  -- changing ownership, using the same raw ledger accounting as that trigger.
  insert into public.game_participants(game_id, user_id, player_id, net_result)
  select
    player.game_id,
    target_user_id,
    player.id,
    coalesce((select sum(amount) from public.cash_outs where player_id = player.id), 0)
      - coalesce((select sum(amount) from public.buy_ins where player_id = player.id), 0)
  from public.players as player
  join public.games as game on game.id = player.game_id
  where player.user_id = transfer.source_user_id
    and game.status = 'ended'
  on conflict (game_id, user_id) do update set
    player_id = excluded.player_id,
    net_result = excluded.net_result;
  get diagnostics finalized_results = row_count;

  update public.players
  set user_id = target_user_id
  where user_id = transfer.source_user_id;
  get diagnostics transferred_players = row_count;

  -- Permanent hosts retain their games indefinitely. Clearing the guest
  -- expiry also prevents an already-ended recovered game being purged.
  update public.games
  set host_user_id = target_user_id,
      host_is_anonymous = false,
      expires_at = null
  where host_user_id = transfer.source_user_id;
  get diagnostics transferred_hosted_games = row_count;

  -- The browser keeps the same alert address after signing in.
  update public.push_subscriptions
  set user_id = target_user_id,
      updated_at = now()
  where user_id = transfer.source_user_id;

  claim_payload := jsonb_build_object(
    'players', transferred_players,
    'hosted_games', transferred_hosted_games,
    'finalized_results', finalized_results
  );
  update public.account_transfer_tokens
  set claimed_by_user_id = target_user_id,
      claimed_at = now(),
      claim_result = claim_payload
  where id = transfer.id;
  return claim_payload;
end;
$$;

commit;
