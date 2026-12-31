begin;

-- The limit stops people guessing codes. A game you were already let into is
-- not a guess, and the home and You screens look yours up on every visit.
create or replace function public.get_game_by_code(input_code text)
returns setof public.games
language plpgsql
security definer
set search_path = public
as $$
declare
  found_game public.games%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select * into found_game
  from public.games
  where code = upper(trim(input_code))
    and (expires_at is null or expires_at > now())
  limit 1;

  if not found or not exists (
    select 1 from public.game_access where game_id = found_game.id and user_id = auth.uid()
  ) then
    perform public.consume_rate_limit('lookup_game', 3600, 60);
  end if;

  if found_game.id is not null then
    insert into public.game_access(game_id, user_id)
    values (found_game.id, auth.uid())
    on conflict (game_id, user_id) do update set granted_at = now();
    return next found_game;
  end if;
  return;
end;
$$;

commit;
