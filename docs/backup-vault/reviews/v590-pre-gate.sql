-- Exact-schema rehearsal only. No user data is required.
do $gate$
declare n int;
begin
 if to_regnamespace('tla_operations') is not null then raise exception 'V590_PREEXISTING_CONTROL_SCHEMA';end if;
 if md5(pg_get_functiondef('public.tla_security_begin(text,uuid)'::regprocedure))<>'7b35303746fae1a1ab1beee23ceed315' then raise exception 'V590_SECURITY_BEGIN_DRIFT';end if;
 if md5(pg_get_functiondef('public.tla_session_pre_request()'::regprocedure))<>'1d8f5c0a3a5ea39eda1e1c5c3a6301db' then raise exception 'V590_SESSION_HOOK_DRIFT';end if;
 if md5(pg_get_functiondef('public.tla_security_consume(uuid,text,uuid)'::regprocedure))<>'d0c9375270a95b53aa5b193540a83cc0' then raise exception 'V590_SECURITY_CONSUME_DRIFT';end if;
 if md5(pg_get_functiondef('public.tla_security_issue(uuid,uuid,text,uuid)'::regprocedure))<>'3500ccf719653a66aef166e399e7bb58' then raise exception 'V590_SECURITY_ISSUE_DRIFT';end if;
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
('public','tla_admin_event_view_prefs','events_admin')) as e(s,t,scope) join pg_namespace ns on ns.nspname=e.s join pg_class c on c.relnamespace=ns.oid and c.relname=e.t and c.relkind in ('r','p');
 if n<>63 then raise exception 'V590_TARGET_RELATION_DRIFT';end if;
 if exists(select from pg_trigger where tgname='tla_v590_maintenance_write') then raise exception 'V590_PREEXISTING_TRIGGER';end if;
 if to_regclass('storage.objects') is null then raise exception 'V590_STORAGE_SCHEMA_MISSING';end if;
 if to_regprocedure('tla_automation.tick()') is null or to_regprocedure('tla_finance.sync_reminders(timestamptz)') is null or to_regprocedure('tla_notes.process_reminders(uuid)') is null then raise exception 'V590_SCHEDULER_ENTRYPOINT_MISSING';end if;
end $gate$;
select 'V590_PRE_GATE_OK';
