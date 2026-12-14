-- V1.1.10 release gate. Only structural metadata, no sensitive row values.
do $$
declare n integer;bad integer;sig text;expected_auth text[]:=array[
  'public.tla_finance_confirmation_begin(text,uuid,jsonb)',
  'public.tla_finance_event_expenses(uuid)',
  'public.tla_finance_expense_page(text,date,uuid,text,date,uuid,integer)',
  'public.tla_finance_payment_list(uuid,date,date)',
  'public.tla_finance_payment_list_v119(uuid,date,date,boolean)',
  'public.tla_finance_commercial(text,jsonb)',
  'public.tla_finance_profile_read(uuid,uuid)',
  'public.tla_finance_reminders(text,uuid)',
  'public.tla_finance_revision()',
  'public.tla_finance_view(text,date)',
  'public.tla_finance_workbench_mutation(text,text,uuid,uuid,bigint,text,uuid,jsonb)',
  'public.tla_finance_beneficiary_save(uuid,uuid,bigint,jsonb)'
 ];expected_legacy text[]:=array[
  'public.tla_finance_catalog(text,text,uuid,bigint,jsonb)',
  'public.tla_finance_event(text,uuid,uuid,bigint,jsonb)',
  'public.tla_finance_expense(text,uuid,uuid,bigint,jsonb)',
  'public.tla_finance_plan(text,uuid,jsonb)',
  'public.tla_finance_profile(text,uuid,uuid,bigint,jsonb)'
 ];issuer text:='public.tla_finance_confirmation_issue(uuid,uuid)';
begin
 select count(*) into n from pg_class c join pg_namespace s on s.oid=c.relnamespace where s.nspname='tla_finance' and c.relkind='r';
 if n<>31 then raise exception 'FIN110_TABLE_COUNT: %',n;end if;
 select count(*) into bad from pg_class c join pg_namespace s on s.oid=c.relnamespace where s.nspname='tla_finance' and c.relkind='r' and (not c.relrowsecurity or has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE') or has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE') or has_table_privilege('service_role',c.oid,'SELECT,INSERT,UPDATE,DELETE'));
 if bad<>0 then raise exception 'FIN110_PRIVATE_TABLE_GRANTS: %',bad;end if;
 if has_schema_privilege('anon','tla_finance','USAGE') or has_schema_privilege('authenticated','tla_finance','USAGE') or has_schema_privilege('service_role','tla_finance','USAGE') then raise exception 'FIN110_PRIVATE_SCHEMA_GRANTS';end if;
 select count(*) into n from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname like 'tla_finance_%' and has_function_privilege('anon',p.oid,'EXECUTE');
 if n<>0 then raise exception 'FIN110_ANON_RPC_GRANTS: %',n;end if;
 select count(*) into n from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname like 'tla_finance_%' and has_function_privilege('authenticated',p.oid,'EXECUTE');
 if n<>cardinality(expected_auth) then raise exception 'FIN110_AUTH_RPC_COUNT: %',n;end if;
 foreach sig in array expected_auth loop
  if not has_function_privilege('authenticated',sig,'EXECUTE') or has_function_privilege('service_role',sig,'EXECUTE') then raise exception 'FIN110_AUTH_RPC_BOUNDARY';end if;
 end loop;
 foreach sig in array expected_legacy loop
  if has_function_privilege('authenticated',sig,'EXECUTE') or has_function_privilege('service_role',sig,'EXECUTE') then raise exception 'FIN110_LEGACY_RPC_BOUNDARY';end if;
 end loop;
 if not has_function_privilege('service_role',issuer,'EXECUTE') or has_function_privilege('authenticated',issuer,'EXECUTE') then raise exception 'FIN110_PROOF_ISSUER_GRANTS';end if;
 if exists(select from tla_finance.beneficiaries b where not exists(select from tla_finance.beneficiary_categories c where c.beneficiary_id=b.id and c.category_id=b.category_id) or not exists(select from tla_finance.beneficiary_methods m where m.beneficiary_id=b.id and m.method_id=b.method_id)) then raise exception 'FIN110_BACKFILL_PRIMARY_RELATIONS';end if;
end $$;
begin;
set local role authenticated;
do $$ begin
 begin perform public.tla_finance_view();raise exception 'FIN110_MISSING_SESSION_ACCEPTED';exception when insufficient_privilege then null;end;
end $$;
rollback;

do $$ begin
 if exists(select from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='tla_finance' and p.proname in ('income_json','income_snapshot','income_mutation','guard_income_method_type') and (has_function_privilege('anon',p.oid,'EXECUTE') or has_function_privilege('authenticated',p.oid,'EXECUTE') or has_function_privilege('service_role',p.oid,'EXECUTE'))) then raise exception 'FIN117_PRIVATE_INCOME_FUNCTION_GRANTS';end if;
end $$;

do $$ begin
 if not exists(select from pg_proc p where p.oid='public.tla_finance_payment_list_v119(uuid,date,date,boolean)'::regprocedure and p.prosecdef and p.proconfig @> array['search_path=""']::text[] and position('assert_super_admin' in pg_get_functiondef(p.oid))>0) then raise exception 'FIN119_RPC_SECURITY_CONTRACT';end if;
end $$;
begin;
set local role authenticated;
do $$ begin
 begin perform public.tla_finance_payment_list_v119(null,null,null,false);raise exception 'FIN119_MISSING_SESSION_ACCEPTED';exception when insufficient_privilege then null;end;
end $$;
rollback;

do $$ begin
 if has_function_privilege('authenticated','tla_finance.coin_receipt_reversed()','EXECUTE') or has_function_privilege('anon','tla_finance.coin_receipt_reversed()','EXECUTE') or has_function_privilege('service_role','tla_finance.coin_receipt_reversed()','EXECUTE') then raise exception 'FIN1110_PRIVATE_TRIGGER_GRANT';end if;
 if not exists(select from pg_proc p where p.oid='public.tla_finance_commercial(text,jsonb)'::regprocedure and p.prosecdef and p.proconfig @> array['search_path=""']::text[] and position('assert_super_admin' in pg_get_functiondef(p.oid))>0) then raise exception 'FIN1110_RPC_SECURITY_CONTRACT';end if;
end $$;
begin;
set local role authenticated;
do $$ begin
 begin perform public.tla_finance_commercial('read','{}');raise exception 'FIN1110_MISSING_SESSION_ACCEPTED';exception when insufficient_privilege then null;end;
end $$;
rollback;
