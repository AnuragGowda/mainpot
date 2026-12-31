begin;

-- Compare the user's review against the locked request in the same transaction
-- as approval. The one-argument RPC remains available to existing clients.
create function public.approve_reviewed_early_cash_out(
  input_early_cash_out_id uuid,
  input_expected_updated_at timestamptz,
  input_expected_cash_out_amount numeric,
  input_expected_bank_player_id uuid,
  input_expected_verified_buy_in numeric,
  input_expected_net numeric
) returns public.early_cash_outs
language plpgsql
security definer
set search_path = ''
as $$
declare
  requested public.early_cash_outs%rowtype;
  locked public.early_cash_outs%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;

  select * into requested
  from public.early_cash_outs as early_exit
  where early_exit.id = input_early_cash_out_id and public.is_game_host(early_exit.game_id)
  for update;
  if not found then raise exception 'Only the host can approve this early cash-out'; end if;

  if requested.status <> 'requested' then raise exception 'This early cash-out is no longer pending'; end if;
  if requested.updated_at is distinct from input_expected_updated_at
    or requested.cash_out_amount is distinct from input_expected_cash_out_amount then
    raise exception 'This request changed. Review the current cash-out before continuing.';
  end if;

  -- Reuse the existing authorization, lifecycle locks, ledger computation and
  -- activity writes. A changed financial preview rolls back every write.
  locked := public.approve_early_cash_out(requested.id);
  if locked.bank_player_id is distinct from input_expected_bank_player_id
    or locked.verified_buy_in_amount is distinct from input_expected_verified_buy_in
    or locked.net_amount is distinct from input_expected_net then
    raise exception 'The payment changed. Review the updated cash-out before locking.';
  end if;
  return locked;
end;
$$;

revoke all on function public.approve_reviewed_early_cash_out(uuid, timestamptz, numeric, uuid, numeric, numeric)
  from public, anon, authenticated;
grant execute on function public.approve_reviewed_early_cash_out(uuid, timestamptz, numeric, uuid, numeric, numeric)
  to authenticated;

commit;
