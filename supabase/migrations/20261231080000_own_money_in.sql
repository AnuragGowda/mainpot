-- What the caller put into each game they have a saved result in. Buy-ins are
-- read with room access, which a result can lack: claiming a guest's games moves
-- the seat and its result to the account without granting that access. This
-- returns the caller's own totals and opens no rows.
create or replace function public.get_my_money_in()
returns table(game_id uuid, money_in numeric)
language sql
stable
security definer
set search_path = public
as $$
  select result.game_id, coalesce(sum(buy_in.amount), 0)
  from public.game_participants as result
  left join public.buy_ins as buy_in on buy_in.player_id = result.player_id
  where result.user_id = auth.uid() and result.player_id is not null
  group by result.game_id;
$$;

revoke all on function public.get_my_money_in() from public, anon;
grant execute on function public.get_my_money_in() to authenticated;
