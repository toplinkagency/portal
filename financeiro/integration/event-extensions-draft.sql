-- Development only: apply after reminders-draft.sql. Preserve existing ledger and audit.
begin;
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
commit;
