-- V1.1 development migration candidate. Apply only after the V1.0 production schema has been rehearsed in an isolated database.
begin;
set local lock_timeout='5s';
set local statement_timeout='90s';
create table tla_finance.beneficiary_categories(
 beneficiary_id uuid not null references tla_finance.beneficiaries(id) on delete cascade,
 category_id uuid not null references tla_finance.categories(id) on delete restrict,
 primary key(beneficiary_id,category_id)
);
create table tla_finance.beneficiary_methods(
 beneficiary_id uuid not null references tla_finance.beneficiaries(id) on delete cascade,
 method_id uuid not null references tla_finance.methods(id) on delete restrict,
 primary key(beneficiary_id,method_id)
);
create index finance_beneficiary_categories_reverse on tla_finance.beneficiary_categories(category_id);
create index finance_beneficiary_methods_reverse on tla_finance.beneficiary_methods(method_id);
alter table tla_finance.beneficiary_categories enable row level security;
alter table tla_finance.beneficiary_methods enable row level security;
revoke all on tla_finance.beneficiary_categories,tla_finance.beneficiary_methods from public,anon,authenticated,service_role;
insert into tla_finance.beneficiary_categories select id,category_id from tla_finance.beneficiaries union select beneficiary_id,category_id from tla_finance.expenses;
insert into tla_finance.beneficiary_methods select id,method_id from tla_finance.beneficiaries union select beneficiary_id,method_id from tla_finance.expenses union select beneficiary_id,method_id from tla_finance.payment_profiles;
-- Old clients may still create/edit the primary fields. Preserve their membership without erasing any new links.
create function tla_finance.sync_beneficiary_primary() returns trigger language plpgsql set search_path='' as $$
begin
 insert into tla_finance.beneficiary_categories values(new.id,new.category_id) on conflict do nothing;
 insert into tla_finance.beneficiary_methods values(new.id,new.method_id) on conflict do nothing;
 return new;
end $$;
create trigger finance_sync_beneficiary_primary after insert or update of category_id,method_id on tla_finance.beneficiaries for each row execute function tla_finance.sync_beneficiary_primary();
revoke all on function tla_finance.sync_beneficiary_primary() from public,anon,authenticated,service_role;
create function tla_finance.guard_linked_method_type() returns trigger language plpgsql set search_path='' as $$
begin
 if new.value_type is distinct from old.value_type and exists(select from tla_finance.beneficiary_methods where method_id=old.id) then raise foreign_key_violation;end if;return new;
end $$;
create trigger finance_guard_linked_method_type before update of value_type on tla_finance.methods for each row execute function tla_finance.guard_linked_method_type();
revoke all on function tla_finance.guard_linked_method_type() from public,anon,authenticated,service_role;

create or replace function tla_finance.catalog_snapshot() returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object(
 'methods',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'name',m.name,'type',m.value_type,'active',m.archived_at is null,'version',m.version::text,'usage',(select count(*) from tla_finance.beneficiary_methods b where b.method_id=m.id)) order by m.name,m.id) from tla_finance.methods m),'[]'::jsonb),
 'categories',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'description',coalesce(c.description,''),'active',c.archived_at is null,'version',c.version::text,'usage',(select count(*) from tla_finance.beneficiary_categories b where b.category_id=c.id)) order by c.name,c.id) from tla_finance.categories c),'[]'::jsonb),
 'beneficiaries',coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'name',b.name,'poppo',coalesce(b.poppo_id,''),'categoryId',b.category_id,'methodId',b.method_id,'createdAt',b.created_at,'categoryIds',(select coalesce(jsonb_agg(x.category_id order by x.category_id),'[]'::jsonb) from tla_finance.beneficiary_categories x where x.beneficiary_id=b.id),'methodIds',(select coalesce(jsonb_agg(x.method_id order by x.method_id),'[]'::jsonb) from tla_finance.beneficiary_methods x where x.beneficiary_id=b.id),'active',b.archived_at is null,'version',b.version::text) order by b.name,b.id) from tla_finance.beneficiaries b),'[]'::jsonb),
 'settings',(select jsonb_build_object('coinsPerUsd',coins_per_usd::text,'payableAfterDays',payable_after_days,'dueAfterDays',due_after_days,'reminderLeadDays',reminder_lead_days,'reminderTime',to_char(reminder_time,'HH24:MI'),'version',version::text) from tla_finance.settings where singleton));
$$;

create or replace function public.tla_finance_confirmation_begin(p_operation text,p_target uuid,p_values jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare v_actor uuid:=auth.uid();v_session uuid:=tla_security.sid();v_n int;v_id uuid;
begin
 perform tla_finance.assert_super_admin();
 if v_session is null or p_target is null or p_operation is null or p_operation not in ('expense:pay','expense:reverse','event:movement','event:reverse','event:budget','event:sponsor_edit','event:allocation_edit','event:payout','plan:cancel','profile:save','profile:delete','catalog:delete','catalog:settings','beneficiary:save') or p_values is null or jsonb_typeof(p_values)<>'object' or octet_length(p_values::text)>65536 then raise invalid_parameter_value;end if;
 insert into tla_finance.confirmation_attempts as a values(v_actor,clock_timestamp(),1) on conflict(actor) do update set
 window_start=case when a.window_start<=clock_timestamp()-interval '15 minutes' then clock_timestamp() else a.window_start end,
 attempts=case when a.window_start<=clock_timestamp()-interval '15 minutes' then 1 else least(a.attempts+1,6) end returning attempts into v_n;
 if v_n>5 then return jsonb_build_object('limited',true);end if;
 delete from tla_finance.confirmations where expires_at<=clock_timestamp();
 insert into tla_finance.confirmations(actor,session_id,operation,target,payload_hash)
 values(v_actor,v_session,p_operation,p_target,tla_finance.confirmation_hash(p_values)) returning id into v_id;
 return jsonb_build_object('attempt',v_id,'actor',v_actor);
end $$;
create or replace function tla_finance.tla_finance_profile(p_action text,p_beneficiary uuid,p_method uuid,p_expected bigint default null,p_values jsonb default '{}'::jsonb)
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
   if m.value_type='money' and m.detail_kind='pix' then
     if v_type not in ('CPF','CNPJ','Email','Telefone','Aleatória') or v_holder='' then raise invalid_parameter_value;end if;
     if v_type='CPF' then v_identifier:=regexp_replace(v_identifier,'[. -]','','g');if v_identifier !~ '^[0-9]{11}$' then raise invalid_parameter_value;end if;
     elsif v_type='CNPJ' then v_identifier:=regexp_replace(v_identifier,'[. /-]','','g');if v_identifier !~ '^[0-9]{14}$' then raise invalid_parameter_value;end if;
     elsif v_type='Email' then if v_identifier !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then raise invalid_parameter_value;end if;
     elsif v_type='Telefone' then v_identifier:=regexp_replace(v_identifier,'[ ()-]','','g');if v_identifier !~ '^[+][1-9][0-9]{7,14}$' then raise invalid_parameter_value;end if;
     else if v_identifier !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise invalid_parameter_value;end if;end if;
   elsif m.value_type='coins' then v_holder:='';if m.detail_kind='poppo' then v_type:='ID Poppo';if v_identifier !~ '^[0-9]{1,30}$' then raise invalid_parameter_value;end if;else v_type:='Identificador';end if;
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
create or replace function public.tla_finance_payment_list(p_method uuid,p_until date,p_from date default null)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare m tla_finance.methods%rowtype;v_today date:=(statement_timestamp() at time zone 'America/Sao_Paulo')::date;v_rows jsonb;
begin
 perform tla_finance.assert_super_admin();
 if p_until is null or p_until>v_today+31 or (p_from is not null and p_from>p_until) then raise invalid_parameter_value;end if;
 select * into m from tla_finance.methods where id=p_method and archived_at is null;if not found then raise no_data_found;end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'beneficiaryId',e.beneficiary_id,'name',e.beneficiary_name,'dueDate',e.due_date,'currency',e.currency,'balance',z.balance::text,'identifierType',p.identifier_type,'identifier',p.identifier,'holder',p.holder) order by e.due_date,e.beneficiary_name,e.id),'[]'::jsonb)
 into v_rows
 from tla_finance.expenses e
 join tla_finance.beneficiaries b on b.id=e.beneficiary_id
 left join tla_finance.payment_profiles p on p.beneficiary_id=e.beneficiary_id and p.method_id=e.method_id
 cross join lateral (select e.due-coalesce(sum(q.allocated_amount) filter(where r.id is null),0) balance from tla_finance.payments q left join tla_finance.reversals r on r.payment_id=q.id where q.expense_id=e.id) z
 where e.method_id=m.id and e.work_state in ('fulfilled','partial') and e.payable_date<=v_today and e.due_date<=p_until and (p_from is null or e.due_date>=p_from) and z.balance>0;
 -- A prize enters the TLA list ONLY after explicit responsibility and verified beneficiary linkage.
 v_rows:=v_rows||coalesce((select jsonb_agg(jsonb_build_object('id','prize:'||a.id::text,'beneficiaryId',b.id,'name',b.name,'dueDate',a.pay_due_date,'currency','USD','balance',z.balance::text,'identifierType',p.identifier_type,'identifier',p.identifier,'holder',p.holder,'source','prize') order by a.pay_due_date,b.name,a.id)
 from tla_finance.prize_allocations a join tla_finance.financial_events e on e.id=a.event_id
 join tla_finance.beneficiaries b on b.id=a.pay_beneficiary_id and b.poppo_id=a.poppo_id
 left join tla_finance.payment_profiles p on p.beneficiary_id=b.id and p.method_id=a.pay_method_id
 cross join lateral (select a.tla_target_usd-coalesce(sum(q.allocated_usd),0) balance from tla_finance.prize_movements q where q.allocation_id=a.id and q.kind='delivered' and not exists(select from tla_finance.prize_reversals where movement_id=q.id)) z
 where a.pay_method_id=m.id and e.activity_date<=v_today and a.pay_due_date<=p_until and (p_from is null or a.pay_due_date>=p_from) and z.balance>0),'[]'::jsonb);
 insert into tla_finance.audit(actor,action,entity,entity_id,after_state) values(auth.uid(),'prepare_list','payment_lists',m.id,jsonb_build_object('count',jsonb_array_length(v_rows),'until',p_until,'from',p_from));
 return jsonb_build_object('method',m.name,'detailKind',m.detail_kind,'methodType',m.value_type,'today',v_today,'until',p_until,'from',p_from,'rows',v_rows);
end $$;

-- Only the reason requirement changes. Preserve all amount/state invariants.
do $$
declare v_name text;v_count integer;
begin
 select count(*),min(conname::text) into v_count,v_name from pg_constraint where conrelid='tla_finance.expenses'::regclass and contype='c' and pg_get_constraintdef(oid) like '%work_state%' and pg_get_constraintdef(oid) like '%evaluation_reason%';
 if v_count<>1 then raise exception 'Unexpected existing evaluation constraint';end if;
 execute format('alter table tla_finance.expenses drop constraint %I',v_name);
end $$;
alter table tla_finance.expenses add constraint finance_expense_evaluation_amounts check(
 (work_state='pending' and due is null)
 or (work_state='fulfilled' and planned is not null and due is not null and due=planned)
 or (work_state='partial' and planned is not null and due is not null and due>0 and due<planned)
 or (work_state='no_payment' and due is not null and due=0)
);
create or replace function tla_finance.tla_finance_expense(p_action text,p_request uuid,p_id uuid default null,p_expected bigint default null,p_values jsonb default '{}'::jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
 e tla_finance.expenses%rowtype; b tla_finance.beneficiaries%rowtype; c tla_finance.categories%rowtype; m tla_finance.methods%rowtype;
 st tla_finance.settings%rowtype; prior tla_finance.requests%rowtype; p tla_finance.payments%rowtype;
 v_currency text; v_rate numeric; v_amount numeric; v_alloc numeric; v_paid numeric; v_due numeric; v_work text; v_reason text;
 v_purpose text; v_event text; v_day date; v_pay date; v_dead date; v_today date; v_count int; i int; v_id uuid; v_before jsonb; v_after jsonb;
begin
 perform tla_finance.assert_super_admin();
 if p_action is null or p_action not in ('create','edit','evaluate','pay','reverse') or p_request is null or p_values is null or jsonb_typeof(p_values)<>'object' or octet_length(p_values::text)>8192 then raise invalid_parameter_value;end if;
 perform pg_advisory_xact_lock(173951,1);
 perform tla_finance.assert_super_admin();
 select * into prior from tla_finance.requests where request_id=p_request;
 if found then
   if prior.actor is distinct from auth.uid() or prior.action is distinct from p_action or prior.expense_id is distinct from p_id or prior.expected is distinct from p_expected or prior.payload is distinct from p_values then raise exception using errcode='22023',message='FINANCE_REQUEST_MISMATCH';end if;
   return tla_finance.snapshot();
 end if;
 v_today:=(statement_timestamp() at time zone 'America/Sao_Paulo')::date;
 if p_action='create' then
   if p_id is not null or p_expected is not null then raise invalid_parameter_value;end if;
 else
   select * into e from tla_finance.expenses where id=p_id for update;
   if not found then raise no_data_found;end if;
   if e.version is distinct from p_expected then raise exception using errcode='40001',message='FINANCE_CONFLICT';end if;
   v_before:=tla_finance.expense_json(e.id);
   select coalesce(sum(p0.allocated_amount),0) into v_paid from tla_finance.payments p0 where p0.expense_id=e.id and not exists(select from tla_finance.reversals r where r.payment_id=p0.id);
 end if;
 if p_action in ('create','edit') then
   if p_action='edit' and (e.work_state<>'pending' or exists(select from tla_finance.payments where expense_id=e.id)) then raise exception using errcode='22023',message='FINANCE_EVALUATED_EDIT';end if;
   select * into b from tla_finance.beneficiaries where id=(p_values->>'beneficiaryId')::uuid and archived_at is null;
   if not found then raise invalid_parameter_value;end if;
   select * into c from tla_finance.categories where id=(p_values->>'categoryId')::uuid and archived_at is null;
   if not found then raise invalid_parameter_value;end if;
   select * into m from tla_finance.methods where id=(p_values->>'methodId')::uuid and archived_at is null;
   if not found then raise invalid_parameter_value;end if;
   v_currency:=p_values->>'currency';if (m.value_type='coins') is distinct from (v_currency='COINS') then raise invalid_parameter_value;end if;
   select * into st from tla_finance.settings where singleton;
   v_rate:=tla_finance.rate(coalesce(nullif(p_values->>'rate',''),case when v_currency='COINS' then st.coins_per_usd::text end),v_currency);
   v_amount:=tla_finance.amount(p_values->>'planned',v_currency,true);
   v_purpose:=btrim(coalesce(p_values->>'purpose',''));v_event:=nullif(btrim(coalesce(p_values->>'eventReference','')),'');
   if length(v_purpose) not between 1 and 200 or length(v_event)>200 then raise invalid_parameter_value;end if;
   v_day:=(p_values->>'activityDate')::date;
   if v_day is null or v_day<date '2000-01-01' or v_day>date '2100-01-01' then raise invalid_parameter_value;end if;
   v_pay:=coalesce(nullif(p_values->>'payableDate','')::date,v_day+st.payable_after_days);
   v_dead:=coalesce(nullif(p_values->>'dueDate','')::date,v_day+st.due_after_days);
   if v_pay<v_day or v_dead<v_pay or v_dead>v_day+365 then raise invalid_parameter_value;end if;
   v_count:=coalesce(nullif(p_values->>'weeks','')::int,1);
   if v_count not between 1 and 52 or (p_action='edit' and v_count<>1) then raise invalid_parameter_value;end if;
   if p_action='create' then
     for i in 0..v_count-1 loop
       insert into tla_finance.expenses(beneficiary_id,category_id,method_id,beneficiary_name,poppo_id,category_name,method_name,purpose,event_reference,activity_date,payable_date,due_date,currency,units_per_usd,planned,created_by)
       values(b.id,c.id,m.id,b.name,b.poppo_id,c.name,m.name,v_purpose,v_event,v_day+i*7,v_pay+i*7,v_dead+i*7,v_currency,v_rate,v_amount,auth.uid()) returning id into v_id;
       insert into tla_finance.audit(actor,action,entity,entity_id,after_state) values(auth.uid(),'create','expenses',v_id,tla_finance.expense_json(v_id));
     end loop;
   else
     v_reason:=btrim(coalesce(p_values->>'reason',''));if length(v_reason) not between 1 and 1000 then raise invalid_parameter_value;end if;
     update tla_finance.expenses set beneficiary_id=b.id,category_id=c.id,method_id=m.id,beneficiary_name=case when e.beneficiary_id=b.id then e.beneficiary_name else b.name end,poppo_id=case when e.beneficiary_id=b.id then e.poppo_id else b.poppo_id end,category_name=case when e.category_id=c.id then e.category_name else c.name end,method_name=case when e.method_id=m.id then e.method_name else m.name end,purpose=v_purpose,event_reference=v_event,activity_date=v_day,payable_date=v_pay,due_date=v_dead,currency=v_currency,units_per_usd=v_rate,planned=v_amount,version=version+1,updated_at=clock_timestamp() where id=e.id;
   end if;
 elsif p_action='evaluate' then
   if e.activity_date>v_today then raise invalid_parameter_value;end if;
   v_work:=p_values->>'workState';v_reason:=nullif(btrim(coalesce(p_values->>'reason','')),'');
   if v_work is null or v_work not in ('fulfilled','partial','no_payment') or length(v_reason)>1000 then raise invalid_parameter_value;end if;
   if v_work='fulfilled' then v_due:=e.planned;if v_due is null then raise invalid_parameter_value;end if;
   elsif v_work='partial' then v_due:=tla_finance.amount(p_values->>'due',e.currency);if e.planned is null or v_due<=0 or v_due>=e.planned then raise invalid_parameter_value;end if;
   else v_due:=0;end if;
   if v_due<v_paid then raise exception using errcode='22023',message='FINANCE_RECONCILE_FIRST';end if;
   update tla_finance.expenses set due=v_due,work_state=v_work,evaluation_reason=v_reason,version=version+1,updated_at=clock_timestamp() where id=e.id;
 elsif p_action='pay' then
   if e.due is null or e.due<=v_paid or e.payable_date>v_today then raise invalid_parameter_value;end if;
   select * into m from tla_finance.methods where id=(p_values->>'methodId')::uuid and archived_at is null;
   if not found then raise invalid_parameter_value;end if;
   v_currency:=p_values->>'currency';if (m.value_type='coins') is distinct from (v_currency='COINS') then raise invalid_parameter_value;end if;
   v_rate:=tla_finance.rate(p_values->>'rate',v_currency);
   v_amount:=tla_finance.amount(p_values->>'amount',v_currency);v_alloc:=tla_finance.amount(p_values->>'allocated',e.currency);
   v_day:=(p_values->>'paidDate')::date;
   if v_amount<=0 or v_alloc<=0 or v_alloc>e.due-v_paid or v_day is null or v_day<e.payable_date or v_day>v_today then raise invalid_parameter_value;end if;
   insert into tla_finance.payments(expense_id,method_id,method_name,currency,original_amount,units_per_usd,allocated_amount,paid_date,recorded_by)
   values(e.id,m.id,m.name,v_currency,v_amount,v_rate,v_alloc,v_day,auth.uid());
   update tla_finance.expenses set version=version+1,updated_at=clock_timestamp() where id=e.id;
 else
   v_reason:=btrim(coalesce(p_values->>'reason',''));if length(v_reason) not between 1 and 1000 then raise invalid_parameter_value;end if;
   select * into p from tla_finance.payments where id=(p_values->>'paymentId')::uuid and expense_id=e.id;
   if not found then raise no_data_found;end if;
   insert into tla_finance.reversals(payment_id,reason,recorded_by) values(p.id,v_reason,auth.uid());
   update tla_finance.expenses set version=version+1,updated_at=clock_timestamp() where id=e.id;
 end if;
 if p_action<>'create' then
   v_after:=tla_finance.expense_json(e.id);
   insert into tla_finance.audit(actor,action,entity,entity_id,before_state,after_state) values(auth.uid(),p_action,'expenses',e.id,v_before,v_after);
 end if;
 insert into tla_finance.requests(request_id,actor,action,expense_id,expected,payload) values(p_request,auth.uid(),p_action,p_id,p_expected,p_values);
 return tla_finance.snapshot();
end $$;
create or replace function public.tla_finance_expense(p_action text,p_request uuid,p_id uuid default null,p_expected bigint default null,p_values jsonb default '{}'::jsonb) returns jsonb language plpgsql volatile security definer set search_path='' as $$
begin
 perform tla_finance.assert_super_admin();
 perform pg_advisory_xact_lock(173951,1);
 perform tla_finance.assert_super_admin();
 if p_action='reverse' or (p_action='pay' and p_values?'_proof') then perform tla_finance.consume_confirmation((p_values->>'_proof')::uuid,'expense:'||p_action,p_request,jsonb_build_object('values',p_values-'_proof','id',p_id,'expected',p_expected::text));end if;
 return tla_finance.tla_finance_expense(p_action,p_request,p_id,p_expected,p_values-'_proof');
end $$;

-- Atomic catalog + optional receiving profiles. The proof covers only writes that change sensitive recipient data.
-- Request ledger stores only a salted payload hash and non-sensitive result metadata, never PIX/IBAN/PayPal values.
create function public.tla_finance_beneficiary_save(p_request uuid,p_id uuid,p_expected bigint,p_values jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare b tla_finance.beneficiaries%rowtype; prior tla_finance.requests%rowtype;v_id uuid;v_name text;v_poppo text;v_category uuid;v_method uuid;v_categories uuid[];v_methods uuid[];v_profiles jsonb;r jsonb;v_profile_method uuid;v_profile_methods uuid[]:='{}';v_before jsonb;v_after jsonb;v_hash text;result jsonb;
begin
 perform tla_finance.assert_super_admin();
 if p_request is null or p_values is null or jsonb_typeof(p_values)<>'object' or octet_length(p_values::text)>65536 then raise invalid_parameter_value;end if;
 perform pg_advisory_xact_lock(173951,1);perform tla_finance.assert_super_admin();
 v_hash:=tla_finance.confirmation_hash(jsonb_build_object('request',p_request,'values',p_values-'_proof'));
 perform set_config('tla_finance.scope','workbench',true);perform set_config('tla_finance.month','',true);
 select * into prior from tla_finance.requests where request_id=p_request;
 if found then
  if prior.actor is distinct from auth.uid() or prior.action<>'beneficiary:save' or prior.expected is distinct from p_expected or prior.payload->>'requestedId' is distinct from p_id::text or prior.payload->>'hash' is distinct from v_hash then raise invalid_parameter_value;end if;
  result:=tla_finance.snapshot();perform set_config('tla_finance.scope','',true);return result;
 end if;
 if p_id is null then if p_expected is not null then raise invalid_parameter_value;end if;v_id:=gen_random_uuid();
 else
  select * into b from tla_finance.beneficiaries where id=p_id for update;if not found then raise no_data_found;end if;
  if b.version is distinct from p_expected then raise serialization_failure;end if;v_id:=b.id;
  v_before:=to_jsonb(b)||jsonb_build_object('categoryIds',(select jsonb_agg(category_id order by category_id) from tla_finance.beneficiary_categories where beneficiary_id=b.id),'methodIds',(select jsonb_agg(method_id order by method_id) from tla_finance.beneficiary_methods where beneficiary_id=b.id));
 end if;
 v_name:=btrim(regexp_replace(coalesce(p_values->>'name',''),'[[:space:]]+',' ','g'));
 v_poppo:=nullif(btrim(coalesce(p_values->>'poppo','')),'');
 if length(v_name) not between 1 and 100 or (v_poppo is not null and v_poppo !~ '^[0-9]{1,30}$') then raise invalid_parameter_value;end if;
 if jsonb_typeof(p_values->'categoryIds') is distinct from 'array' or jsonb_typeof(p_values->'methodIds') is distinct from 'array' then raise invalid_parameter_value;end if;
 if jsonb_array_length(p_values->'categoryIds') not between 1 and 100 or jsonb_array_length(p_values->'methodIds') not between 1 and 100 then raise invalid_parameter_value;end if;
 select array_agg(distinct value::uuid) into v_categories from jsonb_array_elements_text(p_values->'categoryIds');
 select array_agg(distinct value::uuid) into v_methods from jsonb_array_elements_text(p_values->'methodIds');
 if array_position(v_categories,null) is not null or array_position(v_methods,null) is not null or cardinality(v_categories)<>jsonb_array_length(p_values->'categoryIds') or cardinality(v_methods)<>jsonb_array_length(p_values->'methodIds') then raise invalid_parameter_value;end if;
 v_method:=(p_values->>'methodId')::uuid;
 if v_method is null or not(v_method=any(v_methods)) then raise invalid_parameter_value;end if;
 v_category:=case when b.category_id=any(v_categories) then b.category_id else (p_values->'categoryIds'->>0)::uuid end;
 if exists(select from unnest(v_categories) i where not exists(select from tla_finance.categories c where c.id=i and (c.archived_at is null or exists(select from tla_finance.beneficiary_categories bc where bc.beneficiary_id=p_id and bc.category_id=i))))
 or exists(select from unnest(v_methods) i where not exists(select from tla_finance.methods m where m.id=i and (m.archived_at is null or exists(select from tla_finance.beneficiary_methods bm where bm.beneficiary_id=p_id and bm.method_id=i)))) then raise invalid_parameter_value;end if;
 if not exists(select from tla_finance.methods where id=v_method and (archived_at is null or id=b.method_id)) then raise invalid_parameter_value;end if;
 v_profiles:=coalesce(p_values->'profiles','[]'::jsonb);
 if jsonb_typeof(v_profiles)<>'array' or jsonb_array_length(v_profiles)>20 then raise invalid_parameter_value;end if;
 if jsonb_array_length(v_profiles)>0 then
  perform tla_finance.consume_confirmation((p_values->>'_proof')::uuid,'beneficiary:save',p_request,jsonb_build_object('id',p_id,'expected',p_expected::text,'values',p_values-'_proof'));
 end if;
 if p_id is null then
  insert into tla_finance.beneficiaries(id,name,poppo_id,category_id,method_id) values(v_id,v_name,v_poppo,v_category,v_method);
 else
  update tla_finance.beneficiaries set name=v_name,poppo_id=v_poppo,category_id=v_category,method_id=v_method,version=version+1,updated_at=clock_timestamp() where id=v_id;
 end if;
 delete from tla_finance.beneficiary_categories where beneficiary_id=v_id and not(category_id=any(v_categories));
 delete from tla_finance.beneficiary_methods where beneficiary_id=v_id and not(method_id=any(v_methods));
 insert into tla_finance.beneficiary_categories select v_id,unnest(v_categories) on conflict do nothing;
 insert into tla_finance.beneficiary_methods select v_id,unnest(v_methods) on conflict do nothing;
 for r in select value from jsonb_array_elements(v_profiles) loop
  if jsonb_typeof(r)<>'object' or coalesce(r->>'action','') not in ('save','delete') then raise invalid_parameter_value;end if;
  v_profile_method:=(r->>'methodId')::uuid;
  if v_profile_method is null or v_profile_method=any(v_profile_methods) or (r->>'action'='save' and not(v_profile_method=any(v_methods))) then raise invalid_parameter_value;end if;
  v_profile_methods:=array_append(v_profile_methods,v_profile_method);
  perform tla_finance.tla_finance_profile(r->>'action',v_id,v_profile_method,(r->>'version')::bigint,coalesce(r->'values','{}'::jsonb));
 end loop;
 select to_jsonb(x)||jsonb_build_object('categoryIds',to_jsonb(v_categories),'methodIds',to_jsonb(v_methods)) into v_after from tla_finance.beneficiaries x where x.id=v_id;
 insert into tla_finance.audit(actor,action,entity,entity_id,before_state,after_state) values(auth.uid(),case when p_id is null then 'add' else 'edit' end,'beneficiaries',v_id,v_before,v_after);
 insert into tla_finance.requests(request_id,actor,action,expected,payload) values(p_request,auth.uid(),'beneficiary:save',p_expected,jsonb_build_object('requestedId',p_id,'beneficiaryId',v_id,'hash',v_hash));
 result:=tla_finance.snapshot();perform set_config('tla_finance.scope','',true);return result;
end $$;
revoke all on function public.tla_finance_beneficiary_save(uuid,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.tla_finance_beneficiary_save(uuid,uuid,bigint,jsonb) to authenticated;

-- Reassert the exact V1.0 RPC boundary plus the one new authorized entry point.
-- CREATE OR REPLACE retains ACLs, but the same boundary must hold in a restored schema.
revoke all on schema tla_finance from public,anon,authenticated,service_role;
revoke all on all tables in schema tla_finance from public,anon,authenticated,service_role;
revoke all on all sequences in schema tla_finance from public,anon,authenticated,service_role;
revoke all on function public.tla_finance_confirmation_begin(text,uuid,jsonb),
 public.tla_finance_event_expenses(uuid),
 public.tla_finance_expense_page(text,date,uuid,text,date,uuid,integer),
 public.tla_finance_payment_list(uuid,date,date),
 public.tla_finance_profile_read(uuid,uuid),
 public.tla_finance_reminders(text,uuid),
 public.tla_finance_revision(),
 public.tla_finance_view(text,date),
 public.tla_finance_workbench_mutation(text,text,uuid,uuid,bigint,text,uuid,jsonb),
 public.tla_finance_beneficiary_save(uuid,uuid,bigint,jsonb),
 public.tla_finance_catalog(text,text,uuid,bigint,jsonb),
 public.tla_finance_event(text,uuid,uuid,bigint,jsonb),
 public.tla_finance_expense(text,uuid,uuid,bigint,jsonb),
 public.tla_finance_plan(text,uuid,jsonb),
 public.tla_finance_profile(text,uuid,uuid,bigint,jsonb),
 public.tla_finance_confirmation_issue(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.tla_finance_confirmation_begin(text,uuid,jsonb),
 public.tla_finance_event_expenses(uuid),
 public.tla_finance_expense_page(text,date,uuid,text,date,uuid,integer),
 public.tla_finance_payment_list(uuid,date,date),
 public.tla_finance_profile_read(uuid,uuid),
 public.tla_finance_reminders(text,uuid),
 public.tla_finance_revision(),
 public.tla_finance_view(text,date),
 public.tla_finance_workbench_mutation(text,text,uuid,uuid,bigint,text,uuid,jsonb),
 public.tla_finance_beneficiary_save(uuid,uuid,bigint,jsonb) to authenticated;
grant execute on function public.tla_finance_confirmation_issue(uuid,uuid) to service_role;
commit;
