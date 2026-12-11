-- Definition-only comparison, never reads table rows. Finance objects intentionally excluded.
select md5(coalesce(string_agg(obj,E'\n' order by obj),''))
from (
 select n.nspname||'.'||c.relname||':'||c.relkind::text||':'||c.relrowsecurity::text||':'||coalesce(c.relacl::text,'') obj
 from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where (n.nspname='public' or n.nspname like 'tla_%') and n.nspname<>'tla_finance' and c.relname not like 'tla_finance_%'
 union all
 select n.nspname||'.'||c.relname||'.'||a.attname||':'||format_type(a.atttypid,a.atttypmod)||':'||a.attnotnull::text
 from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace
 where a.attnum>0 and not a.attisdropped and (n.nspname='public' or n.nspname like 'tla_%') and n.nspname<>'tla_finance' and c.relname not like 'tla_finance_%'
 union all
 select n.nspname||'.'||p.proname||':'||pg_get_function_identity_arguments(p.oid)||':'||pg_get_functiondef(p.oid)||':'||coalesce(p.proacl::text,'')
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where (n.nspname='public' or n.nspname like 'tla_%') and n.nspname<>'tla_finance' and p.proname not like 'tla_finance_%' and p.prokind in ('f','p')
 union all
 select n.nspname||'.'||c.relname||'.'||t.tgname||':'||pg_get_triggerdef(t.oid)
 from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal and (n.nspname='public' or n.nspname like 'tla_%') and n.nspname<>'tla_finance'
 union all
 select n.nspname||'.'||c.relname||'.'||k.conname||':'||pg_get_constraintdef(k.oid)
 from pg_constraint k join pg_class c on c.oid=k.conrelid join pg_namespace n on n.oid=c.relnamespace where (n.nspname='public' or n.nspname like 'tla_%') and n.nspname<>'tla_finance'
) q;
