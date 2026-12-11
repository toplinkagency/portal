begin;
set local lock_timeout='5s';
set local statement_timeout='90s';
-- Source: schema-draft.sql Git blob 5544aa6488cfc55ee98571d75eac9555fd6854db
create schema tla_finance;
revoke all on schema tla_finance from public, anon, authenticated, service_role;
create table tla_finance.methods (
 id uuid primary key default gen_random_uuid(), name text not null check(length(btrim(name)) between 1 and 100),
 value_type text not null check(value_type in ('money','coins')), archived_at timestamptz,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 version bigint not null default 1
);
create unique index finance_method_name on tla_finance.methods(lower(regexp_replace(btrim(name),'[[:space:]]+',' ','g')));
create table tla_finance.categories (
 id uuid primary key default gen_random_uuid(),name text not null check(length(btrim(name)) between 1 and 100),
 description text check(length(description)<=300), archived_at timestamptz,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),version bigint not null default 1
);
create unique index finance_category_name on tla_finance.categories(lower(regexp_replace(btrim(name),'[[:space:]]+',' ','g')));
create table tla_finance.beneficiaries (
 id uuid primary key default gen_random_uuid(),name text not null check(length(btrim(name)) between 1 and 100),
 poppo_id text check(poppo_id ~ '^[0-9]{1,30}$'),category_id uuid references tla_finance.categories(id) on delete restrict,
 method_id uuid references tla_finance.methods(id) on delete restrict,archived_at timestamptz,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),version bigint not null default 1
);
create unique index finance_beneficiary_poppo on tla_finance.beneficiaries(poppo_id) where poppo_id is not null;
create table tla_finance.settings (
 singleton boolean primary key default true check(singleton), coins_per_usd numeric(20,6) not null default 9900 check(coins_per_usd>0),
 payable_after_days integer not null default 1 check(payable_after_days>=0),
 due_after_days integer not null default 5 check(due_after_days>=payable_after_days),
 reminder_lead_days integer not null default 1 check(reminder_lead_days>=0),
 reminder_time time not null default '09:00', updated_at timestamptz not null default now(), version bigint not null default 1
);
create table tla_finance.audit (
 id bigint generated always as identity primary key, actor uuid not null, action text not null,
 entity text not null, entity_id uuid, before_state jsonb, after_state jsonb, recorded_at timestamptz not null default now()
);
-- Private schema, no client grants or policies until gateway and tests are reviewed.
alter table tla_finance.methods enable row level security;
alter table tla_finance.categories enable row level security;
alter table tla_finance.beneficiaries enable row level security;
alter table tla_finance.settings enable row level security;
alter table tla_finance.audit enable row level security;
revoke all on all tables in schema tla_finance from public,anon,authenticated,service_role;
revoke all on all sequences in schema tla_finance from public,anon,authenticated,service_role;
-- Reuse live account + session check, never trust UI or user_metadata.
create function tla_finance.assert_super_admin() returns void language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.tla_session_allowed(false) or not exists(
 select 1 from public.admin_users a where a.user_id=auth.uid() and a.role='super_admin'
 and a.is_active and a.account_status='active' and not a.must_change_password
 ) then raise insufficient_privilege; end if;
end $$;
revoke all on function tla_finance.assert_super_admin() from public,anon,authenticated,service_role;
insert into tla_finance.methods(name,value_type) values ('PIX','money'),('Revolut','money'),('PayPal','money'),('Wise','money'),('MB WAY','money'),('Transferência bancária','money'),('Moedas Poppo','coins');
insert into tla_finance.categories(name) values ('Eventos'),('Influencers'),('Marketing'),('Design'),('Apoio Lives'),('Treinamentos'),('Publicidade'),('VAR'),('Psicologia');
insert into tla_finance.settings(singleton) values(true);

-- Source: gateway-draft.sql Git blob fcf75792a54c5aa6ca1010a0b4eb77a9476c6767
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

-- Source: expenses-draft.sql Git blob 04facde9589fb84ea4f718bef415cf998bfe7efa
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

-- Source: planning-draft.sql Git blob a5306273b2aaa5653a41f5d38bf2c587f23b5ead
create function tla_finance.guard_cancelled() returns trigger language plpgsql set search_path='' as $$
begin
 if old.work_state='no_payment' and old.evaluation_reason like 'Cancelado · %' then raise exception using errcode='22023',message='FINANCE_CANCELLED';end if;return new;
end $$;
create trigger finance_guard_cancelled before update on tla_finance.expenses for each row execute function tla_finance.guard_cancelled();
revoke all on function tla_finance.guard_cancelled() from public,anon,authenticated,service_role;
create function public.tla_finance_plan(p_action text,p_request uuid,p_values jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare prior tla_finance.requests%rowtype; r jsonb; e tla_finance.expenses%rowtype; v_id uuid; v_version bigint; v_reason text; v_month date; v_day date; v_seen date[]:='{}'; v_first jsonb; v_ben uuid; v_before jsonb; v_today date:=(statement_timestamp() at time zone 'America/Sao_Paulo')::date;
begin
 perform tla_finance.assert_super_admin();
 if p_action is null or p_action not in ('create','recurring','edit','cancel') or p_request is null or p_values is null or jsonb_typeof(p_values)<>'object' or octet_length(p_values::text)>65536 then raise invalid_parameter_value;end if;
 perform pg_advisory_xact_lock(173951,1);perform tla_finance.assert_super_admin();
 select * into prior from tla_finance.requests where request_id=p_request;
 if found then
   if prior.actor is distinct from auth.uid() or prior.action is distinct from 'plan:'||p_action or prior.payload is distinct from p_values then raise invalid_parameter_value;end if;
   return tla_finance.snapshot();
 end if;
 if jsonb_typeof(p_values->'rows') is distinct from 'array' then raise invalid_parameter_value;end if;
 if jsonb_array_length(p_values->'rows') not between 1 and 31 then raise invalid_parameter_value;end if;
 v_ben:=(p_values->>'beneficiaryId')::uuid;
 if v_ben is null or coalesce(p_values->>'month','') !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then raise invalid_parameter_value;end if;
 v_month:=(p_values->>'month'||'-01')::date;
 v_reason:=btrim(coalesce(p_values->>'reason',''));
 if p_action in ('edit','cancel') and length(v_reason) not between 1 and 1000 then raise invalid_parameter_value;end if;
 for r in select value from jsonb_array_elements(p_values->'rows') loop
   if jsonb_typeof(r)<>'object' then raise invalid_parameter_value;end if;
   if p_action in ('edit','cancel') then
     v_id:=(r->>'id')::uuid;v_version:=(r->>'version')::bigint;
     select * into e from tla_finance.expenses where id=v_id for update;
     if not found or e.beneficiary_id<>v_ben or e.activity_date<v_month or e.activity_date>=v_month+interval '1 month' or e.work_state<>'pending' or (p_action='edit' and e.activity_date<v_today) or exists(select from tla_finance.payments where expense_id=e.id) then raise invalid_parameter_value;end if;
     if e.version is distinct from v_version then raise serialization_failure;end if;
   end if;
   if p_action='cancel' then
     v_before:=tla_finance.expense_json(e.id);
     update tla_finance.expenses set work_state='no_payment',due=0,evaluation_reason='Cancelado · '||left(v_reason,988),version=version+1,updated_at=clock_timestamp() where id=e.id;
     insert into tla_finance.audit(actor,action,entity,entity_id,before_state,after_state) values(auth.uid(),'cancel','expenses',e.id,v_before,tla_finance.expense_json(e.id));
   else
     v_day:=(r->>'activityDate')::date;
     if v_day is null or v_day<v_month or v_day>=v_month+(case when p_action='recurring' then interval '12 months' else interval '1 month' end) or (p_action='edit' and v_day<v_today) then raise invalid_parameter_value;end if;
     if p_action='recurring' then
       if date_trunc('month',v_day)::date=any(v_seen) then raise invalid_parameter_value;end if;
       v_seen:=array_append(v_seen,date_trunc('month',v_day)::date);
       if v_first is null then v_first:=r-'activityDate'-'payableDate'-'dueDate';elsif v_first is distinct from r-'activityDate'-'payableDate'-'dueDate' then raise invalid_parameter_value;end if;
     end if;
     perform public.tla_finance_expense(case when p_action='recurring' then 'create' else p_action end,gen_random_uuid(),case when p_action='edit' then v_id else null end,case when p_action='edit' then v_version else null end,r||jsonb_build_object('beneficiaryId',v_ben,'weeks',1,'reason',v_reason));
   end if;
 end loop;
 insert into tla_finance.requests(request_id,actor,action,payload) values(p_request,auth.uid(),'plan:'||p_action,p_values);
 return tla_finance.snapshot();
end $$;
revoke all on function public.tla_finance_plan(text,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.tla_finance_plan(text,uuid,jsonb) to authenticated;

-- Source: events-draft.sql Git blob cd867167077824904eeb24265ba96df027a855be
create table tla_finance.financial_events(
 id uuid primary key default gen_random_uuid(), operational_event_id uuid unique,
 name text not null check(length(btrim(name)) between 1 and 200), activity_date date not null,
 prize_usd numeric(24,2) not null check(prize_usd>=0), version bigint not null default 1,
 created_by uuid not null, created_at timestamptz not null default clock_timestamp()
);
-- Intentionally no FK to public.events: operational deletion must preserve financial history.
create table tla_finance.event_presentations(
 event_id uuid not null references tla_finance.financial_events on delete restrict,
 expense_id uuid primary key references tla_finance.expenses on delete restrict
);
create table tla_finance.event_sponsors(
 id uuid primary key default gen_random_uuid(), event_id uuid not null references tla_finance.financial_events on delete restrict,
 name text not null check(length(btrim(name)) between 1 and 100), promised_usd numeric(24,2) not null check(promised_usd>0)
);
create unique index finance_event_sponsor_name on tla_finance.event_sponsors(event_id,lower(regexp_replace(btrim(name),'[[:space:]]+',' ','g')));
create table tla_finance.prize_allocations(
 id uuid primary key default gen_random_uuid(), event_id uuid not null references tla_finance.financial_events on delete restrict,
 winner_name text not null check(length(btrim(winner_name)) between 1 and 150), poppo_id text check(poppo_id ~ '^[0-9]{1,30}$'),
 allocated_usd numeric(24,2) not null check(allocated_usd>0)
);
create table tla_finance.prize_movements(
 id uuid primary key default gen_random_uuid(), event_id uuid not null references tla_finance.financial_events on delete restrict,
 kind text not null check(kind in ('received','direct','delivered')),
 sponsor_id uuid references tla_finance.event_sponsors on delete restrict, allocation_id uuid references tla_finance.prize_allocations on delete restrict,
 method_id uuid not null references tla_finance.methods on delete restrict, method_name text not null,
 currency text not null check(currency in ('USD','BRL','EUR','COINS')), original_amount numeric(24,2) not null check(original_amount>0),
 units_per_usd numeric(20,6) not null check(units_per_usd>0), allocated_usd numeric(24,2) not null check(allocated_usd>0),
 movement_date date not null, recorded_by uuid not null, recorded_at timestamptz not null default clock_timestamp(),
 check(currency<>'USD' or units_per_usd=1),check(currency<>'COINS' or original_amount=trunc(original_amount)),
 check((kind='received' and sponsor_id is not null and allocation_id is null) or (kind='direct' and sponsor_id is not null and allocation_id is not null) or (kind='delivered' and sponsor_id is null and allocation_id is not null))
);
create table tla_finance.prize_reversals(
 movement_id uuid primary key references tla_finance.prize_movements on delete restrict,
 reason text not null check(length(btrim(reason)) between 1 and 1000), recorded_by uuid not null, recorded_at timestamptz not null default clock_timestamp()
);
create index finance_sponsor_event on tla_finance.event_sponsors(event_id);
create index finance_allocation_event on tla_finance.prize_allocations(event_id);
create index finance_movement_event on tla_finance.prize_movements(event_id);
create index finance_movement_sponsor on tla_finance.prize_movements(sponsor_id);
create index finance_movement_allocation on tla_finance.prize_movements(allocation_id);
create index finance_movement_method on tla_finance.prize_movements(method_id);
alter table tla_finance.financial_events enable row level security;
alter table tla_finance.event_presentations enable row level security;
alter table tla_finance.event_sponsors enable row level security;
alter table tla_finance.prize_allocations enable row level security;
alter table tla_finance.prize_movements enable row level security;
alter table tla_finance.prize_reversals enable row level security;
revoke all on all tables in schema tla_finance from public,anon,authenticated,service_role;
create function tla_finance.active_prize_total(p_event uuid,p_sponsor uuid default null,p_allocation uuid default null) returns numeric language sql stable set search_path='' as $$
 select coalesce(sum(m.allocated_usd),0) from tla_finance.prize_movements m
 where m.event_id=p_event and (p_sponsor is null or m.sponsor_id=p_sponsor) and (p_allocation is null or m.allocation_id=p_allocation)
 and not exists(select from tla_finance.prize_reversals r where r.movement_id=m.id)
$$;
create function tla_finance.event_json(p_id uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',e.id,'version',e.version::text,'operationalId',e.operational_event_id,'name',e.name,'activityDate',e.activity_date,'prizeUsd',e.prize_usd::text,
 'presentationIds',coalesce((select jsonb_agg(expense_id order by expense_id) from tla_finance.event_presentations where event_id=e.id),'[]'::jsonb),
 'presentationPlannedUsd',p.planned::text,'presentationDueUsd',p.due::text,'presentationPaidUsd',p.paid::text,'presentationBalanceUsd',p.balance::text,
 'sponsorPromisedUsd',s.promised::text,'sponsorConfirmedUsd',s.confirmed::text,'sponsorOutstandingUsd',(s.promised-s.confirmed)::text,
 'tlaPrizeCommitmentUsd',(e.prize_usd-s.promised)::text,'tlaTotalPlannedUsd',(p.planned+e.prize_usd-s.promised)::text,
 'distributedUsd',a.allocated::text,'undistributedUsd',(e.prize_usd-a.allocated)::text,'deliveredUsd',m.delivered::text,'undeliveredUsd',(e.prize_usd-m.delivered)::text,
 'tlaPrizeSentUsd',m.sent::text,'sponsorReceivedUsd',m.received::text,'sponsorDirectUsd',m.direct::text,'tlaPrizeNetCashUsd',(m.sent-m.received)::text,
 'tlaTotalNetCashUsd',(p.paid+m.sent-m.received)::text,
 'sponsors',s.items,'allocations',a.items,'movements',m.items)
 from tla_finance.financial_events e
 cross join lateral(select coalesce(sum((j->>'plannedUsd')::numeric),0) planned,coalesce(sum((j->>'dueUsd')::numeric),0) due,coalesce(sum((j->>'paidUsd')::numeric),0) paid,coalesce(sum((j->>'balanceUsd')::numeric),0) balance
 from (select tla_finance.expense_json(expense_id) j from tla_finance.event_presentations where event_id=e.id) p0) p
 cross join lateral(select coalesce(sum(x.promised_usd),0) promised,coalesce(sum(x.confirmed),0) confirmed,
 coalesce(jsonb_agg(jsonb_build_object('id',x.id,'name',x.name,'promisedUsd',x.promised_usd::text,'confirmedUsd',x.confirmed::text,'outstandingUsd',(x.promised_usd-x.confirmed)::text) order by x.name),'[]'::jsonb) items
 from (select s0.*,tla_finance.active_prize_total(e.id,s0.id) confirmed from tla_finance.event_sponsors s0 where s0.event_id=e.id) x) s
 cross join lateral(select coalesce(sum(x.allocated_usd),0) allocated,
 coalesce(jsonb_agg(jsonb_build_object('id',x.id,'winner',x.winner_name,'poppo',x.poppo_id,'allocatedUsd',x.allocated_usd::text,'deliveredUsd',x.delivered::text,'balanceUsd',(x.allocated_usd-x.delivered)::text) order by x.winner_name),'[]'::jsonb) items
 from (select a0.*,tla_finance.active_prize_total(e.id,null,a0.id) delivered from tla_finance.prize_allocations a0 where a0.event_id=e.id) x) a
 cross join lateral(select
 coalesce(sum(q.allocated_usd) filter(where r.movement_id is null and q.kind in ('direct','delivered')),0) delivered,
 coalesce(sum(tla_finance.usd(q.original_amount,q.units_per_usd)) filter(where r.movement_id is null and q.kind='delivered'),0) sent,
 coalesce(sum(tla_finance.usd(q.original_amount,q.units_per_usd)) filter(where r.movement_id is null and q.kind='received'),0) received,
 coalesce(sum(q.allocated_usd) filter(where r.movement_id is null and q.kind='direct'),0) direct,
 coalesce(jsonb_agg(jsonb_build_object('id',q.id,'kind',q.kind,'sponsorId',q.sponsor_id,'allocationId',q.allocation_id,'methodId',q.method_id,'methodName',q.method_name,'currency',q.currency,'amount',q.original_amount::text,'rate',q.units_per_usd::text,'allocatedUsd',q.allocated_usd::text,'date',q.movement_date,'reversal',r.reason) order by q.movement_date,q.id),'[]'::jsonb) items
 from tla_finance.prize_movements q left join tla_finance.prize_reversals r on r.movement_id=q.id where q.event_id=e.id) m
 where e.id=p_id
$$;
revoke all on function tla_finance.active_prize_total(uuid,uuid,uuid),tla_finance.event_json(uuid) from public,anon,authenticated,service_role;
alter function tla_finance.snapshot() rename to expense_snapshot;
create function tla_finance.snapshot() returns jsonb language sql stable set search_path='' as $$
 with c as (select tla_finance.expense_snapshot() j)
 select c.j || jsonb_build_object(
 'methods',(select coalesce(jsonb_agg(x || jsonb_build_object('usage',(x->>'usage')::bigint+(select count(*) from tla_finance.prize_movements where method_id=(x->>'id')::uuid)) order by x->>'name'),'[]'::jsonb) from jsonb_array_elements(c.j->'methods') x),
 'financialEvents',(select coalesce(jsonb_agg(tla_finance.event_json(id) order by activity_date desc,id),'[]'::jsonb) from tla_finance.financial_events),
 'operationalEvents',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'activityDate',event_date) order by event_date desc,id),'[]'::jsonb) from public.events)
 ) from c
$$;
revoke all on function tla_finance.snapshot() from public,anon,authenticated,service_role;
create or replace function tla_finance.guard_method_type() returns trigger language plpgsql set search_path='' as $$
begin
 if new.value_type is distinct from old.value_type and
 (exists(select from tla_finance.expenses where method_id=old.id) or exists(select from tla_finance.payments where method_id=old.id) or exists(select from tla_finance.prize_movements where method_id=old.id)) then
 raise exception using errcode='23503',message='FINANCE_IN_USE';end if;return new;
end $$;

create function tla_finance.guard_presentation_date() returns trigger language plpgsql set search_path='' as $$
begin
 if new.activity_date is distinct from old.activity_date and exists(select from tla_finance.event_presentations where expense_id=old.id) then raise exception using errcode='22023',message='FINANCE_LINKED_EVENT_DATE';end if;return new;
end $$;
create trigger finance_guard_presentation_date before update of activity_date on tla_finance.expenses for each row execute function tla_finance.guard_presentation_date();
revoke all on function tla_finance.guard_presentation_date() from public,anon,authenticated,service_role;
create function public.tla_finance_event(p_action text,p_request uuid,p_id uuid default null,p_expected bigint default null,p_values jsonb default '{}'::jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare e tla_finance.financial_events%rowtype; prior tla_finance.requests%rowtype; s tla_finance.event_sponsors%rowtype; a tla_finance.prize_allocations%rowtype;
 m tla_finance.methods%rowtype; q tla_finance.prize_movements%rowtype; ex tla_finance.expenses%rowtype;
 v_id uuid;v_oper uuid;v_sponsor uuid;v_allocation uuid;v_name text;v_day date;v_reason text;v_kind text;v_currency text;v_rate numeric;v_amount numeric;v_usd numeric;v_before jsonb;v_poppo text;
begin
 perform tla_finance.assert_super_admin();
 if p_action is null or p_action not in ('create','budget','presentation','sponsor','allocation','movement','reverse') or p_request is null or p_values is null or jsonb_typeof(p_values)<>'object' or octet_length(p_values::text)>8192 then raise invalid_parameter_value;end if;
 perform pg_advisory_xact_lock(173951,1);perform tla_finance.assert_super_admin();
 select * into prior from tla_finance.requests where request_id=p_request;
 if found then
 if prior.actor is distinct from auth.uid() or prior.action is distinct from 'event:'||p_action or prior.expense_id is distinct from p_id or prior.expected is distinct from p_expected or prior.payload is distinct from p_values then raise invalid_parameter_value;end if;
 return tla_finance.snapshot();end if;
 if p_action='create' then
   if p_id is not null or p_expected is not null then raise invalid_parameter_value;end if;
   v_oper:=nullif(p_values->>'operationalId','')::uuid;
   if v_oper is not null then
     select name,event_date into v_name,v_day from public.events where id=v_oper;
     if not found then raise no_data_found;end if;
   else v_name:=btrim(coalesce(p_values->>'name',''));v_day:=(p_values->>'activityDate')::date;end if;
   if length(v_name) not between 1 and 200 or v_day is null then raise invalid_parameter_value;end if;
   v_usd:=tla_finance.amount(p_values->>'prizeUsd','USD');
   insert into tla_finance.financial_events(operational_event_id,name,activity_date,prize_usd,created_by) values(v_oper,v_name,v_day,v_usd,auth.uid()) returning id into v_id;
 else
   select * into e from tla_finance.financial_events where id=p_id for update;
   if not found then raise no_data_found;end if;if e.version is distinct from p_expected then raise serialization_failure;end if;
   v_id:=e.id;v_before:=tla_finance.event_json(e.id);
   if p_action='budget' then
     v_usd:=tla_finance.amount(p_values->>'prizeUsd','USD');v_reason:=btrim(coalesce(p_values->>'reason',''));
     if length(v_reason) not between 1 and 1000 or v_usd<(select coalesce(sum(promised_usd),0) from tla_finance.event_sponsors where event_id=e.id) or v_usd<(select coalesce(sum(allocated_usd),0) from tla_finance.prize_allocations where event_id=e.id) then raise invalid_parameter_value;end if;
     update tla_finance.financial_events set prize_usd=v_usd where id=e.id;
   elsif p_action='presentation' then
     select * into ex from tla_finance.expenses where id=(p_values->>'expenseId')::uuid;
     if not found then raise no_data_found;end if;
     if ex.activity_date<>e.activity_date then raise invalid_parameter_value;end if;
     insert into tla_finance.event_presentations(event_id,expense_id) values(e.id,ex.id);
   elsif p_action='sponsor' then
     v_name:=btrim(coalesce(p_values->>'name',''));v_usd:=tla_finance.amount(p_values->>'promisedUsd','USD');
     if length(v_name) not between 1 and 100 or v_usd<=0 or v_usd+(select coalesce(sum(promised_usd),0) from tla_finance.event_sponsors where event_id=e.id)>e.prize_usd then raise invalid_parameter_value;end if;
     insert into tla_finance.event_sponsors(event_id,name,promised_usd) values(e.id,v_name,v_usd);
   elsif p_action='allocation' then
     v_name:=btrim(coalesce(p_values->>'winner',''));v_poppo:=nullif(btrim(coalesce(p_values->>'poppo','')),'');v_usd:=tla_finance.amount(p_values->>'allocatedUsd','USD');
     if length(v_name) not between 1 and 150 or (v_poppo is not null and v_poppo !~ '^[0-9]{1,30}$') or v_usd<=0 or v_usd+(select coalesce(sum(allocated_usd),0) from tla_finance.prize_allocations where event_id=e.id)>e.prize_usd then raise invalid_parameter_value;end if;
     insert into tla_finance.prize_allocations(event_id,winner_name,poppo_id,allocated_usd) values(e.id,v_name,v_poppo,v_usd);
   elsif p_action='movement' then
     v_kind:=p_values->>'kind';v_sponsor:=nullif(p_values->>'sponsorId','')::uuid;v_allocation:=nullif(p_values->>'allocationId','')::uuid;
     v_usd:=tla_finance.amount(p_values->>'allocatedUsd','USD');
     if v_usd<=0 or v_kind is null or v_kind not in ('received','direct','delivered') then raise invalid_parameter_value;end if;
     if v_kind in ('received','direct') then
       select * into s from tla_finance.event_sponsors where id=v_sponsor and event_id=e.id;
       if not found or v_usd+tla_finance.active_prize_total(e.id,s.id)>s.promised_usd then raise invalid_parameter_value;end if;
     elsif v_sponsor is not null then raise invalid_parameter_value;end if;
     if v_kind in ('direct','delivered') then
       select * into a from tla_finance.prize_allocations where id=v_allocation and event_id=e.id;
       if not found or v_usd+tla_finance.active_prize_total(e.id,null,a.id)>a.allocated_usd then raise invalid_parameter_value;end if;
     elsif v_allocation is not null then raise invalid_parameter_value;end if;
     select * into m from tla_finance.methods where id=(p_values->>'methodId')::uuid and archived_at is null;
     if not found then raise invalid_parameter_value;end if;
     v_currency:=p_values->>'currency';if (m.value_type='coins') is distinct from (v_currency='COINS') then raise invalid_parameter_value;end if;
     v_rate:=tla_finance.rate(p_values->>'rate',v_currency);v_amount:=tla_finance.amount(p_values->>'amount',v_currency);v_day:=(p_values->>'date')::date;
     if v_amount<=0 or v_day is null or v_day>(statement_timestamp() at time zone 'America/Sao_Paulo')::date then raise invalid_parameter_value;end if;
     insert into tla_finance.prize_movements(event_id,kind,sponsor_id,allocation_id,method_id,method_name,currency,original_amount,units_per_usd,allocated_usd,movement_date,recorded_by)
     values(e.id,v_kind,v_sponsor,v_allocation,m.id,m.name,v_currency,v_amount,v_rate,v_usd,v_day,auth.uid());
   else
     v_reason:=btrim(coalesce(p_values->>'reason',''));if length(v_reason) not between 1 and 1000 then raise invalid_parameter_value;end if;
     select * into q from tla_finance.prize_movements where id=(p_values->>'movementId')::uuid and event_id=e.id;if not found then raise no_data_found;end if;
     insert into tla_finance.prize_reversals(movement_id,reason,recorded_by) values(q.id,v_reason,auth.uid());
   end if;
   update tla_finance.financial_events set version=version+1 where id=e.id;
 end if;
 insert into tla_finance.audit(actor,action,entity,entity_id,before_state,after_state) values(auth.uid(),p_action,'financial_events',v_id,v_before,tla_finance.event_json(v_id)||jsonb_build_object('changeReason',v_reason));
 insert into tla_finance.requests(request_id,actor,action,expense_id,expected,payload) values(p_request,auth.uid(),'event:'||p_action,p_id,p_expected,p_values);
 return tla_finance.snapshot();
end $$;
revoke all on function public.tla_finance_event(text,uuid,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.tla_finance_event(text,uuid,uuid,bigint,jsonb) to authenticated;

-- Source: payment-profiles-draft.sql Git blob abcb93c87ae7ae10dd7ba151b84cee2d94fd40f0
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
 select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'beneficiaryId',e.beneficiary_id,'name',e.beneficiary_name,'dueDate',e.due_date,'currency',e.currency,'balance',z.balance::text,'identifierType',p.identifier_type,'identifier',p.identifier,'holder',p.holder) order by e.due_date,e.beneficiary_name,e.id),'[]'::jsonb)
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

-- Source: reminders-draft.sql Git blob 5917658491fc2116c40ed86bc416426463e2b5cc
create table tla_finance.reminders(
 id uuid primary key default gen_random_uuid(), expense_id uuid not null references tla_finance.expenses on delete restrict,
 kind text not null check(kind in ('assessment','payment_due','overdue','rollover')),
 cycle date not null, created_at timestamptz not null default clock_timestamp(), acknowledged_at timestamptz, acknowledged_by uuid,
 unique(expense_id,kind,cycle)
);
alter table tla_finance.reminders enable row level security;
revoke all on tla_finance.reminders from public,anon,authenticated,service_role;
create index finance_reminder_open on tla_finance.reminders(expense_id) where acknowledged_at is null;
-- A rollover is the next Sunday at 13:00 in the official Poppo timezone.
create function tla_finance.next_rollover(p_now timestamptz) returns timestamp language sql stable strict set search_path='' as $$
 select d+case when d<=local_now then interval '7 days' else interval '0 days' end
 from (select p_now at time zone 'America/Sao_Paulo' local_now) t
 cross join lateral (select local_now::date+(7-extract(dow from local_now)::int)%7+time '13:00' d) q
$$;
create function tla_finance.reminder_candidates(p_now timestamptz)
returns table(expense_id uuid,kind text,cycle date) language sql stable set search_path='' as $$
 with t as (select p_now at time zone 'America/Sao_Paulo' n,tla_finance.next_rollover(p_now) rollover),
 eligible as (
 select e.*, m.value_type, t.n,t.rollover,s.reminder_lead_days,s.reminder_time,
 e.due-coalesce((select sum(q.allocated_amount) from tla_finance.payments q where q.expense_id=e.id and not exists(select 1 from tla_finance.reversals r where r.payment_id=q.id)),0) balance
 from tla_finance.expenses e join tla_finance.methods m on m.id=e.method_id cross join t cross join tla_finance.settings s where s.singleton)
 select id,'assessment',activity_date from eligible where work_state='pending' and activity_date<=n::date and n>=activity_date+reminder_time
 union all
 select id,'payment_due',due_date from eligible where work_state in ('fulfilled','partial') and balance>0 and payable_date<=n::date and n::date<=due_date and n>=greatest(payable_date,due_date-reminder_lead_days)+reminder_time
 union all
 select id,'overdue',due_date from eligible where work_state in ('fulfilled','partial') and balance>0 and payable_date<=n::date and n::date>due_date
 union all
 select id,'rollover',rollover::date from eligible where work_state in ('fulfilled','partial') and balance>0 and payable_date<=n::date and value_type='coins'
 and n>=greatest(payable_date,rollover::date-reminder_lead_days)+reminder_time and n<rollover
$$;
create function tla_finance.sync_reminders(p_now timestamptz) returns void language sql volatile set search_path='' as $$
 insert into tla_finance.reminders(expense_id,kind,cycle)
 select expense_id,kind,cycle from tla_finance.reminder_candidates(p_now)
 on conflict(expense_id,kind,cycle) do nothing
$$;
revoke all on function tla_finance.next_rollover(timestamptz),tla_finance.reminder_candidates(timestamptz),tla_finance.sync_reminders(timestamptz) from public,anon,authenticated,service_role;
alter function tla_finance.snapshot() rename to profiles_snapshot;
create function tla_finance.snapshot() returns jsonb language sql stable set search_path='' as $$
 select tla_finance.profiles_snapshot() || jsonb_build_object('nextRollover',to_char(tla_finance.next_rollover(statement_timestamp()),'YYYY-MM-DD"T"HH24:MI'))
$$;
revoke all on function tla_finance.snapshot() from public,anon,authenticated,service_role;
create function public.tla_finance_reminders(p_action text default 'read',p_id uuid default null)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare v_now timestamptz:=statement_timestamp();v_rows jsonb;v_history jsonb;
begin
 perform tla_finance.assert_super_admin();
 if p_action is null or p_action not in ('read','ack') or (p_action='ack' and p_id is null) then raise invalid_parameter_value;end if;
 perform pg_advisory_xact_lock(173951,1);perform tla_finance.assert_super_admin();
 perform tla_finance.sync_reminders(v_now);
 if p_action='ack' then
 update tla_finance.reminders set acknowledged_at=v_now,acknowledged_by=auth.uid() where id=p_id and acknowledged_at is null;
 if found then insert into tla_finance.audit(actor,action,entity,entity_id) values(auth.uid(),'ack','reminders',p_id);end if;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'expenseId',r.expense_id,'kind',r.kind,'cycle',r.cycle,'name',e.beneficiary_name,'purpose',e.purpose,'dueDate',e.due_date) order by case r.kind when 'overdue' then 0 when 'rollover' then 1 when 'payment_due' then 2 else 3 end,e.due_date,r.id),'[]'::jsonb) into v_rows
 from tla_finance.reminders r join tla_finance.expenses e on e.id=r.expense_id
 join tla_finance.reminder_candidates(v_now) c on c.expense_id=r.expense_id and c.kind=r.kind and c.cycle=r.cycle where r.acknowledged_at is null;
 select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'kind',x.kind,'cycle',x.cycle,'name',x.beneficiary_name,'acknowledgedAt',x.acknowledged_at,'createdAt',x.created_at) order by x.created_at desc,x.id),'[]'::jsonb) into v_history
 from (select r.*,e.beneficiary_name from tla_finance.reminders r join tla_finance.expenses e on e.id=r.expense_id order by r.created_at desc,r.id limit 100) x;
 return jsonb_build_object('items',v_rows,'history',v_history,'rollover',to_char(tla_finance.next_rollover(v_now),'YYYY-MM-DD"T"HH24:MI'),'localTime',to_char(v_now at time zone 'America/Sao_Paulo','YYYY-MM-DD"T"HH24:MI'));
end $$;
revoke all on function public.tla_finance_reminders(text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.tla_finance_reminders(text,uuid) to authenticated;

-- Source: event-extensions-draft.sql Git blob 836ec4573bf778d8e0ad38b77641d7f1c188b7e3
alter table tla_finance.financial_events add column prize_currency text not null default 'USD' check(prize_currency in ('USD','COINS')),add column prize_amount numeric(24,2),add column prize_rate numeric(20,6) not null default 1 check(prize_rate>0);
update tla_finance.financial_events set prize_amount=prize_usd;
alter table tla_finance.financial_events alter column prize_amount set not null,add check(prize_amount>=0),add check(prize_currency<>'COINS' or prize_amount=trunc(prize_amount)),add check(prize_currency<>'USD' or prize_rate=1);
alter table tla_finance.prize_allocations add column pay_beneficiary_id uuid references tla_finance.beneficiaries on delete restrict,add column pay_method_id uuid references tla_finance.methods on delete restrict,add column pay_due_date date,add column tla_target_usd numeric(24,2);
alter table tla_finance.prize_allocations add check((pay_beneficiary_id is null and pay_method_id is null and pay_due_date is null and tla_target_usd is null) or (pay_beneficiary_id is not null and pay_method_id is not null and pay_due_date is not null and tla_target_usd is not null and tla_target_usd>0 and tla_target_usd<=allocated_usd));
create index finance_prize_pay_method on tla_finance.prize_allocations(pay_method_id,pay_due_date);
create index finance_prize_pay_beneficiary on tla_finance.prize_allocations(pay_beneficiary_id);
create or replace function tla_finance.event_json(p_id uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',e.id,'version',e.version::text,'operationalId',e.operational_event_id,'name',e.name,'activityDate',e.activity_date,'prizeUsd',e.prize_usd::text,'prizeCurrency',e.prize_currency,'prizeAmount',e.prize_amount::text,'prizeRate',e.prize_rate::text,
 'presentationIds',coalesce((select jsonb_agg(expense_id order by expense_id) from tla_finance.event_presentations where event_id=e.id),'[]'::jsonb),
 'presentationPlannedUsd',p.planned::text,'presentationDueUsd',p.due::text,'presentationPaidUsd',p.paid::text,'presentationBalanceUsd',p.balance::text,
 'sponsorPromisedUsd',s.promised::text,'sponsorConfirmedUsd',s.confirmed::text,'sponsorOutstandingUsd',(s.promised-s.confirmed)::text,
 'tlaPrizeCommitmentUsd',(e.prize_usd-s.promised)::text,'tlaTotalPlannedUsd',(p.planned+e.prize_usd-s.promised)::text,
 'distributedUsd',a.allocated::text,'undistributedUsd',(e.prize_usd-a.allocated)::text,'deliveredUsd',m.delivered::text,'undeliveredUsd',(e.prize_usd-m.delivered)::text,
 'tlaPrizeSentUsd',m.sent::text,'sponsorReceivedUsd',m.received::text,'sponsorDirectUsd',m.direct::text,'tlaPrizeNetCashUsd',(m.sent-m.received)::text,
 'tlaTotalNetCashUsd',(p.paid+m.sent-m.received)::text,
 'sponsors',s.items,'allocations',a.items,'movements',m.items)
 from tla_finance.financial_events e
 cross join lateral(select coalesce(sum((j->>'plannedUsd')::numeric),0) planned,coalesce(sum((j->>'dueUsd')::numeric),0) due,coalesce(sum((j->>'paidUsd')::numeric),0) paid,coalesce(sum((j->>'balanceUsd')::numeric),0) balance
 from (select tla_finance.expense_json(expense_id) j from tla_finance.event_presentations where event_id=e.id) p0) p
 cross join lateral(select coalesce(sum(x.promised_usd),0) promised,coalesce(sum(x.confirmed),0) confirmed,
 coalesce(jsonb_agg(jsonb_build_object('id',x.id,'name',x.name,'promisedUsd',x.promised_usd::text,'confirmedUsd',x.confirmed::text,'outstandingUsd',(x.promised_usd-x.confirmed)::text) order by x.name),'[]'::jsonb) items
 from (select s0.*,tla_finance.active_prize_total(e.id,s0.id) confirmed from tla_finance.event_sponsors s0 where s0.event_id=e.id) x) s
 cross join lateral(select coalesce(sum(x.allocated_usd),0) allocated,
 coalesce(jsonb_agg(jsonb_build_object('id',x.id,'winner',x.winner_name,'poppo',x.poppo_id,'allocatedUsd',x.allocated_usd::text,'deliveredUsd',x.delivered::text,'balanceUsd',(x.allocated_usd-x.delivered)::text,'payBeneficiaryId',x.pay_beneficiary_id,'payMethodId',x.pay_method_id,'payDueDate',x.pay_due_date,'tlaTargetUsd',x.tla_target_usd::text) order by x.winner_name),'[]'::jsonb) items
 from (select a0.*,tla_finance.active_prize_total(e.id,null,a0.id) delivered from tla_finance.prize_allocations a0 where a0.event_id=e.id) x) a
 cross join lateral(select
 coalesce(sum(q.allocated_usd) filter(where r.movement_id is null and q.kind in ('direct','delivered')),0) delivered,
 coalesce(sum(tla_finance.usd(q.original_amount,q.units_per_usd)) filter(where r.movement_id is null and q.kind='delivered'),0) sent,
 coalesce(sum(tla_finance.usd(q.original_amount,q.units_per_usd)) filter(where r.movement_id is null and q.kind='received'),0) received,
 coalesce(sum(q.allocated_usd) filter(where r.movement_id is null and q.kind='direct'),0) direct,
 coalesce(jsonb_agg(jsonb_build_object('id',q.id,'kind',q.kind,'sponsorId',q.sponsor_id,'allocationId',q.allocation_id,'methodId',q.method_id,'methodName',q.method_name,'currency',q.currency,'amount',q.original_amount::text,'rate',q.units_per_usd::text,'allocatedUsd',q.allocated_usd::text,'date',q.movement_date,'reversal',r.reason) order by q.movement_date,q.id),'[]'::jsonb) items
 from tla_finance.prize_movements q left join tla_finance.prize_reversals r on r.movement_id=q.id where q.event_id=e.id) m
 where e.id=p_id
$$;

create or replace function public.tla_finance_event(p_action text,p_request uuid,p_id uuid default null,p_expected bigint default null,p_values jsonb default '{}'::jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare e tla_finance.financial_events%rowtype; prior tla_finance.requests%rowtype; s tla_finance.event_sponsors%rowtype; a tla_finance.prize_allocations%rowtype;
 m tla_finance.methods%rowtype; v_movement tla_finance.prize_movements%rowtype; ex tla_finance.expenses%rowtype;
 v_id uuid;v_oper uuid;v_sponsor uuid;v_allocation uuid;v_name text;v_day date;v_reason text;v_kind text;v_currency text;v_rate numeric;v_amount numeric;v_usd numeric;v_before jsonb;v_poppo text;v_original numeric;v_prize_currency text;v_prize_rate numeric;v_target numeric;v_beneficiary uuid;v_method uuid;v_due date;v_delivered numeric;v_direct numeric;
begin
 perform tla_finance.assert_super_admin();
 if p_action is null or p_action not in ('create','budget','presentation','sponsor','allocation','movement','reverse','sponsor_edit','allocation_edit','payout') or p_request is null or p_values is null or jsonb_typeof(p_values)<>'object' or octet_length(p_values::text)>8192 then raise invalid_parameter_value;end if;
 perform pg_advisory_xact_lock(173951,1);perform tla_finance.assert_super_admin();
 select * into prior from tla_finance.requests where request_id=p_request;
 if found then
 if prior.actor is distinct from auth.uid() or prior.action is distinct from 'event:'||p_action or prior.expense_id is distinct from p_id or prior.expected is distinct from p_expected or prior.payload is distinct from p_values then raise invalid_parameter_value;end if;
 return tla_finance.snapshot();end if;
 if p_action='create' then
   if p_id is not null or p_expected is not null then raise invalid_parameter_value;end if;
   v_oper:=nullif(p_values->>'operationalId','')::uuid;
   if v_oper is not null then
     select name,event_date into v_name,v_day from public.events where id=v_oper;
     if not found then raise no_data_found;end if;
   else v_name:=btrim(coalesce(p_values->>'name',''));v_day:=(p_values->>'activityDate')::date;end if;
   if length(v_name) not between 1 and 200 or v_day is null then raise invalid_parameter_value;end if;
   v_prize_currency:=coalesce(p_values->>'prizeCurrency','USD');
   if v_prize_currency not in ('USD','COINS') then raise invalid_parameter_value;end if;
   v_original:=tla_finance.amount(coalesce(p_values->>'prizeAmount',p_values->>'prizeUsd'),v_prize_currency);
   v_prize_rate:=tla_finance.rate(coalesce(nullif(p_values->>'prizeRate',''),case when v_prize_currency='COINS' then (select coins_per_usd::text from tla_finance.settings where singleton) end),v_prize_currency);
   v_usd:=round(tla_finance.usd(v_original,v_prize_rate),2);
   insert into tla_finance.financial_events(operational_event_id,name,activity_date,prize_usd,created_by,prize_currency,prize_amount,prize_rate) values(v_oper,v_name,v_day,v_usd,auth.uid(),v_prize_currency,v_original,v_prize_rate) returning id into v_id;
 else
   select * into e from tla_finance.financial_events where id=p_id for update;
   if not found then raise no_data_found;end if;if e.version is distinct from p_expected then raise serialization_failure;end if;
   v_id:=e.id;v_before:=tla_finance.event_json(e.id);
   if p_action='budget' then
     v_prize_currency:=coalesce(p_values->>'prizeCurrency','USD');
   if v_prize_currency not in ('USD','COINS') then raise invalid_parameter_value;end if;
   v_original:=tla_finance.amount(coalesce(p_values->>'prizeAmount',p_values->>'prizeUsd'),v_prize_currency);
   v_prize_rate:=tla_finance.rate(coalesce(nullif(p_values->>'prizeRate',''),case when v_prize_currency='COINS' then (select coins_per_usd::text from tla_finance.settings where singleton) end),v_prize_currency);
   v_usd:=round(tla_finance.usd(v_original,v_prize_rate),2);v_reason:=btrim(coalesce(p_values->>'reason',''));
     if length(v_reason) not between 1 and 1000 or v_usd<(select coalesce(sum(promised_usd),0) from tla_finance.event_sponsors where event_id=e.id) or v_usd<(select coalesce(sum(allocated_usd),0) from tla_finance.prize_allocations where event_id=e.id) then raise invalid_parameter_value;end if;
     update tla_finance.financial_events set prize_usd=v_usd,prize_currency=v_prize_currency,prize_amount=v_original,prize_rate=v_prize_rate where id=e.id;
   elsif p_action='presentation' then
     select * into ex from tla_finance.expenses where id=(p_values->>'expenseId')::uuid;
     if not found then raise no_data_found;end if;
     if ex.activity_date<>e.activity_date then raise invalid_parameter_value;end if;
     insert into tla_finance.event_presentations(event_id,expense_id) values(e.id,ex.id);
   elsif p_action='sponsor' then
     v_name:=btrim(coalesce(p_values->>'name',''));v_usd:=tla_finance.amount(p_values->>'promisedUsd','USD');
     if length(v_name) not between 1 and 100 or v_usd<=0 or v_usd+(select coalesce(sum(promised_usd),0) from tla_finance.event_sponsors where event_id=e.id)>e.prize_usd then raise invalid_parameter_value;end if;
     insert into tla_finance.event_sponsors(event_id,name,promised_usd) values(e.id,v_name,v_usd);
   elsif p_action='allocation' then
     v_name:=btrim(coalesce(p_values->>'winner',''));v_poppo:=nullif(btrim(coalesce(p_values->>'poppo','')),'');v_usd:=tla_finance.amount(p_values->>'allocatedUsd','USD');
     if length(v_name) not between 1 and 150 or (v_poppo is not null and v_poppo !~ '^[0-9]{1,30}$') or v_usd<=0 or v_usd+(select coalesce(sum(allocated_usd),0) from tla_finance.prize_allocations where event_id=e.id)>e.prize_usd then raise invalid_parameter_value;end if;
     insert into tla_finance.prize_allocations(event_id,winner_name,poppo_id,allocated_usd) values(e.id,v_name,v_poppo,v_usd);
   elsif p_action='sponsor_edit' then
     select * into s from tla_finance.event_sponsors where id=(p_values->>'sponsorId')::uuid and event_id=e.id;
     if not found then raise no_data_found;end if;
     v_name:=btrim(coalesce(p_values->>'name',''));v_reason:=btrim(coalesce(p_values->>'reason',''));v_usd:=tla_finance.amount(p_values->>'promisedUsd','USD');
     if length(v_name) not between 1 and 100 or length(v_reason) not between 1 and 1000 or v_usd<=0 or v_usd<tla_finance.active_prize_total(e.id,s.id) or v_usd+(select coalesce(sum(promised_usd),0) from tla_finance.event_sponsors where event_id=e.id and id<>s.id)>e.prize_usd then raise invalid_parameter_value;end if;
     if v_name<>s.name and exists(select from tla_finance.prize_movements where sponsor_id=s.id) then raise invalid_parameter_value;end if;
     update tla_finance.event_sponsors set name=v_name,promised_usd=v_usd where id=s.id;
   elsif p_action='allocation_edit' then
     select * into a from tla_finance.prize_allocations where id=(p_values->>'allocationId')::uuid and event_id=e.id;
     if not found then raise no_data_found;end if;
     v_name:=btrim(coalesce(p_values->>'winner',''));v_poppo:=nullif(btrim(coalesce(p_values->>'poppo','')),'');v_reason:=btrim(coalesce(p_values->>'reason',''));v_usd:=tla_finance.amount(p_values->>'allocatedUsd','USD');
     if length(v_name) not between 1 and 150 or length(v_reason) not between 1 and 1000 or (v_poppo is not null and v_poppo !~ '^[0-9]{1,30}$') or v_usd<=0 or v_usd<tla_finance.active_prize_total(e.id,null,a.id) or v_usd+(select coalesce(sum(allocated_usd),0) from tla_finance.prize_allocations where event_id=e.id and id<>a.id)>e.prize_usd then raise invalid_parameter_value;end if;
     if (v_name<>a.winner_name or v_poppo is distinct from a.poppo_id) and (a.pay_beneficiary_id is not null or exists(select from tla_finance.prize_movements where allocation_id=a.id)) then raise invalid_parameter_value;end if;
     if a.tla_target_usd is not null and v_usd<a.tla_target_usd+(select coalesce(sum(q.allocated_usd),0) from tla_finance.prize_movements q where q.allocation_id=a.id and q.kind='direct' and not exists(select from tla_finance.prize_reversals where movement_id=q.id)) then raise invalid_parameter_value;end if;
     update tla_finance.prize_allocations set winner_name=v_name,poppo_id=v_poppo,allocated_usd=v_usd where id=a.id;
   elsif p_action='payout' then
     select * into a from tla_finance.prize_allocations where id=(p_values->>'allocationId')::uuid and event_id=e.id;
     if not found then raise no_data_found;end if;
     v_reason:=btrim(coalesce(p_values->>'reason',''));if length(v_reason) not between 1 and 1000 then raise invalid_parameter_value;end if;
     v_target:=tla_finance.amount(p_values->>'targetUsd','USD');
     v_beneficiary:=(p_values->>'beneficiaryId')::uuid;v_method:=(p_values->>'methodId')::uuid;v_due:=(p_values->>'dueDate')::date;
     if v_due is null or v_due<e.activity_date or v_target<=0 or not exists(select from tla_finance.beneficiaries b where b.id=v_beneficiary and b.archived_at is null and a.poppo_id is not null and b.poppo_id=a.poppo_id) or not exists(select from tla_finance.methods where id=v_method and archived_at is null and value_type='money') then raise invalid_parameter_value;end if;
     select coalesce(sum(q.allocated_usd) filter(where q.kind='delivered'),0),coalesce(sum(q.allocated_usd) filter(where q.kind='direct'),0) into v_delivered,v_direct from tla_finance.prize_movements q where q.allocation_id=a.id and not exists(select from tla_finance.prize_reversals where movement_id=q.id);
     if v_target<v_delivered or v_target+v_direct>a.allocated_usd then raise invalid_parameter_value;end if;
     update tla_finance.prize_allocations set pay_beneficiary_id=v_beneficiary,pay_method_id=v_method,pay_due_date=v_due,tla_target_usd=v_target where id=a.id;
   elsif p_action='movement' then
     v_kind:=p_values->>'kind';v_sponsor:=nullif(p_values->>'sponsorId','')::uuid;v_allocation:=nullif(p_values->>'allocationId','')::uuid;
     v_usd:=tla_finance.amount(p_values->>'allocatedUsd','USD');
     if v_usd<=0 or v_kind is null or v_kind not in ('received','direct','delivered') then raise invalid_parameter_value;end if;
     if v_kind in ('received','direct') then
       select * into s from tla_finance.event_sponsors where id=v_sponsor and event_id=e.id;
       if not found or v_usd+tla_finance.active_prize_total(e.id,s.id)>s.promised_usd then raise invalid_parameter_value;end if;
     elsif v_sponsor is not null then raise invalid_parameter_value;end if;
     if v_kind in ('direct','delivered') then
       select * into a from tla_finance.prize_allocations where id=v_allocation and event_id=e.id;
       if not found or v_usd+tla_finance.active_prize_total(e.id,null,a.id)>a.allocated_usd then raise invalid_parameter_value;end if;
       if a.tla_target_usd is not null and v_usd+(select coalesce(sum(q.allocated_usd),0) from tla_finance.prize_movements q where q.allocation_id=a.id and q.kind=v_kind and not exists(select from tla_finance.prize_reversals where movement_id=q.id)) > (case when v_kind='delivered' then a.tla_target_usd else a.allocated_usd-a.tla_target_usd end) then raise invalid_parameter_value;end if;
     elsif v_allocation is not null then raise invalid_parameter_value;end if;
     select * into m from tla_finance.methods where id=(p_values->>'methodId')::uuid and archived_at is null;
     if not found then raise invalid_parameter_value;end if;
     v_currency:=p_values->>'currency';if (m.value_type='coins') is distinct from (v_currency='COINS') then raise invalid_parameter_value;end if;
     v_rate:=tla_finance.rate(p_values->>'rate',v_currency);v_amount:=tla_finance.amount(p_values->>'amount',v_currency);v_day:=(p_values->>'date')::date;
     if v_amount<=0 or v_day is null or v_day>(statement_timestamp() at time zone 'America/Sao_Paulo')::date then raise invalid_parameter_value;end if;
     insert into tla_finance.prize_movements(event_id,kind,sponsor_id,allocation_id,method_id,method_name,currency,original_amount,units_per_usd,allocated_usd,movement_date,recorded_by)
     values(e.id,v_kind,v_sponsor,v_allocation,m.id,m.name,v_currency,v_amount,v_rate,v_usd,v_day,auth.uid());
   else
     v_reason:=btrim(coalesce(p_values->>'reason',''));if length(v_reason) not between 1 and 1000 then raise invalid_parameter_value;end if;
     select * into v_movement from tla_finance.prize_movements where id=(p_values->>'movementId')::uuid and event_id=e.id;if not found then raise no_data_found;end if;
     insert into tla_finance.prize_reversals(movement_id,reason,recorded_by) values(v_movement.id,v_reason,auth.uid());
   end if;
   update tla_finance.financial_events set version=version+1 where id=e.id;
 end if;
 insert into tla_finance.audit(actor,action,entity,entity_id,before_state,after_state) values(auth.uid(),p_action,'financial_events',v_id,v_before,tla_finance.event_json(v_id)||jsonb_build_object('changeReason',v_reason));
 insert into tla_finance.requests(request_id,actor,action,expense_id,expected,payload) values(p_request,auth.uid(),'event:'||p_action,p_id,p_expected,p_values);
 return tla_finance.snapshot();
end $$;
revoke all on function public.tla_finance_event(text,uuid,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.tla_finance_event(text,uuid,uuid,bigint,jsonb) to authenticated;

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
 return jsonb_build_object('method',m.name,'detailKind',m.detail_kind,'today',v_today,'until',p_until,'from',p_from,'rows',v_rows);
end $$;
revoke all on function public.tla_finance_payment_list(uuid,date,date) from public,anon,authenticated,service_role;
grant execute on function public.tla_finance_payment_list(uuid,date,date) to authenticated;

-- Prevent changing a money method to Coins after a payout is designated.
create function tla_finance.guard_payout_method() returns trigger language plpgsql set search_path='' as $$
begin
 if new.value_type is distinct from old.value_type and exists(select from tla_finance.prize_allocations where pay_method_id=old.id) then raise foreign_key_violation;end if;
 return new;
end $$;
create trigger finance_guard_payout_method before update of value_type on tla_finance.methods for each row execute function tla_finance.guard_payout_method();
revoke all on function tla_finance.guard_payout_method() from public,anon,authenticated,service_role;

-- Source: critical-confirmation-draft.sql Git blob 99bd2d55a0c4ca313a3edf52898091a3a53b6238
create table tla_finance.confirmation_attempts (
 actor uuid primary key, window_start timestamptz not null, attempts integer not null check(attempts between 1 and 6)
);
create table tla_finance.confirmations (
 id uuid primary key default gen_random_uuid(), actor uuid not null, session_id uuid not null,
 operation text not null, target uuid not null, payload_hash text not null,
 expires_at timestamptz not null default clock_timestamp()+interval '5 minutes', verified_at timestamptz
);
alter table tla_finance.confirmation_attempts enable row level security;
alter table tla_finance.confirmations enable row level security;
revoke all on tla_finance.confirmation_attempts,tla_finance.confirmations from public,anon,authenticated,service_role;
create index finance_confirmations_expiry on tla_finance.confirmations(expires_at);
create function tla_finance.confirmation_hash(p_values jsonb) returns text language sql immutable strict set search_path='' as $$
 select encode(sha256(convert_to(p_values::text,'UTF8')),'hex')
$$;
create function public.tla_finance_confirmation_begin(p_operation text,p_target uuid,p_values jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare v_actor uuid:=auth.uid();v_session uuid:=tla_security.sid();v_n int;v_id uuid;
begin
 perform tla_finance.assert_super_admin();
 if v_session is null or p_target is null or p_operation is null or p_operation not in ('expense:pay','expense:reverse','event:movement','event:reverse','event:budget','event:sponsor_edit','event:allocation_edit','event:payout','plan:cancel','profile:save','profile:delete','catalog:delete','catalog:settings') or p_values is null or jsonb_typeof(p_values)<>'object' or octet_length(p_values::text)>65536 then raise invalid_parameter_value;end if;
 insert into tla_finance.confirmation_attempts as a values(v_actor,clock_timestamp(),1) on conflict(actor) do update set
 window_start=case when a.window_start<=clock_timestamp()-interval '15 minutes' then clock_timestamp() else a.window_start end,
 attempts=case when a.window_start<=clock_timestamp()-interval '15 minutes' then 1 else least(a.attempts+1,6) end returning attempts into v_n;
 if v_n>5 then return jsonb_build_object('limited',true);end if;
 delete from tla_finance.confirmations where expires_at<=clock_timestamp();
 insert into tla_finance.confirmations(actor,session_id,operation,target,payload_hash)
 values(v_actor,v_session,p_operation,p_target,tla_finance.confirmation_hash(p_values)) returning id into v_id;
 return jsonb_build_object('attempt',v_id,'actor',v_actor);
end $$;
-- Only the trusted Edge Function, after verifying the password with Auth, may mark an attempt verified.
create function public.tla_finance_confirmation_issue(p_attempt uuid,p_actor uuid)
returns uuid language plpgsql volatile security definer set search_path='' as $$
declare v_id uuid;
begin
 update tla_finance.confirmations set verified_at=clock_timestamp()
 where id=p_attempt and actor=p_actor and expires_at>clock_timestamp() and verified_at is null returning id into v_id;
 if v_id is null then raise insufficient_privilege;end if;
 delete from tla_finance.confirmation_attempts where actor=p_actor;return v_id;
end $$;
create function tla_finance.consume_confirmation(p_proof uuid,p_operation text,p_target uuid,p_values jsonb)
returns void language plpgsql volatile set search_path='' as $$
declare v_id uuid;
begin
 delete from tla_finance.confirmations where id=p_proof and actor=auth.uid() and session_id=tla_security.sid()
 and operation=p_operation and target=p_target and payload_hash=tla_finance.confirmation_hash(p_values)
 and verified_at is not null and expires_at>clock_timestamp() returning id into v_id;
 if v_id is null then raise exception using errcode='P0001',message='FINANCE_CONFIRMATION_REQUIRED';end if;
 insert into tla_finance.audit(actor,action,entity,entity_id,after_state) values(auth.uid(),'confirmed','critical_operations',p_target,jsonb_build_object('operation',p_operation));
end $$;
revoke all on function tla_finance.confirmation_hash(jsonb),tla_finance.consume_confirmation(uuid,text,uuid,jsonb),public.tla_finance_confirmation_begin(text,uuid,jsonb),public.tla_finance_confirmation_issue(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.tla_finance_confirmation_begin(text,uuid,jsonb) to authenticated;
grant execute on function public.tla_finance_confirmation_issue(uuid,uuid) to service_role;
alter function public.tla_finance_expense(text,uuid,uuid,bigint,jsonb) set schema tla_finance;
revoke all on function tla_finance.tla_finance_expense(text,uuid,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
create function public.tla_finance_expense(p_action text,p_request uuid,p_id uuid default null,p_expected bigint default null,p_values jsonb default '{}'::jsonb) returns jsonb language plpgsql volatile security definer set search_path='' as $$
begin
 perform tla_finance.assert_super_admin();
 perform pg_advisory_xact_lock(173951,1);
 perform tla_finance.assert_super_admin();
 if p_action in ('pay','reverse') then perform tla_finance.consume_confirmation((p_values->>'_proof')::uuid,'expense:'||p_action,p_request,jsonb_build_object('values',p_values-'_proof','id',p_id,'expected',p_expected::text));end if;
 return tla_finance.tla_finance_expense(p_action,p_request,p_id,p_expected,p_values-'_proof');
end $$;
revoke all on function public.tla_finance_expense(text,uuid,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.tla_finance_expense(text,uuid,uuid,bigint,jsonb) to authenticated;
alter function public.tla_finance_event(text,uuid,uuid,bigint,jsonb) set schema tla_finance;
revoke all on function tla_finance.tla_finance_event(text,uuid,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
create function public.tla_finance_event(p_action text,p_request uuid,p_id uuid default null,p_expected bigint default null,p_values jsonb default '{}'::jsonb) returns jsonb language plpgsql volatile security definer set search_path='' as $$
begin
 perform tla_finance.assert_super_admin();
 perform pg_advisory_xact_lock(173951,1);
 perform tla_finance.assert_super_admin();
 if p_action in ('movement','reverse','budget','sponsor_edit','allocation_edit','payout') then perform tla_finance.consume_confirmation((p_values->>'_proof')::uuid,'event:'||p_action,p_request,jsonb_build_object('values',p_values-'_proof','id',p_id,'expected',p_expected::text));end if;
 return tla_finance.tla_finance_event(p_action,p_request,p_id,p_expected,p_values-'_proof');
end $$;
revoke all on function public.tla_finance_event(text,uuid,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.tla_finance_event(text,uuid,uuid,bigint,jsonb) to authenticated;
alter function public.tla_finance_plan(text,uuid,jsonb) set schema tla_finance;
revoke all on function tla_finance.tla_finance_plan(text,uuid,jsonb) from public,anon,authenticated,service_role;
create function public.tla_finance_plan(p_action text,p_request uuid,p_values jsonb) returns jsonb language plpgsql volatile security definer set search_path='' as $$
begin
 perform tla_finance.assert_super_admin();
 perform pg_advisory_xact_lock(173951,1);
 perform tla_finance.assert_super_admin();
 if p_action='cancel' then perform tla_finance.consume_confirmation((p_values->>'_proof')::uuid,'plan:'||p_action,p_request,jsonb_build_object('values',p_values-'_proof'));end if;
 return tla_finance.tla_finance_plan(p_action,p_request,p_values-'_proof');
end $$;
revoke all on function public.tla_finance_plan(text,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.tla_finance_plan(text,uuid,jsonb) to authenticated;
alter function public.tla_finance_profile(text,uuid,uuid,bigint,jsonb) set schema tla_finance;
revoke all on function tla_finance.tla_finance_profile(text,uuid,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
create function public.tla_finance_profile(p_action text,p_beneficiary uuid,p_method uuid,p_expected bigint default null,p_values jsonb default '{}'::jsonb) returns jsonb language plpgsql volatile security definer set search_path='' as $$
begin
 perform tla_finance.assert_super_admin();
 perform pg_advisory_xact_lock(173951,1);
 perform tla_finance.assert_super_admin();
 if p_action in ('save','delete') then perform tla_finance.consume_confirmation((p_values->>'_proof')::uuid,'profile:'||p_action,p_beneficiary,jsonb_build_object('values',p_values-'_proof','method',p_method,'expected',p_expected::text));end if;
 return tla_finance.tla_finance_profile(p_action,p_beneficiary,p_method,p_expected,p_values-'_proof');
end $$;
revoke all on function public.tla_finance_profile(text,uuid,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.tla_finance_profile(text,uuid,uuid,bigint,jsonb) to authenticated;
alter function public.tla_finance_catalog(text,text,uuid,bigint,jsonb) set schema tla_finance;
revoke all on function tla_finance.tla_finance_catalog(text,text,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
create function public.tla_finance_catalog(p_action text,p_kind text default null,p_id uuid default null,p_expected bigint default null,p_values jsonb default '{}'::jsonb) returns jsonb language plpgsql volatile security definer set search_path='' as $$
begin
 perform tla_finance.assert_super_admin();
 perform pg_advisory_xact_lock(173951,1);
 perform tla_finance.assert_super_admin();
 if p_action in ('delete','settings') then perform tla_finance.consume_confirmation((p_values->>'_proof')::uuid,'catalog:'||p_action,coalesce(p_id,'00000000-0000-0000-0000-000000000000'::uuid),jsonb_build_object('values',p_values-'_proof','kind',p_kind,'expected',p_expected::text));end if;
 return tla_finance.tla_finance_catalog(p_action,p_kind,p_id,p_expected,p_values-'_proof');
end $$;
revoke all on function public.tla_finance_catalog(text,text,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.tla_finance_catalog(text,text,uuid,bigint,jsonb) to authenticated;

-- Source: pagination-draft.sql Git blob 9df99f3b8f1ef425601fc1ab88af97b6fd84dae8
create index finance_expenses_activity_id on tla_finance.expenses(activity_date desc,id desc);
create index finance_expenses_beneficiary_activity_id on tla_finance.expenses(beneficiary_id,activity_date desc,id desc);
create index finance_payments_date_id on tla_finance.payments(paid_date,id);
create function public.tla_finance_expense_page(p_view text,p_month date default null,p_beneficiary uuid default null,p_query text default '',p_cursor_date date default null,p_cursor_id uuid default null,p_limit integer default 40)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_items jsonb;v_count integer;v_last jsonb;v_query text:=lower(btrim(coalesce(p_query,'')));v_today date:=(statement_timestamp() at time zone 'America/Sao_Paulo')::date;
begin
 perform tla_finance.assert_super_admin();
 if p_view is null or p_view not in ('expenses','agenda') or p_limit is null or p_limit not between 1 and 100 or length(v_query)>200 or (p_cursor_date is null)<>(p_cursor_id is null) or (p_month is not null and extract(day from p_month)<>1) then raise invalid_parameter_value;end if;
 with selected as materialized (
  select e.id,e.activity_date from tla_finance.expenses e
  where (p_month is null or (e.activity_date>=p_month and e.activity_date<p_month+interval '1 month'))
  and (p_beneficiary is null or e.beneficiary_id=p_beneficiary)
  and (v_query='' or strpos(lower(concat_ws(' ',e.beneficiary_name,e.purpose,e.poppo_id,e.event_reference)),v_query)>0)
  and (p_view<>'agenda' or (e.activity_date>=v_today and e.work_state='pending'))
  and (p_cursor_date is null or (p_view='agenda' and (e.activity_date,e.id)>(p_cursor_date,p_cursor_id)) or (p_view='expenses' and (e.activity_date,e.id)<(p_cursor_date,p_cursor_id)))
  order by case when p_view='agenda' then e.activity_date end asc,case when p_view='agenda' then e.id end asc,
   case when p_view='expenses' then e.activity_date end desc,case when p_view='expenses' then e.id end desc
  limit p_limit+1
 ), ranked as (select *,row_number() over(order by case when p_view='agenda' then activity_date end asc,case when p_view='agenda' then id end asc,case when p_view='expenses' then activity_date end desc,case when p_view='expenses' then id end desc) rn from selected)
 select coalesce(jsonb_agg(tla_finance.expense_json(id) order by rn) filter(where rn<=p_limit),'[]'::jsonb),count(*) into v_items,v_count from ranked;
 if v_count>p_limit then v_last:=v_items->(p_limit-1);end if;
 return jsonb_build_object('items',v_items,'next',case when v_last is null then null else jsonb_build_object('date',v_last->>'activityDate','id',v_last->>'id') end);
end $$;
revoke all on function public.tla_finance_expense_page(text,date,uuid,text,date,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.tla_finance_expense_page(text,date,uuid,text,date,uuid,integer) to authenticated;

-- Source: revision-draft.sql Git blob 66e6290f4095b6c2169361062ce89bcc15b3dd32
create function tla_finance.revision_token() returns text language sql stable set search_path='' as $$
 select md5(jsonb_build_array(
 coalesce((select max(id) from tla_finance.audit where entity not in ('critical_operations','payment_lists','reminders')),0),
 (statement_timestamp() at time zone 'America/Sao_Paulo')::date,
 tla_finance.next_rollover(statement_timestamp()),
 (select coalesce(jsonb_agg(jsonb_build_array(id,name,event_date) order by id),'[]'::jsonb) from public.events)
 )::text)
$$;
revoke all on function tla_finance.revision_token() from public,anon,authenticated,service_role;
alter function tla_finance.snapshot() rename to rc_full_snapshot;
create function tla_finance.snapshot() returns jsonb language sql stable set search_path='' as $$
 select tla_finance.rc_full_snapshot() || jsonb_build_object('revision',tla_finance.revision_token())
$$;
revoke all on function tla_finance.snapshot() from public,anon,authenticated,service_role;
create function public.tla_finance_revision() returns text language plpgsql stable security definer set search_path='' as $$
begin
 perform tla_finance.assert_super_admin();
 return tla_finance.revision_token();
end $$;
revoke all on function public.tla_finance_revision() from public,anon,authenticated,service_role;
grant execute on function public.tla_finance_revision() to authenticated;

-- Source: scoped-workbench-draft.sql Git blob 31dc633bc9b01fdca416ca6420b1469852bc6bc2
create function tla_finance.scoped_expenses() returns jsonb language plpgsql stable set search_path='' as $$
declare v_scope text:=coalesce(nullif(current_setting('tla_finance.scope',true),''),'legacy');
 v_month date:=nullif(current_setting('tla_finance.month',true),'')::date;
 v_rows jsonb;v_count integer;v_limit integer;
begin
 if v_scope='legacy' then
   return (select coalesce(jsonb_agg(tla_finance.expense_json(e.id) order by e.activity_date desc,e.id),'[]'::jsonb) from tla_finance.expenses e);
 end if;
 if v_scope not in ('workbench','report') then raise invalid_parameter_value;end if;
 v_limit:=case when v_scope='workbench' then 2000 else 5000 end;
 with eligible as materialized (
  select e.id,e.activity_date from tla_finance.expenses e
  where (v_scope='workbench' and (e.work_state='pending' or (e.due>0 and e.due>coalesce((select sum(p.allocated_amount) from tla_finance.payments p where p.expense_id=e.id and not exists(select from tla_finance.reversals r where r.payment_id=p.id)),0))))
  or (v_scope='report' and (v_month is null or (e.activity_date>=v_month and e.activity_date<v_month+interval '1 month') or exists(select from tla_finance.payments p where p.expense_id=e.id and p.paid_date>=v_month and p.paid_date<v_month+interval '1 month')))
  limit v_limit+1
 )
 select count(*),case when count(*)<=v_limit then coalesce(jsonb_agg(tla_finance.expense_json(id) order by activity_date desc,id),'[]'::jsonb) end into v_count,v_rows from eligible;
 if v_count>v_limit then raise exception using errcode='54000',message='FINANCE_SCOPE_LIMIT';end if;
 return v_rows;
end $$;
revoke all on function tla_finance.scoped_expenses() from public,anon,authenticated,service_role;
create or replace function tla_finance.expense_snapshot() returns jsonb language sql stable set search_path='' as $$
 with c as (select tla_finance.catalog_snapshot() j)
 select c.j || jsonb_build_object(
 'methods',(select coalesce(jsonb_agg(x || jsonb_build_object('usage',(x->>'usage')::bigint+(select count(*) from tla_finance.expenses where method_id=(x->>'id')::uuid)+(select count(*) from tla_finance.payments where method_id=(x->>'id')::uuid)) order by x->>'name'),'[]'::jsonb) from jsonb_array_elements(c.j->'methods') x),
 'categories',(select coalesce(jsonb_agg(x || jsonb_build_object('usage',(x->>'usage')::bigint+(select count(*) from tla_finance.expenses where category_id=(x->>'id')::uuid)) order by x->>'name'),'[]'::jsonb) from jsonb_array_elements(c.j->'categories') x),
 'beneficiaries',(select coalesce(jsonb_agg(x || jsonb_build_object('usage',(select count(*) from tla_finance.expenses where beneficiary_id=(x->>'id')::uuid)) order by x->>'name'),'[]'::jsonb) from jsonb_array_elements(c.j->'beneficiaries') x),
 'today',(statement_timestamp() at time zone 'America/Sao_Paulo')::date,
 'expenses',tla_finance.scoped_expenses()) from c
$$;

-- Separate read path; transaction-local configuration is never accepted directly from a client.
create function public.tla_finance_view(p_scope text default 'workbench',p_month date default null) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare result jsonb;
begin
 perform tla_finance.assert_super_admin();
 if p_scope is null or p_scope not in ('workbench','report') or (p_month is not null and extract(day from p_month)<>1) or (p_scope='workbench' and p_month is not null) then raise invalid_parameter_value;end if;
 perform set_config('tla_finance.scope',p_scope,true);perform set_config('tla_finance.month',coalesce(p_month::text,''),true);
 result:=tla_finance.snapshot();
 perform set_config('tla_finance.scope','',true);perform set_config('tla_finance.month','',true);
 return result;
end $$;
revoke all on function public.tla_finance_view(text,date) from public,anon,authenticated,service_role;
grant execute on function public.tla_finance_view(text,date) to authenticated;
-- All writes still use the existing checked, confirmed, idempotent gateways.
create function public.tla_finance_workbench_mutation(p_domain text,p_action text,p_request uuid default null,p_id uuid default null,p_expected bigint default null,p_kind text default null,p_method uuid default null,p_values jsonb default '{}'::jsonb) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare result jsonb;
begin
 perform tla_finance.assert_super_admin();
 perform set_config('tla_finance.scope','workbench',true);perform set_config('tla_finance.month','',true);
 case p_domain
 when 'catalog' then if p_action='read' then raise invalid_parameter_value;end if;result:=public.tla_finance_catalog(p_action,p_kind,p_id,p_expected,p_values);
 when 'expense' then result:=public.tla_finance_expense(p_action,p_request,p_id,p_expected,p_values);
 when 'event' then result:=public.tla_finance_event(p_action,p_request,p_id,p_expected,p_values);
 when 'plan' then result:=public.tla_finance_plan(p_action,p_request,p_values);
 when 'profile' then if p_action='read' then raise invalid_parameter_value;end if;result:=public.tla_finance_profile(p_action,p_id,p_method,p_expected,p_values);
 else raise invalid_parameter_value;
 end case;
 perform set_config('tla_finance.scope','',true);
 return result;
end $$;
revoke all on function public.tla_finance_workbench_mutation(text,text,uuid,uuid,bigint,text,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.tla_finance_workbench_mutation(text,text,uuid,uuid,bigint,text,uuid,jsonb) to authenticated;
-- Bounded date-specific list for event details, including paid presentations.
create function public.tla_finance_event_expenses(p_event uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_date date;v_rows jsonb;v_count integer;
begin
 perform tla_finance.assert_super_admin();
 select activity_date into v_date from tla_finance.financial_events where id=p_event;if not found then raise no_data_found;end if;
 with selected as materialized(select id from tla_finance.expenses where activity_date=v_date limit 501)
 select count(*),case when count(*)<=500 then coalesce(jsonb_agg(tla_finance.expense_json(id) order by id),'[]'::jsonb) end into v_count,v_rows from selected;
 if v_count>500 then raise exception using errcode='54000',message='FINANCE_SCOPE_LIMIT';end if;
 return v_rows;
end $$;
revoke all on function public.tla_finance_event_expenses(uuid) from public,anon,authenticated,service_role;
grant execute on function public.tla_finance_event_expenses(uuid) to authenticated;
create or replace function public.tla_finance_expense_page(p_view text,p_month date default null,p_beneficiary uuid default null,p_query text default '',p_cursor_date date default null,p_cursor_id uuid default null,p_limit integer default 40)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_items jsonb;v_totals jsonb;v_count integer;v_last jsonb;v_query text:=lower(btrim(coalesce(p_query,'')));v_today date:=(statement_timestamp() at time zone 'America/Sao_Paulo')::date;
begin
 perform tla_finance.assert_super_admin();
 if p_view is null or p_view not in ('expenses','agenda') or p_limit is null or p_limit not between 1 and 100 or length(v_query)>200 or (p_cursor_date is null)<>(p_cursor_id is null) or (p_month is not null and extract(day from p_month)<>1) then raise invalid_parameter_value;end if;
 with selected as materialized (
  select e.id,e.activity_date from tla_finance.expenses e
  where (p_month is null or (e.activity_date>=p_month and e.activity_date<p_month+interval '1 month'))
  and (p_beneficiary is null or e.beneficiary_id=p_beneficiary)
  and (v_query='' or strpos(lower(concat_ws(' ',e.beneficiary_name,e.purpose,e.poppo_id,e.event_reference)),v_query)>0)
  and (p_view<>'agenda' or (e.activity_date>=v_today and e.work_state='pending'))
  and (p_cursor_date is null or (p_view='agenda' and (e.activity_date,e.id)>(p_cursor_date,p_cursor_id)) or (p_view='expenses' and (e.activity_date,e.id)<(p_cursor_date,p_cursor_id)))
  order by case when p_view='agenda' then e.activity_date end asc,case when p_view='agenda' then e.id end asc,
   case when p_view='expenses' then e.activity_date end desc,case when p_view='expenses' then e.id end desc
  limit p_limit+1
 ), ranked as (select *,row_number() over(order by case when p_view='agenda' then activity_date end asc,case when p_view='agenda' then id end asc,case when p_view='expenses' then activity_date end desc,case when p_view='expenses' then id end desc) rn from selected)
 select coalesce(jsonb_agg(tla_finance.expense_json(id) order by rn) filter(where rn<=p_limit),'[]'::jsonb),count(*) into v_items,v_count from ranked;
 if v_count>p_limit then v_last:=v_items->(p_limit-1);end if;
 -- Totals cover the entire filtered selection, not just this page.
 select jsonb_build_object('plannedUsd',coalesce(sum(tla_finance.usd(e.planned,e.units_per_usd)),0)::text,'dueUsd',coalesce(sum(tla_finance.usd(e.due,e.units_per_usd)),0)::text,'paidUsd',coalesce(sum(a.paid),0)::text,'balanceUsd',coalesce(sum(tla_finance.usd(e.due-a.allocated,e.units_per_usd)),0)::text,'count',count(*))
 into v_totals from tla_finance.expenses e cross join lateral (
 select coalesce(sum(p.allocated_amount),0) allocated,coalesce(sum(tla_finance.usd(p.original_amount,p.units_per_usd)),0) paid
 from tla_finance.payments p where p.expense_id=e.id and not exists(select from tla_finance.reversals r where r.payment_id=p.id)
 ) a
 where (p_month is null or (e.activity_date>=p_month and e.activity_date<p_month+interval '1 month'))
 and (p_beneficiary is null or e.beneficiary_id=p_beneficiary)
 and (v_query='' or strpos(lower(concat_ws(' ',e.beneficiary_name,e.purpose,e.poppo_id,e.event_reference)),v_query)>0)
 and (p_view<>'agenda' or (e.activity_date>=v_today and e.work_state='pending'));
 return jsonb_build_object('items',v_items,'totals',v_totals,'next',case when v_last is null then null else jsonb_build_object('date',v_last->>'activityDate','id',v_last->>'id') end);
end $$;

-- Legacy full-history gateways are no longer browser-callable.
create function public.tla_finance_profile_read(p_beneficiary uuid,p_method uuid) returns jsonb language plpgsql volatile security definer set search_path='' as $$
begin
 perform tla_finance.assert_super_admin();
 return public.tla_finance_profile('read',p_beneficiary,p_method,null,'{}'::jsonb);
end $$;
revoke all on function public.tla_finance_profile_read(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.tla_finance_profile_read(uuid,uuid) to authenticated;
revoke all on function public.tla_finance_catalog(text,text,uuid,bigint,jsonb),public.tla_finance_expense(text,uuid,uuid,bigint,jsonb),public.tla_finance_event(text,uuid,uuid,bigint,jsonb),public.tla_finance_plan(text,uuid,jsonb),public.tla_finance_profile(text,uuid,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
commit;
