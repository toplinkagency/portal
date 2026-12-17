-- Disposable CI PostgreSQL only. No Supabase connection or production data.
\set ON_ERROR_STOP on
do $$
begin
 if not exists(select 1 from pg_class where oid='public.tla_backup_external_copies'::regclass and relrowsecurity) then raise exception 'RLS missing'; end if;
 if exists(select 1 from pg_policies where schemaname='public' and tablename='tla_backup_external_copies') then raise exception 'Unexpected client access policy'; end if;
 if has_table_privilege('anon','public.tla_backup_external_copies','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') or has_table_privilege('authenticated','public.tla_backup_external_copies','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') then raise exception 'Client ACL leak'; end if;
 if not has_table_privilege('service_role','public.tla_backup_external_copies','SELECT') or not has_table_privilege('service_role','public.tla_backup_external_copies','INSERT') then raise exception 'Server grants missing'; end if;
 if has_table_privilege('service_role','public.tla_backup_external_copies','UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') then raise exception 'Server mutation grants too broad'; end if;
end $$;
set role service_role;
insert into public.tla_backup_external_copies(repository,artifact_id,run_id,artifact_created_at,artifact_expires_at,zip_digest,confirmed_by,confirmed_at)
 values ('toplinkagency/portal-backups',100,200,'2026-12-17 01:00Z','2026-12-31 01:00Z','sha256:'||repeat('a',64),'00000000-0000-4000-8000-000000000001','2026-12-17 02:00Z')
 on conflict(repository,artifact_id) do nothing;
insert into public.tla_backup_external_copies(repository,artifact_id,run_id,artifact_created_at,artifact_expires_at,confirmed_by,confirmed_at)
 values ('toplinkagency/portal-backups',100,200,'2026-12-17 01:00Z','2026-12-31 01:00Z','00000000-0000-4000-8000-000000000002','2026-12-18 02:00Z')
 on conflict(repository,artifact_id) do nothing;
do $$
begin
 if (select count(*) from public.tla_backup_external_copies)<>1 then raise exception 'Duplicate attestation'; end if;
 if not exists(select 1 from public.tla_backup_external_copies where artifact_id=100 and confirmed_by='00000000-0000-4000-8000-000000000001' and confirmed_at='2026-12-17 02:00Z') then raise exception 'Attestation mutated'; end if;
 begin
  insert into public.tla_backup_external_copies(repository,artifact_id,run_id,artifact_created_at,artifact_expires_at,confirmed_by) values('toplinkagency/portal',101,201,now(),now()+interval '14 days','00000000-0000-4000-8000-000000000001');
  raise exception 'Public artifact accepted';
 exception when check_violation then null; end;
 begin
  update public.tla_backup_external_copies set confirmed_at=now();
  raise exception 'Server allowed update';
 exception when insufficient_privilege then null; end;
 begin
  delete from public.tla_backup_external_copies;
  raise exception 'Server allowed delete';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
set role anon;
do $$ begin
 begin perform 1 from public.tla_backup_external_copies; raise exception 'Anon read allowed';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
set role authenticated;
do $$ begin
 begin perform 1 from public.tla_backup_external_copies; raise exception 'Authenticated read allowed';
 exception when insufficient_privilege then null; end;
 begin insert into public.tla_backup_external_copies(repository,artifact_id,run_id,artifact_created_at,artifact_expires_at,confirmed_by) values('toplinkagency/portal-backups',999,999,now(),now()+interval '1 day','00000000-0000-4000-8000-000000000001'); raise exception 'Authenticated insert allowed';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'VAULT_ATTESTATION_ACL_AND_IDEMPOTENCY_OK' as result;
