begin;

-- A wrong tap can be changed while the optional question shows. The existing
-- update policy already limits this to the rating's own author.
grant update (score) on public.game_feedback to authenticated;

commit;
