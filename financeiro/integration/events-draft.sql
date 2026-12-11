-- Development only. Apply after planning-draft.sql.
begin;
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
commit;
