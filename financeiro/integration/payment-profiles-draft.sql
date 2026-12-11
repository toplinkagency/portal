-- Development only. Apply after events-draft.sql.
begin;
alter table tla_finance.methods add column detail_kind text not null default 'custom' check(detail_kind in ('pix','revolut','paypal','wise','mbway','bank','poppo','custom'));
update tla_finance.methods set detail_kind=case name when 'PIX' then 'pix' when 'Revolut' then 'revolut' when 'PayPal' then 'paypal' when 'Wise' then 'wise' when 'MB WAY' then 'mbway' when 'Transferência bancária' then 'bank' when 'Moedas Poppo' then 'poppo' else 'custom' end;
create table tla_finance.payment_profiles (
 id uuid primary key default gen_random_uuid(),
 beneficiary_id uuid not null references tla_finance.beneficiaries on delete restrict,
 method_id uuid not null references tla_finance.methods on delete restrict,
 identifier_type text not null, identifier text not null check(length(identifier) between 1 and 300),
 holder text not null check(length(holder)<=150), extra text not null default '' check(length(extra)<=300),
 version bigint not null default 1, updated_at timestamptz not null default clock_timestamp(),
 unique(beneficiary_id,method_id)
);
alter table tla_finance.payment_profiles enable row level security;
revoke all on tla_finance.payment_profiles from public,anon,authenticated,service_role;
create index finance_profile_method on tla_finance.payment_profiles(method_id);
-- No raw identifiers in the general snapshot, or in audit before/after fields.
alter function tla_finance.snapshot() rename to event_snapshot;
create function tla_finance.snapshot() returns jsonb language sql stable set search_path='' as $$
 with c as (select tla_finance.event_snapshot() j)
 select c.j || jsonb_build_object(
 'methods',(select coalesce(jsonb_agg(x||jsonb_build_object('detailKind',m.detail_kind,'usage',(x->>'usage')::bigint+(select count(*) from tla_finance.payment_profiles p where p.method_id=m.id)) order by x->>'name'),'[]'::jsonb) from jsonb_array_elements(c.j->'methods') x join tla_finance.methods m on m.id=(x->>'id')::uuid),
 'beneficiaries',(select coalesce(jsonb_agg(x||jsonb_build_object('profileMethods',coalesce((select jsonb_agg(p.method_id order by p.method_id) from tla_finance.payment_profiles p where p.beneficiary_id=(x->>'id')::uuid),'[]'::jsonb),'usage',(x->>'usage')::bigint+(select count(*) from tla_finance.payment_profiles p where p.beneficiary_id=(x->>'id')::uuid)) order by x->>'name'),'[]'::jsonb) from jsonb_array_elements(c.j->'beneficiaries') x)) from c
$$;
revoke all on function tla_finance.snapshot() from public,anon,authenticated,service_role;
create function public.tla_finance_profile(p_action text,p_beneficiary uuid,p_method uuid,p_expected bigint default null,p_values jsonb default '{}'::jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare b tla_finance.beneficiaries%rowtype;m tla_finance.methods%rowtype;p tla_finance.payment_profiles%rowtype;v_type text;v_identifier text;v_holder text;v_extra text;v_id uuid;v_before jsonb;v_after jsonb;
begin
 perform tla_finance.assert_super_admin();
 if p_action is null or p_action not in ('read','save','delete') or p_values is null or jsonb_typeof(p_values)<>'object' or octet_length(p_values::text)>4096 then raise invalid_parameter_value;end if;
 perform pg_advisory_xact_lock(173951,1);perform tla_finance.assert_super_admin();
 select * into b from tla_finance.beneficiaries where id=p_beneficiary;if not found then raise no_data_found;end if;
 select * into m from tla_finance.methods where id=p_method;if not found then raise no_data_found;end if;
 select * into p from tla_finance.payment_profiles where beneficiary_id=b.id and method_id=m.id for update;
 if p_action='read' then
   return jsonb_build_object('profile',case when p.id is null then null else jsonb_build_object('version',p.version::text,'identifierType',p.identifier_type,'identifier',p.identifier,'holder',p.holder,'extra',p.extra) end);
 end if;
 if p.version is distinct from p_expected then raise serialization_failure;end if;
 if p.id is not null then v_before:=jsonb_build_object('beneficiaryId',b.id,'methodId',m.id,'version',p.version,'configured',true);end if;
 if p_action='delete' then
   if p.id is null then raise no_data_found;end if;v_id:=p.id;
   delete from tla_finance.payment_profiles where id=p.id;
 else
   if b.archived_at is not null or m.archived_at is not null then raise invalid_parameter_value;end if;
   v_type:=btrim(coalesce(p_values->>'identifierType',''));v_identifier:=btrim(coalesce(p_values->>'identifier',''));v_holder:=btrim(coalesce(p_values->>'holder',''));v_extra:=btrim(coalesce(p_values->>'extra',''));
   if length(v_identifier) not between 1 and 300 or length(v_holder)>150 or length(v_extra)>300 or (v_identifier||v_holder||v_extra) ~ '[[:cntrl:]]' then raise invalid_parameter_value;end if;
   if m.detail_kind='pix' then
     if v_type not in ('CPF','CNPJ','Email','Telefone','Aleatória') or v_holder='' then raise invalid_parameter_value;end if;
     if v_type='CPF' then v_identifier:=regexp_replace(v_identifier,'[. -]','','g');if v_identifier !~ '^[0-9]{11}$' then raise invalid_parameter_value;end if;
     elsif v_type='CNPJ' then v_identifier:=regexp_replace(v_identifier,'[. /-]','','g');if v_identifier !~ '^[0-9]{14}$' then raise invalid_parameter_value;end if;
     elsif v_type='Email' then if v_identifier !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then raise invalid_parameter_value;end if;
     elsif v_type='Telefone' then v_identifier:=regexp_replace(v_identifier,'[ ()-]','','g');if v_identifier !~ '^[+][1-9][0-9]{7,14}$' then raise invalid_parameter_value;end if;
     else if v_identifier !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise invalid_parameter_value;end if;end if;
   elsif m.detail_kind='poppo' then v_type:='ID Poppo';if v_identifier !~ '^[0-9]{1,30}$' then raise invalid_parameter_value;end if;
   else
     v_type:='Identificador';if v_holder='' then raise invalid_parameter_value;end if;
     if m.detail_kind='paypal' and v_identifier !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then raise invalid_parameter_value;end if;
     if m.detail_kind='mbway' and v_identifier !~ '^[+][1-9][0-9]{7,14}$' then raise invalid_parameter_value;end if;
   end if;
   if p.id is null then
     insert into tla_finance.payment_profiles(beneficiary_id,method_id,identifier_type,identifier,holder,extra) values(b.id,m.id,v_type,v_identifier,v_holder,v_extra) returning id,version into v_id,p.version;
   else
     update tla_finance.payment_profiles set identifier_type=v_type,identifier=v_identifier,holder=v_holder,extra=v_extra,version=version+1,updated_at=clock_timestamp() where id=p.id returning id,version into v_id,p.version;
   end if;
   v_after:=jsonb_build_object('beneficiaryId',b.id,'methodId',m.id,'version',p.version,'configured',true);
 end if;
 insert into tla_finance.audit(actor,action,entity,entity_id,before_state,after_state) values(auth.uid(),p_action,'payment_profiles',v_id,v_before,v_after);
 return tla_finance.snapshot();
end $$;
revoke all on function public.tla_finance_profile(text,uuid,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.tla_finance_profile(text,uuid,uuid,bigint,jsonb) to authenticated;

-- Export only evaluated outstanding obligations payable today, by planned method and due-date cutoff.
-- No state transition, no transfer, no automatic inclusion of missing recipient details.
create function public.tla_finance_payment_list(p_method uuid,p_until date,p_from date default null)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare m tla_finance.methods%rowtype;v_today date:=(statement_timestamp() at time zone 'America/Sao_Paulo')::date;v_rows jsonb;
begin
 perform tla_finance.assert_super_admin();
 if p_until is null or p_until>v_today+31 or (p_from is not null and p_from>p_until) then raise invalid_parameter_value;end if;
 select * into m from tla_finance.methods where id=p_method and archived_at is null;if not found then raise no_data_found;end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'beneficiaryId',e.beneficiary_id,'name',e.beneficiary_name,'purpose',e.purpose,'dueDate',e.due_date,'currency',e.currency,'balance',z.balance::text,'identifierType',p.identifier_type,'identifier',p.identifier,'holder',p.holder,'extra',p.extra) order by e.due_date,e.beneficiary_name,e.id),'[]'::jsonb)
 into v_rows
 from tla_finance.expenses e
 join tla_finance.beneficiaries b on b.id=e.beneficiary_id
 left join tla_finance.payment_profiles p on p.beneficiary_id=e.beneficiary_id and p.method_id=e.method_id
 cross join lateral (select e.due-coalesce(sum(q.allocated_amount) filter(where r.id is null),0) balance from tla_finance.payments q left join tla_finance.reversals r on r.payment_id=q.id where q.expense_id=e.id) z
 where e.method_id=m.id and e.work_state in ('fulfilled','partial') and e.payable_date<=v_today and e.due_date<=p_until and (p_from is null or e.due_date>=p_from) and z.balance>0;
 insert into tla_finance.audit(actor,action,entity,entity_id,after_state) values(auth.uid(),'prepare_list','payment_lists',m.id,jsonb_build_object('count',jsonb_array_length(v_rows),'until',p_until,'from',p_from));
 return jsonb_build_object('method',m.name,'detailKind',m.detail_kind,'today',v_today,'until',p_until,'from',p_from,'rows',v_rows);
end $$;
revoke all on function public.tla_finance_payment_list(uuid,date,date) from public,anon,authenticated,service_role;
grant execute on function public.tla_finance_payment_list(uuid,date,date) to authenticated;
commit;
