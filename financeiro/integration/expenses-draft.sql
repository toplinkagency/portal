-- Financeiro alpha.3, isolated development only. Apply after gateway-draft.sql.
begin;
create table tla_finance.expenses (
 id uuid primary key default gen_random_uuid(),
 beneficiary_id uuid not null references tla_finance.beneficiaries on delete restrict,
 category_id uuid not null references tla_finance.categories on delete restrict,
 method_id uuid not null references tla_finance.methods on delete restrict,
 beneficiary_name text not null, poppo_id text, category_name text not null, method_name text not null,
 purpose text not null check(length(purpose) between 1 and 200),
 event_reference text check(length(event_reference)<=200),
 activity_date date not null, payable_date date not null, due_date date not null,
 currency text not null check(currency in ('USD','BRL','EUR','COINS')),
 units_per_usd numeric(20,6) not null check(units_per_usd>0),
 planned numeric(24,2) check(planned>=0), due numeric(24,2) check(due>=0),
 work_state text not null default 'pending' check(work_state in ('pending','fulfilled','partial','no_payment')),
 evaluation_reason text check(length(evaluation_reason)<=1000),
 created_by uuid not null, created_at timestamptz not null default clock_timestamp(), updated_at timestamptz not null default clock_timestamp(),
 version bigint not null default 1,
 check(payable_date>=activity_date and due_date>=payable_date),
 check(currency<>'USD' or units_per_usd=1),
 check(currency<>'COINS' or (planned=trunc(planned) or planned is null) and (due=trunc(due) or due is null)),
 check((work_state='pending' and due is null) or (work_state='fulfilled' and planned is not null and due=planned and due is not null) or
 (work_state='partial' and planned is not null and due is not null and due<planned and due>0 and length(btrim(evaluation_reason))>0 and evaluation_reason is not null) or
 (work_state='no_payment' and due is not null and due=0 and evaluation_reason is not null and length(btrim(evaluation_reason))>0))
);
create table tla_finance.payments (
 id uuid primary key default gen_random_uuid(), expense_id uuid not null references tla_finance.expenses on delete restrict,
 method_id uuid not null references tla_finance.methods on delete restrict, method_name text not null,
 currency text not null check(currency in ('USD','BRL','EUR','COINS')),
 original_amount numeric(24,2) not null check(original_amount>0),
 units_per_usd numeric(20,6) not null check(units_per_usd>0),
 allocated_amount numeric(24,2) not null check(allocated_amount>0),
 paid_date date not null, recorded_by uuid not null, recorded_at timestamptz not null default clock_timestamp(),
 check(currency<>'USD' or units_per_usd=1), check(currency<>'COINS' or original_amount=trunc(original_amount))
);
create table tla_finance.reversals (
 id uuid primary key default gen_random_uuid(), payment_id uuid not null unique references tla_finance.payments on delete restrict,
 reason text not null check(length(btrim(reason)) between 1 and 1000), recorded_by uuid not null, recorded_at timestamptz not null default clock_timestamp()
);
create table tla_finance.requests (
 request_id uuid primary key, actor uuid not null, action text not null, expense_id uuid, expected bigint,
 payload jsonb not null, created_at timestamptz not null default clock_timestamp()
);
create index finance_expenses_beneficiary on tla_finance.expenses(beneficiary_id,activity_date);
create index finance_expenses_category on tla_finance.expenses(category_id);
create index finance_expenses_method on tla_finance.expenses(method_id);
create index finance_expenses_due_date on tla_finance.expenses(due_date);
create index finance_payments_expense on tla_finance.payments(expense_id,paid_date);
create index finance_payments_method on tla_finance.payments(method_id);
alter table tla_finance.expenses enable row level security;
alter table tla_finance.payments enable row level security;
alter table tla_finance.reversals enable row level security;
alter table tla_finance.requests enable row level security;
revoke all on all tables in schema tla_finance from public,anon,authenticated,service_role;
-- Protect method type even after beneficiary defaults change.
create function tla_finance.guard_method_type() returns trigger language plpgsql set search_path='' as $$
begin
 if new.value_type is distinct from old.value_type and
 (exists(select from tla_finance.expenses where method_id=old.id) or exists(select from tla_finance.payments where method_id=old.id)) then
 raise exception using errcode='23503',message='FINANCE_IN_USE';end if;
 return new;
end $$;
create trigger finance_guard_method_type before update of value_type on tla_finance.methods for each row execute function tla_finance.guard_method_type();
revoke all on function tla_finance.guard_method_type() from public,anon,authenticated,service_role;

create function tla_finance.amount(p_value text,p_currency text,p_nullable boolean default false) returns numeric language plpgsql immutable set search_path='' as $$
declare v numeric;
begin
 if p_value is null or p_value='' then if p_nullable then return null;end if;raise invalid_parameter_value;end if;
 if p_currency not in ('USD','BRL','EUR','COINS') or p_currency is null or p_value !~ '^[0-9]{1,22}([.][0-9]{1,2})?$' then raise invalid_parameter_value;end if;
 v:=p_value::numeric;
 if p_currency='COINS' and v<>trunc(v) then raise invalid_parameter_value;end if;
 return v;
end $$;
create function tla_finance.rate(p_value text,p_currency text) returns numeric language plpgsql immutable set search_path='' as $$
declare v numeric;
begin
 if p_currency not in ('USD','BRL','EUR','COINS') or p_currency is null then raise invalid_parameter_value;end if;
 if p_currency='USD' then if p_value is not null and p_value not in ('','1') then raise invalid_parameter_value;end if;return 1;end if;
 if coalesce(p_value,'') !~ '^[0-9]{1,14}([.][0-9]{1,6})?$' then raise invalid_parameter_value;end if;
 v:=p_value::numeric;if v<=0 then raise invalid_parameter_value;end if;return v;
end $$;
-- Scale explicitly before division; rounding to cents is presentation only.
create function tla_finance.usd(p_amount numeric,p_rate numeric) returns numeric language sql immutable strict set search_path='' as $$
 select round(p_amount::numeric(70,36)/p_rate,18)
$$;
create function tla_finance.expense_json(p_id uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object(
 'id',e.id,'version',e.version::text,'beneficiaryId',e.beneficiary_id,'beneficiaryName',e.beneficiary_name,'poppo',e.poppo_id,
 'categoryId',e.category_id,'categoryName',e.category_name,'methodId',e.method_id,'methodName',e.method_name,
 'purpose',e.purpose,'eventReference',e.event_reference,'activityDate',e.activity_date,'payableDate',e.payable_date,'dueDate',e.due_date,
 'currency',e.currency,'rate',e.units_per_usd::text,'planned',e.planned::text,'due',e.due::text,'workState',e.work_state,'reason',e.evaluation_reason,
 'allocated',a.allocated::text,'balance',(e.due-a.allocated)::text,'plannedUsd',tla_finance.usd(e.planned,e.units_per_usd)::text,
 'dueUsd',tla_finance.usd(e.due,e.units_per_usd)::text,'balanceUsd',tla_finance.usd(e.due-a.allocated,e.units_per_usd)::text,
 'paidUsd',a.paid_usd::text,
 'paymentState',case when e.due is null then 'not_due' when e.due=0 then 'closed' when a.allocated=e.due then 'paid' when a.allocated>0 then 'partial' else 'unpaid' end,
 'payments',a.payments)
 from tla_finance.expenses e cross join lateral (
 select coalesce(sum(p.allocated_amount) filter(where r.id is null),0) allocated,
 coalesce(sum(tla_finance.usd(p.original_amount,p.units_per_usd)) filter(where r.id is null),0) paid_usd,
 coalesce(jsonb_agg(jsonb_build_object('id',p.id,'methodId',p.method_id,'methodName',p.method_name,'currency',p.currency,'amount',p.original_amount::text,
 'rate',p.units_per_usd::text,'allocated',p.allocated_amount::text,'paidDate',p.paid_date,'recordedAt',p.recorded_at,'usd',tla_finance.usd(p.original_amount,p.units_per_usd)::text,
 'reversal',case when r.id is null then null else jsonb_build_object('id',r.id,'reason',r.reason,'recordedAt',r.recorded_at) end) order by p.paid_date,p.id),'[]'::jsonb) payments
 from tla_finance.payments p left join tla_finance.reversals r on r.payment_id=p.id where p.expense_id=e.id
 ) a where e.id=p_id
$$;
revoke all on function tla_finance.amount(text,text,boolean),tla_finance.rate(text,text),tla_finance.usd(numeric,numeric),tla_finance.expense_json(uuid) from public,anon,authenticated,service_role;

-- Preserve the existing catalog contract; add historical usage and financial records.
alter function tla_finance.snapshot() rename to catalog_snapshot;
create function tla_finance.snapshot() returns jsonb language sql stable set search_path='' as $$
 with c as (select tla_finance.catalog_snapshot() j)
 select c.j || jsonb_build_object(
 'methods',(select coalesce(jsonb_agg(x || jsonb_build_object('usage',(x->>'usage')::bigint+(select count(*) from tla_finance.expenses where method_id=(x->>'id')::uuid)+(select count(*) from tla_finance.payments where method_id=(x->>'id')::uuid)) order by x->>'name'),'[]'::jsonb) from jsonb_array_elements(c.j->'methods') x),
 'categories',(select coalesce(jsonb_agg(x || jsonb_build_object('usage',(x->>'usage')::bigint+(select count(*) from tla_finance.expenses where category_id=(x->>'id')::uuid)) order by x->>'name'),'[]'::jsonb) from jsonb_array_elements(c.j->'categories') x),
 'beneficiaries',(select coalesce(jsonb_agg(x || jsonb_build_object('usage',(select count(*) from tla_finance.expenses where beneficiary_id=(x->>'id')::uuid)) order by x->>'name'),'[]'::jsonb) from jsonb_array_elements(c.j->'beneficiaries') x),
 'today',(statement_timestamp() at time zone 'America/Sao_Paulo')::date,
 'expenses',(select coalesce(jsonb_agg(tla_finance.expense_json(e.id) order by e.activity_date desc,e.id),'[]'::jsonb) from tla_finance.expenses e)) from c
$$;
revoke all on function tla_finance.snapshot() from public,anon,authenticated,service_role;

create function public.tla_finance_expense(p_action text,p_request uuid,p_id uuid default null,p_expected bigint default null,p_values jsonb default '{}'::jsonb)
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
   if v_work is null or v_work not in ('fulfilled','partial','no_payment') or length(v_reason)>1000 or ((v_work<>'fulfilled' or e.work_state<>'pending') and v_reason is null) then raise invalid_parameter_value;end if;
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
revoke all on function public.tla_finance_expense(text,uuid,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.tla_finance_expense(text,uuid,uuid,bigint,jsonb) to authenticated;
commit;
