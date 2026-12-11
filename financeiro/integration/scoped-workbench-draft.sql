-- RC.2 development only. Scope history by operation; reject excessive result sets.
begin;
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
commit;
