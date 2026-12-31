begin;

-- A game's creation record holds its name and the host's and regulars' names.
-- It now leaves with the guest room. Replacing the function keeps its grants.
create or replace function public.purge_expired_mainpot_data()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  expired_game_id uuid;
begin
  for expired_game_id in
    select id
    from public.games
    where host_is_anonymous = true and expires_at <= now()
    order by id
    for update
  loop
    -- Keep the game locked while removing its early cash-outs first. Locked
    -- exits would otherwise reject the cascaded buy-in and cash-out deletes.
    delete from public.early_cash_outs where game_id = expired_game_id;
    delete from mainpot_private.game_creation_requests where game_id = expired_game_id;
    delete from public.games where id = expired_game_id;
  end loop;

  delete from public.rate_limits
  where window_started_at < now() - interval '2 days';

  delete from auth.users as user_row
  where user_row.is_anonymous = true
    and user_row.created_at < now() - interval '30 days'
    and not exists (
      select 1 from public.games where host_user_id = user_row.id
    )
    and not exists (
      select 1 from public.players where user_id = user_row.id
    )
    -- Expired guest games and their grants were removed above. Any remaining
    -- grant gives this identity access to a retained room, even without a seat.
    and not exists (
      select 1 from public.game_access where user_id = user_row.id
    );
end;
$$;

-- Records of games deleted before this. A record is committed together with its
-- game, so only a deleted game leaves game_id empty.
delete from mainpot_private.game_creation_requests where game_id is null;

commit;
