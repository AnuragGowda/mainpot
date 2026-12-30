begin;

-- The optional answer after a rating is written to the rating's own row.
-- Its author may set the text, and nothing else.
revoke update on public.game_feedback from anon, authenticated;
grant update (confusing) on public.game_feedback to authenticated;

create policy "feedback comment by its author" on public.game_feedback
  for update to authenticated
  using (exists (
    select 1 from public.players as seat
    where seat.id = game_feedback.player_id and seat.user_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.players as seat
    where seat.id = game_feedback.player_id and seat.user_id = (select auth.uid())
  ));

-- The row holds the comment, so only its author reads it.
drop policy "feedback read by participants" on public.game_feedback;
create policy "feedback read by its author" on public.game_feedback
  for select to authenticated
  using (exists (
    select 1 from public.players as seat
    where seat.id = game_feedback.player_id and seat.user_id = (select auth.uid())
  ));

-- Not validated, so rows written before the limit cannot block the migration.
alter table public.game_feedback
  add constraint game_feedback_confusing_length check (char_length(confusing) <= 500) not valid;

commit;
