-- RC.1: small authorization-checked change token for periodic refresh.
-- Initial/full export still loads historical data; no financial values in the token.
begin;
create function tla_finance.revision_token() returns text language sql stable set search_path='' as $$
 select md5(jsonb_build_array(
 coalesce((select max(id) from tla_finance.audit where entity not in ('critical_operations','payment_lists','reminders')),0),
 (statement_timestamp() at time zone 'America/Sao_Paulo')::date,
 tla_finance.next_rollover(statement_timestamp()),
 (select coalesce(jsonb_agg(jsonb_build_array(id,name,event_date) order by id),'[]'::jsonb) from public.events)
 )::text)
$$;
revoke all on function tla_finance.revision_token() from public,anon,authenticated,service_role;
alter function tla_finance.snapshot() rename to rc_full_snapshot;
create function tla_finance.snapshot() returns jsonb language sql stable set search_path='' as $$
 select tla_finance.rc_full_snapshot() || jsonb_build_object('revision',tla_finance.revision_token())
$$;
revoke all on function tla_finance.snapshot() from public,anon,authenticated,service_role;
create function public.tla_finance_revision() returns text language plpgsql stable security definer set search_path='' as $$
begin
 perform tla_finance.assert_super_admin();
 return tla_finance.revision_token();
end $$;
revoke all on function public.tla_finance_revision() from public,anon,authenticated,service_role;
grant execute on function public.tla_finance_revision() to authenticated;
commit;
