-- V1.1.7 candidate, phase A. Existing V1.1.6 migration required.
begin;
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
commit;
