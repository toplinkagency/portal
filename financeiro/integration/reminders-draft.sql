-- Development only. Apply after payment-profiles-draft.sql.
begin;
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
commit;
