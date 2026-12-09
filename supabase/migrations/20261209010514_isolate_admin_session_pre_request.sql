-- Only administrator requests need the per-device authorization check.
-- Keep it in its own statement: PostgreSQL checks EXECUTE privileges when
-- preparing an expression, even if an earlier boolean operand is false.
create or replace function public.tla_session_pre_request()
returns void language plpgsql stable security invoker set search_path = '' as $$
begin
  if current_user <> 'authenticated' then
    return;
  end if;

  if not public.tla_session_allowed(
    current_setting('request.path', true) in
      ('/rpc/tla_admin_login_state_v2', '/rpc/tla_session_allowed')
  ) then
    raise exception using errcode = 'PT401', message = 'TLA_SESSION_ENDED',
      detail = public.tla_session_denial();
  end if;
end;
$$;
