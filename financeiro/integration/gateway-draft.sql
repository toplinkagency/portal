-- Financeiro alpha.2: development only. Apply schema-draft.sql first, in a disposable Supabase.
begin;
-- Keep catalogs private; the only client entry point is the checked RPC below.
alter table tla_finance.beneficiaries alter column category_id set not null, alter column method_id set not null;
create or replace function tla_finance.snapshot() returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object(
 'methods',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'name',m.name,'type',m.value_type,'active',m.archived_at is null,'version',m.version::text,'usage',(select count(*) from tla_finance.beneficiaries b where b.method_id=m.id)) order by m.name,m.id) from tla_finance.methods m),'[]'::jsonb),
 'categories',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'description',coalesce(c.description,''),'active',c.archived_at is null,'version',c.version::text,'usage',(select count(*) from tla_finance.beneficiaries b where b.category_id=c.id)) order by c.name,c.id) from tla_finance.categories c),'[]'::jsonb),
 'beneficiaries',coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'name',b.name,'poppo',coalesce(b.poppo_id,''),'categoryId',b.category_id,'methodId',b.method_id,'active',b.archived_at is null,'version',b.version::text) order by b.name,b.id) from tla_finance.beneficiaries b),'[]'::jsonb),
 'settings',(select jsonb_build_object('coinsPerUsd',coins_per_usd::text,'payableAfterDays',payable_after_days,'dueAfterDays',due_after_days,'reminderLeadDays',reminder_lead_days,'reminderTime',to_char(reminder_time,'HH24:MI'),'version',version::text) from tla_finance.settings where singleton));
$$;
revoke all on function tla_finance.snapshot() from public,anon,authenticated,service_role;

create function public.tla_finance_catalog(p_action text,p_kind text default null,p_id uuid default null,p_expected bigint default null,p_values jsonb default '{}'::jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
 v_before jsonb; v_after jsonb; v_name text; v_type text; v_desc text; v_poppo text; v_cat uuid; v_method uuid;
 v_version bigint; v_id uuid; v_rate numeric; v_start int; v_due int; v_lead int; v_time time;
begin
 perform tla_finance.assert_super_admin();
 if p_action='read' then return tla_finance.snapshot(); end if;
 if p_action is null or p_action not in ('add','edit','archive','restore','delete','settings') then raise invalid_parameter_value; end if;
 if p_values is null or jsonb_typeof(p_values)<>'object' or octet_length(p_values::text)>8192 then raise invalid_parameter_value; end if;
 -- Serialize catalog writes and cross-reference changes, including archival/deletion races.
 perform pg_advisory_xact_lock(173951,1);
 if p_action='settings' then
   select to_jsonb(s),s.version into v_before,v_version from tla_finance.settings s where singleton for update;
   if v_version is distinct from p_expected then raise exception using errcode='40001',message='FINANCE_CONFLICT'; end if;
   if coalesce(p_values->>'coinsPerUsd','') !~ '^[0-9]{1,14}([.][0-9]{1,6})?$' or
      coalesce(p_values->>'payableAfterDays','') !~ '^[0-9]{1,3}$' or
      coalesce(p_values->>'dueAfterDays','') !~ '^[0-9]{1,3}$' or
      coalesce(p_values->>'reminderLeadDays','') !~ '^[0-9]{1,3}$' or
      coalesce(p_values->>'reminderTime','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise invalid_parameter_value; end if;
   v_rate:=(p_values->>'coinsPerUsd')::numeric;v_start:=(p_values->>'payableAfterDays')::int;v_due:=(p_values->>'dueAfterDays')::int;v_lead:=(p_values->>'reminderLeadDays')::int;v_time:=(p_values->>'reminderTime')::time;
   if v_rate<=0 or v_start>365 or v_due>365 or v_due<v_start or v_lead>365 then raise invalid_parameter_value; end if;
   update tla_finance.settings s set coins_per_usd=v_rate,payable_after_days=v_start,due_after_days=v_due,reminder_lead_days=v_lead,reminder_time=v_time,version=s.version+1,updated_at=clock_timestamp() where singleton returning to_jsonb(s) into v_after;
   insert into tla_finance.audit(actor,action,entity,before_state,after_state) values(auth.uid(),'settings','settings',v_before,v_after);
   return tla_finance.snapshot();
 end if;
 if p_kind is null or p_kind not in ('methods','categories','beneficiaries') then raise invalid_parameter_value; end if;
 if p_action='add' then
   if p_id is not null or p_expected is not null then raise invalid_parameter_value; end if;
   v_id:=gen_random_uuid();
 else
   if p_id is null or p_expected is null then raise invalid_parameter_value; end if;
   v_id:=p_id;
   -- p_kind is strictly allowlisted above; identifiers are quoted.
   execute format('select to_jsonb(t),version from tla_finance.%I t where id=$1 for update',p_kind) into v_before,v_version using v_id;
   if v_before is null then raise exception using errcode='P0002',message='FINANCE_NOT_FOUND'; end if;
   if v_version is distinct from p_expected then raise exception using errcode='40001',message='FINANCE_CONFLICT'; end if;
 end if;
 if p_action in ('add','edit') then
   v_name:=btrim(regexp_replace(coalesce(p_values->>'name',''),'[[:space:]]+',' ','g'));
   if length(v_name) not between 1 and 100 then raise invalid_parameter_value; end if;
   if p_kind='methods' then
     v_type:=p_values->>'type';
     if v_type is null or v_type not in ('money','coins') then raise invalid_parameter_value; end if;
     if p_action='edit' and v_type is distinct from (v_before->>'value_type') and exists(select from tla_finance.beneficiaries where method_id=v_id) then raise exception using errcode='23503',message='FINANCE_IN_USE'; end if;
     if p_action='add' then insert into tla_finance.methods(id,name,value_type) values(v_id,v_name,v_type);
     else update tla_finance.methods set name=v_name,value_type=v_type,version=version+1,updated_at=clock_timestamp() where id=v_id; end if;
   elsif p_kind='categories' then
     v_desc:=nullif(btrim(coalesce(p_values->>'description','')),'');
     if length(v_desc)>300 then raise invalid_parameter_value; end if;
     if p_action='add' then insert into tla_finance.categories(id,name,description) values(v_id,v_name,v_desc);
     else update tla_finance.categories set name=v_name,description=v_desc,version=version+1,updated_at=clock_timestamp() where id=v_id; end if;
   else
     v_poppo:=nullif(btrim(coalesce(p_values->>'poppo','')),'');
     v_cat:=(p_values->>'categoryId')::uuid;v_method:=(p_values->>'methodId')::uuid;
     if v_poppo is not null and v_poppo !~ '^[0-9]{1,30}$' then raise invalid_parameter_value; end if;
     if not exists(select from tla_finance.categories where id=v_cat and (archived_at is null or id=(v_before->>'category_id')::uuid))
        or not exists(select from tla_finance.methods where id=v_method and (archived_at is null or id=(v_before->>'method_id')::uuid)) then raise exception using errcode='22023',message='FINANCE_INACTIVE_REFERENCE'; end if;
     if p_action='add' then insert into tla_finance.beneficiaries(id,name,poppo_id,category_id,method_id) values(v_id,v_name,v_poppo,v_cat,v_method);
     else update tla_finance.beneficiaries set name=v_name,poppo_id=v_poppo,category_id=v_cat,method_id=v_method,version=version+1,updated_at=clock_timestamp() where id=v_id; end if;
   end if;
 elsif p_action='delete' then
   if (p_kind='methods' and exists(select from tla_finance.beneficiaries where method_id=v_id))
     or (p_kind='categories' and exists(select from tla_finance.beneficiaries where category_id=v_id)) then raise exception using errcode='23503',message='FINANCE_IN_USE'; end if;
   execute format('delete from tla_finance.%I where id=$1',p_kind) using v_id;
 else
   if p_action='restore' and p_kind='beneficiaries' and
      (not exists(select from tla_finance.categories where id=(v_before->>'category_id')::uuid and archived_at is null)
      or not exists(select from tla_finance.methods where id=(v_before->>'method_id')::uuid and archived_at is null)) then raise exception using errcode='22023',message='FINANCE_INACTIVE_REFERENCE'; end if;
   execute format('update tla_finance.%I set archived_at=$2,version=version+1,updated_at=clock_timestamp() where id=$1',p_kind) using v_id,case when p_action='archive' then clock_timestamp() else null::timestamptz end;
 end if;
 if p_action<>'delete' then execute format('select to_jsonb(t) from tla_finance.%I t where id=$1',p_kind) into v_after using v_id; end if;
 insert into tla_finance.audit(actor,action,entity,entity_id,before_state,after_state) values(auth.uid(),p_action,p_kind,v_id,v_before,v_after);
 return tla_finance.snapshot();
end $$;
revoke all on function public.tla_finance_catalog(text,text,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.tla_finance_catalog(text,text,uuid,bigint,jsonb) to authenticated;
commit;
