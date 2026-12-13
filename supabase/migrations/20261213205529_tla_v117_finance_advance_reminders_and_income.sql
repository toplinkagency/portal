begin;
-- V1.1.7 candidate, phase A. Existing V1.1.6 migration required.
set local lock_timeout='5s';
set local statement_timeout='90s';
alter table tla_finance.expenses add column scheduled_payment_date date;
alter table tla_finance.expenses add constraint finance_expense_schedule_date_valid check(scheduled_payment_date is null or scheduled_payment_date between date '2000-01-01' and date '2100-01-01');
-- Extend the reminder kind check without deleting acknowledged history.
do $$
declare n text;
begin
 select conname into strict n from pg_constraint where conrelid='tla_finance.reminders'::regclass and contype='c' and pg_get_constraintdef(oid) like '%kind%';
 execute format('alter table tla_finance.reminders drop constraint %I',n);
end $$;
alter table tla_finance.reminders add constraint finance_reminder_kind_v117 check(kind in ('assessment','payment_due','overdue','rollover','payment_pending','scheduled_payment'));

do $patch$
declare s text;old text;new text;
begin
 s:=pg_get_functiondef('tla_finance.tla_finance_expense(text,uuid,uuid,bigint,jsonb)'::regprocedure);
 old:=$a$p_action not in ('create','edit','evaluate','pay','reverse')$a$;
 new:=$a$p_action not in ('create','edit','evaluate','pay','reverse','schedule')$a$;
 if position(old in s)=0 then raise exception 'V117 action anchor missing';end if;s:=replace(s,old,new);
 old:=$a$elsif p_action='pay' then
   if e.due is null or e.due<=v_paid or e.payable_date>v_today then raise invalid_parameter_value;end if;$a$;
 new:=$a$elsif p_action='schedule' then
   if e.work_state='no_payment' or coalesce(e.due,e.planned,0)<=v_paid then raise invalid_parameter_value;end if;
   v_day:=nullif(p_values->>'scheduledPaymentDate','')::date;
   if v_day is not null and (v_day<v_today or v_day>date '2100-01-01') then raise invalid_parameter_value;end if;
   update tla_finance.expenses set scheduled_payment_date=v_day,version=version+1,updated_at=clock_timestamp() where id=e.id;
 elsif p_action='pay' then
   v_due:=case when e.work_state='pending' then e.planned else e.due end;
   if v_due is null or v_due<=v_paid or e.work_state='no_payment' then raise invalid_parameter_value;end if;$a$;
 if position(old in s)=0 then raise exception 'V117 pay anchor missing';end if;s:=replace(s,old,new);
 old:=$a$v_alloc>e.due-v_paid or v_day is null or v_day<e.payable_date or v_day>v_today$a$;
 new:=$a$v_alloc>v_due-v_paid or v_day is null or v_day<date '2000-01-01' or v_day>v_today$a$;
 if position(old in s)=0 then raise exception 'V117 date anchor missing';end if;s:=replace(s,old,new);
 old:=$a$values(e.id,m.id,m.name,v_currency,v_amount,v_rate,v_alloc,v_day,auth.uid(),v_fx_source,v_fx_date);
   update tla_finance.expenses set version=version+1,updated_at=clock_timestamp() where id=e.id;$a$;
 new:=$a$values(e.id,m.id,m.name,v_currency,v_amount,v_rate,v_alloc,v_day,auth.uid(),v_fx_source,v_fx_date);
   update tla_finance.expenses set scheduled_payment_date=case when v_alloc+v_paid=v_due then null else scheduled_payment_date end,version=version+1,updated_at=clock_timestamp() where id=e.id;$a$;
 if position(old in s)=0 then raise exception 'V117 schedule clear anchor missing';end if;s:=replace(s,old,new);
 old:=$a$set due=v_due,work_state=v_work,evaluation_reason=v_reason,version=version+1$a$;
 new:=$a$set due=v_due,work_state=v_work,evaluation_reason=v_reason,scheduled_payment_date=case when v_due<=v_paid then null else scheduled_payment_date end,version=version+1$a$;
 if position(old in s)=0 then raise exception 'V117 evaluation anchor missing';end if;execute replace(s,old,new);

 s:=pg_get_functiondef('tla_finance.expense_json(uuid)'::regprocedure);
 old:=$a$'allocated',a.allocated::text,'balance',$a$;
 new:=$a$'allocated',a.allocated::text,'scheduledPaymentDate',e.scheduled_payment_date,'payableBalance', (coalesce(e.due,e.planned)-a.allocated)::text,'payableBalanceUsd',tla_finance.usd(coalesce(e.due,e.planned)-a.allocated,e.units_per_usd)::text,'balance',$a$;
 if position(old in s)=0 then raise exception 'V117 JSON anchor missing';end if;execute replace(s,old,new);

 s:=pg_get_functiondef('tla_finance.reminder_candidates(timestamptz)'::regprocedure);
 old:=$a$e.due-coalesce((select sum(q.allocated_amount)$a$;
 new:=$a$coalesce(e.due,e.planned)-coalesce((select sum(q.allocated_amount)$a$;
 if position(old in s)=0 then raise exception 'V117 reminder balance anchor missing';end if;s:=replace(s,old,new);
 old:=$a$ select id,'overdue',due_date from eligible where work_state in ('fulfilled','partial') and balance>0 and payable_date<=n::date and n::date>due_date$a$;
 new:=$a$ select id,'payment_pending',due_date from eligible where work_state in ('fulfilled','partial') and balance>0 and n::date<=due_date and (n<greatest(payable_date,due_date-reminder_lead_days)+reminder_time or payable_date>n::date)
 union all
 select id,'scheduled_payment',scheduled_payment_date from eligible where work_state in ('pending','fulfilled','partial') and balance>0 and scheduled_payment_date is not null
 union all
 select id,'overdue',due_date from eligible where work_state in ('fulfilled','partial') and balance>0 and payable_date<=n::date and n::date>due_date$a$;
 if position(old in s)=0 then raise exception 'V117 pending reminder anchor missing';end if;execute replace(s,old,new);

 s:=pg_get_functiondef('public.tla_finance_reminders(text,uuid)'::regprocedure);
 old:=$a$'purpose',e.purpose,'dueDate',e.due_date)$a$;
 new:=$a$'purpose',e.purpose,'dueDate',e.due_date,'acknowledgedAt',r.acknowledged_at)$a$;
 if position(old in s)=0 then raise exception 'V117 reminder JSON anchor missing';end if;s:=replace(s,old,new);
 old:=$a$where r.acknowledged_at is null;$a$;
 new:=$a$where (r.acknowledged_at is null or r.kind in ('payment_pending','payment_due','overdue','scheduled_payment'));$a$;
 if position(old in s)=0 then raise exception 'V117 reminder read anchor missing';end if;execute replace(s,old,new);
end $patch$;

-- V1.1.7 candidate phase B. Additive private receivables ledger, using existing scoped gateway.
set local lock_timeout='5s';
set local statement_timeout='90s';
create table tla_finance.financial_partners(
 id uuid primary key default gen_random_uuid(),name text not null check(length(btrim(name)) between 1 and 100),
 kind text not null check(kind in ('sponsor','supplier','partner','other')),contact text check(length(contact)<=300),
 details text check(length(details)<=1000),archived_at timestamptz,version bigint not null default 1,
 created_at timestamptz not null default clock_timestamp()
);
create unique index finance_partner_name on tla_finance.financial_partners(lower(btrim(name)));
create table tla_finance.income_categories(
 id uuid primary key default gen_random_uuid(),name text not null check(length(btrim(name)) between 1 and 100),
 archived_at timestamptz,version bigint not null default 1
);
create unique index finance_income_category_name on tla_finance.income_categories(lower(btrim(name)));
create table tla_finance.income_entries(
 id uuid primary key default gen_random_uuid(),partner_id uuid not null references tla_finance.financial_partners on delete restrict,
 category_id uuid not null references tla_finance.income_categories on delete restrict,method_id uuid not null references tla_finance.methods on delete restrict,
 event_id uuid references tla_finance.financial_events on delete restrict,partner_name text not null,category_name text not null,method_name text not null,
 purpose text not null check(length(btrim(purpose)) between 1 and 200),activity_date date not null,due_date date not null,
 currency text not null check(currency in ('USD','BRL','EUR','COINS')),amount numeric(24,2) not null check(amount>0),
 rate numeric(20,6) not null check(rate>0),cancelled_at timestamptz,cancellation_reason text check(length(cancellation_reason)<=1000),
 created_by uuid not null,created_at timestamptz not null default clock_timestamp(),version bigint not null default 1,
 check(currency<>'USD' or rate=1),check(currency<>'COINS' or amount=trunc(amount))
);
create table tla_finance.income_receipts(
 id uuid primary key default gen_random_uuid(),income_id uuid not null references tla_finance.income_entries on delete restrict,
 method_id uuid not null references tla_finance.methods on delete restrict,method_name text not null,currency text not null check(currency in ('USD','BRL','EUR','COINS')),
 amount numeric(24,2) not null check(amount>0),rate numeric(20,6) not null check(rate>0),allocated numeric(24,2) not null check(allocated>0),
 received_date date not null,recorded_by uuid not null,recorded_at timestamptz not null default clock_timestamp(),
 reversed_at timestamptz,reversed_by uuid,reversal_reason text check(length(reversal_reason)<=1000),
 check(currency<>'USD' or rate=1),check(currency<>'COINS' or amount=trunc(amount)),
 check((reversed_at is null and reversed_by is null and reversal_reason is null) or (reversed_at is not null and reversed_by is not null and length(btrim(reversal_reason))>0))
);
create index finance_income_partner on tla_finance.income_entries(partner_id,due_date);
create index finance_income_due on tla_finance.income_entries(due_date);
create index finance_income_receipts_entry on tla_finance.income_receipts(income_id,received_date);
create index finance_income_receipt_date on tla_finance.income_receipts(received_date);
alter table tla_finance.financial_partners enable row level security;
alter table tla_finance.income_categories enable row level security;
alter table tla_finance.income_entries enable row level security;
alter table tla_finance.income_receipts enable row level security;
revoke all on tla_finance.financial_partners,tla_finance.income_categories,tla_finance.income_entries,tla_finance.income_receipts from public,anon,authenticated,service_role;
insert into tla_finance.income_categories(name) values('Patrocínio'),('Reembolso'),('Comissão'),('Outras receitas');

create function tla_finance.guard_income_method_type() returns trigger language plpgsql set search_path='' as $$
begin
 if new.value_type is distinct from old.value_type and (exists(select from tla_finance.income_entries where method_id=old.id) or exists(select from tla_finance.income_receipts where method_id=old.id)) then raise foreign_key_violation;end if;return new;
end $$;
revoke all on function tla_finance.guard_income_method_type() from public,anon,authenticated,service_role;
create trigger finance_income_method_type_guard before update of value_type on tla_finance.methods for each row execute function tla_finance.guard_income_method_type();

-- Event sponsorship remains in the existing ledger; link the global partner without copying money.
alter table tla_finance.event_sponsors add column partner_id uuid references tla_finance.financial_partners on delete restrict;
alter table tla_finance.event_sponsors add column cash_target_usd numeric(24,2),add column cash_due_date date;
alter table tla_finance.event_sponsors add constraint finance_sponsor_cash_target check((cash_target_usd is null and cash_due_date is null) or (cash_target_usd is not null and cash_target_usd>=0 and cash_target_usd<=promised_usd and (cash_target_usd=0 or cash_due_date is not null)));
create unique index finance_event_partner on tla_finance.event_sponsors(event_id,partner_id) where partner_id is not null;

create function tla_finance.income_json(p_id uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',e.id,'version',e.version::text,'partnerId',e.partner_id,'partnerName',e.partner_name,'categoryId',e.category_id,'categoryName',e.category_name,'methodId',e.method_id,'methodName',e.method_name,
 'eventId',e.event_id,'eventName',ev.name,'purpose',e.purpose,'activityDate',e.activity_date,'dueDate',e.due_date,'currency',e.currency,'rate',e.rate::text,'amount',e.amount::text,'amountUsd',tla_finance.usd(e.amount,e.rate)::text,
 'allocated',r.allocated::text,'balance',(case when e.cancelled_at is not null then 0 else e.amount-r.allocated end)::text,'balanceUsd',tla_finance.usd(case when e.cancelled_at is not null then 0 else e.amount-r.allocated end,e.rate)::text,
 'receivedUsd',r.received::text,'status',case when e.cancelled_at is not null then 'cancelled' when r.allocated=e.amount then 'received' when r.allocated>0 then 'partial' else 'pending' end,'reason',e.cancellation_reason,'receipts',r.items)
 from tla_finance.income_entries e left join tla_finance.financial_events ev on ev.id=e.event_id cross join lateral(
 select coalesce(sum(x.allocated) filter(where x.reversed_at is null),0) allocated,coalesce(sum(tla_finance.usd(x.amount,x.rate)) filter(where x.reversed_at is null),0) received,
 coalesce(jsonb_agg(jsonb_build_object('id',x.id,'methodId',x.method_id,'methodName',x.method_name,'currency',x.currency,'amount',x.amount::text,'rate',x.rate::text,'allocated',x.allocated::text,'date',x.received_date,'usd',tla_finance.usd(x.amount,x.rate)::text,'reversedAt',x.reversed_at,'reversalReason',x.reversal_reason) order by x.received_date,x.id),'[]'::jsonb) items
 from tla_finance.income_receipts x where x.income_id=e.id) r where e.id=p_id
$$;
create function tla_finance.income_snapshot() returns jsonb language plpgsql stable set search_path='' as $$
declare scope text:=coalesce(nullif(current_setting('tla_finance.scope',true),''),'legacy');month date:=nullif(current_setting('tla_finance.month',true),'')::date;today date:=(statement_timestamp() at time zone 'America/Sao_Paulo')::date;lim integer;cnt integer;items jsonb;
begin
 lim:=case when scope='workbench' then 2000 else 5000 end;
 with eligible as materialized(
 select e.id,e.activity_date from tla_finance.income_entries e
 where (scope='workbench' and ((e.cancelled_at is null and e.amount>coalesce((select sum(r.allocated) from tla_finance.income_receipts r where r.income_id=e.id and r.reversed_at is null),0)) or e.activity_date>=today-90 or exists(select from tla_finance.income_receipts r where r.income_id=e.id and r.received_date>=today-90)))
 or (scope<>'workbench' and (month is null or (e.activity_date>=month and e.activity_date<month+interval '1 month') or (e.due_date>=month and e.due_date<month+interval '1 month') or exists(select from tla_finance.income_receipts r where r.income_id=e.id and r.received_date>=month and r.received_date<month+interval '1 month')))
 limit lim+1)
 select count(*),coalesce(jsonb_agg(tla_finance.income_json(id) order by activity_date desc,id),'[]'::jsonb) into cnt,items from eligible;
 if cnt>lim then raise exception using errcode='54000',message='FINANCE_SCOPE_LIMIT';end if;
 return jsonb_build_object('incomeEntries',items,
 'financialPartners',(select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'kind',p.kind,'contact',p.contact,'details',p.details,'active',p.archived_at is null,'version',p.version::text,'usage',(select count(*) from tla_finance.income_entries e where e.partner_id=p.id)+(select count(*) from tla_finance.event_sponsors s where s.partner_id=p.id)) order by p.name,p.id),'[]'::jsonb) from tla_finance.financial_partners p),
 'incomeCategories',(select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'active',c.archived_at is null,'version',c.version::text,'usage',(select count(*) from tla_finance.income_entries e where e.category_id=c.id)) order by c.name,c.id),'[]'::jsonb) from tla_finance.income_categories c));
end $$;
create function tla_finance.income_mutation(p_action text,p_request uuid,p_id uuid,p_expected bigint,p_values jsonb) returns jsonb language plpgsql volatile set search_path='' as $$
<<v117>>
declare v jsonb:=p_values-'_proof';prior tla_finance.requests%rowtype;e tla_finance.income_entries%rowtype;p tla_finance.financial_partners%rowtype;c tla_finance.income_categories%rowtype;m tla_finance.methods%rowtype;r tla_finance.income_receipts%rowtype;
 entity text;id uuid;before_state jsonb;after_state jsonb;name text;kind text;reason text;currency text;amt numeric;rate numeric;allocated numeric;total numeric;day date;due date;today date:=(statement_timestamp() at time zone 'America/Sao_Paulo')::date;event_id uuid;
begin
 perform tla_finance.assert_super_admin();
 if p_action is null or p_action not in ('partner_create','partner_edit','partner_archive','partner_restore','partner_delete','category_create','category_edit','category_archive','category_restore','category_delete','create','edit','receive','reverse','cancel') or p_request is null or p_values is null or jsonb_typeof(p_values)<>'object' or octet_length(p_values::text)>8192 then raise invalid_parameter_value;end if;
 perform pg_advisory_xact_lock(173951,1);perform tla_finance.assert_super_admin();
 select * into prior from tla_finance.requests where request_id=p_request;
 if found then
  if prior.actor is distinct from auth.uid() or prior.action is distinct from 'income:'||p_action or prior.expense_id is distinct from p_id or prior.expected is distinct from p_expected or prior.payload is distinct from v then raise invalid_parameter_value;end if;
  return tla_finance.snapshot();
 end if;
 if p_action in ('partner_delete','category_delete','reverse','cancel') then
  perform tla_finance.consume_confirmation((p_values->>'_proof')::uuid,'income:'||p_action,p_request,jsonb_build_object('values',v,'id',p_id,'expected',p_expected::text));
 end if;
 if p_action like 'partner_%' or p_action like 'category_%' then
  entity:=case when p_action like 'partner_%' then 'financial_partners' else 'income_categories' end;
  if p_action in ('partner_create','category_create') then
   if p_id is not null or p_expected is not null then raise invalid_parameter_value;end if;
   id:=gen_random_uuid();
  else
   id:=p_id;
   execute format('select to_jsonb(t) from tla_finance.%I t where t.id=$1 for update',entity) into before_state using id;
   if before_state is null then raise no_data_found;end if;
   if (before_state->>'version')::bigint is distinct from p_expected then raise exception using errcode='40001',message='FINANCE_CONFLICT';end if;
  end if;
  if p_action in ('partner_create','partner_edit','category_create','category_edit') then
   name:=btrim(coalesce(v->>'name',''));kind:=v->>'kind';
   if length(name) not between 1 and 100 then raise invalid_parameter_value;end if;
   if entity='financial_partners' then
    if kind is null or kind not in ('sponsor','supplier','partner','other') then raise invalid_parameter_value;end if;
    if p_action='partner_create' then insert into tla_finance.financial_partners(id,name,kind,contact,details) values(id,name,kind,nullif(v->>'contact',''),nullif(v->>'details',''));
    else update tla_finance.financial_partners t set name=v117.name,kind=v117.kind,contact=nullif(v->>'contact',''),details=nullif(v->>'details',''),version=t.version+1 where t.id=v117.id;end if;
   elsif p_action='category_create' then insert into tla_finance.income_categories(id,name) values(id,name);
   else update tla_finance.income_categories t set name=v117.name,version=t.version+1 where t.id=v117.id;end if;
  elsif p_action in ('partner_delete','category_delete') then
   execute format('delete from tla_finance.%I where id=$1',entity) using id;
  else
   execute format('update tla_finance.%I set archived_at=$2,version=version+1 where id=$1',entity) using id,case when p_action in ('partner_archive','category_archive') then clock_timestamp() else null::timestamptz end;
  end if;
  if p_action not in ('partner_delete','category_delete') then execute format('select to_jsonb(t) from tla_finance.%I t where t.id=$1',entity) into after_state using id;end if;
 else
  entity:='income_entries';
  if p_action='create' then
   if p_id is not null or p_expected is not null then raise invalid_parameter_value;end if;
   id:=gen_random_uuid();
  else
   select * into e from tla_finance.income_entries t where t.id=p_id for update;if not found then raise no_data_found;end if;
   if e.version is distinct from p_expected then raise exception using errcode='40001',message='FINANCE_CONFLICT';end if;
   if e.cancelled_at is not null then raise invalid_parameter_value;end if;
   id:=e.id;before_state:=tla_finance.income_json(id);
   select coalesce(sum(x.allocated),0) into total from tla_finance.income_receipts x where x.income_id=e.id and x.reversed_at is null;
  end if;
  if p_action in ('create','edit') then
   if p_action='edit' and exists(select from tla_finance.income_receipts x where x.income_id=e.id) then raise invalid_parameter_value;end if;
   select * into p from tla_finance.financial_partners t where t.id=(v->>'partnerId')::uuid and t.archived_at is null;if not found then raise invalid_parameter_value;end if;
   select * into c from tla_finance.income_categories t where t.id=(v->>'categoryId')::uuid and t.archived_at is null;if not found then raise invalid_parameter_value;end if;
   select * into m from tla_finance.methods t where t.id=(v->>'methodId')::uuid and t.archived_at is null;if not found then raise invalid_parameter_value;end if;
   event_id:=nullif(v->>'eventId','')::uuid;
   -- Event sponsor commitments must use the existing event ledger, never a second receivable.
   if event_id is not null and (p.kind='sponsor' or lower(c.name)='patrocínio' or exists(select from tla_finance.event_sponsors s where s.event_id=v117.event_id and (s.partner_id=p.id or lower(s.name)=lower(p.name)))) then raise invalid_parameter_value;end if;
   currency:=v->>'currency';if currency is null or not currency=any(tla_finance.method_currencies(m.value_type,m.detail_kind,m.allowed_currencies)) then raise invalid_parameter_value;end if;
   amt:=tla_finance.amount(v->>'amount',currency);rate:=tla_finance.rate(v->>'rate',currency);name:=btrim(coalesce(v->>'purpose',''));day:=(v->>'activityDate')::date;due:=(v->>'dueDate')::date;
   if amt<=0 or length(name) not between 1 and 200 or day is null or due is null or day not between date '2000-01-01' and date '2100-01-01' or due not between date '2000-01-01' and date '2100-01-01' then raise invalid_parameter_value;end if;
   if p_action='create' then insert into tla_finance.income_entries(id,partner_id,category_id,method_id,event_id,partner_name,category_name,method_name,purpose,activity_date,due_date,currency,amount,rate,created_by) values(id,p.id,c.id,m.id,event_id,p.name,c.name,m.name,name,day,due,currency,amt,rate,auth.uid());
   else update tla_finance.income_entries t set partner_id=p.id,category_id=c.id,method_id=m.id,event_id=v117.event_id,partner_name=p.name,category_name=c.name,method_name=m.name,purpose=name,activity_date=day,due_date=due,currency=v117.currency,amount=amt,rate=v117.rate,version=t.version+1 where t.id=v117.id;end if;
  elsif p_action='receive' then
   select * into m from tla_finance.methods t where t.id=(v->>'methodId')::uuid and t.archived_at is null;if not found then raise invalid_parameter_value;end if;
   currency:=v->>'currency';if currency is null or not currency=any(tla_finance.method_currencies(m.value_type,m.detail_kind,m.allowed_currencies)) or (m.detail_kind='pix' and currency<>'BRL') then raise invalid_parameter_value;end if;
   amt:=tla_finance.amount(v->>'amount',currency);rate:=tla_finance.rate(v->>'rate',currency);allocated:=tla_finance.amount(v->>'allocated',e.currency);day:=(v->>'date')::date;
   if amt<=0 or allocated<=0 or allocated>e.amount-total or day is null or day<date '2000-01-01' or day>today then raise invalid_parameter_value;end if;
   insert into tla_finance.income_receipts(income_id,method_id,method_name,currency,amount,rate,allocated,received_date,recorded_by) values(e.id,m.id,m.name,currency,amt,rate,allocated,day,auth.uid());
   update tla_finance.income_entries t set version=t.version+1 where t.id=e.id;
  elsif p_action='reverse' then
   reason:=btrim(coalesce(v->>'reason',''));if length(reason) not between 1 and 1000 then raise invalid_parameter_value;end if;
   select * into r from tla_finance.income_receipts t where t.id=(v->>'receiptId')::uuid and t.income_id=e.id and t.reversed_at is null for update;if not found then raise no_data_found;end if;
   update tla_finance.income_receipts t set reversed_at=clock_timestamp(),reversed_by=auth.uid(),reversal_reason=reason where t.id=r.id;
   update tla_finance.income_entries t set version=t.version+1 where t.id=e.id;
  else
   reason:=btrim(coalesce(v->>'reason',''));if length(reason) not between 1 and 1000 or total<>0 then raise invalid_parameter_value;end if;
   update tla_finance.income_entries t set cancelled_at=clock_timestamp(),cancellation_reason=reason,version=t.version+1 where t.id=e.id;
  end if;
  after_state:=tla_finance.income_json(id);
 end if;
 insert into tla_finance.audit(actor,action,entity,entity_id,before_state,after_state) values(auth.uid(),p_action,entity,id,before_state,after_state);
 insert into tla_finance.requests(request_id,actor,action,expense_id,expected,payload) values(p_request,auth.uid(),'income:'||p_action,p_id,p_expected,v);
 return tla_finance.snapshot();
end $$;
revoke all on function tla_finance.income_json(uuid),tla_finance.income_snapshot(),tla_finance.income_mutation(text,uuid,uuid,bigint,jsonb) from public,anon,authenticated,service_role;

-- Scope existing authorized entrypoints, without exposing new RPCs.
do $patch$
declare s text;old text;new text;
begin
 s:=pg_get_functiondef('tla_finance.snapshot()'::regprocedure);
 old:=$a$tla_finance.rc_full_snapshot() || jsonb_build_object('revision',tla_finance.revision_token())$a$;
 new:=$a$tla_finance.rc_full_snapshot() || jsonb_build_object('revision',tla_finance.revision_token()) || tla_finance.income_snapshot()$a$;
 if position(old in s)=0 then raise exception 'V117 income snapshot anchor missing';end if;execute replace(s,old,new);
 s:=pg_get_functiondef('public.tla_finance_workbench_mutation(text,text,uuid,uuid,bigint,text,uuid,jsonb)'::regprocedure);
 old:=$a$ when 'expense' then result:=public.tla_finance_expense(p_action,p_request,p_id,p_expected,p_values);$a$;
 new:=$a$ when 'expense' then result:=public.tla_finance_expense(p_action,p_request,p_id,p_expected,p_values);
 when 'income' then result:=tla_finance.income_mutation(p_action,p_request,p_id,p_expected,p_values);$a$;
 if position(old in s)=0 then raise exception 'V117 income gateway anchor missing';end if;execute replace(s,old,new);
 s:=pg_get_functiondef('public.tla_finance_confirmation_begin(text,uuid,jsonb)'::regprocedure);
 old:=$a$'catalog:settings','beneficiary:save')$a$;
 new:=$a$'catalog:settings','beneficiary:save','income:reverse','income:cancel','income:partner_delete','income:category_delete')$a$;
 if position(old in s)=0 then raise exception 'V117 income proof anchor missing';end if;execute replace(s,old,new);
 s:=pg_get_functiondef('tla_finance.event_json(uuid)'::regprocedure);
 old:=$a$'name',x.name,'promisedUsd',x.promised_usd::text$a$;
 new:=$a$'name',x.name,'partnerId',x.partner_id,'cashTargetUsd',x.cash_target_usd::text,'cashDueDate',x.cash_due_date,'promisedUsd',x.promised_usd::text$a$;
 if position(old in s)=0 then raise exception 'V117 event sponsor JSON anchor missing';end if;execute replace(s,old,new);
 s:=pg_get_functiondef('tla_finance.tla_finance_event(text,uuid,uuid,bigint,jsonb)'::regprocedure);
 old:=$a$v_target numeric;v_beneficiary uuid;v_method uuid;v_due date;v_delivered numeric;v_direct numeric;$a$;
 new:=$a$v_target numeric;v_beneficiary uuid;v_method uuid;v_due date;v_delivered numeric;v_direct numeric;v_partner uuid;v_cash numeric;v_cash_due date;$a$;
 if position(old in s)=0 then raise exception 'V117 event declarations missing';end if;s:=replace(s,old,new);
 old:=$a$insert into tla_finance.event_sponsors(event_id,name,promised_usd) values(e.id,v_name,v_usd);$a$;
 new:=$a$v_partner:=nullif(p_values->>'partnerId','')::uuid;
     if v_partner is not null then select p.name into v_name from tla_finance.financial_partners p where p.id=v_partner and p.archived_at is null;if not found then raise invalid_parameter_value;end if;end if;
     v_cash:=tla_finance.amount(p_values->>'cashTargetUsd','USD',true);v_cash_due:=nullif(p_values->>'cashDueDate','')::date;
     if v_cash is null or v_cash=0 then v_cash_due:=null;end if;
     insert into tla_finance.event_sponsors(event_id,name,promised_usd,partner_id,cash_target_usd,cash_due_date) values(e.id,v_name,v_usd,v_partner,v_cash,v_cash_due);$a$;
 if position(old in s)=0 then raise exception 'V117 event sponsor create anchor missing';end if;s:=replace(s,old,new);
 old:=$a$update tla_finance.event_sponsors set name=v_name,promised_usd=v_usd where id=s.id;$a$;
 new:=$a$v_partner:=case when p_values?'partnerId' then nullif(p_values->>'partnerId','')::uuid else s.partner_id end;
     if v_partner is distinct from s.partner_id and v_partner is not null and not exists(select from tla_finance.financial_partners p where p.id=v_partner and p.archived_at is null and lower(p.name)=lower(v_name)) then raise invalid_parameter_value;end if;
     v_cash:=case when p_values?'cashTargetUsd' then tla_finance.amount(p_values->>'cashTargetUsd','USD',true) else s.cash_target_usd end;
     v_cash_due:=case when p_values?'cashDueDate' then nullif(p_values->>'cashDueDate','')::date else s.cash_due_date end;
     if v_cash is null or v_cash=0 then v_cash_due:=null;end if;
     if v_cash is not null then
      select coalesce(sum(q.allocated_usd) filter(where q.kind='received'),0),coalesce(sum(q.allocated_usd) filter(where q.kind='direct'),0) into v_delivered,v_direct from tla_finance.prize_movements q where q.sponsor_id=s.id and not exists(select from tla_finance.prize_reversals where movement_id=q.id);
      if v_cash<v_delivered or v_cash+v_direct>v_usd then raise invalid_parameter_value;end if;
     end if;
     update tla_finance.event_sponsors set name=v_name,promised_usd=v_usd,partner_id=v_partner,cash_target_usd=v_cash,cash_due_date=v_cash_due where id=s.id;$a$;
 if position(old in s)=0 then raise exception 'V117 event sponsor edit anchor missing';end if;s:=replace(s,old,new);
 old:=$a$if not found or v_usd+tla_finance.active_prize_total(e.id,s.id)>s.promised_usd then raise invalid_parameter_value;end if;$a$;
 new:=$a$if not found or v_usd+tla_finance.active_prize_total(e.id,s.id)>s.promised_usd then raise invalid_parameter_value;end if;
       if s.cash_target_usd is not null and v_usd+(select coalesce(sum(q.allocated_usd),0) from tla_finance.prize_movements q where q.sponsor_id=s.id and q.kind=v_kind and not exists(select from tla_finance.prize_reversals where movement_id=q.id))>(case when v_kind='received' then s.cash_target_usd else s.promised_usd-s.cash_target_usd end) then raise invalid_parameter_value;end if;$a$;
 if position(old in s)=0 then raise exception 'V117 sponsor split anchor missing';end if;execute replace(s,old,new);
end $patch$;

commit;
