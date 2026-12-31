begin;

-- Only what a guest can repeat is limited, per seat. The host, counts and stage
-- changes never are, so a busy game can always be ended.
create or replace function public.enforce_game_event_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  repeatable constant text[] := array['player_joined', 'player_left', 'buy_in_added', 'buy_in_removed',
    'early_cash_out_requested', 'early_cash_out_cancelled'];
begin
  if auth.uid() is null or public.is_game_host(new.game_id) or not new.event_type = any (repeatable) then
    return new;
  end if;
  if (select count(*) from public.game_events
      where game_id = new.game_id and subject_player_id = new.subject_player_id and event_type = any (repeatable))
    >= (select max_events_per_game from public.app_config where id) then
    raise exception 'You have made too many requests in this game. Ask the host to do it.';
  end if;
  return new;
end;
$$;

-- A result is cash-out minus buy-ins, plus or minus the player's share of a
-- split count difference. Loans only change who pays whom. The shares are worked
-- out as set_settlement_payment_status_guarded does, on what each player pays.
create function mainpot_private.game_results(input_game_id uuid)
returns table(player_id uuid, result numeric)
language sql
stable
security definer
set search_path = ''
as $$
  with game as (
    select discrepancy_allocation as split from public.games where id = input_game_id
  ), seat as (
    select p.id, p.joined_at,
      coalesce((select sum(c.amount) from public.cash_outs c where c.player_id = p.id), 0)
        - coalesce((select sum(b.amount) from public.buy_ins b where b.player_id = p.id), 0) as chips,
      coalesce((select sum(case when b.fronted_by_player_id = p.id then b.amount else -b.amount end)
        from public.buy_ins b
        where b.game_id = input_game_id and b.fronted_by_player_id is not null
          and p.id in (b.player_id, b.fronted_by_player_id) and b.player_id <> b.fronted_by_player_id), 0) as loans,
      coalesce((select sum(e.net_amount) from public.early_cash_outs e
        where e.bank_player_id = p.id and e.status = 'locked'), 0) as carried,
      not exists (select 1 from public.early_cash_outs e where e.player_id = p.id and e.status = 'locked') as remaining
    from public.players p
    where p.game_id = input_game_id
  ), difference as (
    select coalesce((select sum(amount) from public.buy_ins where game_id = input_game_id), 0)
      - coalesce((select sum(amount) from public.cash_outs where game_id = input_game_id), 0) as missing
  ), split as (
    select game.split, difference.missing, abs(difference.missing) as total
    from game, difference
    where difference.missing <> 0 and round((game.split->>'amount')::numeric, 2) = abs(difference.missing)
  ), custom as (
    select (item->>'player_id')::uuid as id, round((item->>'amount')::numeric, 2) as share
    from split, jsonb_array_elements(split.split->'player_allocations') as item
    where split.split->>'method' = 'custom'
  ), eligible as (
    select seat.id, seat.joined_at, abs(seat.chips + seat.loans + seat.carried) as weight
    from seat, split
    where seat.remaining and split.split->>'method' <> 'custom'
      and sign(seat.chips + seat.loans + seat.carried) = -sign(split.missing)
      and (split.split->>'method' = 'proportional' or split.split->'player_ids' ? seat.id::text)
  ), quotas as (
    select eligible.*, split.total, split.split, sum(weight) over () as capacity,
      count(*) over () as heads, row_number() over (order by joined_at, id) as place
    from eligible, split
  ), cents as (
    select *, div(total * 100 * weight * 100, capacity * 100) as base,
      mod(total * 100 * weight * 100, capacity * 100) as remainder,
      round(total * weight / capacity, 2) as rounded
    from quotas
    where capacity >= total
  ), ranked as (
    select *, row_number() over (order by remainder desc, joined_at, id) as by_remainder,
      sum(base) over () as floor_total,
      sum(rounded) filter (where place < heads) over () as others
    from cents
  ), share as (
    select id, case
      when split->'rounding_version' = '2'::jsonb
        then (base + case when by_remainder <= total * 100 - floor_total then 1 else 0 end) / 100
      when place = heads then total - coalesce(others, 0)
      else rounded
    end as share
    from ranked
    union all
    select id, share from custom
  )
  select seat.id, round(seat.chips + coalesce(sign((select missing from difference)) * share.share, 0), 2)
  from seat left join share using (id);
$$;
revoke all on function mainpot_private.game_results(uuid) from public, anon, authenticated;

-- Every saved result goes through this, whoever writes the row.
create function mainpot_private.set_participant_result()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.net_result := coalesce(
    (select result from mainpot_private.game_results(new.game_id) as r where r.player_id = new.player_id),
    new.net_result);
  return new;
end;
$$;
revoke all on function mainpot_private.set_participant_result() from public, anon, authenticated;

create trigger set_participant_result
before insert or update on public.game_participants
for each row execute function mainpot_private.set_participant_result();

-- Saved games with a split. Recomputed from the ledger, so safe to run again.
update public.game_participants as saved
set net_result = saved.net_result
from public.games as game
where game.id = saved.game_id and game.discrepancy_allocation is not null;

-- Names never come from the email address.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(new.is_anonymous, false) = false then
    insert into public.profiles (id, display_name)
    values (new.id, left(coalesce(
      nullif(btrim(new.raw_user_meta_data->>'display_name'), ''),
      nullif(btrim(new.raw_user_meta_data->>'name'), ''),
      nullif(btrim(new.raw_user_meta_data->>'full_name'), '')
    ), 32))
    on conflict (id) do nothing;
  end if;
  return new;
end;
$$;

update public.profiles as profile
set display_name = left(coalesce(
  nullif(btrim(account.raw_user_meta_data->>'name'), ''),
  nullif(btrim(account.raw_user_meta_data->>'full_name'), '')
), 32)
from auth.users as account
where account.id = profile.id and profile.display_name = split_part(account.email, '@', 1);

create function mainpot_private.can_see_profile(target_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select target_id = auth.uid()
    or exists (
      select 1 from public.friendships
      where status in ('pending', 'accepted')
        and (requester_id, addressee_id) in ((auth.uid(), target_id), (target_id, auth.uid()))
    )
    or exists (
      select 1 from public.players as mine
      join public.players as theirs on theirs.game_id = mine.game_id
      where mine.user_id = auth.uid() and theirs.user_id = target_id
    );
$$;
revoke all on function mainpot_private.can_see_profile(uuid) from public, anon;
grant execute on function mainpot_private.can_see_profile(uuid) to authenticated;

drop policy "profiles select" on public.profiles;
create policy "profiles select" on public.profiles for select to authenticated
  using (mainpot_private.can_see_profile(id));

-- Friend search, for accounts only. An exact username comes first.
create function mainpot_private.search_profiles(input_query text)
returns table(id uuid, username text, display_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.username, p.display_name
  from public.profiles as p
  where not coalesce((auth.jwt()->>'is_anonymous')::boolean, true)
    and btrim(input_query) <> ''
    and (p.username ilike '%' || btrim(input_query) || '%' or p.display_name ilike '%' || btrim(input_query) || '%')
  order by lower(p.username) = lower(btrim(input_query)) desc nulls last
  limit 10;
$$;
revoke all on function mainpot_private.search_profiles(text) from public, anon;
grant execute on function mainpot_private.search_profiles(text) to authenticated;

create function public.search_profiles(input_query text)
returns table(id uuid, username text, display_name text)
language sql
stable
security invoker
set search_path = ''
as $$
  select * from mainpot_private.search_profiles(input_query);
$$;
revoke all on function public.search_profiles(text) from public, anon;
grant execute on function public.search_profiles(text) to authenticated;

-- The database refuses impossible amounts too. Not validated, so an old bad row
-- cannot stop the migration. The upper bound also refuses NaN.
alter table public.buy_ins add constraint buy_ins_amount_check
  check (amount > 0 and amount <= 99999999.99) not valid;
alter table public.cash_outs add constraint cash_outs_amount_check
  check (amount >= 0 and amount <= 99999999.99) not valid;
alter table public.early_cash_outs add constraint early_cash_outs_amount_range
  check (cash_out_amount >= 0 and cash_out_amount <= 99999999.99) not valid;

-- The ledger, seats and games are written by functions, which log what they do.
revoke insert, update, delete on table public.buy_ins from public, anon, authenticated;
revoke update on table public.players from public, anon, authenticated;
revoke insert, update, delete on table public.games from public, anon, authenticated;
grant update (acquisition_source) on table public.games to authenticated;

-- A seat belongs to a user. A phone keeps its session id after sign-out.
alter table public.players drop constraint players_game_id_session_id_key;
alter table public.players add constraint players_game_id_user_id_key unique (game_id, user_id);

-- Lets the release script ask production which migrations it has, with the
-- public key. Version numbers only, and the migrations are public.
create function public.applied_migrations()
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select version from supabase_migrations.schema_migrations;
$$;
revoke all on function public.applied_migrations() from public;
grant execute on function public.applied_migrations() to anon, authenticated;

commit;
