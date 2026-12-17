-- Read-only metadata export. Generated DDL is applied ONLY to a disposable local clone.
-- Supabase local default privileges can differ from production after schema-only replay.
-- Fail closed on unfamiliar ACLs instead of silently ignoring them.
do $$
begin
 if exists(
  select from pg_namespace n cross join lateral aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a
  where n.nspname='tla_finance' and (a.grantor<>n.nspowner or a.grantee not in (0,n.nspowner,'anon'::regrole::oid,'authenticated'::regrole::oid,'service_role'::regrole::oid))
 ) or exists(
  select from pg_class c join pg_namespace n on n.oid=c.relnamespace
  cross join lateral aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
  where c.relkind in ('r','p','v','m') and (n.nspname='tla_finance' or (n.nspname='public' and c.relname='tla_backup_external_copies'))
   and (a.grantor<>c.relowner or a.grantee not in (0,c.relowner,'anon'::regrole::oid,'authenticated'::regrole::oid,'service_role'::regrole::oid)
    or (a.grantee<>c.relowner and a.privilege_type not in ('SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN')))
 ) or exists(
  select from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace
  where a.attnum>0 and not a.attisdropped and a.attacl is not null
   and c.relkind in ('r','p','v','m') and (n.nspname='tla_finance' or (n.nspname='public' and c.relname='tla_backup_external_copies'))
 ) then raise exception 'REHEARSAL_UNEXPECTED_RELATION_ACL'; end if;
end $$;
with objects as (
 select 'schema' as kind,format('%I',n.nspname) as obj,n.nspowner as owner_oid,coalesce(n.nspacl,acldefault('n',n.nspowner)) as acl
 from pg_namespace n where n.nspname='tla_finance'
 union all
 select 'table',format('%I.%I',n.nspname,c.relname),c.relowner,coalesce(c.relacl,acldefault('r',c.relowner))
 from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where c.relkind in ('r','p','v','m') and (n.nspname='tla_finance' or (n.nspname='public' and c.relname='tla_backup_external_copies'))
), statements as (
 select kind,obj,0 as phase,format('revoke all on %s %s from PUBLIC,anon,authenticated,service_role;',kind,obj) as ddl from objects
 union all
 select kind,obj,1,format('grant %s on %s %s to %s%s;',a.privilege_type,kind,obj,
  case when a.grantee=0 then 'PUBLIC' else quote_ident(pg_get_userbyid(a.grantee)) end,
  case when a.is_grantable then ' with grant option' else '' end)
 from objects cross join lateral aclexplode(acl) a where a.grantee<>owner_oid
)
select ddl from statements order by phase,kind,obj,ddl;
