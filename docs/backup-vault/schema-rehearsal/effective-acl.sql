-- Effective privileges in the production Finance and attestation scope; no data rows.
with roles(role) as (values ('anon'),('authenticated'),('service_role')),
 objects as (
 select 'schema' as kind,n.nspname as name,r.role,jsonb_build_array(has_schema_privilege(r.role,n.oid,'USAGE'),has_schema_privilege(r.role,n.oid,'CREATE')) as grants
 from pg_namespace n cross join roles r where n.nspname='tla_finance'
 union all
 select 'relation',n.nspname||'.'||c.relname,r.role,jsonb_build_array(c.relrowsecurity,c.relforcerowsecurity,has_table_privilege(r.role,c.oid,'SELECT'),has_table_privilege(r.role,c.oid,'INSERT'),has_table_privilege(r.role,c.oid,'UPDATE'),has_table_privilege(r.role,c.oid,'DELETE'),has_table_privilege(r.role,c.oid,'TRUNCATE'),has_table_privilege(r.role,c.oid,'REFERENCES'),has_table_privilege(r.role,c.oid,'TRIGGER'))
 from pg_class c join pg_namespace n on n.oid=c.relnamespace cross join roles r where c.relkind in ('r','p','v','m') and (n.nspname='tla_finance' or (n.nspname='public' and c.relname='tla_backup_external_copies'))
 union all
 select 'function',n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')',r.role,jsonb_build_array(has_function_privilege(r.role,p.oid,'EXECUTE'),p.prosecdef,p.proconfig)
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace cross join roles r where (n.nspname='public' and (left(p.proname,12)='tla_finance_' or p.proname='tla_security_consume')) or (n.nspname='tla_finance' and p.proname='consume_confirmation')
 )
select coalesce(jsonb_agg(to_jsonb(objects) order by kind,name,role),'[]'::jsonb) from objects;
