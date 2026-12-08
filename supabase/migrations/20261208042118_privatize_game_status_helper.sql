-- Policies keep their dependency on the original function OID as it moves.
-- The private schema is not exposed by PostgREST; authenticated still needs
-- schema USAGE and EXECUTE for those policy expressions.
alter function public.game_has_status(uuid, text) set schema mainpot_private;

-- Existing guarded definer functions resolve this qualified name at runtime.
-- Keep it for those callers, without exposing a status oracle as a public RPC.
create function public.game_has_status(target_game_id uuid, target_status text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select mainpot_private.game_has_status(target_game_id, target_status);
$$;
revoke execute on function public.game_has_status(uuid, text) from public, anon, authenticated;
grant execute on function public.game_has_status(uuid, text) to service_role;
