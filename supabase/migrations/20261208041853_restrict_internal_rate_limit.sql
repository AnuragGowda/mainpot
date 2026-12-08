-- This helper is called by guarded SECURITY DEFINER functions under their
-- owner's privileges. Browser identities must not choose arbitrary buckets.
revoke execute on function public.consume_rate_limit(text, integer, integer)
  from public, anon, authenticated;
