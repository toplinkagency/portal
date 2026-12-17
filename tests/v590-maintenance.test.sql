\set ON_ERROR_STOP on
do $$ begin
 if (select count(*) from tla_operations.module_state)<>7 then raise exception 'missing modules';end if;
 if (select count(*) from pg_trigger where tgname='tla_v590_maintenance_write' and not tgisinternal)<>63 then raise exception 'coverage mismatch';end if;
 if has_schema_privilege('anon','tla_operations','USAGE') or has_schema_privilege('authenticated','tla_operations','USAGE') or has_schema_privilege('service_role','tla_operations','USAGE') then raise exception 'private schema exposed';end if;
 if has_function_privilege('anon','public.tla_operational_admin_status()','EXECUTE') then raise exception 'admin read exposed';end if;
 if has_function_privilege('anon','public.tla_operational_change(text,text,text,text,timestamptz,timestamptz,boolean,bigint,text,uuid)','EXECUTE') then raise exception 'anon write exposed';end if;
end $$;
set role anon;
do $$ declare j jsonb;begin
 j:=public.tla_operational_public_status();
 if j->>'mode'<>'online' or j ? 'reason' or j ? 'history' or j ? 'actor' then raise exception 'public projection';end if;
 begin perform public.tla_operational_admin_status();raise exception 'anonymous admin status allowed';exception when insufficient_privilege then null;end;
end $$;
reset role;
select set_config('tla.fixture_actor','00000000-0000-4000-8000-000000000002',false),set_config('tla.fixture_session','valid',false);
set role authenticated;
do $$ begin
 begin perform public.tla_operational_admin_status();raise exception 'admin role accepted';exception when insufficient_privilege then null;end;
 begin perform public.tla_security_begin('maintenance_change',auth.uid());raise exception 'admin proof allowed';exception when insufficient_privilege then null;end;
end $$;
reset role;
select set_config('tla.fixture_actor','00000000-0000-4000-8000-000000000001',false),set_config('tla.fixture_session','invalid',false);
set role authenticated;
do $$ begin
 begin perform public.tla_operational_admin_status();raise exception 'invalid session allowed';exception when insufficient_privilege then null;end;
end $$;
reset role;
select set_config('tla.fixture_session','valid',false);
insert into tla_security.proofs values ('00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000001','maintenance_change','00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000001','maintenance_change','00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000001','maintenance_change','00000000-0000-4000-8000-000000000001');
set role authenticated;
do $$ begin
 if jsonb_array_length(public.tla_operational_admin_status()->'states')<>7 then raise exception 'super status missing';end if;
 perform public.tla_security_begin('maintenance_change',auth.uid());
 begin perform public.tla_operational_change('financeiro','read_only','Teste','Teste',null,null,false,1,'Teste',null);raise exception 'null proof allowed';exception when insufficient_privilege then null;end;
 perform public.tla_operational_change('financeiro','read_only','Teste','Teste',null,null,false,1,'Teste','00000000-0000-4000-8000-000000000010');
 begin insert into tla_finance.expenses values(1);raise exception 'finance write allowed';exception when sqlstate 'PT503' then null;end;
 insert into tla_notes.notebooks values(1);
 insert into public.registrations values(1);
 begin perform public.tla_operational_change('financeiro','online','Teste','Teste',null,null,false,2,'Teste','00000000-0000-4000-8000-000000000010');raise exception 'replayed proof accepted';exception when insufficient_privilege then null;end;
 begin perform public.tla_operational_change('global','emergency','Teste','Teste',null,null,false,99,'Teste','00000000-0000-4000-8000-000000000011');raise exception 'stale revision accepted';exception when serialization_failure then null;end;
 perform public.tla_operational_change('global','emergency','Teste','Teste',null,clock_timestamp()+interval '1 minute',false,1,'Teste','00000000-0000-4000-8000-000000000011');
 begin insert into tla_notes.notebooks values(2);raise exception 'global notes write allowed';exception when sqlstate 'PT503' then null;end;
 begin insert into public.registrations values(2);raise exception 'global public write allowed';exception when sqlstate 'PT503' then null;end;
 if public.tla_operational_public_status()->>'mode'<>'emergency' then raise exception 'global status missing';end if;
 if jsonb_array_length(public.tla_operational_admin_status()->'history')<>2 then raise exception 'audit missing';end if;
end $$;
reset role;
set role service_role;
insert into public.tla_backup_external_copies values(1);
do $$ begin
 begin insert into tla_finance.expenses values(2);raise exception 'service-role write allowed';exception when sqlstate 'PT503' then null;end;
end $$;
reset role;
set role authenticated;
select public.tla_operational_change('global','online','Teste','Teste',null,null,false,2,'Retomar','00000000-0000-4000-8000-000000000012');
insert into public.registrations values(3);
reset role;
-- Operator-only schedule simulation; no wall-clock waits.
update tla_operations.module_state set mode='maintenance',starts_at=clock_timestamp()+interval '1 hour',ends_at=clock_timestamp()+interval '2 hours',auto_resume=true where module='events_public';
do $$ begin
 if public.tla_operational_public_status()->>'mode'<>'online' then raise exception 'future schedule activated early';end if;
end $$;
update tla_operations.module_state set starts_at=clock_timestamp()-interval '2 hours',ends_at=clock_timestamp()-interval '1 hour' where module='events_public';
do $$ begin
 if public.tla_operational_public_status()->>'mode'<>'online' then raise exception 'auto-resume failed';end if;
end $$;
update tla_operations.module_state set mode='maintenance',starts_at=null,ends_at=null,auto_resume=false where module='events_public';
do $$ begin
 begin insert into public.registrations values(4);raise exception 'shared writes not blocked';exception when sqlstate 'PT503' then null;end;
end $$;
-- Exercise actual selected roles and the pre-request hook in the disposable fixture.
set role service_role;
select set_config('request.path','/rpc/tla_public_catalog',false);
do $$ begin
 begin perform public.tla_session_pre_request();raise exception 'public read allowed';exception when sqlstate 'PT503' then null;end;
end $$;
reset role;
set role authenticated;
select set_config('request.path','/rpc/tla_admin_list_registrations',false);
do $$ begin
 perform public.tla_session_pre_request();
 insert into public.registrations values(5);
 if public.tla_operational_module_status('events_admin')->>'mode'<>'online' then raise exception 'admin scope incorrectly blocked';end if;
end $$;
reset role;
update tla_operations.module_state set mode='online' where module='events_public';
update tla_operations.module_state set mode='maintenance' where module='events_admin';
set role service_role;
select set_config('request.path','/rpc/tla_sponsor_register',false);
select public.tla_session_pre_request();
insert into public.registrations values(6);
reset role;
set role authenticated;
select set_config('request.path','/rpc/tla_admin_list_registrations',false);
do $$ begin
 begin perform public.tla_session_pre_request();raise exception 'admin read allowed';exception when sqlstate 'PT503' then null;end;
end $$;
select set_config('request.path','/rpc/tla_operational_admin_status',false);
select public.tla_session_pre_request();
reset role;
update tla_operations.module_state set mode='maintenance' where module='admin_access';
set role authenticated;
select set_config('request.path','/rpc/tla_notes_read',false);
do $$ begin
 begin perform public.tla_session_pre_request();raise exception 'admin access maintenance bypassed';exception when sqlstate 'PT503' then null;end;
 if public.tla_operational_module_status('notes')->>'mode'<>'maintenance' then raise exception 'admin access status mismatch';end if;
end $$;
select set_config('request.path','/rpc/tla_operational_change',false);
select public.tla_session_pre_request();
select set_config('tla.fixture_session','invalid',false);
do $$ begin
 begin perform public.tla_session_pre_request();raise exception 'session bypassed';exception when sqlstate 'PT401' then null;end;
end $$;
reset role;
-- Storage RLS must narrow existing grants, without affecting public asset visibility.
select set_config('tla.fixture_session','valid',false);
select set_config('tla.fixture_actor','00000000-0000-4000-8000-000000000002',false);
update tla_operations.module_state set mode='online' where module in ('admin_access','events_admin','notes','global');
set role authenticated;
do $$ begin
 if public.tla_operational_module_status('notes')->>'mode'<>'online' then raise exception 'organizer notes status denied';end if;
 begin perform public.tla_operational_module_status('financeiro');raise exception 'organizer finance status allowed';exception when insufficient_privilege then null;end;
end $$;
insert into storage.objects values(1,'tla-event-banners');
reset role;
update tla_operations.module_state set mode='read_only' where module='events_admin';
set role authenticated;
do $$ declare affected int;begin
 begin insert into storage.objects values(2,'tla-event-banners');raise exception 'read-only storage insert allowed';exception when insufficient_privilege then null;end;
 update storage.objects set bucket_id='tla-event-banners' where id=1;get diagnostics affected=row_count;
 if affected<>0 then raise exception 'read-only storage update allowed';end if;
 delete from storage.objects where id=1;get diagnostics affected=row_count;
 if affected<>0 then raise exception 'read-only storage delete allowed';end if;
 if not exists(select 1 from storage.objects where id=1) then raise exception 'asset read unexpectedly denied';end if;
 insert into storage.objects values(3,'tla-notes-private');
end $$;
reset role;
update tla_operations.module_state set mode='emergency' where module='global';
set role authenticated;
do $$ begin
 begin insert into storage.objects values(4,'tla-notes-private');raise exception 'emergency storage write allowed';exception when insufficient_privilege then null;end;
end $$;
reset role;
-- Scheduler must skip restricted business work and resume without changing cron.
update tla_operations.module_state set mode='online';
do $$ begin
 if tla_operations.run_scheduled('automation')<>'executed' then raise exception 'online automation not run';end if;
 if tla_operations.run_scheduled('financeiro')<>'executed' then raise exception 'online finance not run';end if;
 if tla_operations.run_scheduled('notes')<>'executed' then raise exception 'online notes not run';end if;
end $$;
update tla_operations.module_state set mode='read_only' where module='financeiro';
update tla_operations.module_state set mode='maintenance' where module='events_public';
do $$ begin
 if tla_operations.run_scheduled('automation')<>'paused' then raise exception 'automation not paused';end if;
 if tla_operations.run_scheduled('financeiro')<>'paused' then raise exception 'finance not paused';end if;
 if tla_operations.run_scheduled('notes')<>'executed' then raise exception 'independent notes blocked';end if;
end $$;
update tla_operations.module_state set mode='emergency' where module='global';
do $$ begin
 if tla_operations.run_scheduled('automation')<>'paused' or tla_operations.run_scheduled('financeiro')<>'paused' or tla_operations.run_scheduled('notes')<>'paused' then raise exception 'global worker pause failed';end if;
 if (select count(*) from public.v590_worker_calls)<>4 then raise exception 'unexpected scheduler side effect';end if;
end $$;
update tla_operations.module_state set mode='online';
do $$ begin
 if tla_operations.run_scheduled('financeiro')<>'executed' then raise exception 'scheduler resume failed';end if;
end $$;
\echo V590_MAINTENANCE_FIXTURE_OK
