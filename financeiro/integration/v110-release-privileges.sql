-- Apply only after all finance drafts. Checks metadata without reading production financial records.
do $$
declare n int;bad int;
begin
 select count(*) into n from pg_class c join pg_namespace s on s.oid=c.relnamespace where s.nspname='tla_finance' and c.relkind='r';
 if n<>21 then raise exception 'Unexpected financial table count';end if;
 select count(*) into bad from pg_class c join pg_namespace s on s.oid=c.relnamespace where s.nspname='tla_finance' and c.relkind='r' and (not c.relrowsecurity or has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE') or has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE') or has_table_privilege('service_role',c.oid,'SELECT,INSERT,UPDATE,DELETE'));
 if bad<>0 then raise exception 'Private financial table protection failed';end if;
 if has_schema_privilege('anon','tla_finance','USAGE') or has_schema_privilege('authenticated','tla_finance','USAGE') or has_schema_privilege('service_role','tla_finance','USAGE') then raise exception 'Private schema exposed';end if;
 select count(*) into bad from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname like 'tla_finance_%' and has_function_privilege('anon',p.oid,'EXECUTE');
 if bad<>0 then raise exception 'Anonymous finance RPC grant';end if;
 select count(*) into n from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname like 'tla_finance_%' and has_function_privilege('authenticated',p.oid,'EXECUTE');
 if n<>10 then raise exception 'Unexpected authenticated RPC count: %',n;end if;
 if not has_function_privilege('service_role','public.tla_finance_confirmation_issue(uuid,uuid)','EXECUTE') or has_function_privilege('authenticated','public.tla_finance_confirmation_issue(uuid,uuid)','EXECUTE') then raise exception 'Confirmation issuance grants';end if;
 if not has_function_privilege('authenticated','public.tla_finance_beneficiary_save(uuid,uuid,bigint,jsonb)','EXECUTE') then raise exception 'Missing beneficiary RPC grant';end if;
 if exists(select from tla_finance.beneficiaries b where not exists(select from tla_finance.beneficiary_categories c where c.beneficiary_id=b.id and c.category_id=b.category_id) or not exists(select from tla_finance.beneficiary_methods m where m.beneficiary_id=b.id and m.method_id=b.method_id)) then raise exception 'Primary relationship missing';end if;
end $$;
-- An authenticated role without a live Auth session must still be denied.
begin;
set local role authenticated;
do $$ begin
 begin perform public.tla_finance_view();raise exception 'Missing session accepted';exception when insufficient_privilege then null;end;
end $$;
rollback;
