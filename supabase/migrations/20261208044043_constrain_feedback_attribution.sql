-- Keep historical feedback untouched. New feedback must belong to a member
-- of the game, and a supplied player must be that member's seat in that game.
-- A null player remains valid for existing seatless attribution behavior.
drop policy if exists "feedback append by participants" on public.game_feedback;
create policy "feedback append by participants" on public.game_feedback
  for insert to authenticated
  with check (
    public.is_game_participant(game_id)
    and (
      player_id is null
      or exists (
        select 1 from public.players as feedback_player
        where feedback_player.id = game_feedback.player_id
          and feedback_player.game_id = game_feedback.game_id
          and feedback_player.user_id = (select auth.uid())
      )
    )
  );
