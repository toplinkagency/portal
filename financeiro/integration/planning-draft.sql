-- Development only; apply after expenses-draft.sql.
begin;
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
commit;
