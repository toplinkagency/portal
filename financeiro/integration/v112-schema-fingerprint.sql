-- Fingerprint function definitions except the two approved bodies, plus all application ACLs,
-- table constraints and RLS policies. No data values or raw SQL bodies are emitted.
select md5(coalesce(string_agg(
 n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||'):'||
 case when (n.nspname='public' and p.proname='tla_security_consume') or (n.nspname='tla_finance' and p.proname='consume_confirmation') then 'approved_body_change' else pg_get_functiondef(p.oid) end||
 ':'||coalesce(p.proacl::text,'default')||':'||p.prosecdef::text||':'||pg_get_userbyid(p.proowner),
 E'\n' order by n.nspname,p.proname,pg_get_function_identity_arguments(p.oid)),'')) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','tla_finance','tla_security','tla_notes') and p.prokind='f';
select md5(coalesce(string_agg(n.nspname||'.'||c.relname||':'||c.relrowsecurity::text||':'||c.relforcerowsecurity::text||':'||coalesce(c.relacl::text,'default'),E'\n' order by n.nspname,c.relname),'')) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','tla_finance','tla_security','tla_notes') and c.relkind in ('r','p','v','m','S');
select md5(coalesce(string_agg(schemaname||'.'||tablename||'.'||policyname||':'||roles::text||':'||cmd||':'||coalesce(qual,'')||':'||coalesce(with_check,''),E'\n' order by schemaname,tablename,policyname),'')) from pg_policies where schemaname in ('public','tla_finance','tla_security','tla_notes');
select md5(coalesce(string_agg(n.nspname||'.'||c.relname||'.'||k.conname||':'||pg_get_constraintdef(k.oid),E'\n' order by n.nspname,c.relname,k.conname),'')) from pg_constraint k join pg_class c on c.oid=k.conrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','tla_finance','tla_security','tla_notes');
