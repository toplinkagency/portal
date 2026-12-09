-- Mirror the hosted role grants. Neither public traffic nor trusted catalogue
-- reads need access to the private administrative session decision.
begin;
revoke execute on function public.tla_session_allowed(boolean) from service_role,anon;
set local role service_role;
select public.tla_session_pre_request();
reset role;
set local role anon;
select public.tla_session_pre_request();
rollback;
