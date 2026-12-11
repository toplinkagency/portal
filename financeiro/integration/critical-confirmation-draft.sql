-- Development only. Apply after event-extensions-draft.sql. No passwords stored.
begin;
create table tla_finance.confirmation_attempts (
 actor uuid primary key, window_start timestamptz not null, attempts integer not null check(attempts between 1 and 6)
);
create table tla_finance.confirmations (
 id uuid primary key default gen_random_uuid(), actor uuid not null, session_id uuid not null,
 operation text not null, target uuid not null, payload_hash text not null,
 expires_at timestamptz not null default clock_timestamp()+interval '5 minutes', verified_at timestamptz
);
alter table tla_finance.confirmation_attempts enable row level security;
alter table tla_finance.confirmations enable row level security;
revoke all on tla_finance.confirmation_attempts,tla_finance.confirmations from public,anon,authenticated,service_role;
create index finance_confirmations_expiry on tla_finance.confirmations(expires_at);
create function tla_finance.confirmation_hash(p_values jsonb) returns text language sql immutable strict set search_path='' as $$
 select encode(sha256(convert_to(p_values::text,'UTF8')),'hex')
$$;
create function public.tla_finance_confirmation_begin(p_operation text,p_target uuid,p_values jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare v_actor uuid:=auth.uid();v_session uuid:=tla_security.sid();v_n int;v_id uuid;
begin
 perform tla_finance.assert_super_admin();
 if v_session is null or p_target is null or p_operation is null or p_operation not in ('expense:pay','expense:reverse','event:movement','event:reverse','event:budget','event:sponsor_edit','event:allocation_edit','event:payout','plan:cancel','profile:save','profile:delete','catalog:delete','catalog:settings') or p_values is null or jsonb_typeof(p_values)<>'object' or octet_length(p_values::text)>65536 then raise invalid_parameter_value;end if;
 insert into tla_finance.confirmation_attempts as a values(v_actor,clock_timestamp(),1) on conflict(actor) do update set
 window_start=case when a.window_start<=clock_timestamp()-interval '15 minutes' then clock_timestamp() else a.window_start end,
 attempts=case when a.window_start<=clock_timestamp()-interval '15 minutes' then 1 else least(a.attempts+1,6) end returning attempts into v_n;
 if v_n>5 then return jsonb_build_object('limited',true);end if;
 delete from tla_finance.confirmations where expires_at<=clock_timestamp();
 insert into tla_finance.confirmations(actor,session_id,operation,target,payload_hash)
 values(v_actor,v_session,p_operation,p_target,tla_finance.confirmation_hash(p_values)) returning id into v_id;
 return jsonb_build_object('attempt',v_id,'actor',v_actor);
end $$;
-- Only the trusted Edge Function, after verifying the password with Auth, may mark an attempt verified.
create function public.tla_finance_confirmation_issue(p_attempt uuid,p_actor uuid)
returns uuid language plpgsql volatile security definer set search_path='' as $$
declare v_id uuid;
begin
 update tla_finance.confirmations set verified_at=clock_timestamp()
 where id=p_attempt and actor=p_actor and expires_at>clock_timestamp() and verified_at is null returning id into v_id;
 if v_id is null then raise insufficient_privilege;end if;
 delete from tla_finance.confirmation_attempts where actor=p_actor;return v_id;
end $$;
create function tla_finance.consume_confirmation(p_proof uuid,p_operation text,p_target uuid,p_values jsonb)
returns void language plpgsql volatile set search_path='' as $$
declare v_id uuid;
begin
 delete from tla_finance.confirmations where id=p_proof and actor=auth.uid() and session_id=tla_security.sid()
 and operation=p_operation and target=p_target and payload_hash=tla_finance.confirmation_hash(p_values)
 and verified_at is not null and expires_at>clock_timestamp() returning id into v_id;
 if v_id is null then raise exception using errcode='P0001',message='FINANCE_CONFIRMATION_REQUIRED';end if;
 insert into tla_finance.audit(actor,action,entity,entity_id,after_state) values(auth.uid(),'confirmed','critical_operations',p_target,jsonb_build_object('operation',p_operation));
end $$;
revoke all on function tla_finance.confirmation_hash(jsonb),tla_finance.consume_confirmation(uuid,text,uuid,jsonb),public.tla_finance_confirmation_begin(text,uuid,jsonb),public.tla_finance_confirmation_issue(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.tla_finance_confirmation_begin(text,uuid,jsonb) to authenticated;
grant execute on function public.tla_finance_confirmation_issue(uuid,uuid) to service_role;
alter function public.tla_finance_expense(text,uuid,uuid,bigint,jsonb) set schema tla_finance;
revoke all on function tla_finance.tla_finance_expense(text,uuid,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
create function public.tla_finance_expense(p_action text,p_request uuid,p_id uuid default null,p_expected bigint default null,p_values jsonb default '{}'::jsonb) returns jsonb language plpgsql volatile security definer set search_path='' as $$
begin
 perform tla_finance.assert_super_admin();
 perform pg_advisory_xact_lock(173951,1);
 perform tla_finance.assert_super_admin();
 if p_action in ('pay','reverse') then perform tla_finance.consume_confirmation((p_values->>'_proof')::uuid,'expense:'||p_action,p_request,jsonb_build_object('values',p_values-'_proof','id',p_id,'expected',p_expected::text));end if;
 return tla_finance.tla_finance_expense(p_action,p_request,p_id,p_expected,p_values-'_proof');
end $$;
revoke all on function public.tla_finance_expense(text,uuid,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.tla_finance_expense(text,uuid,uuid,bigint,jsonb) to authenticated;
alter function public.tla_finance_event(text,uuid,uuid,bigint,jsonb) set schema tla_finance;
revoke all on function tla_finance.tla_finance_event(text,uuid,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
create function public.tla_finance_event(p_action text,p_request uuid,p_id uuid default null,p_expected bigint default null,p_values jsonb default '{}'::jsonb) returns jsonb language plpgsql volatile security definer set search_path='' as $$
begin
 perform tla_finance.assert_super_admin();
 perform pg_advisory_xact_lock(173951,1);
 perform tla_finance.assert_super_admin();
 if p_action in ('movement','reverse','budget','sponsor_edit','allocation_edit','payout') then perform tla_finance.consume_confirmation((p_values->>'_proof')::uuid,'event:'||p_action,p_request,jsonb_build_object('values',p_values-'_proof','id',p_id,'expected',p_expected::text));end if;
 return tla_finance.tla_finance_event(p_action,p_request,p_id,p_expected,p_values-'_proof');
end $$;
revoke all on function public.tla_finance_event(text,uuid,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.tla_finance_event(text,uuid,uuid,bigint,jsonb) to authenticated;
alter function public.tla_finance_plan(text,uuid,jsonb) set schema tla_finance;
revoke all on function tla_finance.tla_finance_plan(text,uuid,jsonb) from public,anon,authenticated,service_role;
create function public.tla_finance_plan(p_action text,p_request uuid,p_values jsonb) returns jsonb language plpgsql volatile security definer set search_path='' as $$
begin
 perform tla_finance.assert_super_admin();
 perform pg_advisory_xact_lock(173951,1);
 perform tla_finance.assert_super_admin();
 if p_action='cancel' then perform tla_finance.consume_confirmation((p_values->>'_proof')::uuid,'plan:'||p_action,p_request,jsonb_build_object('values',p_values-'_proof'));end if;
 return tla_finance.tla_finance_plan(p_action,p_request,p_values-'_proof');
end $$;
revoke all on function public.tla_finance_plan(text,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.tla_finance_plan(text,uuid,jsonb) to authenticated;
alter function public.tla_finance_profile(text,uuid,uuid,bigint,jsonb) set schema tla_finance;
revoke all on function tla_finance.tla_finance_profile(text,uuid,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
create function public.tla_finance_profile(p_action text,p_beneficiary uuid,p_method uuid,p_expected bigint default null,p_values jsonb default '{}'::jsonb) returns jsonb language plpgsql volatile security definer set search_path='' as $$
begin
 perform tla_finance.assert_super_admin();
 perform pg_advisory_xact_lock(173951,1);
 perform tla_finance.assert_super_admin();
 if p_action in ('save','delete') then perform tla_finance.consume_confirmation((p_values->>'_proof')::uuid,'profile:'||p_action,p_beneficiary,jsonb_build_object('values',p_values-'_proof','method',p_method,'expected',p_expected::text));end if;
 return tla_finance.tla_finance_profile(p_action,p_beneficiary,p_method,p_expected,p_values-'_proof');
end $$;
revoke all on function public.tla_finance_profile(text,uuid,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.tla_finance_profile(text,uuid,uuid,bigint,jsonb) to authenticated;
alter function public.tla_finance_catalog(text,text,uuid,bigint,jsonb) set schema tla_finance;
revoke all on function tla_finance.tla_finance_catalog(text,text,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
create function public.tla_finance_catalog(p_action text,p_kind text default null,p_id uuid default null,p_expected bigint default null,p_values jsonb default '{}'::jsonb) returns jsonb language plpgsql volatile security definer set search_path='' as $$
begin
 perform tla_finance.assert_super_admin();
 perform pg_advisory_xact_lock(173951,1);
 perform tla_finance.assert_super_admin();
 if p_action in ('delete','settings') then perform tla_finance.consume_confirmation((p_values->>'_proof')::uuid,'catalog:'||p_action,coalesce(p_id,'00000000-0000-0000-0000-000000000000'::uuid),jsonb_build_object('values',p_values-'_proof','kind',p_kind,'expected',p_expected::text));end if;
 return tla_finance.tla_finance_catalog(p_action,p_kind,p_id,p_expected,p_values-'_proof');
end $$;
revoke all on function public.tla_finance_catalog(text,text,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.tla_finance_catalog(text,text,uuid,bigint,jsonb) to authenticated;
commit;
