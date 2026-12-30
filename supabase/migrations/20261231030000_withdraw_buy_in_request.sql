-- A player takes back their own request while the host has not answered it.
-- Only hosts may delete buy-ins, so this runs as definer and checks the seat itself.
create or replace function public.withdraw_buy_in_request(input_buy_in_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  saved public.buy_ins%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into saved from public.buy_ins b where b.id = input_buy_in_id;
  -- Already gone, so a retry adds no second event.
  if not found then return; end if;
  if not public.owns_player(saved.player_id) then raise exception 'Only the player can withdraw this request'; end if;
  perform 1 from public.games g where g.id = saved.game_id and g.status = 'active' for update;
  if not found then raise exception 'The active ledger is already closed.'; end if;
  select * into saved from public.buy_ins b where b.id = input_buy_in_id for update;
  if not found then return; end if;
  if saved.verified then raise exception 'The host already approved this.'; end if;
  delete from public.buy_ins b where b.id = input_buy_in_id;
  insert into public.game_events (game_id, event_type, actor_player_id, subject_player_id, amount, metadata)
  select saved.game_id, 'buy_in_removed', p.id, p.id, saved.amount,
    jsonb_build_object('player_name', p.name, 'buy_in_id', saved.id, 'buy_in_type', saved.type, 'withdrawn', true)
  from public.players p where p.id = saved.player_id;
end;
$$;
revoke all on function public.withdraw_buy_in_request(uuid) from public, anon;
grant execute on function public.withdraw_buy_in_request(uuid) to authenticated;
