-- A friend's results by night: when each game ended and what they won or lost,
-- nothing about the game or who else played. The games row stays closed to
-- friends, and a result's own created_at can be the day an account was linked.
-- Games nobody else was in are left out, as on the person's own page.
create or replace function public.get_friend_results(input_friend_id uuid)
returns table(ended_at timestamptz, net_result numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(game.ended_at, game.created_at), result.net_result
  from public.game_participants as result
  join public.games as game on game.id = result.game_id
  where result.user_id = input_friend_id
    and game.status = 'ended'
    and (select count(*) from public.players as seat where seat.game_id = game.id) > 1
    and (
      input_friend_id = auth.uid()
      or exists (
        select 1 from public.friendships as friendship
        where friendship.status = 'accepted'
          and ((friendship.requester_id = auth.uid() and friendship.addressee_id = input_friend_id)
            or (friendship.addressee_id = auth.uid() and friendship.requester_id = input_friend_id))
      )
    )
  order by 1;
$$;

revoke all on function public.get_friend_results(uuid) from public, anon;
grant execute on function public.get_friend_results(uuid) to authenticated;
