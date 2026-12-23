-- Run with psql -XqAt -v ON_ERROR_STOP=1 against an offline restore.
begin transaction isolation level repeatable read read only;

select jsonb_build_object(
  'observed_at', transaction_timestamp(),
  'games', coalesce((
    select jsonb_agg(to_jsonb(rows)) from (
      select id, code, created_at, status, host_name, host_is_anonymous, expires_at
      from public.games
    ) rows
  ), '[]'::jsonb),
  'players', coalesce((
    select jsonb_agg(to_jsonb(rows)) from (
      select id, game_id, user_id, session_id from public.players where game_id is not null
    ) rows
  ), '[]'::jsonb),
  'buy_ins', coalesce((
    select jsonb_agg(to_jsonb(rows)) from (
      select game_id, player_id, verified, case when amount > 0 then 1 else 0 end as amount
      from public.buy_ins
      where game_id is not null and player_id is not null
    ) rows
  ), '[]'::jsonb),
  'game_events', coalesce((
    select jsonb_agg(to_jsonb(rows)) from (
      select game_id, event_type, actor_player_id, created_at,
        case when event_type = 'game_created' then jsonb_build_object('player_name', metadata->>'player_name')
          else '{}'::jsonb end as metadata
      from public.game_events
      where event_type in ('game_created', 'game_finalized', 'host_transferred')
    ) rows
  ), '[]'::jsonb),
  'game_creation_requests', coalesce((
    select jsonb_agg(to_jsonb(rows)) from (
      select game_id, owner_user_id, session_id, host_name
      from mainpot_private.game_creation_requests
      where game_id is not null
    ) rows
  ), '[]'::jsonb),
  'product_ops_events', coalesce((
    select jsonb_agg(to_jsonb(rows)) from (
      select event_name, idempotency_key, journey_id, actor_id, environment, occurred_at,
        jsonb_build_object('storage_mode', properties->>'storage_mode') as properties
      from public.product_ops_outbox
      where event_name in ('game.created', 'game.finalized')
        and properties->>'storage_mode' = 'supabase'
    ) rows
  ), '[]'::jsonb)
);

commit;
