-- Run on production read-only; output is SQL for a disposable local clone ONLY.
-- Match the existing 16 public Finance RPCs plus the two changed authorization gates.
-- Reconstruct direct EXECUTE grants by first removing clone default grants and then
-- adding the actual live role grants. The gate independently verifies effective access.
do $$
declare n integer;
begin
 select count(*) into n from pg_proc p join pg_namespace s on s.oid=p.pronamespace
 where (s.nspname='public' and (p.proname like 'tla_finance_%' or p.proname='tla_security_consume'))
 or (s.nspname='tla_finance' and p.proname='consume_confirmation');
 if n<>18 then raise exception 'Unexpected RPC inventory';end if;
 if exists(select from pg_proc p join pg_namespace s on s.oid=p.pronamespace
 cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
 where ((s.nspname='public' and (p.proname like 'tla_finance_%' or p.proname='tla_security_consume'))
 or (s.nspname='tla_finance' and p.proname='consume_confirmation'))
 and (a.grantor<>p.proowner or a.grantee not in (0,p.proowner,'anon'::regrole::oid,'authenticated'::regrole::oid,'service_role'::regrole::oid))) then
 raise exception 'Unexpected grantor or grantee in production RPC ACL';end if;
end $$;
with funcs as (
 select p.*,format('%I.%I(%s)',s.nspname,p.proname,pg_get_function_identity_arguments(p.oid)) as sig
 from pg_proc p join pg_namespace s on s.oid=p.pronamespace
 where (s.nspname='public' and (p.proname like 'tla_finance_%' or p.proname='tla_security_consume'))
 or (s.nspname='tla_finance' and p.proname='consume_confirmation')
), statements as (
 select sig,0 as phase,format('revoke all on function %s from public,anon,authenticated,service_role;',sig) as ddl from funcs
 union all
 select sig,1,format('grant execute on function %s to %s%s;',sig,case when a.grantee=0 then 'PUBLIC' else quote_ident(pg_get_userbyid(a.grantee)) end,case when a.is_grantable then ' with grant option' else '' end)
 from funcs cross join lateral aclexplode(coalesce(proacl,acldefault('f',proowner))) a
 where a.grantee<>proowner and a.privilege_type='EXECUTE'
)
select ddl from statements order by phase,sig,ddl;
