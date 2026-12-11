-- Execute only on an isolated database after applying the foundation migration.
begin;
do $$
declare t text; r text;
begin
  if (select enabled from tla_notes.settings where singleton) is distinct from false then
    raise exception 'Notes must start disabled';
  end if;
  foreach r in array array['anon','authenticated'] loop
    if has_schema_privilege(r,'tla_notes','USAGE') then
      raise exception 'Unexpected schema access: %',r;
    end if;
    foreach t in array array['settings','notebooks','documents','tags','document_tags','versions','templates','preferences'] loop
      if has_table_privilege(r,'tla_notes.'||t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') then
        raise exception 'Unexpected table privilege: % %',r,t;
      end if;
      if not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='tla_notes' and c.relname=t and c.relrowsecurity) then
        raise exception 'RLS missing: %',t;
      end if;
    end loop;
  end loop;
  if (select count(*) from pg_constraint where connamespace='tla_notes'::regnamespace and contype='f' and array_length(conkey,1)=2) < 5 then
    raise exception 'Owner-scoped foreign keys missing';
  end if;
end $$;
rollback;
