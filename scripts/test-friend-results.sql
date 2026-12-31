-- Run against a disposable database with all migrations applied.
-- Who may read a person's results through get_friend_results.
begin;
do $$
declare
  owner uuid := gen_random_uuid();
  friend uuid := gen_random_uuid();
  asked uuid := gen_random_uuid();
  removed uuid := gen_random_uuid();
  stranger uuid := gen_random_uuid();
  room uuid;
  seat uuid;
  viewer uuid;
  i integer;
begin
  if has_function_privilege('anon', 'public.get_friend_results(uuid)', 'EXECUTE') then
    raise exception 'Signed-out callers can run get_friend_results';
  end if;
  insert into auth.users (id) values (owner), (friend), (asked), (removed), (stranger);

  -- Two finished nights with others, one alone, and one still being counted.
  for i in 1..4 loop
    insert into public.games (code, name, host_session_id, host_name, buy_in_amount, host_is_anonymous, status, ended_at)
    values ('FRND0' || i, 'Private name', 'session', 'Owner', 20, false,
      case when i = 4 then 'settling' else 'ended' end, timestamptz '2026-03-01 23:00Z' + i * interval '1 day')
    returning id into room;
    insert into public.players (game_id, session_id, name, is_host) values (room, 'session', 'Owner', true) returning id into seat;
    if i <> 3 then
      insert into public.players (game_id, session_id, name) values (room, 'other', 'Other');
    end if;
    -- The saved result is worked out from the ledger: up $10, $20, and so on.
    insert into public.buy_ins (game_id, player_id, amount, verified) values (room, seat, 20, true);
    insert into public.cash_outs (game_id, player_id, amount) values (room, seat, 20 + i * 10);
    insert into public.game_participants (game_id, user_id, player_id, net_result) values (room, owner, seat, 0);
  end loop;

  insert into public.friendships (requester_id, addressee_id, status) values
    (friend, owner, 'accepted'), (owner, asked, 'pending'), (owner, removed, 'accepted');
  delete from public.friendships where addressee_id = removed;

  set local role authenticated;
  foreach viewer in array array[owner, friend] loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', viewer, 'role', 'authenticated')::text, true);
    if (select string_agg(net_result::numeric(10,2)::text, ',' order by ended_at) from public.get_friend_results(owner)) is distinct from '10.00,20.00' then
      raise exception 'The owner and a friend should see the two finished nights with others';
    end if;
  end loop;
  foreach viewer in array array[stranger, asked, removed] loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', viewer, 'role', 'authenticated')::text, true);
    if exists (select 1 from public.get_friend_results(owner)) then
      raise exception 'Someone who is not a friend can read results';
    end if;
  end loop;
  perform set_config('request.jwt.claims', '', true);
  if exists (select 1 from public.get_friend_results(owner)) then
    raise exception 'A signed-out session can read results';
  end if;
end;
$$;
rollback;
