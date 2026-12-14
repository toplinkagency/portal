-- V1.1.9: versioned RPC, leaving the old strict export intact for cached clients.
-- Only assessed obligations are listed by default. Early items are flagged for explicit selection.
-- Opt-in unassessed entries use remaining planned value; no payment or ledger mutation.
begin;
set local lock_timeout='5s';
set local statement_timeout='90s';
create or replace function public.tla_finance_payment_list_v119(p_method uuid,p_until date,p_from date,p_include_unassessed boolean)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare m tla_finance.methods%rowtype;v_today date:=(statement_timestamp() at time zone 'America/Sao_Paulo')::date;v_rows jsonb;
begin
 perform tla_finance.assert_super_admin();
 if p_include_unassessed is null or (p_until is not null and p_until not between date '2000-01-01' and date '2100-01-01') or (p_from is not null and p_from not between date '2000-01-01' and date '2100-01-01') or (p_from is not null and p_until is not null and p_from>p_until) then raise invalid_parameter_value;end if;
 select * into m from tla_finance.methods where id=p_method and archived_at is null;if not found then raise no_data_found;end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'beneficiaryId',e.beneficiary_id,'name',e.beneficiary_name,'dueDate',e.due_date,'payableDate',e.payable_date,'workState',e.work_state,'advance',(e.work_state='pending' or e.payable_date>v_today),'currency',e.currency,'balance',z.balance::text,'identifierType',p.identifier_type,'identifier',p.identifier,'holder',p.holder) order by e.due_date,e.beneficiary_name,e.id),'[]'::jsonb)
 into v_rows
 from tla_finance.expenses e
 join tla_finance.beneficiaries b on b.id=e.beneficiary_id
 left join tla_finance.payment_profiles p on p.beneficiary_id=e.beneficiary_id and p.method_id=e.method_id
 cross join lateral (select coalesce(e.due,e.planned)-coalesce(sum(q.allocated_amount) filter(where r.id is null),0) balance from tla_finance.payments q left join tla_finance.reversals r on r.payment_id=q.id where q.expense_id=e.id) z
 where e.method_id=m.id and (e.work_state in ('fulfilled','partial') or (p_include_unassessed and e.work_state='pending')) and (p_until is null or e.due_date<=p_until) and (p_from is null or e.due_date>=p_from) and z.balance>0;
 -- A prize enters the TLA list ONLY after explicit responsibility and verified beneficiary linkage.
 v_rows:=v_rows||coalesce((select jsonb_agg(jsonb_build_object('id','prize:'||a.id::text,'beneficiaryId',b.id,'name',b.name,'dueDate',a.pay_due_date,'currency','USD','balance',z.balance::text,'identifierType',p.identifier_type,'identifier',p.identifier,'holder',p.holder,'source','prize') order by a.pay_due_date,b.name,a.id)
 from tla_finance.prize_allocations a join tla_finance.financial_events e on e.id=a.event_id
 join tla_finance.beneficiaries b on b.id=a.pay_beneficiary_id and b.poppo_id=a.poppo_id
 left join tla_finance.payment_profiles p on p.beneficiary_id=b.id and p.method_id=a.pay_method_id
 cross join lateral (select a.tla_target_usd-coalesce(sum(q.allocated_usd),0) balance from tla_finance.prize_movements q where q.allocation_id=a.id and q.kind='delivered' and not exists(select from tla_finance.prize_reversals where movement_id=q.id)) z
 where a.pay_method_id=m.id and e.activity_date<=v_today and a.pay_due_date is not null and (p_until is null or a.pay_due_date<=p_until) and (p_from is null or a.pay_due_date>=p_from) and z.balance>0),'[]'::jsonb);
 insert into tla_finance.audit(actor,action,entity,entity_id,after_state) values(auth.uid(),'prepare_list','payment_lists',m.id,jsonb_build_object('count',jsonb_array_length(v_rows),'until',p_until,'from',p_from,'includeUnassessed',p_include_unassessed));
 return jsonb_build_object('method',m.name,'detailKind',m.detail_kind,'methodType',m.value_type,'today',v_today,'until',p_until,'from',p_from,'includeUnassessed',p_include_unassessed,'rows',v_rows);
end $$;

revoke all on function public.tla_finance_payment_list_v119(uuid,date,date,boolean) from public,anon,authenticated,service_role;
grant execute on function public.tla_finance_payment_list_v119(uuid,date,date,boolean) to authenticated;
commit;
