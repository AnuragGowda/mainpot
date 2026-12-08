begin;

-- Existing claims and inserts from the previous app revision keep a null
-- expiry. They still deduplicate, with no attempt to replay historical alerts.
alter table public.push_dispatches
  add column sender_user_id uuid references auth.users(id) on delete set null,
  add column subject_player_id uuid references public.players(id) on delete set null,
  add column expires_at timestamptz,
  add column expanded_at timestamptz;
revoke all on public.push_dispatches from public, anon, authenticated;
grant select, insert, update on public.push_dispatches to service_role;
grant select, update, delete on public.push_subscriptions to service_role;

create index push_dispatches_pending_idx on public.push_dispatches (created_at, id)
  where expires_at is not null and expanded_at is null;
create index push_dispatches_expiry_idx on public.push_dispatches (expires_at)
  where expires_at is not null;
create index push_dispatches_sender_idx on public.push_dispatches (sender_user_id)
  where sender_user_id is not null;
create index push_dispatches_subject_idx on public.push_dispatches (subject_player_id)
  where subject_player_id is not null;

create table public.push_deliveries (
  id uuid primary key default gen_random_uuid(),
  dispatch_id uuid not null references public.push_dispatches(id) on delete cascade,
  subscription_id uuid not null references public.push_subscriptions(id) on delete cascade,
  recipient_user_id uuid not null references auth.users(id) on delete cascade,
  attempts integer not null default 0,
  available_at timestamptz not null default now(),
  lease_token uuid,
  unique (dispatch_id, subscription_id)
);
create index push_deliveries_ready_idx on public.push_deliveries (available_at, id);
create index push_deliveries_subscription_idx on public.push_deliveries (subscription_id);
create index push_deliveries_recipient_idx on public.push_deliveries (recipient_user_id);
alter table public.push_deliveries enable row level security;
revoke all on public.push_deliveries from public, anon, authenticated;
grant select, insert, update, delete on public.push_deliveries to service_role;

-- The Next route verifies the cookie identity and supplies its trusted user ID.
-- Read authorization and insert the event in one database transaction.
create function public.enqueue_push_dispatch(
  input_game_id uuid, input_event text, input_sender_user_id uuid, input_subject_player_id uuid
) returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target public.games%rowtype;
  dedupe text := input_event;
  dispatch_id uuid;
begin
  select * into target from public.games where id = input_game_id;
  if not found or not exists (
    select 1 from public.players
    where game_id = input_game_id and user_id = input_sender_user_id
  ) then
    raise exception 'Push dispatch forbidden' using errcode = '42501';
  end if;

  if input_event = 'player_joined' then
    if not exists (
      select 1 from public.players
      where id = input_subject_player_id
        and game_id = input_game_id and user_id = input_sender_user_id
        and joined_at >= now() - interval '10 minutes'
    ) then
      raise exception 'Push dispatch forbidden' using errcode = '42501';
    end if;
    dedupe := input_event || ':' || input_subject_player_id;
  elsif target.host_user_id is distinct from input_sender_user_id
    or not (coalesce(
      (input_event = 'game_settling' and target.status = 'settling')
      or (input_event = 'game_finalized' and target.status = 'ended'), false
    )) then
    raise exception 'Push dispatch forbidden' using errcode = '42501';
  end if;

  insert into public.push_dispatches (
    game_id, event_type, dedupe_key, sender_user_id, subject_player_id, expires_at
  ) values (
    input_game_id, input_event, dedupe,
    case when input_event = 'player_joined' then input_sender_user_id end,
    case when input_event = 'player_joined' then input_subject_player_id end,
    now() + case when input_event = 'player_joined' then interval '10 minutes' else interval '1 day' end
  )
  on conflict (game_id, dedupe_key) do nothing
  returning id into dispatch_id;
  return dispatch_id;
end;
$$;

create function public.claim_push_deliveries(input_dispatch_id uuid default null)
returns table (
  delivery_id uuid, lease_token uuid, subscription_updated_at timestamptz,
  endpoint text, p256dh text, auth text, dispatch_id uuid, event_type text,
  game_id uuid, game_code text, game_name text, subject_name text, player_count bigint,
  ttl_seconds integer
)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  pending public.push_dispatches%rowtype;
begin
  -- Expansion is atomic. If reading recipients or creating devices' jobs
  -- fails, the event remains available to expand again from its original ID.
  for pending in
    select dispatch.*
    from public.push_dispatches dispatch
    where dispatch.expires_at > now() and dispatch.expanded_at is null
      and (input_dispatch_id is null or dispatch.id = input_dispatch_id)
    order by dispatch.created_at, dispatch.id
    limit 10
    for update skip locked
  loop
    insert into public.push_deliveries (dispatch_id, subscription_id, recipient_user_id)
    select pending.id, subscription.id, subscription.user_id
    from public.push_subscriptions subscription
    where exists (
      select 1 from public.players player
      where player.game_id = pending.game_id and player.user_id = subscription.user_id
        and (pending.event_type <> 'player_joined' or (
          player.left_at is null and player.user_id <> pending.sender_user_id
        ))
    );
    update public.push_dispatches set expanded_at = now() where id = pending.id;
  end loop;

  -- Lease individual devices. Recheck membership and the current subscription
  -- before queuing a send, including after an account transfer or opt-out.
  return query
  with ready as (
    select delivery.id, (
      subscription.user_id = delivery.recipient_user_id
      and exists (
        select 1 from public.players player
        where player.game_id = dispatch.game_id and player.user_id = delivery.recipient_user_id
          and (dispatch.event_type <> 'player_joined' or player.left_at is null)
      )
      and (
        dispatch.event_type <> 'player_joined' or exists (
          select 1 from public.players subject
          where subject.id = dispatch.subject_player_id and subject.user_id = dispatch.sender_user_id
        )
      )
    ) as recipient_allowed
    from public.push_deliveries delivery
    join public.push_dispatches dispatch on dispatch.id = delivery.dispatch_id
    join public.push_subscriptions subscription on subscription.id = delivery.subscription_id
    where (input_dispatch_id is null or dispatch.id = input_dispatch_id)
      and delivery.available_at <= now() and delivery.attempts < 6
      and dispatch.expires_at > now()
    order by delivery.available_at, delivery.id
    limit 40
    for update of delivery skip locked
  ), revoked as (
    delete from public.push_deliveries delivery
    using ready where ready.id = delivery.id and not ready.recipient_allowed
  ), claimed as (
    update public.push_deliveries delivery
    set attempts = delivery.attempts + 1,
        available_at = now() + interval '2 minutes',
        lease_token = gen_random_uuid()
    from ready where ready.id = delivery.id and ready.recipient_allowed
    returning delivery.*
  )
  select claimed.id, claimed.lease_token, subscription.updated_at,
         subscription.endpoint, subscription.p256dh, subscription.auth,
         dispatch.id, dispatch.event_type, game.id, game.code::text, game.name, subject.name,
         (select count(*) from public.players player where player.game_id = game.id and player.left_at is null),
         greatest(0, floor(extract(epoch from dispatch.expires_at - now())))::integer
  from claimed
  join public.push_dispatches dispatch on dispatch.id = claimed.dispatch_id
  join public.games game on game.id = dispatch.game_id
  join public.push_subscriptions subscription on subscription.id = claimed.subscription_id
  left join public.players subject on subject.id = dispatch.subject_player_id;
end;
$$;

create function public.finish_push_delivery(
  input_delivery_id uuid, input_lease_token uuid, input_outcome text, input_subscription_updated_at timestamptz
) returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  claimed public.push_deliveries%rowtype;
begin
  if input_outcome = 'expired' then
    -- Use the same lock order as a subscription deletion (parent, then job).
    perform 1 from public.push_subscriptions subscription
    join public.push_deliveries delivery on delivery.subscription_id = subscription.id
    where delivery.id = input_delivery_id and delivery.lease_token = input_lease_token
      and subscription.user_id = delivery.recipient_user_id
      and subscription.updated_at = input_subscription_updated_at
    for update of subscription;
  end if;

  select * into claimed from public.push_deliveries
  where id = input_delivery_id and lease_token = input_lease_token
  for update;
  if not found then return; end if;

  if input_outcome = 'expired' then
    -- A provider's rejection of this version must not delete a subscription
    -- refreshed while the send was in flight.
    delete from public.push_subscriptions
    where id = claimed.subscription_id and user_id = claimed.recipient_user_id
      and updated_at = input_subscription_updated_at;
    if found then return; end if; -- The subscription FK removes the delivery.
    input_outcome := 'retry';
  end if;

  if input_outcome = 'retry' and claimed.attempts < 6 then
    update public.push_deliveries
    set available_at = now() + make_interval(secs => 15 * (1 << (claimed.attempts - 1))),
        lease_token = null
    where id = claimed.id;
  else
    delete from public.push_deliveries where id = claimed.id;
  end if;
end;
$$;

revoke all on function public.enqueue_push_dispatch(uuid, text, uuid, uuid),
  public.claim_push_deliveries(uuid), public.finish_push_delivery(uuid, uuid, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.enqueue_push_dispatch(uuid, text, uuid, uuid),
  public.claim_push_deliveries(uuid), public.finish_push_delivery(uuid, uuid, text, timestamptz)
  to service_role;

-- Expired jobs and their temporary actor references are pruned independently
-- of the HTTP worker and its credentials. The dedupe record survives.
select cron.schedule('prune-mainpot-push-deliveries', '*/10 * * * *', $cron$
  with expired as (
    update public.push_dispatches
    set expires_at = null, expanded_at = null, sender_user_id = null, subject_player_id = null
    where expires_at <= now()
    returning id
  )
  delete from public.push_deliveries where dispatch_id in (select id from expired);
$cron$);

-- A dedicated Vault secret explicitly opts this database into calling the
-- production worker. Only a short-lived signature enters the pg_net queue.
-- Local stacks without the secret do not make HTTP calls.
do $$
begin
  if to_regclass('vault.decrypted_secrets') is not null and exists (
    select 1 from pg_available_extensions where name = 'pg_net'
  ) then
    create extension if not exists pg_net with schema extensions;
    perform cron.schedule('retry-mainpot-push-deliveries', '* * * * *', $cron$
      select net.http_post(
        url := 'https://mainpot.app/api/push/retry',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'MainpotPush ' || signed.timestamp || '.' || encode(
            extensions.hmac('mainpot-push-retry:' || signed.timestamp, secret.decrypted_secret, 'sha256'), 'hex'
          )
        ),
        timeout_milliseconds := 30000
      )
      from vault.decrypted_secrets secret
      cross join (select floor(extract(epoch from statement_timestamp()))::bigint::text as timestamp) signed
      where secret.name = 'mainpot_push_retry_secret' and char_length(secret.decrypted_secret) >= 32
        and (
          exists (select 1 from public.push_dispatches where expanded_at is null and expires_at > now())
          or exists (
            select 1 from public.push_deliveries delivery
            join public.push_dispatches dispatch on dispatch.id = delivery.dispatch_id
            where delivery.attempts < 6 and delivery.available_at <= now() and dispatch.expires_at > now()
          )
        );
    $cron$);
  end if;
end;
$$;

commit;
