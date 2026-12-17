-- Exact-schema disposable clone. All state changes below are rolled back.
begin;
do $gate$
declare n int; r text; f text; expected_names text[]:=array['global','events_public','events_admin','financeiro','notes','automation','admin_access'];
begin
 if (select count(*) from tla_operations.module_state)<>7 or exists(select from tla_operations.module_state where module<>all(expected_names) or mode<>'online' or revision<>1 or starts_at is not null or ends_at is not null or auto_resume) then raise exception 'V590_INITIAL_STATE';end if;
 if exists(select from tla_operations.history) then raise exception 'V590_INITIAL_AUDIT';end if;
 select count(*) into n from (values ('tla_finance','beneficiaries','financeiro'),
('tla_finance','beneficiary_categories','financeiro'),
('tla_finance','beneficiary_methods','financeiro'),
('tla_finance','categories','financeiro'),
('tla_finance','coin_cost_rates','financeiro'),
('tla_finance','coin_imports','financeiro'),
('tla_finance','coin_preferences','financeiro'),
('tla_finance','coin_price_tables','financeiro'),
('tla_finance','coin_sales','financeiro'),
('tla_finance','event_presentations','financeiro'),
('tla_finance','event_sponsors','financeiro'),
('tla_finance','expenses','financeiro'),
('tla_finance','financial_events','financeiro'),
('tla_finance','financial_partners','financeiro'),
('tla_finance','income_categories','financeiro'),
('tla_finance','income_entries','financeiro'),
('tla_finance','income_receipts','financeiro'),
('tla_finance','methods','financeiro'),
('tla_finance','payment_profiles','financeiro'),
('tla_finance','payments','financeiro'),
('tla_finance','prize_allocations','financeiro'),
('tla_finance','prize_movements','financeiro'),
('tla_finance','prize_reversals','financeiro'),
('tla_finance','reminders','financeiro'),
('tla_finance','requests','financeiro'),
('tla_finance','reversals','financeiro'),
('tla_finance','saved_fields','financeiro'),
('tla_finance','settings','financeiro'),
('tla_notes','attachments','notes'),
('tla_notes','document_tags','notes'),
('tla_notes','documents','notes'),
('tla_notes','notebooks','notes'),
('tla_notes','preferences','notes'),
('tla_notes','reminders','notes'),
('tla_notes','settings','notes'),
('tla_notes','tags','notes'),
('tla_notes','templates','notes'),
('tla_notes','versions','notes'),
('tla_automation','copies','automation'),
('tla_automation','engine','automation'),
('tla_automation','event_control','automation'),
('tla_automation','execution_results','automation'),
('tla_automation','new_closed_groups','automation'),
('tla_automation','notices','automation'),
('tla_automation','occupancy','automation'),
('tla_automation','operations','automation'),
('tla_automation','templates','automation'),
('public','events','events_shared'),
('public','event_rounds','events_shared'),
('public','event_slots','events_shared'),
('public','event_waitlist','events_shared'),
('public','registrations','events_shared'),
('public','round_category_access','events_shared'),
('tla_contact','waitlist_numbers','events_shared'),
('tla_requirement','declarations','events_shared'),
('tla_requirement','versions','events_shared'),
('tla_withdrawal','requests','events_shared'),
('tla_withdrawal','control','events_shared'),
('tla_withdrawal','confirmation_history','events_shared'),
('tla_sponsors','members','events_shared'),
('public','event_permissions','events_admin'),
('public','tla_event_asset_cleanup','events_admin'),
('public','tla_admin_event_view_prefs','events_admin')) as e(s,t,scope)
 join pg_namespace ns on ns.nspname=e.s join pg_class c on c.relnamespace=ns.oid and c.relname=e.t
 join pg_trigger tr on tr.tgrelid=c.oid and tr.tgname='tla_v590_maintenance_write'
 where not tr.tgisinternal and tr.tgenabled='O' and tr.tgfoid='tla_operations.guard_write()'::regprocedure and tr.tgtype=62 and encode(tr.tgargs,'escape')=e.scope||chr(92)||'000';
 -- BEFORE statement INSERT/UPDATE/DELETE/TRUNCATE has tgtype=62.
 if n<>63 or (select count(*) from pg_trigger where tgname='tla_v590_maintenance_write')<>63 then raise exception 'V590_TRIGGER_COVERAGE';end if;
 foreach r in array array['anon','authenticated','service_role'] loop
  if has_schema_privilege(r,'tla_operations','USAGE') or has_schema_privilege(r,'tla_operations','CREATE') then raise exception 'V590_PRIVATE_SCHEMA_ACL';end if;
  if has_table_privilege(r,'tla_operations.module_state','SELECT,INSERT,UPDATE,DELETE,TRUNCATE') or has_table_privilege(r,'tla_operations.history','SELECT,INSERT,UPDATE,DELETE,TRUNCATE') then raise exception 'V590_PRIVATE_TABLE_ACL';end if;
  if has_function_privilege(r,'tla_operations.run_scheduled(text)','EXECUTE') then raise exception 'V590_WORKER_ACL';end if;
 end loop;
 foreach f in array array['public.tla_operational_admin_status()','public.tla_operational_module_status(text)','public.tla_operational_change(text,text,text,text,timestamptz,timestamptz,boolean,bigint,text,uuid)'] loop
  if has_function_privilege('anon',f,'EXECUTE') or has_function_privilege('service_role',f,'EXECUTE') or not has_function_privilege('authenticated',f,'EXECUTE') then raise exception 'V590_CONTROL_RPC_ACL';end if;
 end loop;
 if not has_function_privilege('anon','public.tla_operational_public_status()','EXECUTE') or has_function_privilege('service_role','public.tla_operational_public_status()','EXECUTE') then raise exception 'V590_PUBLIC_STATUS_ACL';end if;
 if (select count(*) from pg_class where oid in ('tla_operations.module_state'::regclass,'tla_operations.history'::regclass) and relrowsecurity)<>2 then raise exception 'V590_RLS';end if;
 if (select count(*) from pg_policies where schemaname='storage' and tablename='objects' and policyname in ('tla_v590_storage_insert','tla_v590_storage_update','tla_v590_storage_delete') and permissive='RESTRICTIVE' and roles=array['authenticated']::name[])<>3 then raise exception 'V590_STORAGE_BOUNDARY';end if;
end $gate$;
set local role anon;
do $gate$ declare j jsonb;begin
 j:=public.tla_operational_public_status();
 if j->>'mode'<>'online' or j ? 'history' or j ? 'actor' or j ? 'reason' then raise exception 'V590_PUBLIC_PROJECTION';end if;
 begin perform public.tla_operational_admin_status();raise exception 'V590_ANON_CONTROL';exception when insufficient_privilege then null;end;
end $gate$;
reset role;
update tla_operations.module_state set mode='emergency' where module='global';
do $gate$ begin
 begin update public.events set id=id where false;raise exception 'V590_GLOBAL_EVENT_WRITE';exception when sqlstate 'PT503' then null;end;
 begin update tla_notes.documents set id=id where false;raise exception 'V590_GLOBAL_NOTES_WRITE';exception when sqlstate 'PT503' then null;end;
 begin update tla_finance.expenses set id=id where false;raise exception 'V590_GLOBAL_FINANCE_WRITE';exception when sqlstate 'PT503' then null;end;
 if tla_operations.run_scheduled('automation')<>'paused' or tla_operations.run_scheduled('financeiro')<>'paused' or tla_operations.run_scheduled('notes')<>'paused' then raise exception 'V590_GLOBAL_SCHEDULER';end if;
 if public.tla_operational_public_status()->>'mode'<>'emergency' then raise exception 'V590_GLOBAL_PROJECTION';end if;
end $gate$;
rollback;
select 'V590_POST_GATE_OK';
