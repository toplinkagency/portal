-- V5.9.0 protected pre-existing schema and ACL fingerprint.
with objects as (
 select 'function' kind,n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')' name,jsonb_build_array(case when n.nspname='public' and p.oid in ('public.tla_security_begin(text,uuid)'::regprocedure,'public.tla_session_pre_request()'::regprocedure) then 'REVIEWED_BODY_CHANGE' else pg_get_functiondef(p.oid) end,p.proacl::text,p.prosecdef,pg_get_userbyid(p.proowner)) value
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.prokind='f' and not(n.nspname='public' and p.proname in ('tla_operational_public_status','tla_operational_admin_status','tla_operational_module_status','tla_operational_change','tla_operational_api_guard','tla_operational_storage_write_allowed')) and (n.nspname='public' or (left(n.nspname,4)='tla_' and n.nspname<>'tla_operations'))
 union all
 select 'relation',n.nspname||'.'||c.relname,jsonb_build_array(c.relkind,c.relrowsecurity,c.relforcerowsecurity,c.relacl::text)
 from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind in ('r','p','v','m','S') and (n.nspname='public' or (left(n.nspname,4)='tla_' and n.nspname<>'tla_operations'))
 union all
 select 'policy',schemaname||'.'||tablename||'.'||policyname,jsonb_build_array(roles,cmd,qual,with_check,permissive)
 from pg_policies where policyname not in ('tla_v590_storage_insert','tla_v590_storage_update','tla_v590_storage_delete') and (schemaname in ('public','storage') or (left(schemaname,4)='tla_' and schemaname<>'tla_operations'))
 union all
 select 'constraint',n.nspname||'.'||c.relname||'.'||k.conname,jsonb_build_array(pg_get_constraintdef(k.oid))
 from pg_constraint k join pg_class c on c.oid=k.conrelid join pg_namespace n on n.oid=c.relnamespace where (n.nspname='public' or (left(n.nspname,4)='tla_' and n.nspname<>'tla_operations'))
 union all
 select 'column',n.nspname||'.'||c.relname||'.'||a.attname,jsonb_build_array(a.attnum,format_type(a.atttypid,a.atttypmod),a.attnotnull,pg_get_expr(d.adbin,d.adrelid),a.attidentity,a.attgenerated)
 from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace left join pg_attrdef d on d.adrelid=c.oid and d.adnum=a.attnum where c.relkind in ('r','p','v','m') and a.attnum>0 and not a.attisdropped and (n.nspname='public' or (left(n.nspname,4)='tla_' and n.nspname<>'tla_operations'))
 union all
 select 'trigger',n.nspname||'.'||c.relname||'.'||t.tgname,jsonb_build_array(pg_get_triggerdef(t.oid),t.tgenabled)
 from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal and t.tgname<>'tla_v590_maintenance_write' and (n.nspname='public' or (left(n.nspname,4)='tla_' and n.nspname<>'tla_operations'))
 )
select coalesce(jsonb_agg(to_jsonb(objects) order by kind,name,value),'[]'::jsonb) from objects;
