-- Run only against an isolated Supabase after applying both drafts.
-- Structural checks; session integration is a separate real Auth test.
begin;
do $$ begin
 if has_schema_privilege('authenticated','tla_finance','USAGE') or has_schema_privilege('anon','tla_finance','USAGE') then raise exception 'Private schema exposed'; end if;
 if has_function_privilege('anon','public.tla_finance_catalog(text,text,uuid,bigint,jsonb)','EXECUTE') then raise exception 'Anonymous RPC exposed'; end if;
 if not has_function_privilege('authenticated','public.tla_finance_catalog(text,text,uuid,bigint,jsonb)','EXECUTE') then raise exception 'Missing caller grant'; end if;
 if exists(select from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='tla_finance' and c.relkind='r' and not c.relrowsecurity) then raise exception 'Missing RLS'; end if;
 if (select count(*) from tla_finance.methods)<>7 or (select count(*) from tla_finance.categories)<>9 then raise exception 'Initial seed mismatch'; end if;
end $$;
set local role authenticated;
do $$ begin
 begin perform public.tla_finance_catalog('read');raise exception 'Unauthenticated claim permitted';exception when insufficient_privilege then null;end;
end $$;
rollback;
