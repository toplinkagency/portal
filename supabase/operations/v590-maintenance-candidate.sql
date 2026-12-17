-- V5.9.0 candidate: reviewed operations SQL, not yet a production migration.
-- Apply only to an isolated exact-schema clone. All initial states are online.
begin;
create schema tla_operations;
revoke all on schema tla_operations from public,anon,authenticated,service_role;
create table tla_operations.module_state(
 module text primary key check(module in ('global','events_public','events_admin','financeiro','notes','automation','admin_access')),
 mode text not null default 'online' check(mode in ('online','notice','read_only','maintenance','emergency')),
 title text not null default 'Manutenção temporária' check(length(title) between 1 and 100),
 message text not null default 'Estamos a realizar uma manutenção. Tente novamente mais tarde.' check(length(message) between 1 and 600),
 starts_at timestamptz, ends_at timestamptz,
 auto_resume boolean not null default false,
 revision bigint not null default 1 check(revision>0),
 changed_at timestamptz not null default clock_timestamp(),
 check(ends_at is null or starts_at is null or ends_at>starts_at),
 check(not auto_resume or (ends_at is not null and mode not in ('emergency','online'))),
 check(module<>'global' or mode in ('online','emergency')),
 check(mode<>'emergency' or starts_at is null)
);
insert into tla_operations.module_state(module) values ('global'),('events_public'),('events_admin'),('financeiro'),('notes'),('automation'),('admin_access');
create table tla_operations.history(
 id bigint generated always as identity primary key,
 actor uuid not null, module text not null references tla_operations.module_state(module),
 reason text not null check(length(reason) between 1 and 600),
 before_state jsonb not null, after_state jsonb not null,
 created_at timestamptz not null default clock_timestamp()
);
alter table tla_operations.module_state enable row level security;
alter table tla_operations.history enable row level security;
revoke all on all tables in schema tla_operations from public,anon,authenticated,service_role;
revoke all on all sequences in schema tla_operations from public,anon,authenticated,service_role;

create function tla_operations.effective(s tla_operations.module_state, at_time timestamptz)
returns text language sql immutable set search_path='' as $$
 select case when s.starts_at>at_time then 'online'
  when s.auto_resume and s.ends_at<=at_time and s.mode<>'emergency' then 'online'
  else s.mode end
$$;
revoke all on function tla_operations.effective(tla_operations.module_state,timestamptz) from public,anon,authenticated,service_role;

create function tla_operations.assert_super()
returns void language plpgsql security invoker set search_path='' as $$
begin
 if auth.uid() is null or not public.tla_session_allowed() or not public.tla_v49_is_super_admin() then raise insufficient_privilege; end if;
end $$;
revoke all on function tla_operations.assert_super() from public,anon,authenticated,service_role;

-- Anonymous surface contains only intended public status, never actor, reason or private module states.
create function public.tla_operational_public_status()
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('mode',tla_operations.effective(s,statement_timestamp()),'title',s.title,'message',s.message,'ends_at',s.ends_at,'checked_at',statement_timestamp())
 from tla_operations.module_state s
 where s.module=case when exists(select 1 from tla_operations.module_state g where g.module='global' and tla_operations.effective(g,statement_timestamp())='emergency') then 'global' else 'events_public' end
$$;
revoke all on function public.tla_operational_public_status() from public,anon,authenticated,service_role;
grant execute on function public.tla_operational_public_status() to anon,authenticated;

create function public.tla_operational_admin_status()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform tla_operations.assert_super();
 return jsonb_build_object('states',(select jsonb_agg(to_jsonb(s)||jsonb_build_object('effective',tla_operations.effective(s,statement_timestamp())) order by s.module) from tla_operations.module_state s),
  'history',coalesce((select jsonb_agg(to_jsonb(h) order by h.id desc) from (select id,module,reason,before_state,after_state,created_at from tla_operations.history order by id desc limit 50) h),'[]'::jsonb));
end $$;
revoke all on function public.tla_operational_admin_status() from public,anon,authenticated,service_role;
grant execute on function public.tla_operational_admin_status() to authenticated;

-- Exact existing security_begin definition, extended with a dedicated proof action.
CREATE OR REPLACE FUNCTION public.tla_security_begin(p_operation text, p_target uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare n int; owner uuid:=auth.uid();
begin
 if not public.tla_session_allowed() or p_target is null or p_operation is null or (p_operation not in
 ('delete_event','delete_account','reset_password','status_active','status_suspended','status_blocked','revoke_one','revoke_others','revoke_all','notes_export','notes_capacity','notes_purge','maintenance_change')
 and p_operation !~ '^(grant|revoke)_event_access:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then raise insufficient_privilege; end if;
 if p_operation='maintenance_change' then
  if p_target<>owner or not public.tla_v49_is_super_admin() then raise insufficient_privilege; end if;
 elsif p_operation='notes_export' then
  if p_target<>owner then raise insufficient_privilege;end if;
  perform tla_notes.actor();
 elsif p_operation='notes_purge' then
  if not exists(select 1 from tla_notes.documents where id=p_target and owner_id=owner and deleted_at is not null) then raise insufficient_privilege;end if;
  perform tla_notes.actor();
 elsif p_operation='notes_capacity' then
  if p_target<>owner then raise insufficient_privilege;end if;
  perform tla_notes.capacity_actor();
 elsif not exists(select from public.admin_users where user_id=owner and role='super_admin') and not (
 (p_operation='revoke_others' and p_target=owner) or (p_operation='revoke_one' and exists(select from auth.sessions where id=p_target and user_id=owner))) then raise insufficient_privilege; end if;
 insert into tla_security.attempts as a values(owner,now(),1) on conflict(owner_id) do update set
 started=case when a.started<=now()-interval '15 minutes' then now() else a.started end,
 attempts=case when a.started<=now()-interval '15 minutes' then 1 else least(a.attempts+1,6) end returning attempts into n;
 if n>5 then return jsonb_build_object('limited',true); end if;
 insert into tla_security.history(owner_id,actor,event) values(owner,owner,'verification_requested');
 return jsonb_build_object('owner',owner,'session',tla_security.sid());
end $function$;

create function public.tla_operational_change(p_module text,p_mode text,p_title text,p_message text,p_starts_at timestamptz,p_ends_at timestamptz,p_auto_resume boolean,p_expected bigint,p_reason text,p_proof uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare previous tla_operations.module_state; next_state tla_operations.module_state;
begin
 perform tla_operations.assert_super();
 if p_proof is null then raise insufficient_privilege; end if;
 if p_reason is null or length(btrim(p_reason)) not between 1 and 600 or p_expected is null or p_auto_resume is null or p_mode is null or p_module is null or p_title is null or p_message is null then
  raise exception using errcode='22023',message='Dados de manutenção inválidos.';
 end if;
 -- All mutations and guarded business writes lock the global row first.
 perform 1 from tla_operations.module_state where module='global' for update;
 select * into previous from tla_operations.module_state where module=p_module for update;
 if not found then raise exception using errcode='22023',message='Módulo inválido.'; end if;
 if previous.revision<>p_expected then raise exception using errcode='40001',message='Estado alterado por outro dispositivo.'; end if;
 perform public.tla_security_consume(p_proof,'maintenance_change',auth.uid());
 update tla_operations.module_state set mode=p_mode,title=btrim(p_title),message=btrim(p_message),starts_at=p_starts_at,ends_at=p_ends_at,auto_resume=p_auto_resume,revision=revision+1,changed_at=clock_timestamp()
 where module=p_module returning * into next_state;
 insert into tla_operations.history(actor,module,reason,before_state,after_state) values(auth.uid(),p_module,btrim(p_reason),to_jsonb(previous),to_jsonb(next_state));
 return to_jsonb(next_state);
end $$;
revoke all on function public.tla_operational_change(text,text,text,text,timestamptz,timestamptz,boolean,bigint,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.tla_operational_change(text,text,text,text,timestamptz,timestamptz,boolean,bigint,text,uuid) to authenticated;

-- Data API coverage. Classify using the database's selected role and canonical
-- PostgREST path, never a caller-provided HTTP header or body field.
create function tla_operations.request_scope(p_role text,p_path text)
returns text language sql immutable set search_path='' as $$
 select case
  when p_role in ('anon','service_role','authenticated') and p_path='/rpc/tla_v493_list_poses' then 'events_public'
  when p_role='service_role' and p_path in (
   '/rpc/tla_get_event_snapshot','/rpc/tla_get_public_event_snapshot','/rpc/tla_public_catalog',
   '/rpc/tla_lookup_registration_internal','/rpc/tla_register_internal','/rpc/tla_sponsor_register',
   '/rpc/tla_sponsor_register_internal','/rpc/tla_sponsor_waitlist_join','/rpc/tla_submit_requirement',
   '/rpc/tla_v42_register_with_consent','/rpc/tla_v471_waitlist_join','/rpc/tla_v47_waitlist_join',
   '/rpc/tla_waitlist_join_contact','/rpc/tla_v576_lookup_withdrawal','/rpc/tla_v576_submit_withdrawal',
   '/rpc/tla_check_registration_rate_limit','/rpc/tla_lookup_check_rate_limit','/rpc/tla_v576_check_rate_limit',
   '/rpc/tla_v4_registration_suspicion','/event_waitlist','/events','/registrations','/event_rounds','/event_slots'
  ) then 'events_public'
  when p_role in ('authenticated','service_role') and p_path ~ '^/rpc/tla_finance_[a-z0-9_]+$' then 'financeiro'
  when p_role in ('authenticated','service_role') and p_path ~ '^/rpc/tla_notes_[a-z0-9_]+$' then 'notes'
  when p_role='authenticated' and (p_path ~ '^/rpc/tla_v5_(automation_[a-z0-9_]+|copy(_source|_destination)?|library|retired_banner|asset_cleanup)$') then 'automation'
  when p_role='authenticated' and p_path in (
   '/rpc/tla_admin_account_last_access','/rpc/tla_admin_list_accounts','/rpc/tla_superadmin_set_organizer_active',
   '/rpc/tla_v42_set_admin_status','/rpc/tla_v44_update_own_name'
  ) then 'admin_access'
  when p_role='authenticated' and (p_path in ('/event_permissions','/tla_admin_event_view_prefs','/events','/event_rounds','/event_slots','/event_waitlist','/registrations','/round_category_access')
   or (p_path ~ '^/rpc/tla_(admin_|v4|v5_dashboard|v576_|sponsor_|requirement_|redistribute_|set_|create_|configure_|archive_|unarchive_|change_|can_manage_|review_|release_|acknowledge_|save_requirement)' and p_path not in ('/rpc/tla_admin_login_state','/rpc/tla_admin_login_state_v2','/rpc/tla_v49_is_super_admin'))) then 'events_admin'
  else null end
$$;
revoke all on function tla_operations.request_scope(text,text) from public,anon,authenticated,service_role;

create function tla_operations.effective_scope(p_module text,p_role text)
returns tla_operations.module_state language plpgsql stable security invoker set search_path='' as $$
declare s tla_operations.module_state; a tla_operations.module_state;
begin
 select * into s from tla_operations.module_state where module='global';
 if not found then raise exception using errcode='PT503',message='TLA_MAINTENANCE';end if;
 if tla_operations.effective(s,statement_timestamp())='emergency' then return s;end if;
 select * into s from tla_operations.module_state where module=p_module;
 if not found then raise exception using errcode='PT503',message='TLA_MAINTENANCE';end if;
 if p_role='authenticated' and p_module<>'events_public' and p_module<>'admin_access' then
  select * into a from tla_operations.module_state where module='admin_access';
  if not found then raise exception using errcode='PT503',message='TLA_MAINTENANCE';end if;
  if tla_operations.effective(a,statement_timestamp()) in ('maintenance','emergency') then return a;end if;
  if tla_operations.effective(a,statement_timestamp())='read_only' and tla_operations.effective(s,statement_timestamp()) in ('online','notice') then return a;end if;
 end if;
 return s;
end $$;
revoke all on function tla_operations.effective_scope(text,text) from public,anon,authenticated,service_role;

-- The existing invoker session hook calls this deny-only function. Existing
-- authorization remains mandatory; no new ability to read business data is granted.
create function public.tla_operational_api_guard()
returns void language plpgsql stable security definer set search_path='' as $$
declare r text:=current_setting('role',true); p text:=current_setting('request.path',true); scope text; s tla_operations.module_state;
begin
 scope:=tla_operations.request_scope(r,p);
 if scope is null then return;end if;
 s:=tla_operations.effective_scope(scope,r);
 if tla_operations.effective(s,statement_timestamp()) in ('maintenance','emergency') then
  raise exception using errcode='PT503',message='TLA_MAINTENANCE';
 end if;
end $$;
revoke all on function public.tla_operational_api_guard() from public,anon,authenticated,service_role;
grant execute on function public.tla_operational_api_guard() to anon,authenticated,service_role;

-- Preserve the existing hook name and session semantics; no authenticator
-- configuration change is needed. The guard does not touch the recovery/control APIs.
create or replace function public.tla_session_pre_request()
returns void language plpgsql stable security invoker set search_path='' as $$
begin
 if current_user='authenticated' then
  if not public.tla_session_allowed(current_setting('request.path',true) in ('/rpc/tla_admin_login_state_v2','/rpc/tla_session_allowed')) then
   raise exception using errcode='PT401',message='TLA_SESSION_ENDED',detail=public.tla_session_denial();
  end if;
 end if;
 perform public.tla_operational_api_guard();
end $$;

-- Minimal signed-in module status; never expose actor, internal reasons or history.
create function public.tla_operational_module_status(p_module text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare s tla_operations.module_state;
begin
 if auth.uid() is null or public.tla_session_allowed() is distinct from true then raise insufficient_privilege;end if;
 if p_module is null or p_module not in ('events_admin','notes','financeiro','automation','admin_access') then raise insufficient_privilege;end if;
 if not exists(select 1 from public.admin_users where user_id=auth.uid() and is_active and account_status='active' and not must_change_password and role in ('organizer','super_admin')) then raise insufficient_privilege;end if;
 if p_module in ('financeiro','automation') and not public.tla_v49_is_super_admin() then raise insufficient_privilege;end if;
 s:=tla_operations.effective_scope(p_module,'authenticated');
 return jsonb_build_object('mode',tla_operations.effective(s,statement_timestamp()),'title',s.title,'message',s.message,'ends_at',s.ends_at,'checked_at',statement_timestamp());
end $$;
revoke all on function public.tla_operational_module_status(text) from public,anon,authenticated,service_role;
grant execute on function public.tla_operational_module_status(text) to authenticated;

-- Statement-level gate covers direct SQL, RLS-authorized mutations and SECURITY DEFINER RPC writes.
-- It intentionally does not touch session/security, backup, status, audit or recovery tables.
-- Shared writes from classified Data API requests use the matching business scope.
-- Unknown/owner/direct SQL origins retain the conservative dual-scope guard.
create function tla_operations.guard_write()
returns trigger language plpgsql security definer set search_path='' as $$
declare scopes text[]; state_row tla_operations.module_state; mode_value text; checked_count integer:=0; r text:=current_setting('role',true); origin_scope text;
begin
 origin_scope:=tla_operations.request_scope(r,current_setting('request.path',true));
 scopes:=case when TG_ARGV[0]='events_shared' and origin_scope='events_public' then array['events_public'] when TG_ARGV[0]='events_shared' and origin_scope='events_admin' then array['events_admin'] when TG_ARGV[0]='events_shared' and origin_scope='automation' then array['events_admin','automation'] when TG_ARGV[0]='events_shared' then array['events_admin','events_public'] else array[TG_ARGV[0]] end;
 if r='authenticated' and not 'admin_access'=any(scopes) then scopes:=array_append(scopes,'admin_access');end if;
 select * into state_row from tla_operations.module_state where module='global' for share;
 if not found or tla_operations.effective(state_row,clock_timestamp())='emergency' then raise exception using errcode='PT503',message='TLA_MAINTENANCE'; end if;
 for state_row in select * from tla_operations.module_state where module=any(scopes) order by module for share loop
  checked_count:=checked_count+1;
  mode_value:=tla_operations.effective(state_row,clock_timestamp());
  if mode_value in ('read_only','maintenance','emergency') then raise exception using errcode='PT503',message='TLA_MAINTENANCE'; end if;
 end loop;
 if checked_count<>cardinality(scopes) then raise exception using errcode='PT503',message='TLA_MAINTENANCE'; end if;
 return null;
end $$;
revoke all on function tla_operations.guard_write() from public,anon,authenticated,service_role;
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_finance.beneficiaries for each statement execute function tla_operations.guard_write('financeiro');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_finance.beneficiary_categories for each statement execute function tla_operations.guard_write('financeiro');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_finance.beneficiary_methods for each statement execute function tla_operations.guard_write('financeiro');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_finance.categories for each statement execute function tla_operations.guard_write('financeiro');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_finance.coin_cost_rates for each statement execute function tla_operations.guard_write('financeiro');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_finance.coin_imports for each statement execute function tla_operations.guard_write('financeiro');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_finance.coin_preferences for each statement execute function tla_operations.guard_write('financeiro');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_finance.coin_price_tables for each statement execute function tla_operations.guard_write('financeiro');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_finance.coin_sales for each statement execute function tla_operations.guard_write('financeiro');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_finance.event_presentations for each statement execute function tla_operations.guard_write('financeiro');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_finance.event_sponsors for each statement execute function tla_operations.guard_write('financeiro');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_finance.expenses for each statement execute function tla_operations.guard_write('financeiro');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_finance.financial_events for each statement execute function tla_operations.guard_write('financeiro');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_finance.financial_partners for each statement execute function tla_operations.guard_write('financeiro');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_finance.income_categories for each statement execute function tla_operations.guard_write('financeiro');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_finance.income_entries for each statement execute function tla_operations.guard_write('financeiro');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_finance.income_receipts for each statement execute function tla_operations.guard_write('financeiro');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_finance.methods for each statement execute function tla_operations.guard_write('financeiro');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_finance.payment_profiles for each statement execute function tla_operations.guard_write('financeiro');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_finance.payments for each statement execute function tla_operations.guard_write('financeiro');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_finance.prize_allocations for each statement execute function tla_operations.guard_write('financeiro');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_finance.prize_movements for each statement execute function tla_operations.guard_write('financeiro');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_finance.prize_reversals for each statement execute function tla_operations.guard_write('financeiro');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_finance.reminders for each statement execute function tla_operations.guard_write('financeiro');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_finance.requests for each statement execute function tla_operations.guard_write('financeiro');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_finance.reversals for each statement execute function tla_operations.guard_write('financeiro');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_finance.saved_fields for each statement execute function tla_operations.guard_write('financeiro');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_finance.settings for each statement execute function tla_operations.guard_write('financeiro');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_notes.attachments for each statement execute function tla_operations.guard_write('notes');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_notes.document_tags for each statement execute function tla_operations.guard_write('notes');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_notes.documents for each statement execute function tla_operations.guard_write('notes');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_notes.notebooks for each statement execute function tla_operations.guard_write('notes');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_notes.preferences for each statement execute function tla_operations.guard_write('notes');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_notes.reminders for each statement execute function tla_operations.guard_write('notes');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_notes.settings for each statement execute function tla_operations.guard_write('notes');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_notes.tags for each statement execute function tla_operations.guard_write('notes');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_notes.templates for each statement execute function tla_operations.guard_write('notes');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_notes.versions for each statement execute function tla_operations.guard_write('notes');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_automation.copies for each statement execute function tla_operations.guard_write('automation');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_automation.engine for each statement execute function tla_operations.guard_write('automation');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_automation.event_control for each statement execute function tla_operations.guard_write('automation');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_automation.execution_results for each statement execute function tla_operations.guard_write('automation');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_automation.new_closed_groups for each statement execute function tla_operations.guard_write('automation');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_automation.notices for each statement execute function tla_operations.guard_write('automation');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_automation.occupancy for each statement execute function tla_operations.guard_write('automation');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_automation.operations for each statement execute function tla_operations.guard_write('automation');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_automation.templates for each statement execute function tla_operations.guard_write('automation');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on public.events for each statement execute function tla_operations.guard_write('events_shared');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on public.event_rounds for each statement execute function tla_operations.guard_write('events_shared');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on public.event_slots for each statement execute function tla_operations.guard_write('events_shared');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on public.event_waitlist for each statement execute function tla_operations.guard_write('events_shared');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on public.registrations for each statement execute function tla_operations.guard_write('events_shared');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on public.round_category_access for each statement execute function tla_operations.guard_write('events_shared');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_contact.waitlist_numbers for each statement execute function tla_operations.guard_write('events_shared');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_requirement.declarations for each statement execute function tla_operations.guard_write('events_shared');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_requirement.versions for each statement execute function tla_operations.guard_write('events_shared');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_withdrawal.requests for each statement execute function tla_operations.guard_write('events_shared');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_withdrawal.control for each statement execute function tla_operations.guard_write('events_shared');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_withdrawal.confirmation_history for each statement execute function tla_operations.guard_write('events_shared');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on tla_sponsors.members for each statement execute function tla_operations.guard_write('events_shared');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on public.event_permissions for each statement execute function tla_operations.guard_write('events_admin');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on public.tla_event_asset_cleanup for each statement execute function tla_operations.guard_write('events_admin');
create trigger tla_v590_maintenance_write before insert or update or delete or truncate on public.tla_admin_event_view_prefs for each statement execute function tla_operations.guard_write('events_admin');
-- Restrictive policies only narrow existing Storage authorization; public
-- banner/mascot downloads remain public. Service role bypasses RLS, so its
-- private attachment operations must also be authorized at their Edge gateway.
create function public.tla_operational_storage_write_allowed(p_bucket text)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare s tla_operations.module_state; scope text;
begin
 scope:=case p_bucket when 'tla-event-banners' then 'events_admin' when 'tla-neo-poses' then 'events_admin' when 'tla-notes-private' then 'notes' else null end;
 if scope is null then return true;end if;
 if auth.uid() is null or not public.tla_session_allowed() then return false;end if;
 select * into s from tla_operations.module_state where module='admin_access';
 if not found or tla_operations.effective(s,statement_timestamp()) in ('read_only','maintenance','emergency') then return false;end if;
 s:=tla_operations.effective_scope(scope,'authenticated');
 return tla_operations.effective(s,statement_timestamp()) in ('online','notice');
end $$;
revoke all on function public.tla_operational_storage_write_allowed(text) from public,anon,authenticated,service_role;
grant execute on function public.tla_operational_storage_write_allowed(text) to authenticated;
create policy tla_v590_storage_insert on storage.objects as restrictive for insert to authenticated
 with check (public.tla_operational_storage_write_allowed(bucket_id));
create policy tla_v590_storage_update on storage.objects as restrictive for update to authenticated
 using (public.tla_operational_storage_write_allowed(bucket_id))
 with check (public.tla_operational_storage_write_allowed(bucket_id));
create policy tla_v590_storage_delete on storage.objects as restrictive for delete to authenticated
 using (public.tla_operational_storage_write_allowed(bucket_id));

-- Candidate scheduler wrapper. Bind existing jobs only after exact-schema rehearsal.
-- Run as the existing database owner; no grant to HTTP API roles.
create function tla_operations.run_scheduled(p_module text)
returns text language plpgsql security invoker set search_path='' as $$
declare s tla_operations.module_state; scopes text[]; seen int:=0; permitted boolean:=true;
begin
 if p_module is null or p_module not in ('automation','financeiro','notes') then raise exception using errcode='22023',message='Unknown scheduled module';end if;
 scopes:=case when p_module='automation' then array['automation','events_admin','events_public'] else array[p_module] end;
 select * into s from tla_operations.module_state where module='global' for share;
 if not found or tla_operations.effective(s,clock_timestamp())='emergency' then permitted:=false;end if;
 for s in select * from tla_operations.module_state where module=any(scopes) order by module for share loop
  seen:=seen+1;
  if tla_operations.effective(s,clock_timestamp()) not in ('online','notice') then permitted:=false;end if;
 end loop;
 if seen<>cardinality(scopes) then permitted:=false;end if;
 if not permitted then return 'paused';end if;
 begin
  case p_module
   when 'automation' then perform tla_automation.tick();
   when 'financeiro' then perform tla_finance.sync_reminders(statement_timestamp());
   when 'notes' then perform tla_notes.process_reminders(null::uuid);
  end case;
 exception when sqlstate 'PT503' then return 'paused';end;
 return 'executed';
end $$;
revoke all on function tla_operations.run_scheduled(text) from public,anon,authenticated,service_role;

commit;
